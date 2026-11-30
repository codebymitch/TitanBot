// endedEmbed.js
//
// Live-ended embed. Sidebar: red (#FF0000). Title carries the custom
// "live ended" status emoji + the platform emoji.

import {
  EMBED_COLORS,
  emojis,
  platformEmoji,
  platformLabel,
  notifyFooter,
  statusEmoji,
} from '../config/notify.js';
import {
  buildEmbed,
  pushField,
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
  const fields = [];

  pushField(fields, 'Status', `${emojis.liveEnded} STREAM ENDED`, true);
  pushField(fields, 'Platform', `${platformEmoji(platform)} ${label}`, true);
  pushField(fields, 'Streamer', name, true);
  pushField(fields, 'Username', data.username ? `@${data.username.replace(/^@/, '')}` : null, true);

  pushField(fields, 'Title', data.title || null, false);

  const duration = data.durationMs != null
    ? durationBetween(Date.now() - Number(data.durationMs), Date.now())
    : durationBetween(data.startedAt, data.endedAt || Date.now());
  pushField(fields, 'Duration', duration, true);

  pushField(fields, 'Max Viewers', data.maxViewers != null ? formatNumber(data.maxViewers) : null, true);
  pushField(fields, 'Total Viewers', data.totalViewers != null ? formatNumber(data.totalViewers) : null, true);

  return buildEmbed({
    color: EMBED_COLORS.liveEnd,
    title: `${statusEmoji('live_end')} ${platformEmoji(platform)} ${name} Stream Ended`,
    description: 'Stream has ended.',
    url: data.url,
    author: { name: `Live on ${label}`, iconURL: data.avatar },
    thumbnail: data.thumbnail || data.avatar,
    fields,
    footer: notifyFooter(client),
    timestamp: true,
  });
}

export default buildEndedEmbed;
