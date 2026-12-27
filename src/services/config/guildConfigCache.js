// guildConfigCache.js — bounded TTL in-memory cache with instant invalidation for live dashboard sync

const DEFAULT_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 5_000;

export const guildConfigCache = new Map();
export const welcomeConfigCache = new Map();
export const countingConfigCache = new Map();
export const jtcConfigCache = new Map();

export function getCachedEntry(cache, key) {
  if (!key) return undefined;
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return undefined;
  }
  return entry.value;
}

export function setCachedEntry(cache, key, value, ttlMs = DEFAULT_TTL_MS) {
  if (!key) return;
  if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(key)) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
    updatedAt: Date.now(),
  });
}

export function invalidateGuildCache(guildId, domain = 'all') {
  if (!guildId) return;
  const target = String(domain || 'all').toLowerCase();

  if (target === 'all' || target === 'config' || target === 'guild_config' || target === 'automod' || target === 'music' || target === 'commands' || target === 'leveling' || target === 'tickets' || target === 'logging' || target === 'verification' || target === 'custom_commands' || target === 'economy') {
    guildConfigCache.delete(guildId);
  }
  if (target === 'all' || target === 'welcome' || target === 'autorole') {
    welcomeConfigCache.delete(guildId);
  }
  if (target === 'all' || target === 'counting') {
    countingConfigCache.delete(guildId);
  }
  if (target === 'all' || target === 'jointocreate') {
    jtcConfigCache.delete(guildId);
  }
}

export function clearAllGuildCaches() {
  guildConfigCache.clear();
  welcomeConfigCache.clear();
  countingConfigCache.clear();
  jtcConfigCache.clear();
}
