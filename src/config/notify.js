// notify.js
//
// Central defaults + shared metadata for the TikTok notification system.
// Everything that needs an event list, a color, a mention rule or a "safe"
// default config reads it from here so behaviour stays consistent.

import { emojis, platformEmoji, statusEmoji } from './emojis.js';

/** Supported platforms. */
export const PLATFORMS = Object.freeze(['tiktok']);

/** Canonical event keys (used in config, state and notifications). */
export const EVENT_KEYS = Object.freeze([
  'tiktokLive',
  'tiktokEnded',
  'tiktokVideo',
]);

/** Metadata for every event key. */
export const EVENT_META = Object.freeze({
  tiktokLive: { platform: 'tiktok', type: 'live_start', label: 'TikTok Live Started' },
  tiktokEnded: { platform: 'tiktok', type: 'live_end', label: 'TikTok Live Ended' },
  tiktokVideo: { platform: 'tiktok', type: 'video', label: 'TikTok New Video' },
});

/** Sidebar colors (integers, as required by the Discord embed API). */
export const EMBED_COLORS = Object.freeze({
  liveStart: 0x00ff00, // #00FF00
  liveEnd: 0xff0000, // #FF0000
  video: 0x3498db, // #3498DB
});

/** Allowed mention strategies. */
export const MENTION_TYPES = Object.freeze(['none', 'everyone', 'here', 'role', 'user']);

export const DEFAULT_INTERVAL_SEC = 120;
export const MIN_INTERVAL_SEC = 60;
export const MAX_INTERVAL_SEC = 3600;

/** How often the scheduler wakes up to decide which guild/platform is due. */
export const SCHEDULER_TICK_MS = 30_000;

/** Human readable labels. */
export function platformLabel(platform) {
  if (platform === 'tiktok') return 'TikTok';
  return 'Unknown';
}

/** Footer text — "Powered by [Nama Bot]". */
export function notifyFooter(client) {
  const name = client?.user?.username || 'MannNayla';
  return `Powered by ${name}`;
}

export { emojis, platformEmoji, statusEmoji };

/** Validate + clamp a user supplied interval. */
export function clampInterval(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value)) return DEFAULT_INTERVAL_SEC;
  return Math.min(MAX_INTERVAL_SEC, Math.max(MIN_INTERVAL_SEC, Math.round(value)));
}

/**
 * Parse a friendly duration string ("90s", "5m", "1h") or a raw number of
 * seconds into a clamped interval value. Returns null when unparseable.
 */
export function parseIntervalInput(input) {
  if (input === undefined || input === null || String(input).trim() === '') {
    return null;
  }

  const text = String(input).trim().toLowerCase();
  const match = text.match(/^(\d+)\s*([smh]?)$/);
  if (!match) return null;

  const amount = Number(match[1]);
  const unit = match[2] || 's';
  const multiplier = unit === 'h' ? 3600 : unit === 'm' ? 60 : 1;
  return clampInterval(amount * multiplier);
}

/** Build the mention prefix for a notification. */
export function buildMentionString(type, roleId = null, userId = null) {
  switch (type) {
    case 'everyone':
      return '@everyone';
    case 'here':
      return '@here';
    case 'role':
      return roleId ? `<@&${roleId}>` : '';
    case 'user':
      return userId ? `<@${userId}>` : '';
    default:
      return '';
  }
}

/** Freshly built defaults for a guild's notify config. */
export function defaultNotifyConfig() {
  const events = {};
  const mention = {};
  const mentionRoles = {};
  const mentionUsers = {};
  const messages = {};
  for (const key of EVENT_KEYS) {
    events[key] = true;
    mention[key] = 'none';
    mentionRoles[key] = null;
    mentionUsers[key] = null;
    messages[key] = '';
  }

  return {
    enabled: true,
    channelId: null,
    intervalSec: DEFAULT_INTERVAL_SEC,
    platforms: { tiktok: true },
    events,
    mention,
    mentionRoles,
    mentionUsers,
    messages,
    managerRoleIds: [],
  };
}

/** Default (empty) source list container. */
export function defaultSources() {
  return { tiktok: [] };
}

/** Default (empty) monitoring state container. */
export function defaultState() {
  return { tiktok: {} };
}

function asBool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Normalise a raw stored config into a complete, safe object. Missing fields
 * fall back to defaults so callers never have to null-check.
 */
export function normalizeNotifyConfig(raw) {
  const base = defaultNotifyConfig();
  const source = raw && typeof raw === 'object' ? raw : {};

  const events = { ...base.events };
  const mention = { ...base.mention };
  const mentionRoles = { ...base.mentionRoles };
  const mentionUsers = { ...base.mentionUsers };
  const messages = { ...base.messages };

  for (const key of EVENT_KEYS) {
    if (source.events && typeof source.events === 'object') {
      events[key] = asBool(source.events[key], base.events[key]);
    }
    if (source.mention && typeof source.mention === 'object') {
      const value = source.mention[key];
      mention[key] = MENTION_TYPES.includes(value) ? value : base.mention[key];
    }
    if (source.mentionRoles && typeof source.mentionRoles === 'object') {
      mentionRoles[key] = typeof source.mentionRoles[key] === 'string' ? source.mentionRoles[key] : null;
    }
    if (source.mentionUsers && typeof source.mentionUsers === 'object') {
      mentionUsers[key] = typeof source.mentionUsers[key] === 'string' ? source.mentionUsers[key] : null;
    }
    if (source.messages && typeof source.messages === 'object') {
      messages[key] = typeof source.messages[key] === 'string' ? source.messages[key] : '';
    }
  }

  return {
    enabled: asBool(source.enabled, base.enabled),
    channelId: typeof source.channelId === 'string' && source.channelId ? source.channelId : null,
    intervalSec: clampInterval(source.intervalSec ?? base.intervalSec),
    platforms: {
      tiktok: asBool(source.platforms?.tiktok, base.platforms.tiktok),
    },
    events,
    mention,
    mentionRoles,
    mentionUsers,
    messages,
    managerRoleIds: Array.isArray(source.managerRoleIds)
      ? source.managerRoleIds.filter((id) => typeof id === 'string' && id)
      : [],
  };
}

/** Normalise a raw stored source list. */
export function normalizeSources(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};

  const tiktok = Array.isArray(source.tiktok)
    ? source.tiktok
        .map((entry) => {
          if (!entry || typeof entry !== 'object') return null;
          if (typeof entry.username !== 'string' || !entry.username) return null;
          return {
            username: entry.username.replace(/^@/, '').trim(),
            displayName: entry.displayName || entry.username,
            channelId: typeof entry.channelId === 'string' && entry.channelId ? entry.channelId : null,
            message: typeof entry.message === 'string' && entry.message.trim() ? entry.message.trim() : null,
            addedBy: entry.addedBy || null,
            addedAt: entry.addedAt || null,
          };
        })
        .filter((entry) => entry && entry.username)
    : [];

  return { tiktok };
}

/** Normalise a raw stored monitoring state. */
export function normalizeState(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    tiktok: source.tiktok && typeof source.tiktok === 'object' ? source.tiktok : {},
  };
}

/** Whether a specific event is enabled in a normalised config. */
export function isEventEnabled(config, eventKey) {
  const meta = EVENT_META[eventKey];
  if (!meta) return false;
  if (!config?.enabled) return false;
  if (config.platforms?.[meta.platform] === false) return false;
  return config.events?.[eventKey] !== false;
}

// ---------------------------------------------------------------------------
// TikTok provider configuration (read from .env — never logged to Discord)
// ---------------------------------------------------------------------------
//
// Two provider modes exist and are selected automatically:
//
//   * EXTERNAL — when TIKTOK_PROVIDER_URL is set. Any compliant monitoring
//     service that speaks the documented JSON contract (see platforms/tiktok/api.js)
//     takes over completely (live status + uploads).
//
//   * BUILT-IN — when TIKTOK_PROVIDER_URL is empty. The bundled
//     `tiktok-live-connector` library is used directly (no extra setup). It can
//     detect live start/end + room info, but cannot list uploaded videos.

/** Default delay between built-in polls of the same creator (seconds). */
export const DEFAULT_TIKTOK_POLL_SEC = 180;
export const MIN_TIKTOK_POLL_SEC = 120;
export const MAX_TIKTOK_POLL_SEC = 300;

/**
 * External provider (optional). When unset the built-in connector is used.
 *
 * Expected provider contract (JSON):
 *   GET {baseUrl}/user/{username}          -> { user: {...} }
 *   GET {baseUrl}/user/{username}/live     -> { live: {...} }
 *   GET {baseUrl}/user/{username}/videos   -> { videos: [...] }
 */
export function getTikTokProvider() {
  const baseUrl = process.env.TIKTOK_PROVIDER_URL?.trim() || null;
  const apiKey = process.env.TIKTOK_PROVIDER_KEY?.trim() || null;
  return { baseUrl, apiKey, configured: Boolean(baseUrl) };
}

/** Whether an external provider URL is configured. */
export function isTikTokProviderConfigured() {
  return getTikTokProvider().configured;
}

export function isExternalTikTokProvider() {
  return isTikTokProviderConfigured();
}

/** Optional Euler Stream signing key for the built-in connector. */
export function getTikTokSignApiKey() {
  const key = process.env.TIKTOK_SIGN_API_KEY?.trim();
  return key || null;
}

export function hasTikTokSignApiKey() {
  return Boolean(getTikTokSignApiKey());
}

/** Delay (seconds) between polls of the same creator via the built-in connector. */
export function getTikTokPollIntervalSec() {
  const raw = Number(process.env.TIKTOK_POLL_INTERVAL_SEC);
  if (!Number.isFinite(raw)) return DEFAULT_TIKTOK_POLL_SEC;
  return Math.min(MAX_TIKTOK_POLL_SEC, Math.max(MIN_TIKTOK_POLL_SEC, Math.round(raw)));
}

export default {
  PLATFORMS,
  EVENT_KEYS,
  EVENT_META,
  EMBED_COLORS,
  MENTION_TYPES,
  DEFAULT_INTERVAL_SEC,
  MIN_INTERVAL_SEC,
  MAX_INTERVAL_SEC,
  SCHEDULER_TICK_MS,
  DEFAULT_TIKTOK_POLL_SEC,
  MIN_TIKTOK_POLL_SEC,
  MAX_TIKTOK_POLL_SEC,
  platformLabel,
  notifyFooter,
  clampInterval,
  parseIntervalInput,
  buildMentionString,
  defaultNotifyConfig,
  defaultSources,
  defaultState,
  normalizeNotifyConfig,
  normalizeSources,
  normalizeState,
  isEventEnabled,
  getTikTokProvider,
  isTikTokProviderConfigured,
  isExternalTikTokProvider,
  getTikTokSignApiKey,
  hasTikTokSignApiKey,
  getTikTokPollIntervalSec,
};
