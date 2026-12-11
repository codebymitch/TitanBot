// platforms/tiktok/api.js
//
// TikTok integration with two interchangeable providers, chosen automatically:
//
//   1. EXTERNAL — when TIKTOK_PROVIDER_URL is set, a trusted monitoring service
//      that speaks the JSON contract below takes over. It covers live status AND
//      upload detection.
//
//   2. BUILT-IN — when TIKTOK_PROVIDER_URL is empty, the bundled
//      `tiktok-live-connector` library is used (see builtinProvider.js). It
//      covers live start/end + room info. It cannot list uploads, so the
//      "New Video" event is reported as unavailable in this mode.
//
// Nothing here scrapes pages, bypasses login, or invents statistics — missing
// data is reported as unavailable instead of being fabricated.
//
// External provider contract (JSON):
//   GET {baseUrl}/user/{username}         -> { user: { id, uniqueId, nickname, avatarUrl } }
//   GET {baseUrl}/user/{username}/live    -> { live: { isLive, id, title, viewers, startedAt, coverUrl, url } }
//   GET {baseUrl}/user/{username}/videos  -> { videos: [ { id, title, description, coverUrl, views, publishedAt, url } ] }

import { createHttpClient, withRetry } from '../../utils/httpClient.js';
import { logger } from '../../utils/logger.js';
import { getTikTokProvider } from '../../config/notify.js';
import * as builtin from './builtinProvider.js';

let providerClient = null;
let externalHealth = null;

/**
 * Which provider currently serves TikTok data.
 * @returns {'external'|'builtin'}
 */
export function getProviderMode() {
  return getTikTokProvider().configured ? 'external' : 'builtin';
}

/** TikTok monitoring is always available: external when configured, built-in otherwise. */
export function isConfigured() {
  return true;
}

/** Upload detection needs the external provider — the built-in connector cannot list videos. */
export function supportsUploads() {
  return getProviderMode() === 'external';
}

/**
 * Last provider call outcome, for /notify status. Null fields until a check has
 * run. Lets silent provider failures (proxy/network/signing) show up in Discord
 * instead of only in the server logs.
 * @returns {{ mode: 'external'|'builtin', at?: number, ok?: boolean, isLive?: boolean|null, error?: string|null }}
 */
export function getProviderHealth() {
  const mode = getProviderMode();
  if (mode === 'external') return { mode, ...(externalHealth || {}) };
  return { mode, ...(builtin.getProviderHealth?.() || {}) };
}

function getClient() {
  const { baseUrl, apiKey } = getTikTokProvider();
  if (!baseUrl) return null;
  if (!providerClient) {
    providerClient = createHttpClient({
      baseURL: baseUrl,
      timeout: 12_000,
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    });
  }
  return providerClient;
}

function toMs(value) {
  if (value == null) return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e11 ? value * 1000 : value;
  }
  const numeric = Number(value);
  if (Number.isFinite(numeric) && String(value).trim() !== '') {
    return numeric < 1e11 ? numeric * 1000 : numeric;
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function toNumber(value) {
  if (value == null || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function sanitizeUsername(username) {
  return String(username || '').replace(/^@/, '').trim();
}

/**
 * Resolve a user supplied target into a bare TikTok username.
 * Accepts "@/name", "name", or a full "https://www.tiktok.com/@name" URL.
 * @returns {string|null}
 */
export function resolveUsername(input) {
  if (!input) return null;
  const raw = String(input).trim();
  const urlMatch = raw.match(/tiktok\.com\/@([\w.-]+)/i);
  const handle = urlMatch?.[1] || raw.replace(/^@/, '');
  const clean = handle.split(/[?#/]/)[0].trim();
  return clean || null;
}

/** Normalise a provider "user" object. */
function normalizeUser(user = {}) {
  return {
    username: user.uniqueId || user.username || user.handle || null,
    displayName: user.nickname || user.displayName || user.uniqueId || null,
    avatar: user.avatarUrl || user.avatar || user.avatarLarger || null,
    id: user.id || user.userId || null,
  };
}

function parseLiveFlag(value) {
  if (value === true || value === 1 || value === '1') return true;
  if (value === false || value === 0 || value === '0') return false;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return null;
}

/** Normalise a provider "live" object. Explicit offline signals win conflicts. */
export function normalizeLive(live = {}) {
  const status = String(live.status ?? live.liveStatus ?? live.live_status ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const offlineStatuses = new Set(['offline', 'ended', 'end', 'not_live', 'notlive', 'inactive', 'stopped', 'closed']);
  const flags = [parseLiveFlag(live.isLive), parseLiveFlag(live.is_live)];
  const isLive = !offlineStatuses.has(status)
    && !flags.includes(false)
    && (flags.includes(true) || status === 'live');
  return {
    isLive,
    id: live.id || live.roomId || live.room_id || null,
    title: live.title || live.roomTitle || null,
    viewers: toNumber(live.viewers ?? live.viewerCount ?? live.userCount ?? live.viewer_count),
    totalViewers: toNumber(live.totalViewers ?? live.total_viewers ?? live.totalUser ?? live.total_user ?? live.totalViews ?? live.total_views),
    startedAt: toMs(live.startedAt ?? live.startTime ?? live.createTime ?? live.created_at),
    thumbnail: live.coverUrl || live.cover || live.thumbnail || null,
    url: live.url || live.shareUrl || null,
  };
}

/** Normalise a provider "video" object. */
function normalizeVideo(video = {}) {
  return {
    videoId: video.id || video.videoId || video.awemeId || null,
    title: video.title || video.desc || video.description || null,
    description: video.description || video.desc || null,
    thumbnail: video.coverUrl || video.cover || video.thumbnail || null,
    views: toNumber(video.views ?? video.playCount ?? video.viewCount),
    publishedAt: toMs(video.publishedAt ?? video.createTime ?? video.created_at),
    url: video.url || video.shareUrl || null,
  };
}

// --- external provider ------------------------------------------------------

async function externalFetchUserProfile(username) {
  const client = getClient();
  if (!client) return { supported: false };
  const handle = sanitizeUsername(username);
  try {
    const response = await withRetry(
      () => client.get(`/user/${encodeURIComponent(handle)}`),
      { label: 'tiktok:user' },
    );
    const user = normalizeUser(response.data?.user || response.data || {});
    return { supported: true, user };
  } catch (error) {
    logger.warn(`[notify:tiktok] Failed to fetch profile for ${handle}: ${error.message}`);
    return { supported: true, user: null, error: error.message };
  }
}

async function externalFetchLiveStatus(username) {
  const client = getClient();
  if (!client) return { supported: false };
  const handle = sanitizeUsername(username);
  try {
    const response = await withRetry(
      () => client.get(`/user/${encodeURIComponent(handle)}/live`),
      { label: 'tiktok:live' },
    );
    const live = normalizeLive(response.data?.live || response.data || {});
    externalHealth = { at: Date.now(), ok: true, supported: true, isLive: live.isLive, error: null };
    return { supported: true, live };
  } catch (error) {
    logger.warn(`[notify:tiktok] Failed to fetch live status for ${handle}: ${error.message}`);
    externalHealth = { at: Date.now(), ok: false, supported: false, isLive: null, error: error.message };
    return { supported: false, error: error.message };
  }
}

async function externalFetchRecentVideos(username, limit = 10) {
  const client = getClient();
  if (!client) return { supported: false, videos: [] };
  const handle = sanitizeUsername(username);
  try {
    const response = await withRetry(
      () => client.get(`/user/${encodeURIComponent(handle)}/videos`, { params: { limit } }),
      { label: 'tiktok:videos' },
    );
    const raw = response.data?.videos || response.data?.items || [];
    const videos = Array.isArray(raw) ? raw.map(normalizeVideo).filter((v) => v.videoId) : [];
    return { supported: true, videos: videos.slice(0, limit) };
  } catch (error) {
    logger.warn(`[notify:tiktok] Failed to fetch videos for ${handle}: ${error.message}`);
    return { supported: false, videos: [], error: error.message };
  }
}

// --- public API (provider-agnostic) ----------------------------------------

/** Fetch a creator profile (external provider only). */
export async function fetchUserProfile(username) {
  if (getProviderMode() === 'external') return externalFetchUserProfile(username);
  return { supported: false };
}

/** Fetch the current live status for a creator. Pass `{ force }` to bypass the built-in cache. */
export async function fetchLiveStatus(username, options = {}) {
  if (getProviderMode() === 'external') return externalFetchLiveStatus(username);
  return builtin.fetchLiveStatus(username, options);
}

/** Fetch recent videos for a creator (requires the external provider). */
export async function fetchRecentVideos(username, limit = 10) {
  if (getProviderMode() === 'external') return externalFetchRecentVideos(username, limit);
  return builtin.fetchRecentVideos(username, limit);
}

export default {
  getProviderMode,
  isConfigured,
  supportsUploads,
  getProviderHealth,
  resolveUsername,
  fetchUserProfile,
  fetchLiveStatus,
  fetchRecentVideos,
};
