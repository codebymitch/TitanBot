// dashboard/lib/gatewayClient.js — optional non-blocking bot webhook ping (never required)

import crypto from 'node:crypto';
import { randomToken, signHs256Jwt } from './security.js';

export function resolveBotGatewayUrl() {
  const configured = (process.env.BOT_GATEWAY_URL || '').trim();
  return configured ? configured.replace(/\/$/, '') : '';
}

export function resolveGatewaySecret() {
  if (process.env.DASHBOARD_GATEWAY_SECRET) {
    return process.env.DASHBOARD_GATEWAY_SECRET;
  }
  if (process.env.GATEWAY_SECRET) {
    return process.env.GATEWAY_SECRET;
  }
  const token = process.env.DISCORD_TOKEN || process.env.DISCORD_BOT_TOKEN;
  if (token) {
    return crypto.createHmac('sha256', token).update('fallenangel-gateway-bridge-v1').digest('hex');
  }
  return null;
}

/**
 * Optional, fire-and-forget webhook notify ping if BOT_GATEWAY_URL is configured.
 * Never throws or blocks dashboard requests when BOT_GATEWAY_URL is absent.
 */
export async function notifyBotGateway(guildId, domain = 'all', action = null) {
  const baseUrl = resolveBotGatewayUrl();
  const secret = resolveGatewaySecret();
  if (!baseUrl || !secret) return { notified: false, skipped: true };

  const routePath = `/api/gateway/guilds/${encodeURIComponent(guildId)}/cache/invalidate`;
  const fullUrl = `${baseUrl}${routePath}`;
  const rawBody = JSON.stringify({ domain, action, timestamp: Date.now() });
  const timestamp = String(Date.now());
  const nonce = randomToken(20);
  const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const canonical = `POST:${routePath}:${timestamp}:${nonce}:${bodyHash}`;
  const signature = crypto.createHmac('sha256', secret).update(canonical).digest('hex');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetch(fullUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-FA-Timestamp': timestamp,
        'X-FA-Nonce': nonce,
        'X-FA-Signature': signature,
      },
      body: rawBody,
      signal: controller.signal,
    });
    return { notified: response.ok, status: response.status };
  } catch {
    return { notified: false, skipped: false };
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
