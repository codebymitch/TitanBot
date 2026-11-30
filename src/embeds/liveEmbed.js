// liveEmbed.js
//
// Live-started embed. Sidebar: green (#00FF00). Title carries the custom
// "live started" status emoji + the platform emoji.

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
  timeString,
  formatNumber,
} from './embedUtils.js';

/**
 * @param {import('discord.js').Client} client
 * @param {'tiktok'|'youtube'} platform
 * @param {object} data
 * @returns {object} plain API embed
 */
export function buildLiveEmbed(client, platform, data = {}) {
  const label = platformLabel(platform);
  const name = data.name || data.username || data.channelId || 'Unknown';
  const fields = [];

  const isYouTube = platform === 'youtube';

  pushField(fields, 'Status', `${emojis.liveStarted} LIVE`, true);
  pushField(fields, 'Platform', `${platformEmoji(platform)} ${label}`, true);

  if (isYouTube) {
    pushField(fields, 'Channel', name, true);
    pushField(fields, 'Channel ID', data.channelId ? `\`${data.channelId}\`` : null, true);
  } else {
    pushField(fields, 'Streamer', name, true);
    pushField(fields, 'Username', data.username ? `@${data.username.replace(/^@/, '')}` : null, true);
  }

  pushField(fields, 'Started', timeString(data.startedAt), true);
  pushField(
    fields,
    isYouTube ? 'Concurrent Viewers' : 'Viewers',
    data.viewers != null ? formatNumber(data.viewers) : null,
    true,
  );
  pushField(fields, 'Title', data.title || null, false);

  return buildEmbed({
    color: EMBED_COLORS.liveStart,
    title: `${statusEmoji('live_start')} ${platformEmoji(platform)} ${name} is LIVE on ${label}!`,
    description: 'Currently live',
    url: data.url,
    author: data.name ? { name: `Live on ${label}`, iconURL: data.avatar } : null,
    thumbnail: data.thumbnail || data.avatar,
    fields,
    footer: notifyFooter(client),
    timestamp: true,
  });
}

export default buildLiveEmbed;
