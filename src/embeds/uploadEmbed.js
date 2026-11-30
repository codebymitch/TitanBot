// uploadEmbed.js
//
// New-video embed. Sidebar: blue. Same compact two-column layout as the live
// embeds for visual consistency.

import {
  EMBED_COLORS,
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
export function buildUploadEmbed(client, platform, data = {}) {
  const label = platformLabel(platform);
  const name = data.name || data.username || 'Unknown';
  const username = data.username ? String(data.username).replace(/^@/, '') : null;
  const fields = [];

  // Left column
  pushField(fields, 'Creator', name, true);
  pushField(fields, 'Uploaded', timeString(data.publishedAt || data.createdAt), true);

  // Right column
  pushField(fields, 'Username', username ? `@${username}` : null, true);
  pushField(fields, 'Views', data.views != null ? formatNumber(data.views) : null, true);

  // Video title — full-width, easy to read.
  const title = data.title && String(data.title).trim() ? String(data.title).trim() : null;
  pushField(fields, 'Video Title', title ? `**${title}**` : null, false);

  return buildEmbed({
    color: EMBED_COLORS.video,
    title: `NEW VIDEO ${platformEmoji(platform)}`,
    description: data.description && String(data.description).trim()
      ? String(data.description).trim()
      : null,
    url: data.url,
    thumbnail: data.thumbnail || data.avatar,
    fields,
    footer: notifyFooter(client),
    timestamp: true,
  });
}

export default buildUploadEmbed;
