import { Events, PermissionFlagsBits } from 'discord.js';
import { logEvent, EVENT_TYPES } from '../services/loggingService.js';
import { getGuildConfig } from '../services/config/guildConfig.js';
import { getGuildChannelLocks } from '../services/channelLockService.js';
import { createGameEmbed } from '../commands/Fun/modules/gameUtils.js';
import { logger } from '../utils/logger.js';

function normalizeName(value = '') {
  return String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
}

async function handleBoostCelebration(oldMember, newMember) {
  const hadBoost = Boolean(oldMember?.premiumSinceTimestamp || oldMember?.premiumSince);
  const nowBoosting = Boolean(newMember?.premiumSinceTimestamp || newMember?.premiumSince);

  if (!nowBoosting || hadBoost) {
    return;
  }

  // Guard against partial cache misses firing for old boosts
  if (oldMember?.partial && newMember.premiumSinceTimestamp) {
    const ageMs = Date.now() - newMember.premiumSinceTimestamp;
    if (ageMs > 2 * 60 * 1000) {
      return;
    }
  }

  const guild = newMember.guild;
  const client = newMember.client;
  const locks = await getGuildChannelLocks(client, guild.id).catch(() => null);

  let boostsChannel = locks?.boostsChannelId
    ? guild.channels.cache.get(locks.boostsChannelId) || await guild.channels.fetch(locks.boostsChannelId).catch(() => null)
    : null;

  if (!boostsChannel) {
    boostsChannel = guild.channels.cache.find(
      (ch) => ch.isTextBased() && !ch.isThread() && normalizeName(ch.name) === 'boosts'
    ) || null;
  }

  if (!boostsChannel || !boostsChannel.isTextBased()) {
    return;
  }

  const me = guild.members.me;
  const perms = me ? boostsChannel.permissionsFor(me) : null;
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
    return;
  }

  const guildConfig = await getGuildConfig(client, guild.id).catch(() => null);
  const template = guildConfig?.templates?.boostMessage
    || '🚀 <@{userId}> just boosted **{server}**! Thank you for supporting the server!';

  const content = template
    .replace(/\{userId\}/gi, newMember.id)
    .replace(/\{user\}/gi, `<@${newMember.id}>`)
    .replace(/\{mention\}/gi, `<@${newMember.id}>`)
    .replace(/\{username\}/gi, newMember.user.username)
    .replace(/\{server\}/gi, guild.name)
    .replace(/\{boostCount\}/gi, String(guild.premiumSubscriptionCount || 0));

  if (perms.has(PermissionFlagsBits.EmbedLinks)) {
    const embed = createGameEmbed({
      title: '🚀 Server Boost!',
      description: content,
      color: 0xFF2E93,
      footer: `Total Server Boosts: ${guild.premiumSubscriptionCount || 0}`,
    });
    await boostsChannel.send({ content, embeds: [embed] }).catch(() => null);
  } else {
    await boostsChannel.send({ content }).catch(() => null);
  }
}

export default {
  name: Events.GuildMemberUpdate,
  once: false,

  async execute(oldMember, newMember) {
    try {
      if (!newMember.guild) return;

      await handleBoostCelebration(oldMember, newMember).catch((err) => {
        logger.warn('Failed to process server boost message:', err?.message);
      });

      if (!oldMember.partial && oldMember.nickname !== newMember.nickname) {
        await logEvent({
          client: newMember.client,
          guildId: newMember.guild.id,
          eventType: EVENT_TYPES.MEMBER_NAME_CHANGE,
          data: {
            title: 'Nickname changed',
            lines: [
              `**User:** ${newMember.user.toString()} (${newMember.user.tag})`,
              `**ID:** \`${newMember.user.id}\``,
              `**Before:** ${oldMember.nickname || '*(no nickname)*'}`,
              `**After:** ${newMember.nickname || '*(no nickname)*'}`,
            ],
            thumbnail: newMember.user.displayAvatarURL({ dynamic: true }),
            userId: newMember.user.id,
          }
        });
      }
    } catch (error) {
      logger.error('Error in guildMemberUpdate event:', error);
    }
  }
};