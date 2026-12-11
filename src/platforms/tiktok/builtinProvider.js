// platforms/tiktok/builtinProvider.js
//
// Built-in TikTok provider — used automatically when TIKTOK_PROVIDER_URL is
// NOT set, so monitoring works out of the box with no external service.
//
// It wraps the `tiktok-live-connector` library and uses its documented
// `fetchIsLive()` / `fetchRoomInfo()` helpers to read live status, stream
// title, start time and viewer count straight from TikTok's own webcast data.
//
// Safety / stability guarantees:
//   * The library is lazy-loaded, so a missing/broken install never crashes the
//     bot — the provider just reports `{ supported: false }`.
//   * Results are cached per creator for TIKTOK_POLL_INTERVAL_SEC (2–5 min) and
//     concurrent checks are de-duplicated, so TikTok is never hammered.
//   * Errors are classified (not found / rate limited / signing / protocol
//     change / network) and logged clearly; the bot keeps running.
//   * When the upstream cannot be reached we return `{ supported: false }`
//     instead of "not live", so a transient failure can never fire a false
//     "stream ended" notification.
//
// Limitation: the connector reads LIVE room data only — it cannot list a
// creator's uploaded videos. Upload detection therefore requires an external
// provider (TIKTOK_PROVIDER_URL).

import { logger } from '../../utils/logger.js';
import {
  getTikTokSignApiKey,
  getTikTokPollIntervalSec,
} from '../../config/notify.js';

let libraryPromise = null;

/** Hard cap on a single connector call so a hung socket can't stall the bot. */
const REQUEST_TIMEOUT_MS = 15_000;

/** Reject a promise that does not settle within `ms` (network safety net). */
function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Lazily import TikTokLiveConnection; resolves to null when unavailable. */
function loadLibrary() {
  if (!libraryPromise) {
    libraryPromise = import('tiktok-live-connector')
      .then((mod) => mod?.TikTokLiveConnection || null)
      .catch((error) => {
        logger.error(
          `[notify:tiktok] Built-in connector unavailable: ${error.message}. ` +
            'Run `npm install tiktok-live-connector` or set TIKTOK_PROVIDER_URL.',
        );
        return null;
      });
  }
  return libraryPromise;
}

let proxyAgentPromise = null;

/** Proxy URL from the environment, if any (HTTPS_PROXY / HTTP_PROXY / ALL_PROXY). */
function resolveProxyUrl() {
  const raw = process.env.HTTPS_PROXY || process.env.https_proxy
    || process.env.HTTP_PROXY || process.env.http_proxy
    || process.env.ALL_PROXY || process.env.all_proxy
    || '';
  return raw.trim() || null;
}

/**
 * Lazily build a proxy agent for the connector's HTTP client.
 *
 * `tiktok-live-connector` talks to TikTok through `got`, which — unlike global
 * `fetch` — does NOT honour the HTTP(S)_PROXY environment variables. In a
 * proxy-only environment every request therefore fails/times out, the provider
 * reports `{ supported: false }` and live notifications never arrive. Returning
 * an agent and handing it to the connector via `webClientOptions.agent` fixes
 * that. Resolves to null when no proxy is configured (the common case) or when
 * the agent package is unavailable, so non-proxied deployments are unaffected.
 */
function loadProxyAgent() {
  if (!proxyAgentPromise) {
    const proxyUrl = resolveProxyUrl();
    if (!proxyUrl) {
      proxyAgentPromise = Promise.resolve(null);
    } else {
      proxyAgentPromise = import('https-proxy-agent')
        .then((mod) => {
          const Agent = mod?.HttpsProxyAgent || mod?.default?.HttpsProxyAgent;
          if (!Agent) return null;
          logger.info('[notify:tiktok] Routing the built-in connector through the configured proxy.');
          return new Agent(proxyUrl);
        })
        .catch((error) => {
          logger.warn(`[notify:tiktok] A proxy is configured but https-proxy-agent is unavailable: ${error.message}`);
          return null;
        });
    }
  }
  return proxyAgentPromise;
}

/** Last observed built-in provider outcome, surfaced by /notify status. */
let lastHealth = null;

function recordHealth(entry) {
  lastHealth = { at: Date.now(), ...entry };
}

/** Snapshot of the most recent built-in provider call (null until one runs). */
export function getProviderHealth() {
  return lastHealth;
}

/** Cache + in-flight de-duplication keyed by lower-cased username. */
const cache = new Map();
const inflight = new Map();

function sanitizeUsername(username) {
  return String(username || '').replace(/^@/, '').trim();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readCache(key) {
  const entry = cache.get(key);
  if (entry && entry.expiresAt > Date.now()) return entry.value;
  if (entry) cache.delete(key);
  return null;
}

function writeCache(key, value, ttlMs) {
  cache.set(key, { value, expiresAt: Date.now() + Math.max(1_000, ttlMs) });
}

// --- room-info extraction (defensive: the payload shape varies) ------------

function toMs(value) {
  if (value == null || value === '') return null;
  const numeric = Number(value);
  if (Number.isFinite(numeric)) {
    if (numeric === 0) return null;
    return numeric < 1e11 ? numeric * 1000 : numeric;
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function pickPath(obj, path) {
  return path.split('.').reduce((acc, key) => (acc == null ? acc : acc[key]), obj);
}

function firstValue(obj, paths) {
  for (const path of paths) {
    const value = pickPath(obj, path);
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return null;
}

function pickNumber(obj, paths) {
  const value = firstValue(obj, paths);
  if (value == null || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function pickString(obj, paths) {
  const value = firstValue(obj, paths);
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Dig the actual room object out of whatever wrapper the route returned. */
function findRoomObject(response) {
  if (!response || typeof response !== 'object') return null;
  const candidates = [
    response.data?.data,
    response.data?.room,
    response.data,
    response.roomInfo,
    response,
  ];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    if (
      candidate.roomId
      || candidate.room_id
      || candidate.title
      || candidate.stats
      || candidate.owner
      || candidate.status !== undefined
    ) {
      return candidate;
    }
  }
  return response.data && typeof response.data === 'object' ? response.data : null;
}

function normalizeLive(room, username) {
  const obj = findRoomObject(room) || {};
  const avatar = pickString(obj, [
    'owner.avatarThumb',
    'owner.avatarMedium',
    'owner.avatarLarger',
    'owner.avatar_thumb.url_list.0',
  ]);

  return {
    isLive: true,
    id: pickString(obj, ['roomId', 'room_id', 'id']),
    title: pickString(obj, ['title', 'roomInfo.title']),
    viewers: pickNumber(obj, [
      'stats.userCount',
      'stats.user_count',
      'userCount',
      'user_count',
      'stats.totalUser',
      'stats.total_user',
      'viewerCount',
      'viewer_count',
      'stats.totalUserCount',
      'liveRoomUserCount',
      'roomUserCount',
    ]),
    totalViewers: pickNumber(obj, [
      'stats.totalViewers',
      'stats.total_viewers',
      'totalViewers',
      'total_viewers',
      'stats.totalUser',
      'stats.total_user',
      'totalUser',
      'total_user',
      'stats.totalViews',
      'stats.total_views',
    ]),
    startedAt: toMs(firstValue(obj, ['startTime', 'start_time', 'createTime', 'create_time', 'stats.startTime'])),
    thumbnail: avatar,
    avatar,
    displayName: pickString(obj, ['owner.nickname', 'owner.displayName', 'owner.nick_name']),
    url: `https://www.tiktok.com/@${sanitizeUsername(username)}/live`,
  };
}

// --- error classification --------------------------------------------------

function classifyError(error) {
  const name = error?.constructor?.name || '';
  const reason = String(error?.reason || error?.config?.reason || '');
  const message = String(error?.message || '');
  const text = `${name} ${reason} ${message}`.toLowerCase();

  if (name === 'InvalidUniqueIdError' || /unique id|user not found|not found/.test(text)) {
    return 'not_found';
  }
  if (name === 'UserOfflineError' || /is not live|user is offline|offline/.test(text)) {
    return 'offline';
  }
  if (name === 'SignatureRateLimitError' || /rate limit|rate limited|\b429\b|too many/.test(text)) {
    return 'rate_limit';
  }
  if (name === 'PremiumFeatureError') return 'premium';
  if (
    name === 'SignatureMissingTokensError'
    || (/sign|euler/.test(text) && /missing|invalid|required|api key/.test(text))
  ) {
    return 'signature';
  }
  if (
    name === 'InvalidResponseCompositeError'
    || name === 'InvalidResponseError'
    || /all sources|protocol|schema|decode|unexpected token/.test(text)
  ) {
    return 'protocol';
  }
  if (/timeout|timed out|etimedout|econn|network|socket|fetch failed|getaddrinfo/.test(text)) {
    return 'network';
  }
  return 'unknown';
}

export function formatProviderErrorSources(error) {
  const causes = error?.config?.requestErrs;
  if (!Array.isArray(causes) || causes.length === 0) return '';

  return causes
    .map((cause) => {
      const name = cause?.constructor?.name || 'Error';
      const message = String(cause?.message || cause || 'unknown error')
        .replace(/https?:\/\/[^\s?]+\?[^\s]+/gi, (url) => `${url.split('?')[0]}?[redacted]`)
        .replace(/\b(Bearer)\s+\S+/gi, '$1 [redacted]')
        .slice(0, 240);
      return `${name}: ${message}`;
    })
    .join(' | ')
    .slice(0, 900);
}

function logError(handle, kind, error) {
  const detail = error?.message || String(error) || 'unknown error';
  const sourceDetails = formatProviderErrorSources(error);
  const diagnostic = sourceDetails ? ` Sources: ${sourceDetails}.` : '';
  switch (kind) {
    case 'not_found':
      logger.warn(`[notify:tiktok] Creator @${handle} was not found on TikTok (${detail}).`);
      break;
    case 'rate_limit':
      logger.warn(`[notify:tiktok] TikTok rate limit hit for @${handle}; backing off before the next check (${detail}).`);
      break;
    case 'signature':
      logger.error(
        `[notify:tiktok] TikTok signing was rejected for @${handle} (${detail}). ` +
          'Set TIKTOK_SIGN_API_KEY in .env to keep the built-in connector working (see README).',
      );
      break;
    case 'premium':
      logger.error(
        `[notify:tiktok] The built-in connector needs a premium Euler Stream plan for @${handle} (${detail}). ` +
          'Configure TIKTOK_SIGN_API_KEY or switch to an external TIKTOK_PROVIDER_URL.',
      );
      break;
    case 'protocol':
      logger.error(
        `[notify:tiktok] TikTok could not be read for @${handle} — all sources failed (${detail}).${diagnostic} ` +
          'Check per-source errors; if TikTok blocks the server, configure a reachable HTTPS_PROXY or an external TIKTOK_PROVIDER_URL.',
      );
      break;
    case 'network':
      logger.warn(`[notify:tiktok] Network error while checking @${handle} (${detail}).`);
      break;
    default:
      logger.warn(`[notify:tiktok] Unexpected error while checking @${handle} (${detail}).`);
  }
}

// --- probing ---------------------------------------------------------------

function buildConnection(Connection, username, proxyAgent = null) {
  const options = {
    fetchRoomInfoOnConnect: false,
    processInitialData: false,
    enableExtendedGiftInfo: false,
  };
  const signApiKey = getTikTokSignApiKey();
  if (signApiKey) options.signApiKey = signApiKey;
  if (proxyAgent) options.webClientOptions = { agent: { http: proxyAgent, https: proxyAgent } };
  return new Connection(username, options);
}

/** Retry once on transient failures; never retry deterministic errors. */
async function withRetryOnce(fn) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const kind = classifyError(error);
      const timedOut = /timed out/i.test(String(error?.message || ''));
      if (kind === 'not_found' || kind === 'offline' || kind === 'signature' || kind === 'premium' || timedOut) {
        throw error;
      }
      if (attempt === 0) await sleep(1_200);
    }
  }
  throw lastError;
}

async function probe(username) {
  const Connection = await loadLibrary();
  if (!Connection) return { supported: false, error: 'library_unavailable' };

  const proxyAgent = await loadProxyAgent();
  const connection = buildConnection(Connection, username, proxyAgent);

  const isLive = await withRetryOnce(() => withTimeout(connection.fetchIsLive(), REQUEST_TIMEOUT_MS, 'fetchIsLive'));
  if (!isLive) return { supported: true, live: { isLive: false } };

  let room = null;
  try {
    const roomId = await withTimeout(connection.fetchRoomId(), REQUEST_TIMEOUT_MS, 'fetchRoomId').catch(() => null);
    room = await withRetryOnce(() => withTimeout(connection.fetchRoomInfo(roomId || undefined), REQUEST_TIMEOUT_MS, 'fetchRoomInfo'));
  } catch (error) {
    // Live confirmed but room details failed — still report the live event.
    logger.warn(`[notify:tiktok] Live detected for @${username} but room info failed: ${error.message}`);
  }

  return { supported: true, live: normalizeLive(room, username) };
}

/**
 * Fetch the current live status for a creator using the built-in connector.
 * Mirrors the external provider's return shape so callers stay provider-agnostic.
 *
 * @param {string} username
 * @returns {Promise<{ supported: boolean, live?: object, error?: string }>}
 */
export async function fetchLiveStatus(username, { force = false } = {}) {
  const handle = sanitizeUsername(username);
  if (!handle) return { supported: true, live: { isLive: false } };

  const key = handle.toLowerCase();
  const ttlMs = getTikTokPollIntervalSec() * 1000;

  // `force` skips the cache so a verification pass gets a genuinely fresh
  // reading instead of the stale value another tick already saw.
  if (!force) {
    const cached = readCache(key);
    if (cached) return cached;
  }

  if (inflight.has(key)) return inflight.get(key);

  const task = (async () => {
    try {
      const result = await probe(handle);
      writeCache(key, result, ttlMs);
      recordHealth({ ok: true, supported: true, isLive: result.live?.isLive ?? null, error: null });
      return result;
    } catch (error) {
      const kind = classifyError(error);
      logError(handle, kind, error);

      if (kind === 'not_found' || kind === 'offline') {
        const result = { supported: true, live: { isLive: false } };
        writeCache(key, result, ttlMs);
        recordHealth({ ok: true, supported: true, isLive: false, error: null });
        return result;
      }

      // Back off harder on rate limits so we never hammer TikTok.
      const cooldown = kind === 'rate_limit'
        ? Math.min(ttlMs * 2, 600_000)
        : ttlMs;
      const result = { supported: false, error: kind };
      writeCache(key, result, cooldown);
      recordHealth({ ok: false, supported: false, isLive: null, error: kind });
      return result;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, task);
  return task;
}

/** Built-in connector cannot list uploads — kept for interface parity. */
export async function fetchRecentVideos() {
  return { supported: false, videos: [] };
}

export default { fetchLiveStatus, fetchRecentVideos };
