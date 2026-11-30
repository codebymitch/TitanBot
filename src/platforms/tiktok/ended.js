// platforms/tiktok/ended.js
//
// Builds the payload for the TikTok "stream ended" embed from the persisted
// live state. Statistics are only shown when the provider actually reported
// them (peak viewers is tracked across checks; total viewers is provider-only).

/**
 * @param {string} username
 * @param {object} prev  last known live state for the creator
 * @returns {object|null}
 */
export function buildEndedData(username, prev = {}) {
  if (!prev || !prev.isLive) return null;

  const startedAt = prev.liveStartedAt || prev.startedAt || null;
  const endedAt = Date.now();

  return {
    name: prev.displayName || username,
    username,
    title: prev.title || null,
    url: prev.url || `https://www.tiktok.com/@${username}`,
    thumbnail: prev.thumbnail || prev.avatar || null,
    avatar: prev.avatar || null,
    startedAt,
    endedAt,
    durationMs: startedAt ? Math.max(0, endedAt - Number(startedAt)) : null,
    maxViewers: prev.peakViewers ?? prev.viewers ?? null,
    totalViewers: prev.totalViewers ?? null,
  };
}

export default buildEndedData;
