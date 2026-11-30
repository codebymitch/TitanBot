// httpClient.js
//
// Small axios wrapper with a sane timeout, bounded retries with exponential
// backoff and Retry-After support. Used by the TikTok/YouTube providers so a
// flaky upstream never produces an unhandled rejection or a hammering loop.

import axios from 'axios';
import { logger } from './logger.js';

export const DEFAULT_TIMEOUT_MS = 10_000;

/** Create a configured axios instance. */
export function createHttpClient({ baseURL, headers = {}, timeout = DEFAULT_TIMEOUT_MS } = {}) {
  return axios.create({
    baseURL,
    timeout,
    headers: {
      'User-Agent': 'MannNayla-Notify/1.0 (+https://discord.com)',
      Accept: 'application/json, text/plain, */*',
      ...headers,
    },
    // Let us handle non-2xx ourselves instead of throwing generic errors.
    validateStatus: (status) => status >= 200 && status < 300,
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Extract a Retry-After delay (ms) from a failed response, if present. */
function parseRetryAfterMs(error) {
  const headers = error?.response?.headers || {};
  const retryAfter = headers['retry-after'] ?? headers['Retry-After'];
  if (retryAfter != null) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(seconds * 1000, 60_000);
    }
    const date = Date.parse(retryAfter);
    if (!Number.isNaN(date)) {
      return Math.max(0, Math.min(date - Date.now(), 60_000));
    }
  }
  return null;
}

function isRetryable(error) {
  const status = error?.response?.status;
  if (!status) return true; // network/timeout errors are retryable
  if (status === 408 || status === 425 || status === 429) return true;
  return status >= 500;
}

/**
 * Run `fn` with retries. `fn` receives the attempt index (0-based).
 * @template T
 * @param {(attempt: number) => Promise<T>} fn
 * @param {{ retries?: number, baseDelayMs?: number, maxDelayMs?: number, label?: string }} [options]
 * @returns {Promise<T>}
 */
export async function withRetry(fn, options = {}) {
  const { retries = 2, baseDelayMs = 800, maxDelayMs = 8000, label = 'http' } = options;
  let attempt = 0;

  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      return await fn(attempt);
    } catch (error) {
      if (attempt >= retries || !isRetryable(error)) {
        throw error;
      }
      const retryAfterMs = parseRetryAfterMs(error);
      const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      const delay = retryAfterMs ?? backoff + Math.floor(Math.random() * 250);
      attempt += 1;
      logger.warn(
        `[notify:${label}] request failed (attempt ${attempt}/${retries}); retrying in ${delay}ms: ${error.message}`,
      );
      await sleep(delay);
    }
  }
}

/** True when an error represents exhaustion of an API quota. */
export function isQuotaError(error) {
  const status = error?.response?.status;
  const reason = error?.response?.data?.error?.errors?.[0]?.reason
    || error?.response?.data?.error?.status
    || '';
  return status === 403 && /quota/i.test(String(reason));
}

export default { createHttpClient, withRetry, isQuotaError, DEFAULT_TIMEOUT_MS };
