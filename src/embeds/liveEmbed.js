// liveEmbed.js
//
// Live-started embed. Sidebar: vivid green. Single-column layout with a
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
export function buildLiveEmbed(client, platform, data = {}) {
  const label = platformLabel(platform);
  const name = data.name || data.username || 'Unknown';
  const username = data.username ? String(data.username).replace(/^@/, '') : null;
  const viewers = data.viewers != null ? formatNumber(data.viewers) : null;
  const totalViewers = data.totalViewers != null ? formatNumber(data.totalViewers) : null;
  const started = relativeTime(data.startedAt);
  const fields = [];

  pushField(fields, 'Status', `${emojis.liveStarted} **LIVE**`, false);
  pushField(fields, 'Streamer', `**${name}**`, false);
  pushField(fields, 'Viewers', viewers ? `**${viewers}**` : null, false);
  pushField(fields, 'Total Viewers', totalViewers ? `**${totalViewers}**` : null, false);
  pushField(fields, 'Platform', `**${platformEmoji(platform)} ${label}**`, false);
  pushField(fields, 'Username', username ? `**@${username}**` : null, false);
  pushField(fields, 'Started', started, false);

  // Stream title — full-width, easy to read.
  const title = data.title && String(data.title).trim() ? String(data.title).trim() : null;
  pushField(fields, 'Stream Title', title ? `**${title}**` : null, false);

  const titleText = `${platformEmoji(platform)} ${name} is LIVE on ${label}!`;

  return buildEmbed({
    color: EMBED_COLORS.liveStart,
    title: titleText,
    description: '**Currently live**',
    url: data.url,
    thumbnail: data.thumbnail || data.avatar,
    fields,
    footer: notifyFooter(client),
    timestamp: true,
  });
}

export default buildLiveEmbed;
