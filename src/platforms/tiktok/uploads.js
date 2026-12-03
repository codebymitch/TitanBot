// platforms/tiktok/uploads.js
//
// Collects recent TikTok videos from the configured provider.

import { fetchRecentVideos, supportsUploads } from './api.js';

/**
 * @param {string} username
 * @param {{ limit?: number, meta?: { displayName?: string|null, avatar?: string|null } }} [options]
 * @returns {Promise<{ supported: boolean, videos: Array<object> }>}
 */
export async function collectUploads(username, { limit = 10, meta = {} } = {}) {
  if (!supportsUploads()) return { supported: false, videos: [] };

  const result = await fetchRecentVideos(username, limit);
  if (!result.supported) return { supported: false, videos: [] };

  const videos = result.videos.map((video) => ({
    videoId: video.videoId,
    name: meta.displayName || username,
    username,
    title: video.title || null,
    description: video.description || null,
    thumbnail: video.thumbnail || null,
    avatar: meta.avatar || null,
    views: video.views,
    publishedAt: video.publishedAt,
    url: video.url || null,
  }));

  return { supported: true, videos };
}

export default collectUploads;
