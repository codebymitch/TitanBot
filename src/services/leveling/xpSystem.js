// xpSystem.js

import { AttachmentBuilder, EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { getLevelingConfig, getXpForLevel, getUserLevelData, saveUserLevelData } from './leveling.js';
import { logEvent, EVENT_TYPES } from '../loggingService.js';
import { formatLogLine } from '../../utils/logging/logEmbeds.js';
import { Mutex } from '../../utils/mutex.js';
import { wrapServiceBoundary } from '../../utils/errorHandler.js';
import { getGuildChannelLocks } from '../channelLockService.js';
import { renderLevelUpCard } from '../../utils/canvasCards.js';
import { syncMemberLevelTierRole } from '../progressionRoleService.js';

/**
 * Award XP to a member. Returns null when XP is skipped (disabled/invalid amount).
 * Throws on storage or unexpected failures.
 */
export const addXp = wrapServiceBoundary(async function addXp(client, guild, member, xpToAdd) {
  const lockKey = `leveling:${guild.id}:${member.user.id}`;
  return await Mutex.runExclusive(lockKey, async () => {
    if (!xpToAdd || xpToAdd <= 0) {
      return null;
    }

    const config = await getLevelingConfig(client, guild.id);

    if (!config.enabled) {
      return null;
    }

    const levelData = await getUserLevelData(client, guild.id, member.user.id);

    const now = Date.now();
    levelData.xp += xpToAdd;
    levelData.totalXp += xpToAdd;
    levelData.lastMessage = now;
    levelData.lastXpAt = now;

    let xpNeededForNextLevel = getXpForLevel(levelData.level);
    let didLevelUp = false;
    const initialLevel = levelData.level;

    while (levelData.xp >= xpNeededForNextLevel && levelData.level < 1000) {
      levelData.xp -= xpNeededForNextLevel;
      levelData.level += 1;
      didLevelUp = true;
      xpNeededForNextLevel = getXpForLevel(levelData.level);

      logger.info(`${member.user.tag} leveled up to level ${levelData.level} in ${guild.name}`);

      if (config.roleRewards && config.roleRewards[levelData.level]) {
        await awardRoleReward(guild, member, config.roleRewards[levelData.level], levelData.level);
      }
    }

    if (didLevelUp) {
      const tierSync = await syncMemberLevelTierRole(client, guild, member, levelData.level).catch(() => null);

      if (config.announceLevelUp) {
        await sendLevelUpAnnouncement(client, guild, member, levelData, initialLevel, config, tierSync);
      }

      try {
        await logEvent({
          client,
          guildId: guild.id,
          eventType: EVENT_TYPES.LEVELING_LEVELUP,
          data: {
            title: 'Level Up',
            lines: [
              formatLogLine('Member', `${member.user.tag} (\`${member.user.id}\`)`),
              formatLogLine('New Level', levelData.level.toString()),
              formatLogLine('Levels Gained', (levelData.level - initialLevel).toString()),
              formatLogLine('Total XP', levelData.totalXp.toString()),
              ...(tierSync?.unlockedRoleId ? [formatLogLine('Level Tier', `<@&${tierSync.unlockedRoleId}>`)] : []),
            ],
            userId: member.user.id,
          },
        });
      } catch (logError) {
        logger.debug('Failed to log leveling event:', logError.message);
      }
    }

    await saveUserLevelData(client, guild.id, member.user.id, levelData);

    return {
      level: levelData.level,
      xp: levelData.xp,
      totalXp: levelData.totalXp,
      xpNeeded: getXpForLevel(levelData.level + 1),
      leveledUp: didLevelUp,
    };
  });
}, {
  service: 'xpSystem',
  operation: 'addXp',
  userMessage: 'Failed to award XP. Please try again.',
});

async function awardRoleReward(guild, member, roleId, level) {
  try {
    const role = guild.roles.cache.get(roleId);

    if (!role) {
      logger.warn(`Role ${roleId} not found for level ${level} reward in guild ${guild.id}`);
      return;
    }

    if (member.roles.cache.has(roleId)) {
      return;
    }

    await member.roles.add(role, `Level ${level} reward`);
    logger.info(`Awarded role ${role.name} to ${member.user.tag} for reaching level ${level}`);
  } catch (error) {
    logger.error(`Failed to award role reward to ${member.user.id}:`, error);
  }
}

function isDedicatedLevelChannel(ch) {
  if (!ch || !ch.isTextBased?.() || ch.isThread?.()) return false;
  const norm = String(ch.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return norm === 'level' || norm === 'levels' || norm === 'levelup' || norm === 'levelups' || norm === 'rank';
}

async function resolveLevelChannel(client, guild, config) {
  const locks = await getGuildChannelLocks(client, guild.id).catch(() => null);
  if (locks?.levelChannelId) {
    const locked = guild.channels.cache.get(locks.levelChannelId)
      || await guild.channels.fetch(locks.levelChannelId).catch(() => null);
    if (locked?.isTextBased?.() && !locked.isThread?.()) return locked;
  }

  let byName = guild.channels.cache.find(isDedicatedLevelChannel);
  if (!byName) {
    await guild.channels.fetch().catch(() => null);
    byName = guild.channels.cache.find(isDedicatedLevelChannel);
  }
  if (byName) return byName;

  // Allow explicitly configured leveling channel only if it is actually a level/rank channel (never general/systemChannel)
  if (config?.levelUpChannel) {
    const configured = guild.channels.cache.get(config.levelUpChannel)
      || await guild.channels.fetch(config.levelUpChannel).catch(() => null);
    if (isDedicatedLevelChannel(configured)) {
      return configured;
    }
  }

  // Strictly forbidden to post level-ups in general chat or systemChannel; stay silent if #🔥・level is absent
  return null;
}

async function sendLevelUpAnnouncement(client, guild, member, levelData, oldLevel, config, tierSync = null) {
  try {
    const levelUpChannel = await resolveLevelChannel(client, guild, config);

    if (!levelUpChannel || !levelUpChannel.isTextBased()) {
      return;
    }

    const me = guild.members.me;
    const permissions = me ? levelUpChannel.permissionsFor(me) : null;
    if (!permissions || !permissions.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
      logger.warn(`Missing permissions to send levelup message in ${levelUpChannel.id}`);
      return;
    }

    const messageText = `<@${member.id}> reached **Level ${levelData.level}**`;
    const canAttach = permissions.has(PermissionFlagsBits.AttachFiles);
    const canEmbed = permissions.has(PermissionFlagsBits.EmbedLinks);
    const tierLine = tierSync?.unlockedRoleId
      ? (tierSync.newlyAwarded
          ? `\n🎉 **Tier Role Unlocked:** <@&${tierSync.unlockedRoleId}>`
          : `\n🏅 **Current Tier:** <@&${tierSync.unlockedRoleId}>`)
      : '';

    if (canAttach && canEmbed) {
      const [{ getGuildEntitlement }, { getGuildConfig }] = await Promise.all([
        import('../premiumService.js'),
        import('../config/guildConfig.js'),
      ]);
      const [entitlement, guildCfg] = await Promise.all([
        getGuildEntitlement(client, guild.id).catch(() => null),
        getGuildConfig(client, guild.id).catch(() => ({})),
      ]);
      const mergedCustomArt = entitlement?.isPro
        ? { ...(guildCfg?.premiumCards || {}), ...(entitlement.customCards || {}) }
        : null;
      const cardBuffer = await renderLevelUpCard({
        username: member.user.username,
        oldLevel,
        newLevel: levelData.level,
        avatarUrl: member.user.displayAvatarURL({ extension: 'png', size: 256 }),
        tierName: tierSync?.tier?.name || null,
        customArt: mergedCustomArt,
      });

      if (cardBuffer) {
        const attachment = new AttachmentBuilder(cardBuffer, { name: 'banner.png' });
        const levelEmbed = new EmbedBuilder()
          .setColor(0x38BDF8)
          .setTitle('🔥 Level Up')
          .setDescription([
            `<@${member.id}> leveled up from **${oldLevel}** to **${levelData.level}**.${tierLine}`,
            '───────────────',
            `Total XP: **${Number(levelData.totalXp || 0).toLocaleString()}**`,
          ].join('\n'))
          .setImage('attachment://banner.png')
          .setTimestamp();

        await levelUpChannel.send({
          content: `<@${member.id}>`,
          embeds: [levelEmbed],
          files: [attachment],
        }).catch((error) => {
          logger.error(`Failed to send level up card in channel ${levelUpChannel.id}:`, error);
        });
        return;
      }
    }

    if (canEmbed) {
      const fallbackEmbed = new EmbedBuilder()
        .setColor(0x38BDF8)
        .setTitle('🔥 Level Up')
        .setDescription(`<@${member.id}> leveled up from **${oldLevel}** to **${levelData.level}**.${tierLine}`)
        .setTimestamp();
      await levelUpChannel.send({
        content: `<@${member.id}>`,
        embeds: [fallbackEmbed],
      }).catch((error) => {
        logger.error(`Failed to send level up embed in channel ${levelUpChannel.id}:`, error);
      });
      return;
    }

    await levelUpChannel.send({ content: messageText }).catch(error => {
      logger.error(`Failed to send level up message in channel ${levelUpChannel.id}:`, error);
    });
  } catch (error) {
    logger.error('Error sending level up announcement:', error);
  }
}
