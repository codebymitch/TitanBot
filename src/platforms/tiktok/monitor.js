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

/**
 * Whether the incoming live reading is a *different* stream than the one we
 * have on record.
 *
 * The provider hands us a per-stream id (TikTok room id). When both the stored
 * and the incoming ids are present and differ, the creator finished one stream
 * and began another, even if our stored state still says "live" (e.g. the old
 * stream has not been confirmed offline yet, or a broken "ended" edit left the
 * state stuck). Without ids we cannot tell streams apart, so we fall back to
 * "same stream" and keep the previous behaviour.
 */
export function isNewLiveStream(prev, data) {
  const prevId = prev?.liveId == null ? null : String(prev.liveId);
  const nextId = data?.liveId == null ? null : String(data.liveId);
  return Boolean(prevId && nextId && prevId !== nextId);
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

  // When the previous pass saw the creator go offline we told ourselves to
  // re-check once more before declaring the stream over, so force a truly
  // fresh reading here instead of re-reading a cached (possibly flaky) value.
  const force = Boolean(prev?.pendingOffline);

  let liveResult = { supported: true, isLive: false };
  try {
    liveResult = await detectLive(username, meta, { force });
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
    next.pendingOffline = false;
    next.checkedAt = Date.now();
    return { events, nextState: next, supported: true };
  }

  // Live transitions. When the provider errored (supported === false) we keep
  // the previous live state so a transient outage never fires a false "ended".
  //
  // Ending is debounced: the first offline reading only *arms* the transition
  // (`pendingOffline`) and the stream is declared over only when a second,
  // freshly re-checked reading confirms it. This stops a single flaky reading
  // from posting a false "stream ended" (and the "live started" that follows).
  if (liveResult.supported === false) {
    logger.debug?.(`[notify:tiktok] Live status unavailable for ${username}; keeping previous state.`);
  } else if (liveResult.isLive && liveResult.data) {
    // Fire "live started" on the offline→live transition, and also when the
    // provider reports a *different* stream id — a stream that began while our
    // stored state still said "live" (quick restart inside the offline debounce
    // window, or a stuck state). Using the stream id instead of the bare
    // `isLive` flag is what stops those new streams from being swallowed.
    const newStream = !prev.isLive || isNewLiveStream(prev, liveResult.data);
    if (newStream) {
      events.push({ eventKey: 'tiktokLive', platform: 'tiktok', data: liveResult.data });
      // A new stream posts a fresh message; any old live message ref is stale.
      next.liveMessageId = null;
      next.liveChannelId = null;
    }
    // For a fresh stream start the start time/peak stats come from the new
    // reading, not from the previous (ended or stale) stream.
    Object.assign(next, liveStateFrom(liveResult.data, newStream ? {} : prev));
    next.pendingOffline = false;
  } else if (!liveResult.isLive && prev.isLive && prev.pendingOffline) {
    // Confirmed offline — the stream really ended. When we still know the live
    // message, hand its reference to the handler so it edits that message's
    // embed into the "ended" card instead of posting a second message.
    const ended = buildEndedData(username, prev);
    if (ended) {
      events.push({
        eventKey: 'tiktokEnded',
        platform: 'tiktok',
        data: ended,
        editRef: prev.liveMessageId
          ? { messageId: prev.liveMessageId, channelId: prev.liveChannelId || null }
          : null,
      });
    }
    next.isLive = false;
    next.liveStartedAt = null;
    next.liveId = null;
    next.viewers = null;
    next.peakViewers = null;
    next.totalViewers = null;
    next.liveMessageId = null;
    next.liveChannelId = null;
    next.pendingOffline = false;
  } else if (!liveResult.isLive && prev.isLive) {
    // First offline reading — hold the live state and re-verify next pass.
    next.pendingOffline = true;
  } else {
    next.pendingOffline = false;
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
