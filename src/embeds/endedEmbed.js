// endedEmbed.js
//
// Live-ended embed. Sidebar: red, with stream totals and the observed peak.

import {
  EMBED_COLORS,
  emojis,
  platformEmoji,
  notifyFooter,
} from '../config/notify.js';
import {
  buildEmbed,
  pushField,
  relativeTime,
  formatNumber,
} from './embedUtils.js';

/**
 * @param {import('discord.js').Client} client
 * @param {'tiktok'} platform
 * @param {object} data
 * @returns {object} plain API embed
 */
export function buildEndedEmbed(client, platform, data = {}) {
  const name = data.name || data.username || 'Unknown';
  const titleName = String(name).replace(/^\s*STREAM\s+ENDED\s+/i, '').trim() || String(name);
  const username = data.username ? String(data.username).replace(/^@/, '') : null;
  const fields = [];

  const endedAt = data.endedAt || Date.now();
  const endedRelativeTime = relativeTime(endedAt);

  pushField(fields, 'Status', `${emojis.liveEnded} **STREAM ENDED**`, false);
  pushField(fields, 'Streamer', username ? `@${username}` : name, false);
  pushField(fields, 'Total Viewers', data.totalViewers != null ? formatNumber(data.totalViewers) : null, false);
  pushField(fields, 'Ended', endedRelativeTime, false);

  // Stream title — full-width, easy to read.
  const title = data.title && String(data.title).trim() ? String(data.title).trim() : null;
  pushField(fields, 'Stream Title', title ? `**${title}**` : null, false);

  // Peak viewers is the highest concurrent count observed while polling.
  pushField(fields, 'Peak Viewers', data.maxViewers != null ? formatNumber(data.maxViewers) : null, false);

  return buildEmbed({
    color: EMBED_COLORS.liveEnd,
    title: `${platformEmoji(platform)} ${titleName} Stream Ended`,
    description: '**Stream has ended.**',
    url: data.url,
    thumbnail: data.thumbnail || data.avatar,
    fields,
    footer: notifyFooter(client),
    timestamp: true,
  });
}

export default buildEndedEmbed;
