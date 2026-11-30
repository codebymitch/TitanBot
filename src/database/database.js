// database.js
//
// Persistence layer for the notification system. Thin wrapper over the bot's
// shared key-value store (`client.db`) that reads/writes the three notify keys:
//
//   guild:{guildId}:notify:config   -> channel, mention, messages, toggles...
//   guild:{guildId}:notify:sources  -> monitored TikTok usernames / YouTube channels
//   guild:{guildId}:notify:state    -> last known activity (dedup + restart safety)
//
// Because these keys are not part of the structured registry they land in the
// persistent `temp_data` table (no TTL), so state survives bot restarts.

import { logger } from '../utils/logger.js';
import {
  getNotifyConfigKey,
  getNotifySourcesKey,
  getNotifyStateKey,
} from '../utils/database/keys.js';
import {
  defaultNotifyConfig,
  defaultSources,
  defaultState,
  normalizeNotifyConfig,
  normalizeSources,
  normalizeState,
} from '../config/notify.js';

function getStore(client) {
  if (client?.db && typeof client.db.get === 'function' && typeof client.db.set === 'function') {
    return client.db;
  }
  return null;
}

async function readKey(client, guildId, builder, fallback) {
  const store = getStore(client);
  if (!store) {
    logger.warn(`Notification store unavailable; using defaults for ${builder(guildId)}`);
    return fallback;
  }
  try {
    const raw = await store.get(builder(guildId), null);
    return raw;
  } catch (error) {
    logger.error(`Failed to read notify key ${builder(guildId)}:`, error);
    return fallback;
  }
}

async function writeKey(client, guildId, builder, value) {
  const store = getStore(client);
  if (!store) {
    logger.warn(`Notification store unavailable; cannot persist ${builder(guildId)}`);
    return false;
  }
  try {
    await store.set(builder(guildId), value);
    return true;
  } catch (error) {
    logger.error(`Failed to persist notify key ${builder(guildId)}:`, error);
    return false;
  }
}

/** Read + normalise the guild notification config. */
export async function getNotifyConfig(client, guildId) {
  const raw = await readKey(client, guildId, getNotifyConfigKey, null);
  return normalizeNotifyConfig(raw);
}

/** Persist a (partial) config update, returning the normalised result. */
export async function updateNotifyConfig(client, guildId, updates = {}) {
  const current = await getNotifyConfig(client, guildId);
  const merged = normalizeNotifyConfig({ ...current, ...updates });
  await writeKey(client, guildId, getNotifyConfigKey, merged);
  return merged;
}

/** Read + normalise the monitored sources. */
export async function getNotifySources(client, guildId) {
  const raw = await readKey(client, guildId, getNotifySourcesKey, null);
  return normalizeSources(raw);
}

/** Persist the monitored sources. */
export async function saveNotifySources(client, guildId, sources) {
  const normalized = normalizeSources(sources);
  await writeKey(client, guildId, getNotifySourcesKey, normalized);
  return normalized;
}

/** Read + normalise the monitoring state. */
export async function getNotifyState(client, guildId) {
  const raw = await readKey(client, guildId, getNotifyStateKey, null);
  return normalizeState(raw);
}

/** Persist the monitoring state. */
export async function saveNotifyState(client, guildId, state) {
  const normalized = normalizeState(state);
  await writeKey(client, guildId, getNotifyStateKey, normalized);
  return normalized;
}

/** Remove every stored notify key for a guild (used by "reset"). */
export async function clearNotifyData(client, guildId) {
  const store = getStore(client);
  if (!store) return false;
  try {
    if (typeof store.delete === 'function') {
      await store.delete(getNotifyConfigKey(guildId));
      await store.delete(getNotifySourcesKey(guildId));
      await store.delete(getNotifyStateKey(guildId));
    }
    return true;
  } catch (error) {
    logger.error(`Failed to clear notify data for guild ${guildId}:`, error);
    return false;
  }
}

export { defaultNotifyConfig, defaultSources, defaultState };

export default {
  getNotifyConfig,
  updateNotifyConfig,
  getNotifySources,
  saveNotifySources,
  getNotifyState,
  saveNotifyState,
  clearNotifyData,
};
