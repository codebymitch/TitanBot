import { ChannelType, PermissionFlagsBits, EmbedBuilder } from 'discord.js';
import { logger } from '../../utils/logger.js';

const CONFIG_KEY = (guildId) => `guild:${guildId}:gleemart:staffLeaderboard:config`;
const WEEK_KEY = (guildId, weekStart) => `guild:${guildId}:gleemart:staffLeaderboard:week:${weekStart}`;
const COMPLETION_KEY = (guildId, ticketId) => `guild:${guildId}:gleemart:staffLeaderboard:completion:${ticketId}`;

function unwrap(value) {
  if (value && typeof value === 'object' && value.ok !== undefined && value.value !== undefined) {
    return unwrap(value.value);
  }
  return value;
}

const LEADERBOARD_TIMEZONE = 'America/New_York';

function getWeekStart(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: LEADERBOARD_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  const localDate = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)));
  localDate.setUTCDate(localDate.getUTCDate() - localDate.getUTCDay());
  return localDate.toISOString().slice(0, 10);
}

function weekLabel(start) {
  const startDate = new Date(`${start}T00:00:00Z`);
  const endDate = new Date(startDate);
  endDate.setUTCDate(endDate.getUTCDate() + 6);
  return `${startDate.toISOString().slice(0, 10)} – ${endDate.toISOString().slice(0, 10)}`;
}

function emptyWeek(start) {
  return {
    weekStart: start,
    counts: {},
    completions: {},
  };
}

async function getConfig(client, guildId) {
  return unwrap(await client.db.get(CONFIG_KEY(guildId), {
    publicChannelId: null,
    publicMessageId: null,
    trackingChannelId: null,
    trackingMessageId: null,
  })) || {};
}

async function saveConfig(client, guildId, config) {
  await client.db.set(CONFIG_KEY(guildId), config);
}

async function getWeek(client, guildId, start = getWeekStart()) {
  const key = WEEK_KEY(guildId, start);
  const data = unwrap(await client.db.get(key, null));
  return data || emptyWeek(start);
}

async function saveWeek(client, guildId, start, data) {
  await client.db.set(WEEK_KEY(guildId, start), data);
}

export async function recordCompletedOrder(client, { guildId, ticketId, staffId, service }) {
  if (!client?.db || !guildId || !ticketId || !staffId) return { recorded: false, reason: 'missing-data' };
  if (!['ubereats', 'lyft'].includes(service)) return { recorded: false, reason: 'unsupported-service' };

  const completionKey = COMPLETION_KEY(guildId, ticketId);
  const existing = unwrap(await client.db.get(completionKey, null));
  if (existing) return { recorded: false, reason: 'already-recorded' };

  const start = getWeekStart();
  const week = await getWeek(client, guildId, start);
  week.counts = week.counts || {};
  week.completions = week.completions || {};

  if (week.completions[ticketId]) return { recorded: false, reason: 'already-recorded' };

  week.counts[staffId] = Number(week.counts[staffId] || 0) + 1;
  week.completions[ticketId] = {
    staffId,
    service,
    completedAt: new Date().toISOString(),
  };

  await saveWeek(client, guildId, start, week);
  await client.db.set(completionKey, {
    guildId,
    ticketId,
    staffId,
    service,
    weekStart: start,
    recordedAt: new Date().toISOString(),
  });

  await refreshLeaderboard(client, guildId);
  return { recorded: true, staffId, service };
}

export async function setupStaffLeaderboard(client, guild, { staffRoleId = null } = {}) {
  if (!client?.db) throw new Error('Database is unavailable.');

  const existing = await getConfig(client, guild.id);
  let publicChannel = existing.publicChannelId
    ? await guild.channels.fetch(existing.publicChannelId).catch(() => null)
    : null;
  let trackingChannel = existing.trackingChannelId
    ? await guild.channels.fetch(existing.trackingChannelId).catch(() => null)
    : null;

  if (!publicChannel) {
    publicChannel = guild.channels.cache.find(
      (c) => c.type === ChannelType.GuildText && c.name === '🏆・staff-leaderboard'
    ) || await guild.channels.create({
      name: '🏆・staff-leaderboard',
      type: ChannelType.GuildText,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.SendMessages] },
        { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ReadMessageHistory] },
      ],
      reason: 'GleeMart weekly staff leaderboard',
    });
  }

  if (!trackingChannel) {
    const overwrites = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ReadMessageHistory] },
    ];
    if (staffRoleId) {
      overwrites.push({
        id: staffRoleId,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
      });
    } else {
      overwrites.push({
        id: guild.ownerId,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
      });
    }

    trackingChannel = guild.channels.cache.find(
      (c) => c.type === ChannelType.GuildText && c.name === '📊・weekly-orders'
    ) || await guild.channels.create({
      name: '📊・weekly-orders',
      type: ChannelType.GuildText,
      permissionOverwrites: overwrites,
      reason: 'GleeMart weekly staff order tracking',
    });
  }

  const config = {
    publicChannelId: publicChannel.id,
    publicMessageId: existing.publicMessageId || null,
    trackingChannelId: trackingChannel.id,
    trackingMessageId: existing.trackingMessageId || null,
  };
  await saveConfig(client, guild.id, config);
  await refreshLeaderboard(client, guild.id);
  return config;
}

export async function refreshLeaderboard(client, guildId) {
  const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
  if (!guild || !client?.db) return false;

  const config = await getConfig(client, guildId);
  if (!config.publicChannelId && !config.trackingChannelId) return false;

  const start = getWeekStart();
  const week = await getWeek(client, guildId, start);
  const entries = Object.entries(week.counts || {})
    .map(([staffId, count]) => ({ staffId, count: Number(count) }))
    .sort((a, b) => b.count - a.count || a.staffId.localeCompare(b.staffId))
    .slice(0, 3);

  const publicDescription = entries.length
    ? entries.map((e, i) => `**${i + 1}.** <@${e.staffId}> — **${e.count}** completed ${e.count === 1 ? 'order' : 'orders'}`).join('\n')
    : 'No completed Lyft or Uber Eats orders have been recorded yet this week.';

  const publicEmbed = new EmbedBuilder()
    .setTitle('🏆 GleeMart — Top 3 Staff')
    .setDescription([
      `**Weekly Order Leaderboard**`,
      `Week of ${weekLabel(start)}`,
      '',
      publicDescription,
      '',
      '💬 Members can ping the staff listed above when choosing who to contact for an order.',
    ].join('\n'))
    .setTimestamp()
    .setFooter({ text: 'Resets automatically every Sunday.' });

  const trackingLines = Object.entries(week.counts || {})
    .map(([staffId, count]) => ({ staffId, count: Number(count) }))
    .sort((a, b) => b.count - a.count || a.staffId.localeCompare(b.staffId))
    .map((e, i) => `${i + 1}. <@${e.staffId}> — **${e.count}** completed`)
    .join('\n') || 'No completed orders recorded yet.';

  const trackingEmbed = new EmbedBuilder()
    .setTitle('📊 GleeMart — Weekly Order Tracking')
    .setDescription([
      `**Week:** ${weekLabel(start)}`,
      '',
      trackingLines,
      '',
      `**Total completed:** ${Object.values(week.counts || {}).reduce((sum, n) => sum + Number(n || 0), 0)}`,
      '**Services:** Lyft + Uber Eats',
    ].join('\n'))
    .setTimestamp()
    .setFooter({ text: 'Weekly totals reset every Sunday.' });

  const publicChannel = config.publicChannelId
    ? await guild.channels.fetch(config.publicChannelId).catch(() => null)
    : null;
  const trackingChannel = config.trackingChannelId
    ? await guild.channels.fetch(config.trackingChannelId).catch(() => null)
    : null;

  if (publicChannel?.isTextBased()) {
    let message = config.publicMessageId
      ? await publicChannel.messages.fetch(config.publicMessageId).catch(() => null)
      : null;
    if (message) {
      await message.edit({ embeds: [publicEmbed], allowedMentions: { users: entries.map((e) => e.staffId) } });
    } else if (publicChannel.isSendable()) {
      message = await publicChannel.send({ embeds: [publicEmbed], allowedMentions: { users: entries.map((e) => e.staffId) } });
      config.publicMessageId = message.id;
    }
  }

  if (trackingChannel?.isTextBased()) {
    let message = config.trackingMessageId
      ? await trackingChannel.messages.fetch(config.trackingMessageId).catch(() => null)
      : null;
    if (message) {
      await message.edit({ embeds: [trackingEmbed], allowedMentions: { users: entries.map((e) => e.staffId) } });
    } else if (trackingChannel.isSendable()) {
      message = await trackingChannel.send({ embeds: [trackingEmbed], allowedMentions: { users: entries.map((e) => e.staffId) } });
      config.trackingMessageId = message.id;
    }
  }

  await saveConfig(client, guildId, config);
  return true;
}

export async function resetWeeklyLeaderboards(client) {
  for (const guild of client.guilds.cache.values()) {
    try {
      await refreshLeaderboard(client, guild.id);
    } catch (error) {
      logger.error(`Weekly staff leaderboard refresh failed for ${guild.id}: ${error.message}`);
    }
  }
}

