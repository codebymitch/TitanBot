import { Events, EmbedBuilder, PermissionFlagsBits, AttachmentBuilder } from 'discord.js';
import { getColor, botConfig } from '../config/bot.js';
import { getGuildConfig } from '../services/config/guildConfig.js';
import { getWelcomeConfig } from '../utils/database.js';
import { formatWelcomeMessage } from '../utils/welcome.js';
import { logEvent, EVENT_TYPES } from '../services/loggingService.js';
import { getServerCounters, updateCounter } from '../services/serverstatsService.js';
import { setBirthday as dbSetBirthday } from '../utils/database.js';
import { evaluateMemberJoinAutoMod } from '../services/moderation/autoModService.js';
import { scheduleSetupMemberCountUpdate } from '../services/channelSetupService.js';
import { getGuildChannelLocks } from '../services/channelLockService.js';
import { renderWelcomeCard } from '../utils/canvasCards.js';
import { createGameEmbed } from '../commands/Fun/modules/gameUtils.js';
import { logger } from '../utils/logger.js';

export async function sendWelcomeMessageForMember(member, welcomeConfig, { isTest = false, guildConfig = null } = {}) {
  const { guild, user } = member;
  const welcomeChannelId = welcomeConfig?.channelId;
  if (!welcomeChannelId) return { sent: false, reason: 'no_channel' };

  const channel = guild.channels.cache.get(welcomeChannelId) || await guild.channels.fetch(welcomeChannelId).catch(() => null);
  const me = guild.members.me;
  const permissions = channel?.isTextBased?.() && me ? channel.permissionsFor(me) : null;
  if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
    return { sent: false, reason: 'missing_permissions' };
  }

  const formatData = { user, guild, member };
  const templateMessage = guildConfig?.templates?.welcomeMessage
    || welcomeConfig?.welcomeMessage
    || `Welcome to **${guild.name}**, <@${member.id}>.`;

  const formattedHeader = formatWelcomeMessage(templateMessage, formatData)
    .replace(/\{mention\}/gi, `<@${member.id}>`);
  const prefixTag = isTest ? '[Test] ' : '';
  const pingContent = `${prefixTag}<@${member.id}>`;

  const canAttach = permissions.has(PermissionFlagsBits.AttachFiles);
  const canEmbed = permissions.has(PermissionFlagsBits.EmbedLinks);

  if (canAttach && canEmbed) {
    const { getGuildEntitlement } = await import('../services/premiumService.js');
    const entitlement = await getGuildEntitlement(member.client, guild.id).catch(() => null);
    const mergedCustomArt = entitlement?.isPro
      ? { ...(guildConfig?.premiumCards || {}), ...(entitlement.customCards || {}) }
      : null;
    const cardBuffer = await renderWelcomeCard({
      username: user.username,
      guildName: guild.name,
      memberCount: guild.memberCount,
      avatarUrl: user.displayAvatarURL({ extension: 'png', size: 256 }),
      customArt: mergedCustomArt,
    });

    if (cardBuffer) {
      const attachment = new AttachmentBuilder(cardBuffer, { name: 'banner.png' });
      const welcomeEmbed = createGameEmbed({
        title: `${prefixTag}Welcome, ${user.username}`,
        description: `${formattedHeader}\n───────────────\nMember **#${guild.memberCount}**`,
        color: 0xFF2E93,
        image: 'attachment://banner.png',
      });
      const sentMsg = await channel.send({
        content: pingContent,
        embeds: [welcomeEmbed],
        files: [attachment],
      });
      return { sent: true, messageId: sentMsg.id, channelId: channel.id };
    }
  }

  if (!canEmbed) {
    const sentMsg = await channel.send({ content: `${prefixTag}${formattedHeader}` });
    return { sent: true, messageId: sentMsg.id, channelId: channel.id };
  }

  const fallbackEmbed = createGameEmbed({
    title: `${prefixTag}Welcome, ${user.username}`,
    description: `${formattedHeader}\n───────────────\nMember **#${guild.memberCount}**`,
    color: 0xFF2E93,
    thumbnail: user.displayAvatarURL({ extension: 'png', size: 256 }),
  });

  const sentMsg = await channel.send({
    content: pingContent,
    embeds: [fallbackEmbed],
  });
  return { sent: true, messageId: sentMsg.id, channelId: channel.id };
}

export default {
  name: Events.GuildMemberAdd,
  once: false,
  
  async execute(member) {
    try {
        const { guild, user } = member;

        import('../services/premiumService.js')
          .then((m) => {
            m.checkAndHandleMemberScale(member.client, guild);
            m.checkAndNotifyMilestone50(member.client, guild);
          })
          .catch(() => {});

        const config = await getGuildConfig(member.client, guild.id);
        await evaluateMemberJoinAutoMod(member, member.client, config);
        
        const welcomeConfig = await getWelcomeConfig(member.client, guild.id);
        const channelLocks = await getGuildChannelLocks(member.client, guild.id).catch(() => null);
        const resolvedWelcomeChannelId = welcomeConfig?.channelId || channelLocks?.welcomeChannelId || null;
        const shouldSendWelcome = Boolean(
          resolvedWelcomeChannelId && (welcomeConfig?.enabled === true || (welcomeConfig?.enabled !== false && channelLocks?.welcomeChannelId))
        );
        
        if (shouldSendWelcome) {
            await sendWelcomeMessageForMember(
              member,
              { ...(welcomeConfig || {}), channelId: resolvedWelcomeChannelId },
              { guildConfig: config }
            ).catch((err) => {
                logger.warn('Failed to send welcome message:', err?.message);
            });
        }
        
        const targetRoleIds = user.bot
            ? (Array.isArray(welcomeConfig?.botRoleIds) ? welcomeConfig.botRoleIds : [])
            : (Array.isArray(welcomeConfig?.roleIds) ? welcomeConfig.roleIds : []);

        if (targetRoleIds.length > 0) {
            const delay = Math.max(0, Number(welcomeConfig.autoRoleDelay) || 0);
            const assignAllRoles = async () => {
                const botHighest = guild.members.me?.roles?.highest;
                for (const roleId of targetRoleIds) {
                    const role = guild.roles.cache.get(roleId);
                    if (!role || role.managed || (botHighest && role.position >= botHighest.position)) continue;
                    await assignRoleSafely(member, role);
                }
            };

            if (delay > 0) {
                const timeout = setTimeout(assignAllRoles, delay * 1000);
                if (typeof timeout.unref === 'function') {
                    timeout.unref();
                }
            } else {
                await assignAllRoles();
            }
        }
        
        if (config?.verification?.enabled || config?.verification?.autoVerify?.enabled) {
            await handleVerification(member, guild, config.verification, member.client);
        }

        try {
            await logEvent({
                client: member.client,
                guildId: guild.id,
                eventType: EVENT_TYPES.MEMBER_JOIN,
                data: {
                    title: 'User joined',
                    lines: [
                        `**User:** ${user.toString()} (${user.displayName !== user.username ? `@${user.displayName}` : user.tag})`,
                        `**ID:** \`${user.id}\``,
                        `**Created:** <t:${Math.floor(user.createdTimestamp / 1000)}:R>`,
                        `**Members:** ${guild.memberCount}`,
                    ],
                    quoted: false,
                    thumbnail: user.displayAvatarURL({ dynamic: true }),
                    userId: user.id,
                }
            });
        } catch (error) {
            logger.debug('Error logging member join:', error);
        }

        try {
            const counters = await getServerCounters(member.client, guild.id);
            for (const counter of counters) {
                if (counter && counter.type && counter.channelId && counter.enabled !== false) {
                    await updateCounter(member.client, guild, counter);
                }
            }
            await scheduleSetupMemberCountUpdate(member.client, guild);
        } catch (error) {
            logger.debug('Error updating counters on member join:', error);
        }

        try {
            const backupKey = `guild:${guild.id}:birthdays:left`;
            const backup = (await member.client.db.get(backupKey)) || {};
            if (backup[user.id]) {
                const { month, day } = backup[user.id];
                await dbSetBirthday(member.client, guild.id, user.id, month, day);
                delete backup[user.id];
                await member.client.db.set(backupKey, backup);
                logger.debug(`Birthday restored for user ${user.id} in guild ${guild.id}`);
            }
        } catch (error) {
            logger.debug('Error restoring birthday on member join:', error);
        }
        
    } catch (error) {
        logger.error('Error in guildMemberAdd event:', error);
    }
  }
};

async function handleVerification(member, guild, verificationConfig, client) {
    const { autoVerifyOnJoin } = await import('../services/verificationService.js');
    
    try {
        const result = await autoVerifyOnJoin(client, guild, member, verificationConfig);
        
        if (result.autoVerified) {
            logger.info('User auto-verified on join', {
                guildId: guild.id,
                userId: member.id,
                userTag: member.user.tag,
                roleName: result.roleName,
                criteria: result.criteria
            });
        } else {
            logger.debug('User not auto-verified on join', {
                guildId: guild.id,
                userId: member.id,
                reason: result.reason
            });
        }

    } catch (error) {
        logger.error('Error in auto-verification for member', {
            guildId: guild.id,
            userId: member.id,
            userTag: member.user.tag,
            error: error.message
        });
    }
}

async function assignRoleSafely(member, role) {
    try {
        await member.roles.add(role);
    } catch (error) {
        if (error?.code === 10011) {
            logger.debug(`Skipped deleted auto-role ${role.id} for member ${member.id}`);
            return;
        }
        logger.warn(`Failed to assign role ${role.id} to member ${member.id}:`, error);
    }
}