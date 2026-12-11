// handlers/notificationHandler.js
//
// The heart of the TikTok notification system: a single scheduler
// that wakes up on a fixed tick, decides which guilds are "due" for a poll,
// runs the per-platform monitors, persists the resulting state (dedup +
// restart safety) and delivers the resulting notifications to Discord.
//
// Design notes
// ------------
// * One timer drives every guild. Each guild has its own configurable interval;
//   the tick merely decides who is due, so many guilds/platforms stay in sync
//   without spawning a timer per source.
// * State is persisted to the store *before* delivery, so a transient send
//   failure can never cause a duplicate notification on the next tick.
// * Notifications are sent as plain API embeds (see embeds/embedUtils.js) to
//   keep the custom emoji + "Powered by" footer intact.
// * Every network/DB call is wrapped so the tick can never throw.

import { logger } from '../utils/logger.js';
import { runSafeTask, handleTaskError } from '../utils/errorHandler.js';
import { areEmojisAvailable } from '../config/emojis.js';
import {
  SCHEDULER_TICK_MS,
  EVENT_META,
  EVENT_KEYS,
  platformLabel,
  buildMentionString,
  isEventEnabled,
} from '../config/notify.js';
import {
  getNotifyConfig,
  getNotifySources,
  getNotifyState,
  saveNotifyState,
} from '../database/database.js';
import { checkTikTokSource } from '../platforms/tiktok/monitor.js';
import { buildLiveEmbed } from '../embeds/liveEmbed.js';
import { buildEndedEmbed } from '../embeds/endedEmbed.js';
import { buildUploadEmbed } from '../embeds/uploadEmbed.js';
import { linkButtonRow } from '../embeds/embedUtils.js';

/** Delay between two outgoing notifications (ms) to stay clear of rate limits. */
const DISPATCH_GAP_MS = 350;

/** Per-event embed builder + notification button label. */
const EMBED_BUILDERS = {
  tiktokLive: (client, data) => buildLiveEmbed(client, 'tiktok', data),
  tiktokEnded: (client, data) => buildEndedEmbed(client, 'tiktok', data),
  tiktokVideo: (client, data) => buildUploadEmbed(client, 'tiktok', data),
};

const WATCH_LABELS = {
  tiktok: 'Watch on TikTok',
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Resolve the notification channel, tolerating cache misses. */
async function resolveNotifyChannel(client, channelId) {
  if (!channelId) return null;
  try {
    const channel = client.channels.cache.get(channelId)
      || (await client.channels.fetch(channelId).catch(() => null));
    if (!channel) return null;
    if (typeof channel.send !== 'function') return null;
    return channel;
  } catch (error) {
    logger.warn(`[notify] Failed to resolve channel ${channelId}: ${error.message}`);
    return null;
  }
}

/** Fallback "watch" URL when the provider did not supply one. */
function resolveWatchUrl(platform, data) {
  if (data?.url) return data.url;
  if (platform === 'tiktok' && data?.username) {
    return `https://www.tiktok.com/@${String(data.username).replace(/^@/, '')}`;
  }
  return null;
}

/** Build the embed + button for a normalised event. */
function buildEventContent(client, event) {
  const builder = EMBED_BUILDERS[event.eventKey];
  if (!builder) return null;

  const platform = EVENT_META[event.eventKey]?.platform || event.platform;
  const embed = builder(client, event.data || {});

  const url = resolveWatchUrl(platform, event.data);
  const button = linkButtonRow(WATCH_LABELS[platform] || 'Watch Now', url);

  return { embed, button, platform };
}

/** Matches the mention tokens we may send, so we can whitelist exactly those. */
const ROLE_MENTION_RE = /<@&(\d{17,20})>/g;
const USER_MENTION_RE = /<@!?(\d{17,20})>/g;
const EVERYONE_MENTION_RE = /(?<![\w@])@(everyone|here)\b/;

/**
 * Whitelist every mention token actually present in the outgoing content.
 *
 * Discord suppresses any mention that is not listed in `allowedMentions`. The
 * previous code only derived that list from the `/notify mention` preset, so a
 * tag typed straight into the custom `/notify message` text (e.g. the documented
 * "@here OWNER LIVE NIH!") rendered as plain text and never pinged. Building the
 * whitelist from the final content keeps every tag that is really sent active —
 * this also covers the preset, since its mention is part of the content too.
 */
function buildAllowedMentions(content) {
  const text = String(content || '');
  const allowedMentions = { parse: [] };

  if (EVERYONE_MENTION_RE.test(text)) {
    allowedMentions.parse.push('everyone');
  }

  const roles = [...text.matchAll(ROLE_MENTION_RE)].map((match) => match[1]);
  if (roles.length > 0) allowedMentions.roles = [...new Set(roles)];

  const users = [...text.matchAll(USER_MENTION_RE)].map((match) => match[1]);
  if (users.length > 0) allowedMentions.users = [...new Set(users)];

  return allowedMentions;
}

/**
 * Compute the mention prefix + custom message + allowedMentions for an event.
 * @param {object} config
 * @param {string} eventKey
 * @param {string|null} [messageOverride]  per-streamer message; falls back to the
 *   guild-wide `config.messages[eventKey]` when null/undefined.
 */
function buildMessagePayload(config, eventKey, messageOverride = null) {
  const mentionType = config.mention?.[eventKey] || 'none';
  const mentionRoleId = config.mentionRoles?.[eventKey] || null;
  const mentionUserId = config.mentionUsers?.[eventKey] || null;
  const mention = buildMentionString(mentionType, mentionRoleId, mentionUserId);
  const custom = messageOverride != null && String(messageOverride).trim()
    ? String(messageOverride).trim()
    : String(config.messages?.[eventKey] || '').trim();

  const content = [mention, custom].filter(Boolean).join(' ').trim();

  return { content: content || undefined, allowedMentions: buildAllowedMentions(content) };
}

/**
 * Edit the message a live alert was originally posted as — used to turn that
 * message into the "stream ended" card instead of posting a second message.
 * Returns the edited message, or null when the original can no longer be edited
 * (deleted message, missing permissions, channel gone).
 */
async function editExistingMessage(client, ref, embed) {
  try {
    const channel = await resolveNotifyChannel(client, ref.channelId);
    if (!channel || typeof channel.messages?.fetch !== 'function') return null;
    const message = await channel.messages.fetch(ref.messageId).catch(() => null);
    if (!message) return null;
    return await message.edit({ embeds: [embed], components: [] });
  } catch (error) {
    logger.warn(`[notify] Failed to edit message ${ref.messageId}: ${error.message}`);
    return null;
  }
}

/**
 * Deliver a single event to a guild's notification channel.
 * @param {object} options
 * @param {object} options.emojiStatus  result of areEmojisAvailable(client)
 * @param {boolean} [options.force]     ignore the per-event enabled toggle (used by /notify test)
 * @param {string} [options.channelId]  per-source target channel; falls back to config.channelId
 * @param {string} [options.message]    per-source custom message; falls back to config.messages
 * @returns {Promise<object|false>}  the sent/edited Discord message, or false on failure
 */
export async function deliverEvent(client, guildId, config, event, { emojiStatus, force = false, channelId = null, message = null } = {}) {
  // A live message must still be updated to "ended" even when standalone end
  // notifications are disabled. This is a lifecycle update, not a new alert.
  if (!force && !isEventEnabled(config, event.eventKey) && !event.editRef?.messageId) {
    return false;
  }

  const content = buildEventContent(client, event);
  if (!content) {
    logger.warn(`[notify] Guild ${guildId}: no embed builder for event ${event.eventKey}.`);
    return false;
  }

  if (emojiStatus && !emojiStatus.available) {
    logger.error(
      `[notify] Guild ${guildId}: custom emoji unavailable (${emojiStatus.missing.join(', ')}). ` +
        'Notification will render raw names until the emoji are uploaded / application emoji are added.',
    );
  }

  // When this event closes out a live stream we still have the original live
  // message: edit its embed in place instead of posting a second message.
  if (event.editRef?.messageId) {
    const edited = await editExistingMessage(client, event.editRef, content.embed);
    if (edited) {
      logger.info(`[notify] Edited ${event.eventKey} message for guild ${guildId}.`);
      return edited;
    }
    logger.warn(
      `[notify] Guild ${guildId}: could not edit the original live message for ${event.eventKey}; will retry.`,
    );
    return false;
  }

  const targetChannelId = channelId || config.channelId;
  const channel = await resolveNotifyChannel(client, targetChannelId);
  if (!channel) {
    logger.warn(
      `[notify] Guild ${guildId}: notification channel ${targetChannelId || '(unset)'} is missing; skipping ${event.eventKey}.`,
    );
    return false;
  }

  const payload = buildMessagePayload(config, event.eventKey, message);
  const components = content.button ? [content.button] : [];

  try {
    const sent = await channel.send({
      content: payload.content,
      embeds: [content.embed],
      components,
      allowedMentions: payload.allowedMentions,
    });
    logger.info(`[notify] Sent ${event.eventKey} for guild ${guildId}.`);
    return sent;
  } catch (error) {
    handleTaskError('notify_deliver', error, { guildId, eventKey: event.eventKey });
    return false;
  }
}

/**
 * Run a single monitoring pass for one guild, persist any state change, then
 * deliver the events that were produced. Never throws.
 */
export async function runGuildCheck(client, guildId, { emojiStatus } = {}) {
  const config = await getNotifyConfig(client, guildId);
  if (!config.enabled) return { checked: 0, delivered: 0 };

  const sources = await getNotifySources(client, guildId);
  const state = await getNotifyState(client, guildId);

  const nextState = {
    tiktok: { ...state.tiktok },
  };

  // Keep the originating username with each event so a delivered live alert can
  // be linked back to its source — its message is edited when the stream ends.
  const pending = [];
  let checked = 0;

  if (config.platforms.tiktok && sources.tiktok.length > 0) {
    for (const source of sources.tiktok) {
      // Every streamer can target its own channel; fall back to the guild-wide
      // one. A source with nowhere to post is skipped entirely and its state is
      // left untouched, so assigning a channel later still fires its first
      // "live" alert instead of being swallowed as already-seen.
      const targetChannelId = source.channelId || config.channelId;
      if (!targetChannelId) continue;
      checked += 1;
      try {
        const previousState = nextState.tiktok[source.username] || null;
        const result = await checkTikTokSource(client, source, nextState);
        if (result?.nextState) {
          nextState.tiktok[source.username] = result.nextState;
        }
        if (Array.isArray(result?.events)) {
          for (const event of result.events) {
            pending.push({
              sourceUsername: source.username,
              targetChannelId,
              sourceMessage: source.message ?? null,
              event,
              previousState: event.eventKey === 'tiktokEnded' ? previousState : null,
              completedState: event.eventKey === 'tiktokEnded' ? result.nextState : null,
            });
          }
        }
      } catch (error) {
        logger.warn(`[notify] TikTok check failed for ${source.username}: ${error.message}`);
      }
    }
  }

  // Keep the live state and original message reference until Discord confirms
  // the edit. If delivery fails or the process stops, the next poll retries it.
  for (const item of pending) {
    if (item.event.eventKey !== 'tiktokEnded' || !item.previousState?.isLive) continue;
    const current = nextState.tiktok[item.sourceUsername] || {};
    nextState.tiktok[item.sourceUsername] = {
      ...current,
      isLive: true,
      pendingOffline: true,
      liveStartedAt: item.previousState.liveStartedAt ?? item.previousState.startedAt ?? null,
      liveId: item.previousState.liveId ?? null,
      viewers: item.previousState.viewers ?? null,
      peakViewers: item.previousState.peakViewers ?? null,
      totalViewers: item.previousState.totalViewers ?? null,
      liveMessageId: item.previousState.liveMessageId ?? null,
      liveChannelId: item.previousState.liveChannelId ?? null,
    };
  }

  // Persist state BEFORE delivery so a failed send can never duplicate.
  await saveNotifyState(client, guildId, nextState);

  let delivered = 0;
  let refsChanged = false;

  for (const { sourceUsername, targetChannelId, sourceMessage, event, completedState } of pending) {
    // eslint-disable-next-line no-await-in-loop
    const sent = await deliverEvent(client, guildId, config, event, { emojiStatus, channelId: targetChannelId, message: sourceMessage });
    if (sent) {
      delivered += 1;
      if (event.eventKey === 'tiktokEnded' && completedState) {
        nextState.tiktok[sourceUsername] = completedState;
        refsChanged = true;
      }
      // Remember where the live alert landed so the "ended" alert can edit it.
      if (event.eventKey === 'tiktokLive' && sent.id) {
        const entry = nextState.tiktok[sourceUsername];
        if (entry) {
          entry.liveMessageId = sent.id;
          entry.liveChannelId = sent.channelId || sent.channel?.id || targetChannelId;
          refsChanged = true;
        }
      }
    } else if (event.eventKey === 'tiktokLive') {
      // The "live" state is persisted before delivery (to guarantee no
      // duplicates), so a failed send would otherwise mark the stream as already
      // alerted and the alert would be lost for the whole stream. Roll the live
      // flag back so the next tick re-detects the transition and retries, while
      // keeping the original start time.
      const entry = nextState.tiktok[sourceUsername];
      if (entry) {
        entry.isLive = false;
        entry.pendingOffline = false;
        refsChanged = true;
      }
      logger.warn(
        `[notify] Guild ${guildId}: live alert for @${sourceUsername} could not be delivered; will retry on the next check.`,
      );
    } else if (
      event.eventKey === 'tiktokEnded'
      && completedState
      && !isEventEnabled(config, event.eventKey)
      && !event.editRef?.messageId
    ) {
      // No end alert was requested and there is no live message to update.
      nextState.tiktok[sourceUsername] = completedState;
      refsChanged = true;
    }
    if (pending.length > 1) await sleep(DISPATCH_GAP_MS);
  }

  if (refsChanged) await saveNotifyState(client, guildId, nextState);

  return { checked, delivered };
}

/** One scheduler tick: poll every guild that is currently due. */
export async function runNotifyTick(client) {
  if (!client?.isReady?.()) return;

  if (client.notifyInFlight) {
    logger.debug?.('[notify] Previous tick still running; skipping this tick.');
    return;
  }
  client.notifyInFlight = true;

  const startedAt = Date.now();
  const emojiStatus = areEmojisAvailable(client);
  let guildsChecked = 0;
  let totalDelivered = 0;

  try {
    const lastCheck = client.notifyLastCheck instanceof Map ? client.notifyLastCheck : new Map();
    client.notifyLastCheck = lastCheck;

    for (const guildId of client.guilds.cache.keys()) {
      // eslint-disable-next-line no-await-in-loop
      const config = await getNotifyConfig(client, guildId);
      if (!config.enabled) continue;

      const intervalMs = Math.max(60, Number(config.intervalSec) || 60) * 1000;
      const last = lastCheck.get(guildId) || 0;
      if (Date.now() - last < intervalMs) continue;

      lastCheck.set(guildId, Date.now());
      guildsChecked += 1;

      try {
        // eslint-disable-next-line no-await-in-loop
        const result = await runGuildCheck(client, guildId, { emojiStatus });
        totalDelivered += result?.delivered || 0;
      } catch (error) {
        handleTaskError('notify_guild_check', error, { guildId });
      }
    }
  } catch (error) {
    handleTaskError('notify_tick', error);
  } finally {
    client.notifyInFlight = false;
    if (guildsChecked > 0) {
      logger.debug?.(
        `[notify] Tick finished: ${guildsChecked} guild(s), ${totalDelivered} notification(s) in ${Date.now() - startedAt}ms.`,
      );
    }
  }
}

/** Start the notification scheduler (idempotent). */
export function startNotifyMonitor(client) {
  if (client.notifyMonitorTimer) return;

  client.notifyLastCheck = new Map();
  client.notifyInFlight = false;

  const task = runSafeTask('notify_monitor', () => runNotifyTick(client));
  client.notifyMonitorTimer = setInterval(task, SCHEDULER_TICK_MS);

  // Kick off an initial pass shortly after startup (restart-safe catch-up),
  // but never block the ready event.
  setTimeout(task, 5_000);

  logger.info(`[notify] Monitor started (tick every ${SCHEDULER_TICK_MS / 1000}s).`);
  return client.notifyMonitorTimer;
}

/** Stop the notification scheduler (idempotent). */
export function stopNotifyMonitor(client) {
  if (client?.notifyMonitorTimer) {
    clearInterval(client.notifyMonitorTimer);
    client.notifyMonitorTimer = null;
    logger.info('[notify] Monitor stopped.');
  }
}

/** Current custom-emoji availability, for /notify status + /notify test. */
export function getEmojiStatus(client) {
  return areEmojisAvailable(client);
}

// ---------------------------------------------------------------------------
// Sample data (used by /notify test to preview the embed design)
// ---------------------------------------------------------------------------

const SAMPLE_URLS = {
  tiktok: 'https://www.tiktok.com/@tiktok',
};

/** Build representative sample data for a given event key. */
export function sampleEventData(eventKey) {
  const meta = EVENT_META[eventKey];
  if (!meta) return null;

  const now = Date.now();
  const platform = meta.platform;
  const label = platformLabel(platform);

  if (meta.type === 'live_start') {
    return {
      name: 'Sample Streamer',
      username: 'sample_creator',
      title: `Sample ${label} live stream title`,
      url: SAMPLE_URLS[platform],
      thumbnail: null,
      avatar: null,
      viewers: 1234,
      totalViewers: 5678,
      startedAt: now,
    };
  }

  if (meta.type === 'live_end') {
    return {
      name: 'Sample Streamer',
      username: 'sample_creator',
      title: `Sample ${label} live stream title`,
      url: SAMPLE_URLS[platform],
      thumbnail: null,
      avatar: null,
      startedAt: now - 3_600_000,
      endedAt: now,
      durationMs: 3_600_000,
      peakViewers: 4321,
      maxViewers: 4321,
      totalViews: 12000,
      totalViewers: 12000,
    };
  }

  return {
    name: 'Sample Creator',
    username: 'sample_creator',
    title: `Sample ${label} video title`,
    description: `This is a preview of the ${label} new-video notification embed.`,
    url: SAMPLE_URLS[platform],
    thumbnail: null,
    avatar: null,
    views: 98765,
    publishedAt: now,
    isShort: false,
  };
}

/** All event keys that have a sample + embed builder (for /notify test). */
export const TESTABLE_EVENTS = EVENT_KEYS.filter((key) => Boolean(EMBED_BUILDERS[key]));

export default {
  startNotifyMonitor,
  stopNotifyMonitor,
  runNotifyTick,
  runGuildCheck,
  deliverEvent,
  getEmojiStatus,
  sampleEventData,
  TESTABLE_EVENTS,
};
