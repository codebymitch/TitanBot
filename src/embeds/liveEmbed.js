// liveEmbed.js
//
// Live-started embed. Sidebar: vivid green. Compact two-column layout with a
// dedicated title section, streamer thumbnail in the top-right corner.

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

  // Left column
  pushField(fields, 'Status', `${emojis.liveStarted} LIVE`, true);
  pushField(fields, 'Streamer', name, true);
  pushField(fields, 'Viewers', data.viewers != null ? formatNumber(data.viewers) : null, true);

  // Right column
  pushField(fields, 'Platform', `${platformEmoji(platform)} ${label}`, true);
  pushField(fields, 'Username', username ? `@${username}` : null, true);
  pushField(fields, 'Started', timeString(data.startedAt), true);

  // Stream title — full-width, easy to read.
  const title = data.title && String(data.title).trim() ? String(data.title).trim() : null;
  pushField(fields, 'Stream Title', title ? `**${title}**` : null, false);

  return buildEmbed({
    color: EMBED_COLORS.liveStart,
    title: `LIVE ON ${label.toUpperCase()} ${platformEmoji(platform)}`,
    description: 'Currently live',
    url: data.url,
    thumbnail: data.thumbnail || data.avatar,
    fields,
    footer: notifyFooter(client),
    timestamp: true,
  });
}

export default buildLiveEmbed;
