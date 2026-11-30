// platforms/youtube/api.js
//
// Low-level YouTube integration.
//
// Two legitimate, sanctioned sources are used:
//   1. The public RSS/Atom feed (no key required) — reliable for NEW UPLOADS.
//   2. The official YouTube Data API v3 (optional, needs YOUTUBE_API_KEY) —
//      used for LIVE detection, concurrent viewers, view counts, duration and
//      exact publish timestamps.
//
// Nothing here scrapes YouTube HTML pages, bypasses login, or invents data.

import { createHttpClient, withRetry, isQuotaError } from '../../utils/httpClient.js';
import { logger } from '../../utils/logger.js';
import { getYouTubeApiKey, hasYouTubeApiKey } from '../../config/notify.js';

const RSS_BASE = 'https://www.youtube.com/feeds/videos.xml';
const API_BASE = 'https://www.googleapis.com/youtube/v3';

const feedClient = createHttpClient({
  timeout: 12_000,
  headers: { Accept: 'application/atom+xml, application/xml, text/xml, */*' },
});

let apiClient = null;
function getApiClient() {
  if (!hasYouTubeApiKey()) return null;
  if (!apiClient) {
    apiClient = createHttpClient({
      baseURL: API_BASE,
      timeout: 12_000,
      headers: { Accept: 'application/json' },
    });
  }
  return apiClient;
}

export function hasApiKey() {
  return hasYouTubeApiKey();
}

// ---------------------------------------------------------------------------
// XML helpers (dependency-free, tolerant of the fixed YouTube Atom schema)
// ---------------------------------------------------------------------------

function decodeEntities(text) {
  if (text == null) return '';
  return String(text)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function stripCdata(text) {
  return text ? text.replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '') : '';
}

function extractTag(block, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const match = block.match(re);
  return match ? decodeEntities(stripCdata(match[1].trim())) : null;
}

function extractAttr(block, tag, attr) {
  const re = new RegExp(`<${tag}\\b[^>]*\\b${attr}="([^"]*)"[^>]*>`, 'i');
  const match = block.match(re);
  return match ? decodeEntities(match[1]) : null;
}

/**
 * Parse a YouTube Atom feed into a list of entries.
 * @param {string} xml
 * @returns {Array<object>}
 */
export function parseFeedXml(xml) {
  if (typeof xml !== 'string' || !xml) return [];
  const blocks = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];

  return blocks
    .map((block) => {
      const videoId = extractTag(block, 'yt:videoId');
      if (!videoId) return null;
      const link = extractAttr(block, 'link', 'href')
        || `https://www.youtube.com/watch?v=${videoId}`;
      return {
        videoId,
        title: extractTag(block, 'title') || extractTag(block, 'media:title') || null,
        description: extractTag(block, 'media:description') || null,
        published: extractTag(block, 'published') || null,
        updated: extractTag(block, 'updated') || null,
        thumbnail: extractAttr(block, 'media:thumbnail', 'url') || null,
        author: extractTag(block, 'name') || null,
        url: link,
      };
    })
    .filter(Boolean);
}

/** Fetch + parse the channel's public Atom feed (latest ~15 entries). */
export async function fetchChannelFeed(channelId) {
  if (!channelId) return [];
  const response = await withRetry(
    () => feedClient.get(RSS_BASE, { params: { channel_id: channelId } }),
    { label: 'youtube:rss', retries: 2 },
  );
  return parseFeedXml(response.data);
}

// ---------------------------------------------------------------------------
// Data API helpers
// ---------------------------------------------------------------------------

/** Pick the highest quality thumbnail available. */
export function pickThumbnail(thumbnails) {
  if (!thumbnails || typeof thumbnails !== 'object') return null;
  const order = ['maxres', 'standard', 'high', 'medium', 'default'];
  for (const key of order) {
    const url = thumbnails[key]?.url;
    if (url) return url;
  }
  return null;
}

/** Convert an ISO-8601 duration ("PT1H2M3S") into seconds. */
export function parseIsoDuration(iso) {
  if (typeof iso !== 'string' || !iso.startsWith('P')) return null;
  const match = iso.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return null;
  const [, d, h, m, s] = match;
  const seconds = (Number(d || 0) * 86400) + (Number(h || 0) * 3600) + (Number(m || 0) * 60) + Number(s || 0);
  return Number.isFinite(seconds) ? seconds : null;
}

/** Detect whether a video is a YouTube Short (<= 180s or explicit #shorts tag). */
export function isShortVideo({ durationSec, title, description } = {}) {
  const text = `${title || ''} ${description || ''}`.toLowerCase();
  if (/#shorts?\b/.test(text)) return true;
  if (Number.isFinite(durationSec) && durationSec > 0 && durationSec <= 180) return true;
  return false;
}

/** Fetch detailed metadata for up to 50 videos at once. Requires API key. */
export async function fetchVideoDetails(videoIds) {
  const client = getApiClient();
  const ids = (videoIds || []).filter(Boolean).slice(0, 50);
  if (!client || ids.length === 0) return [];

  const key = getYouTubeApiKey();
  try {
    const response = await withRetry(
      () => client.get('/videos', {
        params: {
          part: 'snippet,statistics,contentDetails,liveStreamingDetails',
          id: ids.join(','),
          key,
        },
      }),
      { label: 'youtube:videos' },
    );

    return (response.data?.items || []).map((item) => {
      const durationSec = parseIsoDuration(item.contentDetails?.duration);
      const live = item.snippet?.liveBroadcastContent === 'live';
      return {
        videoId: item.id,
        title: item.snippet?.title || null,
        description: item.snippet?.description || null,
        publishedAt: item.snippet?.publishedAt || null,
        thumbnail: pickThumbnail(item.snippet?.thumbnails),
        channelTitle: item.snippet?.channelTitle || null,
        viewCount: Number.isFinite(Number(item.statistics?.viewCount))
          ? Number(item.statistics.viewCount)
          : null,
        durationSec,
        isLive: live,
        liveBroadcastContent: item.snippet?.liveBroadcastContent || 'none',
        concurrentViewers: Number.isFinite(Number(item.liveStreamingDetails?.concurrentViewers))
          ? Number(item.liveStreamingDetails.concurrentViewers)
          : null,
        isShort: isShortVideo({ durationSec, title: item.snippet?.title, description: item.snippet?.description }),
      };
    });
  } catch (error) {
    if (isQuotaError(error)) {
      logger.warn('[notify:youtube] Data API quota exhausted while fetching video details.');
    } else {
      logger.warn(`[notify:youtube] Failed to fetch video details: ${error.message}`);
    }
    return [];
  }
}

/**
 * Detect an active live stream for a channel (Data API only).
 * @returns {Promise<{supported: boolean, isLive: boolean, [key:string]: any}>}
 */
export async function fetchActiveLive(channelId) {
  const client = getApiClient();
  if (!client) return { supported: false, isLive: false };
  if (!channelId) return { supported: true, isLive: false };

  const key = getYouTubeApiKey();
  try {
    const search = await withRetry(
      () => client.get('/search', {
        params: {
          part: 'snippet',
          channelId,
          eventType: 'live',
          type: 'video',
          maxResults: 1,
          key,
        },
      }),
      { label: 'youtube:searchLive' },
    );

    const item = search.data?.items?.[0];
    const videoId = item?.id?.videoId;
    if (!videoId) return { supported: true, isLive: false };

    const [details] = await fetchVideoDetails([videoId]);
    return {
      supported: true,
      isLive: true,
      videoId,
      title: details?.title || item.snippet?.title || null,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      thumbnail: details?.thumbnail || pickThumbnail(item.snippet?.thumbnails),
      concurrentViewers: details?.concurrentViewers ?? null,
      startedAt: details?.publishedAt || item.snippet?.publishedAt || null,
      channelTitle: details?.channelTitle || item.snippet?.channelTitle || null,
      subscribers: null,
    };
  } catch (error) {
    if (isQuotaError(error)) {
      logger.warn('[notify:youtube] Data API quota exhausted while checking live status.');
    } else {
      logger.warn(`[notify:youtube] Failed to check live status: ${error.message}`);
    }
    return { supported: true, isLive: false, error: error.message };
  }
}

/** Fetch basic channel info (title/avatar) — used to enrich embeds. */
export async function fetchChannelInfo(channelId) {
  const client = getApiClient();
  if (!client || !channelId) return null;
  const key = getYouTubeApiKey();
  try {
    const response = await withRetry(
      () => client.get('/channels', { params: { part: 'snippet,statistics', id: channelId, key } }),
      { label: 'youtube:channel' },
    );
    const item = response.data?.items?.[0];
    if (!item) return null;
    return {
      channelId: item.id,
      title: item.snippet?.title || null,
      avatar: pickThumbnail(item.snippet?.thumbnails),
      subscriberCount: Number.isFinite(Number(item.statistics?.subscriberCount))
        ? Number(item.statistics.subscriberCount)
        : null,
      url: `https://www.youtube.com/channel/${item.id}`,
    };
  } catch (error) {
    logger.warn(`[notify:youtube] Failed to fetch channel info: ${error.message}`);
    return null;
  }
}

/**
 * Resolve a user supplied target (channel URL, @handle, or UC id) into a
 * canonical channel ID. Handle/username resolution needs the Data API.
 * @returns {Promise<string|null>}
 */
export async function resolveChannelId(input) {
  if (!input) return null;
  const raw = String(input).trim();

  if (/^UC[\w-]{20,}$/.test(raw)) return raw;

  const channelMatch = raw.match(/youtube\.com\/channel\/(UC[\w-]+)/i);
  if (channelMatch) return channelMatch[1];

  const handleMatch = raw.match(/youtube\.com\/@([\w.-]+)/i) || raw.match(/^@([\w.-]+)$/);
  const userMatch = raw.match(/youtube\.com\/(?:user|c)\/([\w.-]+)/i);
  const handle = handleMatch?.[1] || null;
  const username = userMatch?.[1] || null;

  if (!hasApiKey()) return null;

  const client = getApiClient();
  const key = getYouTubeApiKey();

  try {
    if (handle) {
      const res = await withRetry(
        () => client.get('/channels', { params: { part: 'id', forHandle: `@${handle}`, key } }),
        { label: 'youtube:forHandle' },
      );
      const id = res.data?.items?.[0]?.id;
      if (id) return id;
    }
    if (username) {
      const res = await withRetry(
        () => client.get('/channels', { params: { part: 'id', forUsername: username, key } }),
        { label: 'youtube:forUsername' },
      );
      const id = res.data?.items?.[0]?.id;
      if (id) return id;
    }

    const query = handle || username || raw;
    const search = await withRetry(
      () => client.get('/search', { params: { part: 'snippet', q: query, type: 'channel', maxResults: 1, key } }),
      { label: 'youtube:resolveSearch' },
    );
    const item = search.data?.items?.[0];
    return item?.id?.channelId || item?.snippet?.channelId || null;
  } catch (error) {
    logger.warn(`[notify:youtube] Failed to resolve channel "${raw}": ${error.message}`);
    return null;
  }
}

export default {
  hasApiKey,
  parseFeedXml,
  fetchChannelFeed,
  fetchVideoDetails,
  fetchActiveLive,
  fetchChannelInfo,
  resolveChannelId,
  pickThumbnail,
  parseIsoDuration,
  isShortVideo,
};
