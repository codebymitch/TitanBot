import { pgDb } from '../utils/postgresDatabase.js';
import { createEmbed } from '../utils/embeds.js';
import { logger } from '../utils/logger.js';

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 2000;
const lockCache = new Map();

export const ECONOMY_LOCKED_COMMANDS = new Set([
  'balance',
  'bank',
  'beg',
  'buy',
  'daily',
  'deposit',
  'eleaderboard',
  'fish',
  'inventory',
  'mine',
  'pay',
  'shop',
  'withdraw',
  'work',
]);

export const CRIME_LOCKED_COMMANDS = new Set([
  'crime',
  'rob',
  'gamble',
  'slots',
  'bet',
  'slut',
]);

export const GAMES_LOCKED_COMMANDS = new Set([
  'tictactoe',
  'connect4',
  'blackjack',
  'wordle',
  'memory',
  'rps',
  'guessnumber',
  'coinflip',
]);

export const PARTY_LOCKED_COMMANDS = new Set([
  'trivia',
  'fight',
  'roll',
]);

export const EVENTS_LOCKED_COMMANDS = new Set([
  'poll',
  'countdown',
]);

export const GIVEAWAYS_LOCKED_COMMANDS = new Set([
  'gcreate',
  'gend',
  'gdelete',
  'greroll',
]);

export function getRequiredChannelType(commandName) {
  const normalized = String(commandName || '').trim().toLowerCase();
  if (!normalized) return null;
  if (ECONOMY_LOCKED_COMMANDS.has(normalized)) return 'economy';
  if (CRIME_LOCKED_COMMANDS.has(normalized)) return 'crime';
  if (GAMES_LOCKED_COMMANDS.has(normalized)) return 'games';
  if (PARTY_LOCKED_COMMANDS.has(normalized)) return 'party';
  if (EVENTS_LOCKED_COMMANDS.has(normalized)) return 'events';
  if (GIVEAWAYS_LOCKED_COMMANDS.has(normalized)) return 'giveaways';
  return null;
}

function getFallbackKey(guildId) {
  return `guild:${guildId}:channel_locks`;
}

function setCachedLock(guildId, value) {
  if (!guildId) return;
  if (lockCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = lockCache.keys().next().value;
    if (oldestKey) lockCache.delete(oldestKey);
  }
  lockCache.set(guildId, {
    value: value ?? null,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function getCachedLock(guildId) {
  const entry = lockCache.get(guildId);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    lockCache.delete(guildId);
    return undefined;
  }
  return entry.value;
}

export function invalidateGuildChannelLockCache(guildId) {
  if (guildId) {
    lockCache.delete(guildId);
  }
}

export async function getGuildChannelLocks(client, guildId) {
  if (!guildId) return null;

  const cached = getCachedLock(guildId);
  if (cached !== undefined) {
    return cached;
  }

  let record = null;
  try {
    if (pgDb.isAvailable()) {
      record = await pgDb.getGuildChannelLocks(guildId);
    } else if (client?.db?.get) {
      record = await client.db.get(getFallbackKey(guildId), null);
    }
  } catch (error) {
    logger.warn(`Failed to read channel locks for guild ${guildId}:`, error?.message || error);
  }

  setCachedLock(guildId, record || null);
  return record || null;
}

export async function saveGuildChannelLocks(client, guildId, lockData) {
  if (!guildId) return null;

  let saved = null;
  if (pgDb.isAvailable()) {
    saved = await pgDb.upsertGuildChannelLocks(guildId, lockData);
  } else if (client?.db?.set) {
    saved = {
      guildId,
      categoryId: lockData.categoryId ?? null,
      economyChannelId: lockData.economyChannelId ?? null,
      crimeChannelId: lockData.crimeChannelId ?? null,
      gamesChannelId: lockData.gamesChannelId ?? null,
      partyChannelId: lockData.partyChannelId ?? null,
      eventsChannelId: lockData.eventsChannelId ?? null,
      giveawaysChannelId: lockData.giveawaysChannelId ?? null,
      ticketChannelId: lockData.ticketChannelId ?? null,
      transcriptsChannelId: lockData.transcriptsChannelId ?? null,
      staffChannelId: lockData.staffChannelId ?? null,
      modLogsChannelId: lockData.modLogsChannelId ?? null,
      memberLogsChannelId: lockData.memberLogsChannelId ?? null,
      membersCounterChannelId: lockData.membersCounterChannelId ?? null,
      statusChannelId: lockData.statusChannelId ?? null,
      createdIds: lockData.createdIds && typeof lockData.createdIds === 'object' ? lockData.createdIds : {},
      createdChannelIds: Array.isArray(lockData.createdChannelIds) ? lockData.createdChannelIds : [],
      createdCategoryIds: Array.isArray(lockData.createdCategoryIds) ? lockData.createdCategoryIds : [],
      createdRoleIds: Array.isArray(lockData.createdRoleIds) ? lockData.createdRoleIds : [],
      enforceChannels: lockData.enforceChannels !== false,
      updatedAt: new Date().toISOString(),
    };
    await client.db.set(getFallbackKey(guildId), saved);
  }

  setCachedLock(guildId, saved);
  return saved;
}

export async function setGuildChannelEnforcement(client, guildId, enforceChannels) {
  if (!guildId) return null;

  let updated = null;
  if (pgDb.isAvailable()) {
    updated = await pgDb.setGuildChannelEnforcement(guildId, enforceChannels);
  } else if (client?.db?.get && client?.db?.set) {
    const existing = await client.db.get(getFallbackKey(guildId), null);
    if (existing) {
      updated = {
        ...existing,
        enforceChannels: Boolean(enforceChannels),
        updatedAt: new Date().toISOString(),
      };
      await client.db.set(getFallbackKey(guildId), updated);
    }
  }

  if (updated) {
    setCachedLock(guildId, updated);
  } else {
    invalidateGuildChannelLockCache(guildId);
  }
  return updated;
}

export async function clearGuildChannelLocks(client, guildId) {
  if (!guildId) return false;

  let ok = false;
  if (pgDb.isAvailable()) {
    ok = await pgDb.deleteGuildChannelLocks(guildId);
  } else if (client?.db?.delete) {
    ok = await client.db.delete(getFallbackKey(guildId));
  }

  invalidateGuildChannelLockCache(guildId);
  return ok;
}

/**
 * Check whether `commandName` is allowed in `channelId` for `guild`.
 */
export async function checkCommandChannelLock(client, guild, channelId, commandName) {
  if (!guild?.id || !channelId) {
    return { allowed: true };
  }

  const channelType = getRequiredChannelType(commandName);
  if (!channelType) {
    return { allowed: true };
  }

  const locks = await getGuildChannelLocks(client, guild.id);
  if (!locks || locks.enforceChannels === false) {
    return { allowed: true };
  }

  const fieldMap = {
    economy: locks.economyChannelId,
    crime: locks.crimeChannelId,
    games: locks.gamesChannelId,
    party: locks.partyChannelId || locks.gamesChannelId,
    events: locks.eventsChannelId,
    giveaways: locks.giveawaysChannelId || locks.eventsChannelId,
  };

  const requiredChannelId = fieldMap[channelType];
  if (!requiredChannelId) {
    return { allowed: true };
  }

  if (guild.channels?.cache && !guild.channels.cache.has(requiredChannelId)) {
    return { allowed: true };
  }

  if (channelId === requiredChannelId) {
    return { allowed: true };
  }

  return {
    allowed: false,
    requiredChannelId,
    channelType,
    commandName,
  };
}

export function buildChannelRestrictionEmbed(commandName, requiredChannelId, channelType) {
  const labelMap = {
    economy: 'Economy & Banking',
    crime: 'Crime & Gambling',
    games: 'Mini-Games',
    party: 'Party & Trivia',
    events: 'Events & Polls',
    giveaways: 'Giveaways',
  };
  const label = labelMap[channelType] || 'Activity';

  return createEmbed({
    title: 'Wrong Channel',
    description: `**${label}** commands like \`/${commandName}\` can only be used in <#${requiredChannelId}>.\n\nClick <#${requiredChannelId}> to jump there right away.`,
    color: 'warning',
  });
}
