// liveEmbed.js
//
// Live-started embed. Sidebar: vivid green. Compact two-column layout with a
// dedicated stream-title section and the streamer thumbnail in the top-right.

import {
  EMBED_COLORS,
  emojis,
  platformEmoji,
  platformLabel,
  notifyFooter,
} from '../config/notify.js';
import {
  buildEmbed,
  pushRow,
  pushField,
  timeString,
  formatNumber,
} from './embedUtils.js';

/**
 * @param {import('discord.js').Client} client
 * @param {'tiktok'} platform
 * @param {object} data
 * @returns {object} plain API embed
 */
export function buildLiveEmbed(client, platform, data = {}) {
  const label = platformLabel(platform);
  const name = data.name || data.username || 'Unknown';
  const username = data.username ? String(data.username).replace(/^@/, '') : null;
  const fields = [];

  // Two-column rows (left | right).
  pushRow(fields, 'Status', `${emojis.liveStarted} LIVE`, 'Platform', `${platformEmoji(platform)} ${label}`);
  pushRow(fields, 'Streamer', name, 'Username', username ? `@${username}` : null);
  pushRow(fields, 'Viewers', data.viewers != null ? formatNumber(data.viewers) : null, 'Started', timeString(data.startedAt));

  // Stream title — full-width, easy to read.
  const title = data.title && String(data.title).trim() ? String(data.title).trim() : null;
  pushField(fields, 'Stream Title', title ? `**${title}**` : null, false);

  const titleText = `${platformEmoji(platform)} ${name} is LIVE on ${label}!`;

  return buildEmbed({
    color: EMBED_COLORS.liveStart,
    title: titleText,
    description: 'Currently live',
    url: data.url,
    thumbnail: data.thumbnail || data.avatar,
    fields,
    footer: notifyFooter(client),
    timestamp: true,
  });
}

export default buildLiveEmbed;
