// dashboard/lib/security.js — AEAD session sealing, HS256-only JWT, timing-safe helpers, CSRF, rate limiting, compression

import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

const brotliCompress = promisify(zlib.brotliCompress);
const gzipCompress = promisify(zlib.gzip);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const rateBuckets = new Map();
const MAX_RATE_BUCKETS = 10_000;

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function randomUuid() {
  return crypto.randomUUID();
}

export function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a.length || !b.length) {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function normalizeText(value, maxLength = 2000) {
  if (typeof value !== 'string') return '';
  const normalized = value.normalize('NFKC').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
  const codepoints = Array.from(normalized);
  if (codepoints.length <= maxLength) return normalized;
  return codepoints.slice(0, maxLength).join('');
}

export function escapeRegExp(str) {
  return String(str ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function sanitizeInputObject(value, depth = 0) {
  if (depth > 16) return null;
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return normalizeText(value, 8000);
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 500).map((item) => sanitizeInputObject(item, depth + 1));
  }
  if (typeof value === 'object') {
    const clean = {};
    let count = 0;
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(k) || !Object.prototype.hasOwnProperty.call(value, k)) continue;
      if (++count > 500) break;
      clean[k] = sanitizeInputObject(v, depth + 1);
    }
    return clean;
  }
  return undefined;
}

export function deriveCookieKey(secret) {
  return crypto.createHash('sha256').update(String(secret)).digest();
}

// AES-256-GCM AEAD session cookie sealing (eliminates padding oracle attacks)
export function sealCookieValue(plaintext, secret) {
  const key = deriveCookieKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${encrypted.toString('base64url')}.${tag.toString('base64url')}`;
}

export function unsealCookieValue(token, secret) {
  if (!token || typeof token !== 'string' || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const encrypted = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || tag.length !== 16) return null;
    const key = deriveCookieKey(secret);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function signHs256Jwt(payload, secret, ttlSec = 60) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ ...payload, iat: now, exp: now + ttlSec })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyHs256Jwt(token, secret) {
  if (!token || typeof token !== 'string' || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const [encodedHeader, encodedPayload, encodedSig] = parts;
    const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8'));
    if (!header || header.alg !== 'HS256' || header.typ !== 'JWT') {
      return null;
    }
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(`${encodedHeader}.${encodedPayload}`)
      .digest('base64url');
    if (!timingSafeEqualStr(encodedSig, expectedSig)) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (!payload || typeof payload !== 'object') return null;
    if (payload.exp && Date.now() >= payload.exp * 1000) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function setCookie(res, name, value, options = {}) {
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const reqProto = String(options.req?.headers?.['x-forwarded-proto'] || '').toLowerCase();
  const useSecure =
    options.secure === true || (options.secure !== false && (isProd || reqProto === 'https'));

  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path || '/'}`,
    `SameSite=${options.sameSite || 'Lax'}`,
  ];
  if (options.maxAge !== undefined) {
    parts.push(`Max-Age=${options.maxAge}`);
    if (options.maxAge <= 0) {
      parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    }
  }
  if (options.httpOnly !== false) parts.push('HttpOnly');
  if (useSecure) parts.push('Secure');

  const cookie = parts.join('; ');
  const existing = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', [
    ...(existing ? (Array.isArray(existing) ? existing : [existing]) : []),
    cookie,
  ]);
}

export function clearCookie(res, name, httpOnly = true, options = {}) {
  setCookie(res, name, '', { ...options, maxAge: 0, httpOnly });
}

export function getClientIp(req) {
  // Prefer edge-verified platform headers rather than client-spoofable X-Forwarded-For chains
  const vercelIp = req.headers['x-vercel-forwarded-for'];
  if (typeof vercelIp === 'string' && vercelIp.trim()) {
    return vercelIp.split(',')[0].trim();
  }
  const realIp = req.headers['x-real-ip'] || req.headers['cf-connecting-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function checkHttpRateLimit(bucketKey, maxAttempts = 120, windowMs = 60_000) {
  const now = Date.now();
  const entry = rateBuckets.get(bucketKey);

  if (rateBuckets.size > MAX_RATE_BUCKETS && !entry) {
    const first = rateBuckets.keys().next().value;
    if (first) rateBuckets.delete(first);
  }

  if (!entry || now - entry.windowStart > windowMs) {
    rateBuckets.set(bucketKey, { count: 1, windowStart: now });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (entry.count >= maxAttempts) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.windowStart + windowMs - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

export async function sendJson(req, res, status, data) {
  applySecurityHeaders(res);
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const jsonStr = JSON.stringify(data);
  const acceptEncoding = String(req?.headers?.['accept-encoding'] || '');

  if (jsonStr.length > 1024) {
    try {
      if (acceptEncoding.includes('br')) {
        const compressed = await brotliCompress(Buffer.from(jsonStr, 'utf8'));
        res.setHeader('Content-Encoding', 'br');
        res.setHeader('Vary', 'Accept-Encoding');
        res.end(compressed);
        return;
      }
      if (acceptEncoding.includes('gzip')) {
        const compressed = await gzipCompress(Buffer.from(jsonStr, 'utf8'));
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.end(compressed);
        return;
      }
    } catch {
      // fall through to uncompressed JSON
    }
  }

  res.end(jsonStr);
}

export function sendRedirect(res, url) {
  applySecurityHeaders(res);
  res.statusCode = 302;
  res.setHeader('Location', url);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.end();
}

export async function readJsonBody(req, maxBytes = 256 * 1024) {
  if (req.body && typeof req.body === 'object') {
    return sanitizeInputObject(req.body);
  }
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (contentType.includes('xml')) {
    const err = new Error('XML payloads are rejected.');
    err.statusCode = 415;
    throw err;
  }

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Request payload too large.');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};

  try {
    const parsed = JSON.parse(raw);
    return sanitizeInputObject(parsed);
  } catch {
    const err = new Error('Invalid JSON payload.');
    err.statusCode = 400;
    throw err;
  }
}

export async function readRawBody(req, maxBytes = 512 * 1024) {
  let body = '';
  let size = 0;

  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      const err = new Error('Payload too large.');
      err.statusCode = 413;
      throw err;
    }
    body += chunk.toString('utf8');
  }

  return body;
}

export function verifyCsrfAndOrigin(req, frontendUrl) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return { ok: true };
  }

  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const allowedOrigins = new Set(
    [
      frontendUrl.replace(/\/+$/, ''),
      process.env.NEXT_PUBLIC_APP_URL ? process.env.NEXT_PUBLIC_APP_URL.trim().replace(/\/+$/, '') : '',
      'https://fallen-angel-ruby.vercel.app',
      process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL.replace(/\/+$/, '')}` : '',
      process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/\/+$/, '')}`
        : '',
      ...(!isProd
        ? ['http://localhost:5173', 'http://localhost:3001', 'http://127.0.0.1:5173', 'http://127.0.0.1:3001']
        : []),
    ].filter(Boolean)
  );

  const origin = req.headers.origin ? String(req.headers.origin).replace(/\/$/, '') : null;
  if (origin && !allowedOrigins.has(origin)) {
    return { ok: false, error: 'Blocked cross-origin request.' };
  }

  const cookies = parseCookies(req);
  const csrfCookie = cookies.fa_csrf;
  const csrfHeader = String(req.headers['x-csrf-token'] || '');
  if (!csrfCookie || !csrfHeader || !timingSafeEqualStr(csrfCookie, csrfHeader)) {
    return { ok: false, error: 'Invalid CSRF token.' };
  }

  return { ok: true };
}
