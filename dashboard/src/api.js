// dashboard/src/api.js — CSRF-aware, 5s timeout, idempotent API client

export function getCookieValue(name) {
  if (typeof document === 'undefined') return '';
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return '';
}

export async function apiRequest(url, options = {}) {
  const {
    method = 'GET',
    body = undefined,
    timeoutMs = 5000,
    idempotencyKey = null,
    csrfToken = null,
  } = options;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers = {
    ...(options.headers || {}),
  };

  const upperMethod = method.toUpperCase();
  if (body !== undefined && upperMethod !== 'GET' && upperMethod !== 'HEAD') {
    headers['Content-Type'] = 'application/json';
  }

  if (upperMethod !== 'GET' && upperMethod !== 'HEAD' && upperMethod !== 'OPTIONS') {
    const token = csrfToken || getCookieValue('fa_csrf');
    if (token) {
      headers['X-CSRF-Token'] = token;
    }
  }

  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }

  try {
    const response = await fetch(url, {
      method: upperMethod,
      credentials: 'include',
      cache: 'no-store',
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const text = await response.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { error: text };
    }

    if (!response.ok) {
      const error = new Error(data?.error || `Request failed (${response.status})`);
      error.status = response.status;
      throw error;
    }

    return data;
  } catch (error) {
    if (error?.name === 'AbortError') {
      const timeoutErr = new Error('Request timed out after 5 seconds. Please retry.');
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
