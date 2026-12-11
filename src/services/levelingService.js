// levelingService.js — Leveling & Manay Activity Rank engine.
//
// XP diberikan dari aktivitas mengirim pesan, dengan cooldown, anti-spam, dan
// anti-duplicate. Level diturunkan dari total XP (satu sumber kebenaran = xp),
// sehingga data tetap konsisten walau bot restart. Semua data per-guild dan
// persist lewat DB wrapper (client.db).
//
// Storage:
//   guild:{guildId}:leveling:config      -> konfigurasi leveling server
//   guild:{guildId}:leveling:users:{id}  -> { xp, totalMessages, lastXpAt, lastMessageHash }

import { EmbedBuilder } from 'discord.js';
import { logger } from '../utils/logger.js';
import {
  getLevelingConfigKey,
  getLevelingUserKey,
  getLevelingUsersPrefix,
} from '../utils/database/keys.js';

export const MAX_LEVEL = 500;

export const DEFAULT_LEVELING_CONFIG = {
  enabled: false,
  minXp: 15,
  maxXp: 25,
  cooldownSeconds: 60,
  xpChannels: [],
  ignoredChannels: [],
  notifyEnabled: true,
  notifyChannelId: null,
  levelUpMessage: '{user} naik ke **Level {level}**! 🎉',
  rewards: [],
};

// Cache cooldown supaya pesan yang masih dalam cooldown tidak perlu baca DB.
const cooldownCache = new Map();

// ---------------------------------------------------------------------------
// Level math
// ---------------------------------------------------------------------------

/** XP yang dibutuhkan untuk naik dari `level` ke `level + 1`. */
export function xpToNextLevel(level) {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
  return 5 * safeLevel * safeLevel + 50 * safeLevel + 100;
}

/** Total XP kumulatif untuk mencapai `level`. Level 1 = 0 XP. */
export function totalXpForLevel(level) {
  const target = Math.max(1, Math.floor(Number(level) || 1));
  let total = 0;
  for (let current = 1; current < target; current += 1) {
    total += xpToNextLevel(current);
  }
  return total;
}

/**
 * Terjemahkan total XP menjadi info level.
 * @returns {{ level: number, xpIntoLevel: number, xpToNext: number, progress: number }}
 */
export function computeLevelInfo(totalXp) {
  let remaining = Math.max(0, Math.floor(Number(totalXp) || 0));
  let level = 1;
  let requirement = xpToNextLevel(level);

  while (remaining >= requirement && level < MAX_LEVEL) {
    remaining -= requirement;
    level += 1;
    requirement = xpToNextLevel(level);
  }

  const progress = requirement > 0 ? Math.min(1, Math.max(0, remaining / requirement)) : 1;
  return { level, xpIntoLevel: remaining, xpToNext: requirement, progress };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toIdArray(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((entry) => String(entry)).filter(Boolean))];
}

function normalizeNumber(value, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function normalizeRewards(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const rewards = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const level = normalizeNumber(entry.level, 0, { min: 1, max: MAX_LEVEL });
    const roleId = entry.roleId ? String(entry.roleId) : null;
    if (!level || !roleId) continue;
    const dedupeKey = `${level}:${roleId}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    rewards.push({ level, roleId });
  }
  return rewards.sort((a, b) => a.level - b.level);
}

function randomInt(min, max) {
  const low = Math.min(min, max);
  const high = Math.max(min, max);
  return Math.floor(Math.random() * (high - low + 1)) + low;
}

function hashContent(content) {
  let hash = 0;
  for (let index = 0; index < content.length; index += 1) {
    hash = (hash * 31 + content.charCodeAt(index)) | 0;
  }
  return `${content.length}:${hash}`;
}

function normalizeUserData(raw) {
  const base = raw && typeof raw === 'object' ? raw : {};
  const xp = Math.max(0, Math.floor(Number(base.xp) || 0));
  const info = computeLevelInfo(xp);
  return {
    xp,
    level: info.level,
    totalMessages: Math.max(0, Math.floor(Number(base.totalMessages) || 0)),
    lastXpAt: Math.max(0, Math.floor(Number(base.lastXpAt) || 0)),
    lastMessageHash: base.lastMessageHash ? String(base.lastMessageHash) : null,
    updatedAt: Math.max(0, Math.floor(Number(base.updatedAt) || 0)),
  };
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

export function normalizeLevelingConfig(raw) {
  const base = raw && typeof raw === 'object' ? raw : {};
  const minXp = normalizeNumber(base.minXp, DEFAULT_LEVELING_CONFIG.minXp, { min: 1, max: 1000 });

  return {
    enabled: base.enabled === true,
    minXp,
    maxXp: normalizeNumber(base.maxXp, DEFAULT_LEVELING_CONFIG.maxXp, { min: minXp, max: 1000 }),
    cooldownSeconds: normalizeNumber(base.cooldownSeconds, DEFAULT_LEVELING_CONFIG.cooldownSeconds, {
      min: 0,
      max: 3600,
    }),
    xpChannels: toIdArray(base.xpChannels),
    ignoredChannels: toIdArray(base.ignoredChannels),
    notifyEnabled: base.notifyEnabled !== false,
    notifyChannelId: base.notifyChannelId ? String(base.notifyChannelId) : null,
    levelUpMessage:
      typeof base.levelUpMessage === 'string' && base.levelUpMessage.trim()
        ? base.levelUpMessage
        : DEFAULT_LEVELING_CONFIG.levelUpMessage,
    rewards: normalizeRewards(base.rewards),
  };
}

export async function getLevelingConfig(client, guildId) {
  if (!client?.db || !guildId) return { ...DEFAULT_LEVELING_CONFIG };
  const raw = await client.db.get(getLevelingConfigKey(guildId), null);
  return normalizeLevelingConfig(raw);
}

export async function saveLevelingConfig(client, guildId, config) {
  const normalized = normalizeLevelingConfig(config);
  await client.db.set(getLevelingConfigKey(guildId), normalized);
  return normalized;
}

export async function updateLevelingConfig(client, guildId, patch) {
  const current = await getLevelingConfig(client, guildId);
  return saveLevelingConfig(client, guildId, { ...current, ...(patch || {}) });
}

// ---------------------------------------------------------------------------
// User data
// ---------------------------------------------------------------------------

export async function getUserLevelingData(client, guildId, userId) {
  if (!client?.db || !guildId || !userId) return normalizeUserData(null);
  const raw = await client.db.get(getLevelingUserKey(guildId, userId), null);
  return normalizeUserData(raw);
}

export async function setUserLevelingData(client, guildId, userId, patch) {
  const current = await getUserLevelingData(client, guildId, userId);
  const next = normalizeUserData({ ...current, ...patch, updatedAt: Date.now() });
  await client.db.set(getLevelingUserKey(guildId, userId), {
    xp: next.xp,
    totalMessages: next.totalMessages,
    lastXpAt: next.lastXpAt,
    lastMessageHash: next.lastMessageHash,
    updatedAt: next.updatedAt,
  });
  return next;
}

export async function setUserXp(client, guildId, userId, totalXp) {
  return setUserLevelingData(client, guildId, userId, { xp: Math.max(0, Math.floor(totalXp)) });
}

export async function setUserLevel(client, guildId, userId, level) {
  const xp = totalXpForLevel(level);
  return setUserLevelingData(client, guildId, userId, { xp });
}

export async function resetUserLeveling(client, guildId, userId) {
  await client.db.delete(getLevelingUserKey(guildId, userId));
  cooldownCache.delete(`${guildId}:${userId}`);
  return normalizeUserData(null);
}

/**
 * Tambah (atau kurangi bila `amount` negatif) XP lalu simpan. Mengembalikan
 * ringkasan perubahan level untuk dipakai notifikasi & reward.
 */
export async function applyXpGain(client, guildId, userId, amount, options = {}) {
  const current = options.current || (await getUserLevelingData(client, guildId, userId));
  const delta = Math.floor(Number(amount) || 0);
  const newXp = Math.max(0, current.xp + delta);
  const now = Date.now();

  const saved = await setUserLevelingData(client, guildId, userId, {
    xp: newXp,
    totalMessages: options.countMessage === false ? current.totalMessages : current.totalMessages + 1,
    lastXpAt: now,
    lastMessageHash: options.messageHash ?? current.lastMessageHash,
  });

  const info = computeLevelInfo(saved.xp);
  return {
    ...saved,
    gain: saved.xp - current.xp,
    oldLevel: current.level,
    newLevel: info.level,
    leveledUp: info.level > current.level,
    info,
  };
}

// ---------------------------------------------------------------------------
// Leaderboard & rank
// ---------------------------------------------------------------------------

async function collectLevelingEntries(client, guildId) {
  const prefix = getLevelingUsersPrefix(guildId);
  const keys = await client.db.list(prefix);
  const entries = [];

  for (const key of keys) {
    const userId = key.slice(prefix.length);
    if (!userId || userId.includes(':')) continue;
    const raw = await client.db.get(key, null);
    const data = normalizeUserData(raw);
    if (data.xp <= 0) continue;
    entries.push({ userId, xp: data.xp, level: data.level, totalMessages: data.totalMessages });
  }

  entries.sort(
    (a, b) =>
      b.xp - a.xp ||
      b.totalMessages - a.totalMessages ||
      a.userId.localeCompare(b.userId),
  );

  return entries;
}

export async function getLevelingLeaderboard(client, guildId, { page = 1, pageSize = 10 } = {}) {
  const all = await collectLevelingEntries(client, guildId);
  const total = all.length;
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.min(Math.max(1, Math.floor(page)), totalPages);
  const start = (safePage - 1) * safePageSize;

  const entries = all.slice(start, start + safePageSize).map((entry, index) => ({
    ...entry,
    rank: start + index + 1,
  }));

  return {
    entries,
    total,
    totalPages,
    page: safePage,
    totalXp: all.reduce((sum, entry) => sum + entry.xp, 0),
  };
}

export async function getUserRank(client, guildId, userId) {
  const all = await collectLevelingEntries(client, guildId);
  const index = all.findIndex((entry) => entry.userId === userId);
  const self = index >= 0
    ? all[index]
    : { xp: 0, level: 1, totalMessages: 0 };

  return {
    rank: index >= 0 ? index + 1 : all.length + 1,
    total: all.length,
    xp: self.xp,
    level: self.level,
    totalMessages: self.totalMessages,
    ranked: index >= 0,
  };
}

// ---------------------------------------------------------------------------
// Role rewards
// ---------------------------------------------------------------------------

export async function addRoleReward(client, guildId, { level, roleId }) {
  const config = await getLevelingConfig(client, guildId);
  const safeLevel = normalizeNumber(level, 0, { min: 1, max: MAX_LEVEL });
  if (!safeLevel || !roleId) {
    throw new Error('Level dan role wajib diisi.');
  }

  const exists = config.rewards.some(
    (reward) => reward.level === safeLevel && reward.roleId === String(roleId),
  );
  if (exists) {
    return { config, created: false };
  }

  config.rewards.push({ level: safeLevel, roleId: String(roleId) });
  const saved = await saveLevelingConfig(client, guildId, config);
  return { config: saved, created: true };
}

export async function removeRoleReward(client, guildId, { level, roleId }) {
  const config = await getLevelingConfig(client, guildId);
  const before = config.rewards.length;
  config.rewards = config.rewards.filter((reward) => {
    if (level != null && reward.level !== normalizeNumber(level, -1, { min: 1, max: MAX_LEVEL })) return true;
    if (roleId != null && reward.roleId !== String(roleId)) return true;
    return false;
  });

  const removed = before - config.rewards.length;
  if (removed > 0) {
    await saveLevelingConfig(client, guildId, config);
  }
  return { config, removed };
}

export async function clearRoleRewards(client, guildId) {
  const config = await getLevelingConfig(client, guildId);
  config.rewards = [];
  await saveLevelingConfig(client, guildId, config);
  return config;
}

/**
 * Berikan semua role reward yang layak untuk `level` ke member (tanpa
 * menghapus role yang sudah dimiliki). Mengembalikan daftar role baru.
 */
export async function syncLevelRewards(guild, member, level, config) {
  if (!guild || !member || !config?.rewards?.length) return [];

  const botHighestPosition = guild.members?.me?.roles?.highest?.position ?? 0;
  const granted = [];

  for (const reward of config.rewards) {
    if (reward.level > level) continue;
    if (member.roles?.cache?.has(reward.roleId)) continue;

    const role = guild.roles?.cache?.get(reward.roleId)
      || await guild.roles?.fetch(reward.roleId).catch(() => null);
    if (!role || role.managed) continue;
    if (role.position >= botHighestPosition) {
      logger.warn(`leveling: role ${reward.roleId} lebih tinggi dari role bot; dilewati (guild ${guild.id})`);
      continue;
    }

    const ok = await member.roles.add(role, 'Level reward').then(() => true).catch((error) => {
      logger.warn(`leveling: gagal menambah role ${reward.roleId} ke ${member.id}: ${error.message}`);
      return false;
    });
    if (ok) granted.push(role);
  }

  return granted;
}

// ---------------------------------------------------------------------------
// Notification
// ---------------------------------------------------------------------------

export function formatLevelUpMessage(template, variables = {}) {
  const text = typeof template === 'string' && template.trim()
    ? template
    : DEFAULT_LEVELING_CONFIG.levelUpMessage;
  return text
    .replace(/\{user\}/g, variables.user ?? '')
    .replace(/\{level\}/g, String(variables.level ?? ''))
    .replace(/\{server\}/g, variables.server ?? '')
    .replace(/\{xp\}/g, String(variables.xp ?? ''));
}

async function resolveChannel(guild, channelId) {
  if (!channelId) return null;
  return guild.channels?.cache?.get(channelId)
    || await guild.channels?.fetch(channelId).catch(() => null);
}

async function announceLevelUp({ client, guild, member, userId, config, newLevel, data }) {
  let channel = await resolveChannel(guild, config.notifyChannelId);
  if (!channel) channel = member?.guild?.channels?.cache?.get(config.notifyChannelId) || null;
  if (!channel) {
    const fallbackId = config.fallbackChannelId;
    channel = await resolveChannel(guild, fallbackId);
  }
  if (!channel || typeof channel.send !== 'function') return;

  const mention = `<@${userId}>`;
  const description = formatLevelUpMessage(config.levelUpMessage, {
    user: mention,
    level: newLevel,
    server: guild.name,
    xp: data.xp,
  });

  const embed = new EmbedBuilder()
    .setColor(0x8E44EF)
    .setTitle('🎉 Level Up!')
    .setDescription(description)
    .setThumbnail(member?.user?.displayAvatarURL?.({ size: 128 }) || null)
    .setFooter({ text: `Level ${newLevel} • ${Number(data.xp).toLocaleString('en-US')} XP` });

  await channel.send({ content: mention, embeds: [embed] }).catch((error) => {
    logger.warn(`leveling: gagal kirim notifikasi level up di guild ${guild.id}: ${error.message}`);
  });
}

// ---------------------------------------------------------------------------
// Message handler (dipanggil dari event messageCreate)
// ---------------------------------------------------------------------------

/**
 * Proses satu pesan sebagai sumber XP. Mengembalikan ringkasan atau null bila
 * pesan tidak menghasilkan XP (bot, channel dikecualikan, cooldown, duplikat).
 */
export async function handleLevelingMessage(message, client) {
  try {
    const guild = message?.guild;
    const author = message?.author;
    if (!guild || !author || author.bot || message.webhookId) return null;

    const guildId = guild.id;
    const userId = author.id;
    const config = await getLevelingConfig(client, guildId);
    if (!config.enabled) return null;

    const channelId = message.channel?.id;
    if (channelId && config.ignoredChannels.includes(channelId)) return null;
    if (config.xpChannels.length > 0 && !config.xpChannels.includes(channelId)) return null;

    const content = typeof message.content === 'string' ? message.content.trim() : '';
    if (!content) return null;
    const contentHash = hashContent(content);

    const cacheKey = `${guildId}:${userId}`;
    const now = Date.now();
    const cooldownMs = config.cooldownSeconds * 1000;

    const cachedUntil = cooldownCache.get(cacheKey);
    if (cachedUntil && now < cachedUntil) return null;

    const data = await getUserLevelingData(client, guildId, userId);
    if (data.lastXpAt && now - data.lastXpAt < cooldownMs) {
      cooldownCache.set(cacheKey, data.lastXpAt + cooldownMs);
      return null;
    }

    // Anti-duplicate: pesan identik berturut-turut tidak memberi XP.
    if (data.lastMessageHash === contentHash) {
      cooldownCache.set(cacheKey, now + cooldownMs);
      return null;
    }

    const gain = randomInt(config.minXp, config.maxXp);
    const result = await applyXpGain(client, guildId, userId, gain, {
      current: data,
      messageHash: contentHash,
    });
    cooldownCache.set(cacheKey, now + cooldownMs);

    if (result.leveledUp) {
      const member = message.member
        || await guild.members?.fetch(userId).catch(() => null);
      await syncLevelRewards(guild, member, result.newLevel, config).catch((error) => {
        logger.warn(`leveling: sync reward gagal untuk ${userId}: ${error.message}`);
      });
      if (config.notifyEnabled) {
        await announceLevelUp({
          client,
          guild,
          member,
          userId,
          config: { ...config, fallbackChannelId: message.channel?.id },
          newLevel: result.newLevel,
          data: result,
        });
      }
    }

    return result;
  } catch (error) {
    logger.error('Error handling leveling message:', error);
    return null;
  }
}

/** Reset cache cooldown (dipakai test). */
export function __clearCooldownCache() {
  cooldownCache.clear();
}
