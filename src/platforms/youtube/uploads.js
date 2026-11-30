// platforms/youtube/uploads.js
//
// Collects and normalises a channel's latest uploads. Uses the public Atom feed
// for detection (always available) and the Data API (when a key is present) to
// enrich each video with view counts, duration and Shorts detection.

import { fetchChannelFeed, fetchVideoDetails, hasApiKey } from './api.js';

/**
 * @param {string} channelId
 * @param {{ limit?: number, meta?: { displayName?: string|null, avatar?: string|null } }} [options]
 * @returns {Promise<Array<object>>} newest first
 */
export async function collectUploads(channelId, { limit = 10, meta = {} } = {}) {
  const entries = await fetchChannelFeed(channelId);
  if (entries.length === 0) return [];

  const enriched = hasApiKey()
    ? await fetchVideoDetails(entries.map((entry) => entry.videoId))
    : [];
  const detailsById = new Map(enriched.map((video) => [video.videoId, video]));

  const items = entries.map((entry) => {
    const details = detailsById.get(entry.videoId);
    return {
      videoId: entry.videoId,
      name: meta.displayName || details?.channelTitle || entry.author || channelId,
      channelId,
      title: details?.title || entry.title || null,
      description: details?.description || entry.description || null,
      thumbnail: details?.thumbnail || entry.thumbnail || null,
      avatar: meta.avatar || null,
      publishedAt: details?.publishedAt || entry.published || null,
      views: details?.viewCount ?? null,
      durationSec: details?.durationSec ?? null,
      isShort: details?.isShort ?? false,
      // Without the Data API we can't distinguish a live entry from a normal
      // upload; treat it as a regular video (documented limitation).
      isLive: details?.isLive ?? false,
      url: entry.url || `https://www.youtube.com/watch?v=${entry.videoId}`,
    };
  });

  // Live streams are reported by the live system, not as "new video".
  return items.filter((item) => !item.isLive).slice(0, limit);
}

export default collectUploads;
