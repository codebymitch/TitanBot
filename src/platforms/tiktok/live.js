// platforms/tiktok/live.js
//
// Normalises an active TikTok live session for the live-started embed.

import { fetchLiveStatus } from './api.js';

/**
 * @param {string} username
 * @param {{ displayName?: string|null, avatar?: string|null }} [meta]
 * @returns {Promise<{ supported: boolean, isLive: boolean, data?: object }>}
 */
export async function detectLive(username, meta = {}) {
  const result = await fetchLiveStatus(username);

  // A provider error is NOT "offline": signal it so callers keep prior state.
  if (!result.supported) return { supported: false, isLive: false };
  if (!result.live?.isLive) return { supported: true, isLive: false };

  const live = result.live;
  return {
    supported: true,
    isLive: true,
    data: {
      name: meta.displayName || username,
      username,
      title: live.title || null,
      url: live.url || `https://www.tiktok.com/@${username}/live`,
      thumbnail: live.thumbnail || meta.avatar || null,
      avatar: meta.avatar || null,
      viewers: live.viewers,
      totalViewers: live.totalViewers,
      startedAt: live.startedAt || Date.now(),
      liveId: live.id || null,
    },
  };
}

export default detectLive;
