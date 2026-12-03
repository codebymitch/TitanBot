// voiceMilestoneService.js
//
// Rewards members with tiered roles based on the total time they spend in voice
// channels. Time is accumulated per member (guild-scoped). Whenever a member
// crosses a milestone threshold the matching role is granted and every other
// milestone role is removed, so a member always holds at most one voice tier.

import { logger } from '../utils/logger.js';
import { AttachmentBuilder, EmbedBuilder } from 'discord.js';
import {
  renderVoiceMilestoneCard,
  renderVoiceMilestoneFallbackCard,
} from './voiceMilestoneCard.js';
import { renderVoiceLeaderboardCard } from './voiceLeaderboardCard.js';
import {
  getVoiceMilestoneConfigKey,
  getVoiceMilestoneUserKey,
  getVoiceMilestoneUsersPrefix,
} from '../utils/database/keys.js';

const HOUR_MS = 60 * 60 * 1000;
const MAX_MILESTONES = 25;
const MAX_LABEL_LENGTH = 100;
const MAX_LEADERBOARD_ENTRIES = 10;

/**
 * Ready-made milestone ladder. Role IDs start empty and are assigned through
 * `/voicemilestone setrole` or `/voicemilestone createroles`.
 */
export const VOICE_MILESTONE_PRESET = Object.freeze([
  { hours: 5, label: 'New Face' },
  { hours: 10, label: 'Familiar Face' },
  { hours: 25, label: 'Lounge Regular' },
  { hours: 50, label: 'Society Socialite' },
  { hours: 100, label: 'Manay Insider' },
  { hours: 200, label: 'Inner Circle' },
  { hours: 350, label: 'Society Pillar' },
  { hours: 500, label: 'Manay Icon' },
  { hours: 750, label: 'Society Legend' },
  { hours: 1000, label: 'Hall of Fame' },
]);

// In-memory join timestamps, keyed `${guildId}:${userId}`.
const activeSessions = new Map();

function sessionKey(guildId, userId) {
  return `${guildId}:${userId}`;
}

function isVoiceTrackingEnabled(config) {
  return config.enabled || Boolean(config.leaderboard?.channelId);
}

function trackConnectedVoiceMembers(guild) {
  for (const voiceState of guild.voiceStates.cache.values()) {
    if (voiceState.member?.user?.bot || !voiceState.channelId) continue;
    const key = sessionKey(guild.id, voiceState.id);
    if (!activeSessions.has(key)) activeSessions.set(key, Date.now());
  }
}

function hoursToMs(hours) {
  return Math.max(0, Number(hours) || 0) * HOUR_MS;
}

export function hoursToMilliseconds(hours) {
  return hoursToMs(hours);
}

/** Compact "3h 12m" duration for a millisecond value. */
export function formatVoiceDuration(ms) {
  const totalMinutes = Math.floor(Math.max(0, Number(ms) || 0) / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

/** Validated, de-duplicated, ascending milestone list. */
export function normalizeMilestones(list) {
  if (!Array.isArray(list)) return [];

  const byHours = new Map();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;

    const hours = Math.floor(Number(entry.hours));
    if (!Number.isFinite(hours) || hours <= 0) continue;

    const label = typeof entry.label === 'string' && entry.label.trim()
      ? entry.label.trim().slice(0, MAX_LABEL_LENGTH)
      : `${hours}h`;

    byHours.set(hours, {
      hours,
      label,
      roleId: entry.roleId ? String(entry.roleId) : null,
    });
  }

  return [...byHours.values()]
    .sort((a, b) => a.hours - b.hours)
    .slice(0, MAX_MILESTONES);
}

export async function getVoiceMilestoneConfig(client, guildId) {
  if (!client?.db) {
    return {
      enabled: false,
      announcementChannelId: null,
      milestones: [],
      leaderboard: { channelId: null, messageId: null, listMessageId: null },
    };
  }

  try {
    const raw = await client.db.get(getVoiceMilestoneConfigKey(guildId), {});
    const base = raw && typeof raw === 'object' ? raw : {};
    return {
      enabled: base.enabled === true,
      announcementChannelId: base.announcementChannelId ? String(base.announcementChannelId) : null,
      milestones: normalizeMilestones(base.milestones),
      leaderboard: {
        channelId: base.leaderboard?.channelId ? String(base.leaderboard.channelId) : null,
        messageId: base.leaderboard?.messageId ? String(base.leaderboard.messageId) : null,
        listMessageId: base.leaderboard?.listMessageId ? String(base.leaderboard.listMessageId) : null,
      },
    };
  } catch (error) {
    logger.error(`Error reading voice milestone config for guild ${guildId}:`, error);
    return {
      enabled: false,
      announcementChannelId: null,
      milestones: [],
      leaderboard: { channelId: null, messageId: null, listMessageId: null },
    };
  }
}

export async function saveVoiceMilestoneConfig(client, guildId, config) {
  const normalized = {
    enabled: config?.enabled === true,
    announcementChannelId: config?.announcementChannelId ? String(config.announcementChannelId) : null,
    milestones: normalizeMilestones(config?.milestones),
    leaderboard: {
      channelId: config?.leaderboard?.channelId ? String(config.leaderboard.channelId) : null,
      messageId: config?.leaderboard?.messageId ? String(config.leaderboard.messageId) : null,
      listMessageId: config?.leaderboard?.listMessageId ? String(config.leaderboard.listMessageId) : null,
    },
  };

  await client.db.set(getVoiceMilestoneConfigKey(guildId), normalized);
  return normalized;
}

export async function getVoiceMilestoneData(client, guildId, userId) {
  const empty = { userId: String(userId), totalMs: 0, updatedAt: null };
  if (!client?.db) return empty;

  try {
    const raw = await client.db.get(getVoiceMilestoneUserKey(guildId, userId), null);
    const data = raw && typeof raw === 'object' ? raw : {};
    return {
      userId: String(userId),
      totalMs: Math.max(0, Math.floor(Number(data.totalMs) || 0)),
      updatedAt: Number(data.updatedAt) || null,
    };
  } catch (error) {
    logger.error(`Error reading voice milestone data for ${guildId}:${userId}:`, error);
    return empty;
  }
}

async function addVoiceTime(client, guildId, userId, deltaMs) {
  const current = await getVoiceMilestoneData(client, guildId, userId);
  const totalMs = current.totalMs + Math.max(0, Math.floor(deltaMs));

  const data = { userId: String(userId), totalMs, updatedAt: Date.now() };
  await client.db.set(getVoiceMilestoneUserKey(guildId, userId), data);
  return data;
}

export async function resetVoiceMilestoneData(client, guildId, userId) {
  activeSessions.delete(sessionKey(guildId, userId));
  await client.db.delete(getVoiceMilestoneUserKey(guildId, userId));
}

/** Resolve which milestone is currently held and which one comes next. */
export function getMilestoneProgress(totalMs, milestones) {
  const sorted = normalizeMilestones(milestones);

  let current = null;
  let next = null;

  for (const milestone of sorted) {
    if (totalMs >= hoursToMs(milestone.hours)) {
      current = milestone;
    } else {
      next = milestone;
      break;
    }
  }

  return { current, next, sorted };
}

/** Compute this member's global rank (1 = highest total voice) within the guild. */
export async function getVoiceMilestoneRank(client, guildId, userId, totalMs) {
  if (!client?.db) return null;

  try {
    const prefix = getVoiceMilestoneUsersPrefix(guildId);
    const keys = await client.db.list(prefix);
    let rank = 1;

    for (const key of keys) {
      const entryUserId = key.slice(prefix.length);
      if (!entryUserId || entryUserId === userId) continue;

      const raw = await client.db.get(key, null);
      const ms = Math.max(0, Math.floor(Number(raw?.totalMs) || 0));
      if (ms > totalMs) rank += 1;
    }

    return rank;
  } catch (error) {
    logger.debug(`Failed to compute voice milestone rank for ${guildId}:${userId}:`, error);
    return null;
  }
}

async function syncMemberMilestones(client, guild, userId, totalMs, config) {
  const configured = config.milestones.filter((m) => m.roleId);
  if (configured.length === 0) {
    return { granted: null, removed: [] };
  }

  const me = guild.members.me;
  if (!me) {
    return { granted: null, removed: [] };
  }

  let member = null;
  try {
    member = await guild.members.fetch(userId);
  } catch {
    member = null;
  }
  if (!member) {
    return { granted: null, removed: [] };
  }

  const reached = configured.filter((m) => totalMs >= hoursToMs(m.hours));
  const target = reached.length > 0 ? reached[reached.length - 1] : null;

  let granted = null;
  const removed = [];

  for (const milestone of configured) {
    const role = guild.roles.cache.get(milestone.roleId)
      || await guild.roles.fetch(milestone.roleId).catch(() => null);

    // Skip roles that no longer exist or sit above the bot's highest role.
    if (!role || role.position >= me.roles.highest.position) continue;

    const isTarget = Boolean(target && target.hours === milestone.hours);

    if (isTarget) {
      if (!member.roles.cache.has(role.id)) {
        try {
          await member.roles.add(role, 'Voice milestone reached');
          granted = role.id;
        } catch (error) {
          logger.debug(`Failed to grant voice milestone role ${role.id} to ${userId}:`, error);
        }
      }
    } else if (member.roles.cache.has(role.id)) {
      try {
        await member.roles.remove(role, 'Voice milestone tier change');
        removed.push(role.id);
      } catch (error) {
        logger.debug(`Failed to remove voice milestone role ${role.id} from ${userId}:`, error);
      }
    }
  }

  return { granted, removed };
}

function formatAnnouncementDuration(ms) {
  const totalMinutes = Math.floor(Math.max(0, Number(ms) || 0) / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours && minutes) return `${hours} jam ${minutes} menit`;
  if (hours) return `${hours} jam`;
  return `${minutes} menit`;
}

function formatMilestoneName(label, hours, unit) {
  const suffixPattern = new RegExp(
    `(?:\\s*\\(\\s*${hours}\\s*(?:hours?|jam)\\s*\\))+$`,
    'i',
  );
  const cleanLabel = String(label || '').replace(suffixPattern, '').trim();
  return `${cleanLabel || `${hours} jam`} (${hours} ${unit})`;
}

export function formatMilestoneReference(milestone, unit = 'jam', label = milestone?.label) {
  if (!milestone) return null;
  if (milestone.roleId) return `<@&${milestone.roleId}>`;
  return formatMilestoneName(label, milestone.hours, unit);
}

async function postMilestoneAnnouncement(
  client,
  guild,
  userId,
  totalMs,
  milestone,
  config,
  { isTest = false, fallbackMember = null } = {},
) {
  if (!config.announcementChannelId) return { ok: false, reason: 'channel_not_set' };

  try {
    const channel = guild.channels.cache.get(config.announcementChannelId)
      || await guild.channels.fetch(config.announcementChannelId).catch(() => null);
    if (!channel?.isTextBased?.() || typeof channel.send !== 'function') {
      return { ok: false, reason: 'channel_unavailable' };
    }

    const member = fallbackMember
      || guild.members.cache.get(userId)
      || await guild.members.fetch(userId).catch(() => null);
    if (!member) return { ok: false, reason: 'member_unavailable' };
    const role = milestone.roleId ? guild.roles.cache.get(milestone.roleId) : null;
    const next = config.milestones.find((entry) => entry.hours > milestone.hours);
    const rank = await getVoiceMilestoneRank(client, guild.id, userId, totalMs).catch(() => null);
    const milestoneIndex = config.milestones.findIndex((entry) => entry.hours === milestone.hours);
    const displayTierLabel = VOICE_MILESTONE_PRESET[milestoneIndex]?.label
      || `Tier ${milestoneIndex + 1}`;
    const milestoneText = formatMilestoneName(milestone.label, milestone.hours, 'hours');
    const nextMilestoneText = next
      ? formatMilestoneName(next.label, next.hours, 'hours')
      : '🏆 Tier tertinggi tercapai!';
    const embed = new EmbedBuilder()
      .setColor(role?.color || 0xD6B15E)
      .setDescription(
        `## <a:itemcyantada:1573389100730552321> MILESTONE ACHIEVED\n\n` +
        `selamat buat <@${userId}> yang berhasil mencapai **${milestoneText}** di **${guild.name}**\n\n` +
        `Makasih udah sering nemenin dan ngeramein voice channel. terus aktif, makin akrab sama member lain, dan nikmatin keseruannya bareng-bareng!\n\n` +
        `<:stats:1571992208058617867> **VOICE STATISTICS**\n` +
        `<a:clock:1571422433427324938> Total Voice: ${formatAnnouncementDuration(totalMs)}\n` +
        `<:trophy:1571992156976193536> Global Rank: #${rank ?? '-'}\n` +
        `<:dart:1571992186751287549> Next Milestone: ${nextMilestoneText}\n\n` +
        `Perjalanan masih panjang, jangan berhenti sampai di sini. Sampai ketemu di milestone berikutnya`,
      )
      .setFooter({
        text: isTest ? `${guild.name} · Test preview, role dan progres tidak berubah` : guild.name,
      });

    let cardBuffer = null;
    try {
      cardBuffer = await renderVoiceMilestoneCard({
        guildName: guild.name,
        member,
        milestone,
        next,
        totalMs,
        roleColor: role?.color,
        displayTierLabel,
        isTest,
        rank,
      });
      embed.setImage('attachment://voice-milestone.png');
    } catch (error) {
      logger.warn(`Failed to render voice milestone card for ${userId}:`, error);
      try {
        cardBuffer = renderVoiceMilestoneFallbackCard({
          guildName: guild.name,
          member,
          milestone,
          totalMs,
          roleColor: role?.color,
          displayTierLabel,
          rank,
        });
        embed.setImage('attachment://voice-milestone.png');
      } catch (fallbackError) {
        logger.error(`Failed to render fallback voice milestone card for ${userId}:`, fallbackError);
      }
    }

    const payload = {
      content: isTest ? '🧪 Ini preview pengumuman pesan voice milestone' : `<@${userId}>`,
      embeds: [embed],
      allowedMentions: { users: isTest ? [userId] : [userId] },
    };
    if (cardBuffer) {
      payload.files = [new AttachmentBuilder(cardBuffer, { name: 'voice-milestone.png' })];
    }
    await channel.send(payload);
    return { ok: true, channelId: channel.id, imageGenerated: Boolean(cardBuffer) };
  } catch (error) {
    logger.warn(`Failed to announce voice milestone for ${userId} in guild ${guild.id}:`, error);
    return { ok: false, reason: 'send_failed' };
  }
}

export async function sendVoiceMilestoneTestAnnouncement(
  client,
  guild,
  userId,
  hours = null,
  fallbackMember = null,
) {
  const config = await getVoiceMilestoneConfig(client, guild.id);
  const milestone = hours == null
    ? config.milestones[0]
    : config.milestones.find((entry) => entry.hours === hours);

  if (!milestone) return { ok: false, reason: 'milestone_not_found' };

  return postMilestoneAnnouncement(
    client,
    guild,
    userId,
    hoursToMs(milestone.hours),
    milestone,
    config,
    { isTest: true, fallbackMember },
  );
}

async function commitSession(client, guildId, userId, { resume = false } = {}) {
  const key = sessionKey(guildId, userId);
  const startedAt = activeSessions.get(key);
  if (startedAt == null) return null;

  const config = await getVoiceMilestoneConfig(client, guildId);
  if (!isVoiceTrackingEnabled(config)) {
    activeSessions.delete(key);
    return null;
  }

  const now = Date.now();
  const deltaMs = now - startedAt;

  if (resume) {
    activeSessions.set(key, now);
  } else {
    activeSessions.delete(key);
  }

  if (deltaMs <= 0) return null;

  const data = await addVoiceTime(client, guildId, userId, deltaMs);

  const guild = client.guilds?.cache?.get(guildId);
  const roles = guild && config.enabled
    ? await syncMemberMilestones(client, guild, userId, data.totalMs, config)
    : { granted: null, removed: [] };

  if (guild && roles.granted) {
    const milestone = config.milestones.find((entry) => entry.roleId === roles.granted);
    if (milestone) {
      await postMilestoneAnnouncement(client, guild, userId, data.totalMs, milestone, config);
    }
  }

  return { guildId, userId, totalMs: data.totalMs, deltaMs, ...roles };
}

export async function trackVoiceJoin(client, guildId, userId) {
  const config = await getVoiceMilestoneConfig(client, guildId);
  const key = sessionKey(guildId, userId);

  if (!isVoiceTrackingEnabled(config)) {
    activeSessions.delete(key);
    return;
  }

  if (!activeSessions.has(key)) {
    activeSessions.set(key, Date.now());
  }
}

export async function trackVoiceLeave(client, guildId, userId) {
  return commitSession(client, guildId, userId, { resume: false });
}

export async function trackVoiceMove(client, guildId, userId) {
  const config = await getVoiceMilestoneConfig(client, guildId);
  const key = sessionKey(guildId, userId);

  if (!isVoiceTrackingEnabled(config)) {
    activeSessions.delete(key);
    return null;
  }

  const result = await commitSession(client, guildId, userId, { resume: true });

  // Keep counting while the member stays connected in the new channel.
  if (!activeSessions.has(key)) {
    activeSessions.set(key, Date.now());
  }

  return result;
}

/** Periodic commit so long voice sessions still award milestones. */
export async function flushVoiceSessions(client) {
  const results = [];

  for (const key of [...activeSessions.keys()]) {
    const [guildId, userId] = key.split(':');
    if (!guildId || !userId) {
      activeSessions.delete(key);
      continue;
    }

    try {
      const result = await commitSession(client, guildId, userId, { resume: true });
      if (result) results.push(result);
    } catch (error) {
      logger.error(`Failed to flush voice milestone session ${key}:`, error);
    }
  }

  return results;
}

/** Re-apply milestone roles for one member based on their recorded time. */
export async function applyMilestonesForMember(client, guildId, userId) {
  const config = await getVoiceMilestoneConfig(client, guildId);
  const guild = client.guilds?.cache?.get(guildId);
  if (!guild) {
    return { granted: null, removed: [] };
  }

  const data = await getVoiceMilestoneData(client, guildId, userId);
  return syncMemberMilestones(client, guild, userId, data.totalMs, config);
}

/** Re-apply milestone roles for every member tracked in the guild. */
export async function recheckAllMembers(client, guildId) {
  const config = await getVoiceMilestoneConfig(client, guildId);
  const guild = client.guilds?.cache?.get(guildId);
  if (!guild || config.milestones.filter((m) => m.roleId).length === 0) {
    return { checked: 0 };
  }

  const prefix = getVoiceMilestoneUsersPrefix(guildId);
  const keys = await client.db.list(prefix);

  let checked = 0;
  for (const key of keys) {
    const userId = key.slice(prefix.length);
    if (!userId) continue;

    const data = await getVoiceMilestoneData(client, guildId, userId);
    await syncMemberMilestones(client, guild, userId, data.totalMs, config);
    checked += 1;
  }

  return { checked };
}

function formatLeaderboardDuration(ms) {
  const totalMinutes = Math.floor(Math.max(0, Number(ms) || 0) / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours) return `${hours}j ${minutes}m`;
  if (Number(ms) > 0 && minutes === 0) return '<1m';
  return `${minutes}m`;
}

export async function getVoiceLeaderboard(client, guild) {
  const prefix = getVoiceMilestoneUsersPrefix(guild.id);
  const keys = await client.db.list(prefix);
  const totals = new Map();

  for (const key of keys) {
    const userId = key.slice(prefix.length);
    if (!userId) continue;
    const raw = await client.db.get(key, null);
    const totalMs = Math.max(0, Math.floor(Number(raw?.totalMs) || 0));
    totals.set(userId, totalMs);
  }

  const now = Date.now();
  for (const [key, startedAt] of activeSessions) {
    const [guildId, userId] = key.split(':');
    if (guildId !== guild.id || !userId) continue;
    totals.set(userId, (totals.get(userId) || 0) + Math.max(0, now - startedAt));
  }

  const eligibleTotals = [...totals.entries()]
    .filter(([, totalMs]) => totalMs > 0)
    .sort((a, b) => b[1] - a[1]);

  const resolved = await Promise.all(eligibleTotals.map(async ([userId, totalMs]) => {
    const member = guild.members.cache.get(userId)
      || await guild.members.fetch(userId).catch(() => null);
    if (!member || member.user.bot) return null;
    return {
      userId,
      totalMs,
      member,
      displayName: member.displayName || member.user.globalName || member.user.username,
    };
  }));

  const valid = resolved.filter(Boolean);

  const entries = valid
    .slice(0, MAX_LEADERBOARD_ENTRIES)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));

  return {
    entries,
    participantCount: valid.length,
    totalVoiceMs: valid.reduce((sum, entry) => sum + entry.totalMs, 0),
  };
}

async function buildVoiceLeaderboardPayload(client, guild) {
  const { entries, participantCount, totalVoiceMs } = await getVoiceLeaderboard(client, guild);
  const podium = entries.slice(0, 3);
  const image = podium.length
    ? await renderVoiceLeaderboardCard({ guild, entries: podium })
    : null;
  const cardEmbed = new EmbedBuilder()
    .setColor(0xA753D2);
  if (image) {
    cardEmbed.setImage('attachment://voice-leaderboard.png');
  } else {
    cardEmbed.setDescription('Belum ada waktu voice yang tercatat.');
  }

  const rankingLines = entries.flatMap((entry) => {
    const rankIcon = {
      1: '<a:m1:1578142829472120872>',
      2: '<a:m2:1578142823176208384>',
      3: '<a:m3:1578142816398352567>',
      4: '<:m4:1578142809305649406>',
      5: '<:m5:1578142803630882856>',
      6: '<:m6:1578142797628710942>',
      7: '<:m7:1578142791421403278>',
      8: '<:m8:1578142785566023831>',
      9: '<:m9:1578142779245338664>',
      10: '<:m10:1578143167851667577>',
    }[entry.rank];
    const arrowIcon = entry.rank <= 3
      ? '<a:arrowgold:1578143339520467007>'
      : '<a:arrowsilver:1578143162356994151>';
    return [
      `${rankIcon} <@${entry.userId}>`,
      `${arrowIcon} **total voice** **${formatLeaderboardDuration(entry.totalMs)}**`,
    ];
  });
  const listEmbed = new EmbedBuilder()
    .setColor(0xA753D2)
    .setTitle('**TOP ALL TIME VOICE**')
    .setDescription([
      '',
      rankingLines.length ? rankingLines.join('\n') : 'Belum ada waktu voice yang tercatat.',
      '═════════════════════',
      `<:users:1571422486841528463> **${participantCount} peserta** · <a:clock:1571422433427324938> **${formatLeaderboardDuration(totalVoiceMs)} total voice**`,
      '<a:Repeat1:1577623334470946876> **Refresh tiap 5 menit**',
    ].join('\n'))
    .setTimestamp();

  return {
    card: {
      content: '',
      embeds: [cardEmbed],
      files: image ? [new AttachmentBuilder(image, { name: 'voice-leaderboard.png' })] : [],
      attachments: [],
    },
    list: {
      content: '',
      embeds: [listEmbed],
      allowedMentions: { parse: [] },
    },
  };
}

export async function configureVoiceLeaderboard(client, guild, channel = null) {
  const config = await getVoiceMilestoneConfig(client, guild.id);
  const previous = config.leaderboard;
  let oldMessage = null;
  let oldListMessage = null;
  let oldChannel = null;

  if (previous.channelId) {
    oldChannel = guild.channels.cache.get(previous.channelId)
      || await guild.channels.fetch(previous.channelId).catch(() => null);
    oldMessage = previous.messageId && oldChannel?.messages
      ? await oldChannel.messages.fetch(previous.messageId).catch(() => null)
      : null;
    oldListMessage = previous.listMessageId && oldChannel?.messages
      ? await oldChannel.messages.fetch(previous.listMessageId).catch(() => null)
      : null;
  }

  if (!channel) {
    if (oldMessage) await oldMessage.delete().catch(() => {});
    if (oldListMessage) await oldListMessage.delete().catch(() => {});
    await saveVoiceMilestoneConfig(client, guild.id, {
      ...config,
      leaderboard: { channelId: null, messageId: null, listMessageId: null },
    });
    return { enabled: false };
  }

  if (!channel.isTextBased?.() || typeof channel.send !== 'function') {
    throw new Error('Leaderboard channel must be a text channel.');
  }

  const payload = await buildVoiceLeaderboardPayload(client, guild);
  const reuseOldMessages = oldChannel?.id === channel.id;
  const message = reuseOldMessages && oldMessage
    ? await oldMessage.edit(payload.card)
    : await channel.send(payload.card);
  const listMessage = reuseOldMessages && oldListMessage
    ? await oldListMessage.edit(payload.list)
    : await channel.send(payload.list);

  if (!reuseOldMessages) {
    if (oldMessage) await oldMessage.delete().catch(() => {});
    if (oldListMessage) await oldListMessage.delete().catch(() => {});
  }

  await saveVoiceMilestoneConfig(client, guild.id, {
    ...config,
    leaderboard: { channelId: channel.id, messageId: message.id, listMessageId: listMessage.id },
  });
  trackConnectedVoiceMembers(guild);
  return { enabled: true, channelId: channel.id, messageId: message.id, listMessageId: listMessage.id };
}

export async function updateVoiceMilestoneLeaderboards(client) {
  for (const guild of client.guilds.cache.values()) {
    try {
      const config = await getVoiceMilestoneConfig(client, guild.id);
      const { channelId, messageId, listMessageId } = config.leaderboard;
      if (!channelId || !messageId) continue;

      const channel = guild.channels.cache.get(channelId)
        || await guild.channels.fetch(channelId).catch(() => null);
      if (!channel?.messages) continue;
      const message = channel.messages
        ? await channel.messages.fetch(messageId).catch(() => null)
        : null;
      const listMessage = listMessageId
        ? await channel.messages.fetch(listMessageId).catch(() => null)
        : null;
      const payload = await buildVoiceLeaderboardPayload(client, guild);

      const updatedCard = message
        ? await message.edit(payload.card)
        : await channel.send(payload.card);
      const updatedList = listMessage
        ? await listMessage.edit(payload.list)
        : await channel.send(payload.list);

      if (!message || !listMessageId || updatedCard.id !== message.id || updatedList.id !== listMessage?.id) {
        await saveVoiceMilestoneConfig(client, guild.id, {
          ...config,
          leaderboard: {
            channelId,
            messageId: updatedCard.id,
            listMessageId: updatedList.id,
          },
        });
      }
    } catch (error) {
      logger.warn(`Voice leaderboard update failed for guild ${guild.id}:`, error);
    }
  }
}

export async function initializeVoiceMilestoneSessions(client) {
  for (const guild of client.guilds.cache.values()) {
    const config = await getVoiceMilestoneConfig(client, guild.id);
    if (isVoiceTrackingEnabled(config)) trackConnectedVoiceMembers(guild);
  }
}

export function startVoiceMilestoneLeaderboardUpdater(client) {
  if (client.voiceMilestoneLeaderboardTimer) return;

  client.voiceMilestoneLeaderboardTimer = setInterval(() => {
    updateVoiceMilestoneLeaderboards(client).catch((error) => {
      logger.error('Voice leaderboard update task failed:', error);
    });
  }, 5 * 60 * 1000);
}

export default {
  VOICE_MILESTONE_PRESET,
  normalizeMilestones,
  formatVoiceDuration,
  getVoiceMilestoneConfig,
  saveVoiceMilestoneConfig,
  getVoiceMilestoneData,
  getMilestoneProgress,
  getVoiceMilestoneRank,
  sendVoiceMilestoneTestAnnouncement,
  resetVoiceMilestoneData,
  trackVoiceJoin,
  trackVoiceLeave,
  trackVoiceMove,
  flushVoiceSessions,
  applyMilestonesForMember,
  recheckAllMembers,
};
