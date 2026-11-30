// endedEmbed.js
//
// Live-ended embed. Sidebar: red. Mirrors the live-started layout for a
// consistent look, with duration and peak viewer stats added.

import {
  EMBED_COLORS,
  emojis,
  platformEmoji,
  platformLabel,
  notifyFooter,
} from '../config/notify.js';
import {
  buildEmbed,
  pushField,
  timeString,
  durationBetween,
  formatNumber,
} from './embedUtils.js';

/**
 * @param {import('discord.js').Client} client
 * @param {'tiktok'} platform
 * @param {object} data
 * @returns {object} plain API embed
 */
export function buildEndedEmbed(client, platform, data = {}) {
  const label = platformLabel(platform);
  const name = data.name || data.username || 'Unknown';
  const username = data.username ? String(data.username).replace(/^@/, '') : null;
  const fields = [];

  // Left column
  pushField(fields, 'Status', `${emojis.liveEnded} STREAM ENDED`, true);
  pushField(fields, 'Streamer', name, true);

  const duration = data.durationMs != null
    ? durationBetween(Date.now() - Number(data.durationMs), Date.now())
    : durationBetween(data.startedAt, data.endedAt || Date.now());
  pushField(fields, 'Duration', duration, true);

  // Right column
  pushField(fields, 'Platform', `${platformEmoji(platform)} ${label}`, true);
  pushField(fields, 'Username', username ? `@${username}` : null, true);
  pushField(fields, 'Ended', timeString(data.endedAt || Date.now()), true);

  // Stream title — full-width, easy to read.
  const title = data.title && String(data.title).trim() ? String(data.title).trim() : null;
  pushField(fields, 'Stream Title', title ? `**${title}**` : null, false);

  // Viewer stats.
  pushField(fields, 'Peak Viewers', data.maxViewers != null ? formatNumber(data.maxViewers) : null, true);
  pushField(fields, 'Total Viewers', data.totalViewers != null ? formatNumber(data.totalViewers) : null, true);

  return buildEmbed({
    color: EMBED_COLORS.liveEnd,
    title: `STREAM ENDED ${platformEmoji(platform)}`,
    description: 'Stream has ended.',
    url: data.url,
    thumbnail: data.thumbnail || data.avatar,
    fields,
    footer: notifyFooter(client),
    timestamp: true,
  });
}

export default buildEndedEmbed;
