// utils/notifyCommands.js
//
// Shared helpers for the /notify slash commands: permission guard, consistent
// ephemeral replies, platform/event choice builders and input parsing.
//
// Kept outside src/commands so the recursive command loader does not try to
// register it as a command.

import { MessageFlags } from 'discord.js';

import { InteractionHelper } from './interactionHelper.js';
import { successEmbed, infoEmbed, warningEmbed } from './embeds.js';
import { ensureNotifyManager } from './notifyAccess.js';
import {
  EVENT_KEYS,
  EVENT_META,
  PLATFORMS,
  MENTION_TYPES,
  platformLabel,
} from '../config/notify.js';

export const EPHEMERAL = { flags: MessageFlags.Ephemeral };

/** Access guard — replies + returns false when the member may not manage notify. */
export async function guardNotify(interaction, client) {
  return ensureNotifyManager(interaction, client);
}

/** Defer ephemerally (idempotent — safe to call once at the top of execute). */
export async function defer(interaction) {
  return InteractionHelper.safeDefer(interaction, EPHEMERAL);
}

export async function replySuccess(interaction, title, body = '') {
  await InteractionHelper.safeReply(interaction, { embeds: [successEmbed(title, body)], ...EPHEMERAL });
}

export async function replyInfo(interaction, title, body = '') {
  await InteractionHelper.safeReply(interaction, { embeds: [infoEmbed(title, body)], ...EPHEMERAL });
}

export async function replyWarning(interaction, title, body = '') {
  await InteractionHelper.safeReply(interaction, { embeds: [warningEmbed(title, body)], ...EPHEMERAL });
}

/** Send an arbitrary embed (plain object or EmbedBuilder) ephemerally. */
export async function replyEmbed(interaction, embed) {
  await InteractionHelper.safeReply(interaction, { embeds: [embed], ...EPHEMERAL });
}

export const PLATFORM_CHOICES = [
  { name: 'TikTok', value: 'tiktok' },
  { name: 'YouTube', value: 'youtube' },
];

/** Event choices (optionally with an "All events" entry) for select options. */
export function buildEventChoices({ includeAll = false } = {}) {
  const choices = EVENT_KEYS.map((key) => ({ name: EVENT_META[key].label, value: key }));
  if (includeAll) choices.unshift({ name: 'All events', value: 'all' });
  return choices;
}

/** Expand a choice value ("all" or a single event key) into event keys. */
export function resolveEventKeys(value) {
  if (value === 'all') return [...EVENT_KEYS];
  return EVENT_KEYS.includes(value) ? [value] : [];
}

export const MENTION_CHOICES = [
  { name: 'No mention', value: 'none' },
  { name: '@everyone', value: 'everyone' },
  { name: '@here', value: 'here' },
  { name: 'Custom role', value: 'role' },
];

export { PLATFORMS, EVENT_KEYS, EVENT_META, MENTION_TYPES, platformLabel };

/** Strip a leading @ and surrounding whitespace from a TikTok username. */
export function normalizeTikTokUsername(input) {
  return String(input || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?tiktok\.com\/@?/i, '')
    .replace(/^@/, '')
    .split(/[/?#]/)[0]
    .trim();
}

/** Extract a YouTube channel id / handle / URL from raw user input. */
export function normalizeYouTubeInput(input) {
  const raw = String(input || '').trim();
  if (!raw) return { channelId: null, handle: null };
  if (/^UC[\w-]{20,}$/.test(raw)) return { channelId: raw, handle: null };

  const atMatch = raw.match(/@[\w.-]+/);
  if (atMatch) return { channelId: null, handle: atMatch[0] };

  const channelMatch = raw.match(/channel\/(UC[\w-]+)/i);
  if (channelMatch) return { channelId: channelMatch[1], handle: null };

  return { channelId: null, handle: raw };
}

/** A tidy text badge for a toggle state (Unicode emoji get stripped by the embed layer). */
export function boolBadge(enabled) {
  return enabled ? '`ON`' : '`OFF`';
}
