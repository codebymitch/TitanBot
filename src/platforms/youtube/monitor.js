// platforms/youtube/monitor.js
//
// Orchestrates a single monitoring pass for one YouTube channel: fetch the
// latest activity, compare it with the persisted state, and emit normalised
// events (live start, live end, new video). Never throws.

import { logger } from '../../utils/logger.js';
import { detectLive } from './live.js';
import { buildEndedData } from './ended.js';
import { collectUploads } from './uploads.js';

const MAX_SEEN_VIDEOS = 25;

function liveStateFrom(data, prev = {}) {
  return {
    isLive: true,
    liveStartedAt: prev.liveStartedAt || Date.now(),
    videoId: data.videoId || null,
    title: data.title || null,
    url: data.url || null,
    thumbnail: data.thumbnail || null,
    displayName: data.name || prev.displayName || null,
    avatar: data.avatar || prev.avatar || null,
    viewers: data.viewers ?? null,
    peakViewers: Math.max(prev.peakViewers ?? 0, data.viewers ?? 0) || (prev.peakViewers ?? null),
  };
}

/**
 * @param {import('discord.js').Client} client
 * @param {{ channelId: string, displayName?: string|null }} source
 * @param {object} state  full monitoring state ({ youtube: {...} })
 * @returns {Promise<{ events: object[], nextState: object }>}
 */
export async function checkYouTubeSource(client, source, state) {
  const channelId = source.channelId;
  const prev = state.youtube?.[channelId] || null;
  const events = [];

  const next = {
    ...(prev || {}),
    channelId,
    displayName: source.displayName || prev?.displayName || null,
    avatar: prev?.avatar || null,
  };

  const meta = { displayName: next.displayName, avatar: next.avatar };

  // 1) Uploads (RSS works without an API key).
  let uploads = [];
  try {
    uploads = await collectUploads(channelId, { limit: 10, meta });
  } catch (error) {
    logger.warn(`[notify:youtube] Failed to fetch uploads for ${channelId}: ${error.message}`);
  }

  // 2) Live status (requires the Data API key).
  let liveResult = { supported: false, isLive: false };
  try {
    liveResult = await detectLive(channelId, meta);
  } catch (error) {
    logger.warn(`[notify:youtube] Failed to check live status for ${channelId}: ${error.message}`);
  }

  if (!prev || prev.initialized !== true) {
    // First observation: seed the baseline so we never spam backlog videos.
    // If the channel is currently live we DO notify, since that is real-time.
    if (liveResult.supported && liveResult.isLive && liveResult.data) {
      events.push({ eventKey: 'youtubeLive', platform: 'youtube', data: liveResult.data });
      Object.assign(next, liveStateFrom(liveResult.data, prev || {}));
    }
    next.seenVideoIds = uploads.map((video) => video.videoId);
    next.initialized = true;
    next.checkedAt = Date.now();
    return { events, nextState: next };
  }

  // 3) Live transitions.
  if (liveResult.supported) {
    if (liveResult.isLive && !prev.isLive && liveResult.data) {
      events.push({ eventKey: 'youtubeLive', platform: 'youtube', data: liveResult.data });
      Object.assign(next, liveStateFrom(liveResult.data, prev));
    } else if (!liveResult.isLive && prev.isLive) {
      const ended = await buildEndedData(channelId, prev);
      if (ended) {
        events.push({ eventKey: 'youtubeEnded', platform: 'youtube', data: ended });
      }
      next.isLive = false;
      next.liveStartedAt = null;
      next.videoId = null;
      next.viewers = null;
      next.peakViewers = prev.peakViewers ?? null;
    } else if (liveResult.isLive && prev.isLive && liveResult.data) {
      // Still live — refresh stats + track peak viewers.
      Object.assign(next, liveStateFrom(liveResult.data, prev));
    }
  }

  // 4) New uploads (diff against the previously seen set).
  const seen = new Set(prev.seenVideoIds || []);
  const freshVideos = uploads.filter((video) => !seen.has(video.videoId));
  for (const video of freshVideos.reverse()) {
    events.push({ eventKey: 'youtubeVideo', platform: 'youtube', data: video });
  }

  const mergedSeen = [...new Set([...uploads.map((v) => v.videoId), ...(prev.seenVideoIds || [])])]
    .slice(0, MAX_SEEN_VIDEOS);
  next.seenVideoIds = mergedSeen;
  next.checkedAt = Date.now();

  return { events, nextState: next };
}

export default checkYouTubeSource;
