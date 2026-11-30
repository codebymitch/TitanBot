// uploadEmbed.js
//
// New-video embed. Sidebar: blue (#3498DB). Title carries the platform emoji.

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
 * @param {'tiktok'|'youtube'} platform
 * @param {object} data
 * @returns {object} plain API embed
 */
export function buildUploadEmbed(client, platform, data = {}) {
  const label = platformLabel(platform);
  const isYouTube = platform === 'youtube';

  const typeLabel = data.isShort ? `${label} Shorts` : label;
  const title = `${platformEmoji(platform)} New Video Uploaded on ${typeLabel}!`;

  const fields = [];
  if (isYouTube) {
    pushField(fields, 'Channel', data.name || data.channelId || 'Unknown', true);
    pushField(fields, 'Type', data.isShort ? 'Shorts' : 'Video', true);
    pushField(fields, 'Video', data.title || null, false);
  } else {
    pushField(fields, 'Creator', data.name || data.username || 'Unknown', true);
    pushField(fields, 'Username', data.username ? `@${data.username.replace(/^@/, '')}` : null, true);
  }

  pushField(fields, 'Uploaded', timeString(data.publishedAt || data.createdAt), true);
  pushField(fields, 'Views', data.views != null ? formatNumber(data.views) : null, true);

  return buildEmbed({
    color: EMBED_COLORS.video,
    title,
    description: data.description && String(data.description).trim() ? String(data.description).trim() : null,
    url: data.url,
    author: data.name ? { name: data.name, iconURL: data.avatar } : null,
    thumbnail: data.thumbnail,
    fields,
    footer: notifyFooter(client),
    timestamp: true,
  });
}

export default buildUploadEmbed;
