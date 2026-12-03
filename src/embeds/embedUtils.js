// embedUtils.js
//
// Shared primitives for building notification embeds.
//
// IMPORTANT: notification embeds are returned as PLAIN API embed objects (not
// EmbedBuilder instances). The bot globally patches EmbedBuilder in
// utils/embeds.js — that patch strips Unicode emoji and drops non-"important"
// footers, which would break the "Powered by ..." footer and the custom emoji
// titles required by the notification spec. Returning plain objects bypasses
// the patch entirely.

import { ButtonStyle, ComponentType } from 'discord.js';

const LIMITS = {
  title: 256,
  description: 4096,
  fieldName: 256,
  fieldValue: 1024,
  footer: 2048,
  authorName: 256,
  buttonLabel: 80,
};

/** Trim a value to a Discord embed limit, appending an ellipsis when cut. */
export function truncate(value, max) {
  const text = value == null ? '' : String(value);
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1))}…`;
}

/** Only allow http(s) URLs — protects against malformed provider data. */
export function safeUrl(url) {
  if (typeof url !== 'string' || !url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Convert epoch seconds / epoch ms / ISO string / Date into epoch ms. */
export function toMs(value) {
  if (value == null) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e11 ? value * 1000 : value;
  }
  if (typeof value === 'string' && value.trim()) {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric < 1e11 ? numeric * 1000 : numeric;
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

/** Discord relative timestamp ("2 minutes ago"). */
export function relativeTime(value) {
  const ms = toMs(value);
  return ms ? `<t:${Math.floor(ms / 1000)}:R>` : null;
}

/** Discord full timestamp. */
export function fullTime(value) {
  const ms = toMs(value);
  return ms ? `<t:${Math.floor(ms / 1000)}:F>` : null;
}

/** Combined "relative (full)" string, or null when unknown. */
export function timeString(value) {
  const ms = toMs(value);
  if (!ms) return null;
  const epoch = Math.floor(ms / 1000);
  return `<t:${epoch}:R> (<t:${epoch}:F>)`;
}

/** Human friendly duration ("1h 2m 3s"). */
export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (seconds > 0 || parts.length === 0) parts.push(`${seconds}s`);
  return parts.join(' ');
}

/** Duration between two points in time, or null. */
export function durationBetween(startValue, endValue = Date.now()) {
  const start = toMs(startValue);
  const end = toMs(endValue);
  if (!start || !end || end < start) return null;
  return formatDuration(end - start);
}

/** Locale number formatting ("1,234,567"). */
export function formatNumber(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return num.toLocaleString('en-US');
}

/**
 * Build a plain API embed object, dropping empty/invalid parts.
 * @returns {object}
 */
export function buildEmbed({
  color,
  title,
  description,
  url,
  thumbnail,
  image,
  fields = [],
  footer,
  timestamp = true,
  author = null,
} = {}) {
  const embed = {};

  if (title) embed.title = truncate(title, LIMITS.title);
  if (description) embed.description = truncate(description, LIMITS.description);
  if (typeof color === 'number') embed.color = color;

  const safeEmbedUrl = safeUrl(url);
  if (safeEmbedUrl) embed.url = safeEmbedUrl;

  if (author && author.name) {
    embed.author = { name: truncate(author.name, LIMITS.authorName) };
    const icon = safeUrl(author.iconURL);
    if (icon) embed.author.iconURL = icon;
    const authorUrl = safeUrl(author.url);
    if (authorUrl) embed.author.url = authorUrl;
  }

  const thumb = safeUrl(thumbnail);
  if (thumb) embed.thumbnail = { url: thumb };
  const img = safeUrl(image);
  if (img) embed.image = { url: img };

  const cleanFields = fields
    .filter((field) => field && field.name && field.value != null && String(field.value).trim() !== '')
    .slice(0, 25)
    .map((field) => ({
      name: truncate(field.name, LIMITS.fieldName),
      value: truncate(field.value, LIMITS.fieldValue),
      inline: Boolean(field.inline),
    }));
  if (cleanFields.length > 0) embed.fields = cleanFields;

  if (footer) embed.footer = { text: truncate(footer, LIMITS.footer) };
  if (timestamp) embed.timestamp = new Date().toISOString();

  return embed;
}

/** Push a field only when the value is present and non-empty. */
export function pushField(list, name, value, inline = true) {
  if (value == null) return;
  const text = String(value).trim();
  if (!text) return;
  list.push({ name, value: text, inline });
}

/**
 * Push an invisible spacer field. Discord packs consecutive inline fields into
 * rows of 3, so inserting a spacer after every pair forces a clean 2-column
 * layout instead of 3 columns or a single stacked column.
 */
export function pushSpacer(list) {
  const zwsp = '\u200b';
  list.push({ name: zwsp, value: zwsp, inline: true });
}

/**
 * Push a two-column row: a left field and a right field, followed by a spacer
 * so Discord renders them side by side. Either side may be null/empty and will
 * be skipped (the spacer keeps the remaining field on its own row).
 */
export function pushRow(list, leftName, leftValue, rightName, rightValue) {
  const hadLeft = leftValue != null && String(leftValue).trim() !== '';
  const hadRight = rightValue != null && String(rightValue).trim() !== '';
  if (!hadLeft && !hadRight) return;
  if (hadLeft) pushField(list, leftName, leftValue, true);
  if (hadRight) pushField(list, rightName, rightValue, true);
  pushSpacer(list);
}

/** Build a "link" style button row (no interaction handler required). */
export function linkButtonRow(label, url) {
  const safe = safeUrl(url);
  if (!safe) return null;
  return {
    type: ComponentType.ActionRow,
    components: [
      {
        type: ComponentType.Button,
        style: ButtonStyle.Link,
        label: truncate(label, LIMITS.buttonLabel),
        url: safe,
      },
    ],
  };
}

export default {
  truncate,
  safeUrl,
  toMs,
  relativeTime,
  fullTime,
  timeString,
  formatDuration,
  durationBetween,
  formatNumber,
  buildEmbed,
  pushField,
  pushSpacer,
  pushRow,
  linkButtonRow,
};
