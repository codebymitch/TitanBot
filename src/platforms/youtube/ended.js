// platforms/youtube/ended.js
//
// Builds the payload for the "stream ended" embed from the last known live
// state (persisted) merged with the freshest info we have.

import { fetchChannelInfo } from './api.js';

/**
 * @param {string} channelId
 * @param {object} prev  last known live state for the channel
 * @returns {Promise<object|null>} normalised ended payload, or null if we never
 *   recorded a live session (defensive — avoids emitting phantom ended events).
 */
export async function buildEndedData(channelId, prev = {}) {
  if (!prev || !prev.isLive) return null;

  const startedAt = prev.liveStartedAt || prev.startedAt || null;
  const endedAt = Date.now();

  let avatar = prev.avatar || null;
  if (!avatar) {
    const info = await fetchChannelInfo(channelId);
    avatar = info?.avatar || null;
  }

  return {
    name: prev.displayName || channelId,
    channelId,
    title: prev.title || null,
    url: prev.url || (prev.videoId ? `https://www.youtube.com/watch?v=${prev.videoId}` : `https://www.youtube.com/channel/${channelId}`),
    thumbnail: prev.thumbnail || avatar || null,
    avatar,
    startedAt,
    endedAt,
    durationMs: startedAt ? Math.max(0, endedAt - Number(startedAt)) : null,
    peakViewers: prev.peakViewers ?? prev.viewers ?? null,
    totalViews: prev.totalViews ?? null,
  };
}

export default buildEndedData;
