// platforms/tiktok/api.js
//
// TikTok integration.
//
// IMPORTANT — platform limitation (stated transparently):
// TikTok does not offer a public, official API for monitoring an arbitrary
// creator's live status or uploads. Scraping the website or bypassing login is
// against TikTok's Terms of Service, so this module does NOT do that.
//
// Instead it integrates with a *trusted monitoring provider* that the operator
// configures via .env (TIKTOK_PROVIDER_URL + optional TIKTOK_PROVIDER_KEY). Any
// compliant provider that speaks the documented JSON contract below works —
// self-hosted or commercial.
//
// Documented provider contract:
//   GET {baseUrl}/user/{username}         -> { user: { id, uniqueId, nickname, avatarUrl } }
//   GET {baseUrl}/user/{username}/live    -> { live: { isLive, id, title, viewers, startedAt, coverUrl, url } }
//   GET {baseUrl}/user/{username}/videos  -> { videos: [ { id, title, description, coverUrl, views, publishedAt, url } ] }
//
// When no provider is configured every function returns { supported: false }
// and the notification system reports TikTok monitoring as unavailable instead
// of fabricating data.

import { createHttpClient, withRetry } from '../../utils/httpClient.js';
import { logger } from '../../utils/logger.js';
import { getTikTokProvider } from '../../config/notify.js';

let providerClient = null;

export function isConfigured() {
  return getTikTokProvider().configured;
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

/** Normalise a provider "live" object. */
function normalizeLive(live = {}) {
  const isLive = live.isLive === true
    || live.is_live === true
    || live.status === 'live'
    || live.status === 'LIVE';
  return {
    isLive,
    id: live.id || live.roomId || live.room_id || null,
    title: live.title || live.roomTitle || null,
    viewers: toNumber(live.viewers ?? live.viewerCount ?? live.userCount ?? live.viewer_count),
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

/** Fetch a creator profile. */
export async function fetchUserProfile(username) {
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

/** Fetch current live status for a creator. */
export async function fetchLiveStatus(username) {
  const client = getClient();
  if (!client) return { supported: false };
  const handle = sanitizeUsername(username);
  try {
    const response = await withRetry(
      () => client.get(`/user/${encodeURIComponent(handle)}/live`),
      { label: 'tiktok:live' },
    );
    const live = normalizeLive(response.data?.live || response.data || {});
    return { supported: true, live };
  } catch (error) {
    logger.warn(`[notify:tiktok] Failed to fetch live status for ${handle}: ${error.message}`);
    return { supported: true, live: { isLive: false }, error: error.message };
  }
}

/** Fetch recent videos for a creator (newest first). */
export async function fetchRecentVideos(username, limit = 10) {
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
    return { supported: true, videos: [], error: error.message };
  }
}

export default {
  isConfigured,
  resolveUsername,
  fetchUserProfile,
  fetchLiveStatus,
  fetchRecentVideos,
};
