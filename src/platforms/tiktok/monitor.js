// platforms/tiktok/monitor.js
//
// Orchestrates a single monitoring pass for one TikTok creator: fetch live
// status + recent videos from the configured provider, compare with the
// persisted state, and emit normalised events. Never throws.

import { logger } from '../../utils/logger.js';
import { supportsUploads } from './api.js';
import { detectLive } from './live.js';
import { collectUploads } from './uploads.js';
import { buildEndedData } from './ended.js';

const MAX_SEEN_VIDEOS = 25;

function videoUrl(username, video) {
  if (video.url) return video.url;
  return `https://www.tiktok.com/@${username}/video/${video.videoId}`;
}

function liveStateFrom(data, prev = {}) {
  return {
    isLive: true,
    liveStartedAt: prev.liveStartedAt || data.startedAt || Date.now(),
    liveId: data.liveId || prev.liveId || null,
    title: data.title || null,
    url: data.url || `https://www.tiktok.com/@${data.username}/live`,
    thumbnail: data.thumbnail || prev.thumbnail || null,
    displayName: data.name || prev.displayName || null,
    avatar: data.avatar || prev.avatar || null,
    viewers: data.viewers ?? null,
    totalViewers: data.totalViewers ?? prev.totalViewers ?? null,
    peakViewers: Math.max(prev.peakViewers ?? 0, data.viewers ?? 0) || (prev.peakViewers ?? null),
  };
}

/**
 * @param {import('discord.js').Client} client
 * @param {{ username: string, displayName?: string|null }} source
 * @param {object} state  full monitoring state ({ tiktok: {...} })
 * @returns {Promise<{ events: object[], nextState: object, supported: boolean }>}
 */
export async function checkTikTokSource(client, source, state) {
  const username = String(source.username || '').replace(/^@/, '').trim();
  const prev = state.tiktok?.[username] || null;
  const events = [];

  const next = {
    ...(prev || {}),
    username,
    displayName: source.displayName || prev?.displayName || null,
    avatar: prev?.avatar || null,
  };

  const meta = { displayName: next.displayName, avatar: next.avatar };

  let liveResult = { supported: true, isLive: false };
  try {
    liveResult = await detectLive(username, meta);
  } catch (error) {
    logger.warn(`[notify:tiktok] Failed to check live status for ${username}: ${error.message}`);
    liveResult = { supported: false, isLive: false };
  }

  // Upload detection needs the external provider — the built-in connector
  // cannot list videos, so we skip it entirely instead of reporting "no videos".
  let uploads = [];
  if (supportsUploads()) {
    try {
      const result = await collectUploads(username, { limit: 10, meta });
      uploads = result.videos || [];
    } catch (error) {
      logger.warn(`[notify:tiktok] Failed to fetch videos for ${username}: ${error.message}`);
    }
  }

  if (!prev || prev.initialized !== true) {
    if (liveResult.isLive && liveResult.data) {
      events.push({ eventKey: 'tiktokLive', platform: 'tiktok', data: liveResult.data });
      Object.assign(next, liveStateFrom(liveResult.data, prev || {}));
    }
    next.seenVideoIds = uploads.map((video) => video.videoId);
    next.initialized = true;
    next.checkedAt = Date.now();
    return { events, nextState: next, supported: true };
  }

  // Live transitions. When the provider errored (supported === false) we keep
  // the previous live state so a transient outage never fires a false "ended".
  if (liveResult.supported === false) {
    logger.debug?.(`[notify:tiktok] Live status unavailable for ${username}; keeping previous state.`);
  } else if (liveResult.isLive && !prev.isLive && liveResult.data) {
    events.push({ eventKey: 'tiktokLive', platform: 'tiktok', data: liveResult.data });
    Object.assign(next, liveStateFrom(liveResult.data, prev));
  } else if (!liveResult.isLive && prev.isLive) {
    const ended = buildEndedData(username, prev);
    if (ended) {
      events.push({ eventKey: 'tiktokEnded', platform: 'tiktok', data: ended });
    }
    next.isLive = false;
    next.liveStartedAt = null;
    next.liveId = null;
    next.viewers = null;
    next.peakViewers = null;
    next.totalViewers = null;
  } else if (liveResult.isLive && prev.isLive && liveResult.data) {
    Object.assign(next, liveStateFrom(liveResult.data, prev));
  }

  // New videos.
  const seen = new Set(prev.seenVideoIds || []);
  const freshVideos = uploads.filter((video) => video.videoId && !seen.has(video.videoId));
  for (const video of freshVideos.reverse()) {
    events.push({
      eventKey: 'tiktokVideo',
      platform: 'tiktok',
      data: { ...video, url: videoUrl(username, video) },
    });
  }

  next.seenVideoIds = [...new Set([...uploads.map((v) => v.videoId), ...(prev.seenVideoIds || [])])]
    .filter(Boolean)
    .slice(0, MAX_SEEN_VIDEOS);
  next.checkedAt = Date.now();

  return { events, nextState: next, supported: true };
}

export default checkTikTokSource;
