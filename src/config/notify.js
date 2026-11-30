// notify.js
//
// Central defaults + shared metadata for the TikTok & YouTube notification
// system. Everything that needs an event list, a color, a mention rule or a
// "safe" default config reads it from here so behaviour stays consistent.

import { emojis, platformEmoji, statusEmoji } from './emojis.js';

/** Supported platforms. */
export const PLATFORMS = Object.freeze(['tiktok', 'youtube']);

/** Canonical event keys (used in config, state and notifications). */
export const EVENT_KEYS = Object.freeze([
  'tiktokLive',
  'tiktokEnded',
  'tiktokVideo',
  'youtubeLive',
  'youtubeEnded',
  'youtubeVideo',
]);

/** Metadata for every event key. */
export const EVENT_META = Object.freeze({
  tiktokLive: { platform: 'tiktok', type: 'live_start', label: 'TikTok Live Started' },
  tiktokEnded: { platform: 'tiktok', type: 'live_end', label: 'TikTok Live Ended' },
  tiktokVideo: { platform: 'tiktok', type: 'video', label: 'TikTok New Video' },
  youtubeLive: { platform: 'youtube', type: 'live_start', label: 'YouTube Live Started' },
  youtubeEnded: { platform: 'youtube', type: 'live_end', label: 'YouTube Live Ended' },
  youtubeVideo: { platform: 'youtube', type: 'video', label: 'YouTube New Video' },
});

/** Sidebar colors (integers, as required by the Discord embed API). */
export const EMBED_COLORS = Object.freeze({
  liveStart: 0x00ff00, // #00FF00
  liveEnd: 0xff0000, // #FF0000
  video: 0x3498db, // #3498DB
});

/** Allowed mention strategies. */
export const MENTION_TYPES = Object.freeze(['none', 'everyone', 'here', 'role']);

export const DEFAULT_INTERVAL_SEC = 120;
export const MIN_INTERVAL_SEC = 60;
export const MAX_INTERVAL_SEC = 3600;

/** How often the scheduler wakes up to decide which guild/platform is due. */
export const SCHEDULER_TICK_MS = 30_000;

/** Human readable labels. */
export function platformLabel(platform) {
  if (platform === 'youtube') return 'YouTube';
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
export function buildMentionString(type, roleId = null) {
  switch (type) {
    case 'everyone':
      return '@everyone';
    case 'here':
      return '@here';
    case 'role':
      return roleId ? `<@&${roleId}>` : '';
    default:
      return '';
  }
}

/** Freshly built defaults for a guild's notify config. */
export function defaultNotifyConfig() {
  const events = {};
  const mention = {};
  const mentionRoles = {};
  const messages = {};
  for (const key of EVENT_KEYS) {
    events[key] = true;
    mention[key] = 'none';
    mentionRoles[key] = null;
    messages[key] = '';
  }

  return {
    enabled: true,
    channelId: null,
    intervalSec: DEFAULT_INTERVAL_SEC,
    platforms: { tiktok: true, youtube: true },
    events,
    mention,
    mentionRoles,
    messages,
    managerRoleIds: [],
  };
}

/** Default (empty) source list container. */
export function defaultSources() {
  return { tiktok: [], youtube: [] };
}

/** Default (empty) monitoring state container. */
export function defaultState() {
  return { tiktok: {}, youtube: {} };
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
      youtube: asBool(source.platforms?.youtube, base.platforms.youtube),
    },
    events,
    mention,
    mentionRoles,
    messages,
    managerRoleIds: Array.isArray(source.managerRoleIds)
      ? source.managerRoleIds.filter((id) => typeof id === 'string' && id)
      : [],
  };
}

/** Normalise a raw stored source list. */
export function normalizeSources(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const normalizeEntry = (entry) => {
    if (!entry || typeof entry !== 'object') return null;
    if (source && typeof entry.username === 'string' && entry.username) {
      return {
        username: entry.username.replace(/^@/, '').trim(),
        displayName: entry.displayName || entry.username,
        addedBy: entry.addedBy || null,
        addedAt: entry.addedAt || null,
      };
    }
    return null;
  };

  const tiktok = Array.isArray(source.tiktok)
    ? source.tiktok.map(normalizeEntry).filter((e) => e && e.username)
    : [];

  const youtube = Array.isArray(source.youtube)
    ? source.youtube
        .map((entry) => {
          if (!entry || typeof entry !== 'object') return null;
          const channelId = typeof entry.channelId === 'string' ? entry.channelId : null;
          if (!channelId) return null;
          return {
            channelId,
            username: entry.username || entry.displayName || null,
            displayName: entry.displayName || entry.username || channelId,
            addedBy: entry.addedBy || null,
            addedAt: entry.addedAt || null,
          };
        })
        .filter(Boolean)
    : [];

  return { tiktok, youtube };
}

/** Normalise a raw stored monitoring state. */
export function normalizeState(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    tiktok: source.tiktok && typeof source.tiktok === 'object' ? source.tiktok : {},
    youtube: source.youtube && typeof source.youtube === 'object' ? source.youtube : {},
  };
}

/** Key used inside the state object for a TikTok source. */
export function tiktokStateKey(username) {
  return String(username || '').replace(/^@/, '').trim().toLowerCase();
}

/** Key used inside the state object for a YouTube source. */
export function youtubeStateKey(channelId) {
  return String(channelId || '').trim();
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
// API / provider configuration (read from .env — never logged to Discord)
// ---------------------------------------------------------------------------

/** YouTube Data API v3 key. Optional: RSS feeds work without it, but live
 *  detection + view counts + Shorts duration require the key. */
export function getYouTubeApiKey() {
  const key = process.env.YOUTUBE_API_KEY?.trim();
  return key || null;
}

/** Whether the YouTube Data API is available. */
export function hasYouTubeApiKey() {
  return Boolean(getYouTubeApiKey());
}

/**
 * TikTok does not expose a public API for arbitrary creator monitoring, so the
 * system integrates with a trusted provider (self-hosted or commercial) that
 * the operator configures. When unset, TikTok monitoring is reported as
 * unavailable instead of scraping.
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

export function isTikTokProviderConfigured() {
  return getTikTokProvider().configured;
}

export default {
  PLATFORMS,
  EVENT_KEYS,
  EVENT_META,
  EMBED_COLORS,
  MENTION_TYPES,
  defaultNotifyConfig,
  defaultSources,
  defaultState,
  normalizeNotifyConfig,
  normalizeSources,
  normalizeState,
  isEventEnabled,
  getYouTubeApiKey,
  hasYouTubeApiKey,
  getTikTokProvider,
  isTikTokProviderConfigured,
};
