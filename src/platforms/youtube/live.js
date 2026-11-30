// platforms/youtube/live.js
//
// Detects whether a channel is currently live and normalises the payload used
// by the live-started embed.

import { fetchActiveLive, fetchChannelInfo } from './api.js';

/**
 * @param {string} channelId
 * @param {{ displayName?: string|null, avatar?: string|null }} [meta]
 * @returns {Promise<{ supported: boolean, isLive: boolean, data?: object }>}
 */
export async function detectLive(channelId, meta = {}) {
  const live = await fetchActiveLive(channelId);

  if (!live.supported) {
    // Live detection requires the YouTube Data API key.
    return { supported: false, isLive: false };
  }

  if (!live.isLive) {
    return { supported: true, isLive: false };
  }

  let channelInfo = meta;
  if (!meta.displayName || !meta.avatar) {
    const info = await fetchChannelInfo(channelId);
    channelInfo = {
      displayName: meta.displayName || info?.title || live.channelTitle || null,
      avatar: meta.avatar || info?.avatar || null,
    };
  }

  return {
    supported: true,
    isLive: true,
    data: {
      name: channelInfo.displayName || live.channelTitle || channelId,
      channelId,
      title: live.title || null,
      url: live.url,
      thumbnail: live.thumbnail || channelInfo.avatar || null,
      avatar: channelInfo.avatar || null,
      viewers: live.concurrentViewers,
      startedAt: live.startedAt,
      videoId: live.videoId,
    },
  };
}

export default detectLive;
