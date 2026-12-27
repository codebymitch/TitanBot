// dashboard/lib/gatewayClient.js — authenticated HMAC client for Bot Gateway Bridge

import crypto from 'node:crypto';
import { randomToken, signHs256Jwt } from './security.js';

export function resolveBotGatewayUrl() {
  const configured =
    process.env.BOT_GATEWAY_URL ||
    process.env.RAILWAY_BOT_URL ||
    (process.env.NODE_ENV !== 'production' && !process.env.VERCEL ? 'http://127.0.0.1:3000' : '');
  return configured ? configured.replace(/\/$/, '') : '';
}

export function resolveGatewaySecret() {
  if (process.env.DASHBOARD_GATEWAY_SECRET) {
    return process.env.DASHBOARD_GATEWAY_SECRET;
  }
  if (process.env.GATEWAY_SECRET) {
    return process.env.GATEWAY_SECRET;
  }
  const token = process.env.DISCORD_BOT_TOKEN || process.env.DISCORD_TOKEN;
  if (token) {
    return crypto.createHmac('sha256', token).update('fallenangel-gateway-bridge-v1').digest('hex');
  }
  return null;
}

export async function callBotGateway(method, routePath, body = null, { timeoutMs = 5000, idempotencyKey = null } = {}) {
  const baseUrl = resolveBotGatewayUrl();
  if (!baseUrl) {
    const err = new Error('BOT_GATEWAY_URL is not configured. Connect your Railway bot API URL in environment variables.');
    err.statusCode = 503;
    throw err;
  }

  const secret = resolveGatewaySecret();
  if (!secret) {
    const err = new Error('DASHBOARD_GATEWAY_SECRET is not configured.');
    err.statusCode = 503;
    throw err;
  }

  const normalizedPath = routePath.startsWith('/api/gateway') ? routePath : `/api/gateway${routePath}`;
  const fullUrl = `${baseUrl}${normalizedPath}`;
  const parsedUrl = new URL(fullUrl);
  const canonicalUrl = `${parsedUrl.pathname}${parsedUrl.search}`;

  const rawBody = body === null || body === undefined ? '' : JSON.stringify(body);
  const timestamp = String(Date.now());
  const nonce = randomToken(20);
  const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const canonical = `${method.toUpperCase()}:${canonicalUrl}:${timestamp}:${nonce}:${bodyHash}`;
  const signature = crypto.createHmac('sha256', secret).update(canonical).digest('hex');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers = {
    'X-FA-Timestamp': timestamp,
    'X-FA-Nonce': nonce,
    'X-FA-Signature': signature,
  };
  if (rawBody) {
    headers['Content-Type'] = 'application/json';
  }
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }

  try {
    const response = await fetch(fullUrl, {
      method: method.toUpperCase(),
      headers,
      body: rawBody ? rawBody : undefined,
      signal: controller.signal,
    });

    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }

    if (!response.ok) {
      const err = new Error(data?.error || `Bot Gateway returned HTTP ${response.status}`);
      err.statusCode = response.status;
      throw err;
    }

    return data;
  } catch (error) {
    if (error?.name === 'AbortError') {
      const err = new Error('Bot Gateway request timed out after 5s.');
      err.statusCode = 504;
      throw err;
    }
    if (!error.statusCode) {
      error.statusCode = 502;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function buildWsAuthInfo(guildId, userId) {
  const baseUrl = resolveBotGatewayUrl();
  const secret = resolveGatewaySecret();
  if (!baseUrl || !secret) return null;

  const wsBase = baseUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  const token = signHs256Jwt({ guildId, userId, scope: 'guild_live' }, secret, 60);
  return {
    wsUrl: `${wsBase}/ws/gateway?token=${encodeURIComponent(token)}`,
    expiresIn: 60,
  };
}
