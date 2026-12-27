// gateway.js — Authenticated Bot Gateway Bridge + WebSocket live sync server

import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { WebSocketServer } from 'ws';
import { logger } from '../utils/logger.js';
import { sanitizePlainObject } from '../utils/schemas.js';
import { getGuildConfig, updateGuildConfig, patchGuildConfig } from '../services/config/guildConfig.js';
import { buildCommandRegistry, getCommandAccessSnapshot } from '../services/commandAccessService.js';
import { getGuildBirthdays, setBirthday, deleteBirthday } from '../utils/database.js';
import { getAllReactionRoleMessages } from '../services/reactionRoleService.js';
import { getGuildGiveaways } from '../utils/giveaways.js';
import { getServerCounters } from '../services/serverstatsService.js';
import { getModerationCasesPage, updateModerationCase } from '../utils/moderation.js';
import { WarningService } from '../services/moderation/warningService.js';
import { getLeaderboard } from '../services/leveling/leveling.js';
import {
  getWelcomeConfig,
  getJoinToCreateConfig,
  listTicketTranscripts,
  getTicketTranscript,
  db,
  pgDb,
} from '../utils/database.js';
import { getGuildTicketStats } from '../utils/database/tickets.js';
import {
  assertRoleHierarchyForAssignment,
  controlMusicAction,
  deleteReactionRoleAction,
  deployReactionRoleAction,
  deployTicketPanelAction,
  deployVerificationPanelAction,
  executeModAction,
  getGuildLiveMetadata,
  getGuildMemberStatus,
  launchGiveawayAction,
  controlGiveawayAction,
  manageCounterAction,
  manageJtcFromDashboard,
  manageTicketFromDashboard,
  refreshGuildRuntimeState,
  sendTestGreetingAction,
  updateWelcomeFromDashboard,
} from '../services/dashboardActionsService.js';

const SnowflakeSchema = z.string().regex(/^\d{17,20}$/);

const usedNonces = new Map();
const idempotencyCache = new Map();
const MAX_CACHE_SIZE = 5000;

// Circuit breaker for Discord API bursts
const discordCircuit = {
  failures: 0,
  openedAt: 0,
  threshold: 8,
  resetMs: 15_000,
};

function assertCircuitClosed() {
  if (discordCircuit.openedAt > 0) {
    if (Date.now() - discordCircuit.openedAt < discordCircuit.resetMs) {
      const err = new Error('Discord API circuit breaker is open. Please retry shortly.');
      err.statusCode = 503;
      throw err;
    }
    discordCircuit.openedAt = 0;
    discordCircuit.failures = 0;
  }
}

function recordCircuitSuccess() {
  discordCircuit.failures = 0;
  discordCircuit.openedAt = 0;
}

function recordCircuitFailure(error) {
  const status = error?.status || error?.httpStatus;
  if (status === 429 || (status >= 500 && status < 600)) {
    discordCircuit.failures += 1;
    if (discordCircuit.failures >= discordCircuit.threshold) {
      discordCircuit.openedAt = Date.now();
    }
  }
}

export function resolveGatewaySecret(client) {
  if (process.env.DASHBOARD_GATEWAY_SECRET) {
    return process.env.DASHBOARD_GATEWAY_SECRET;
  }
  if (process.env.GATEWAY_SECRET) {
    return process.env.GATEWAY_SECRET;
  }
  const token = client?.config?.bot?.token || process.env.DISCORD_TOKEN;
  if (token) {
    return crypto.createHmac('sha256', token).update('fallenangel-gateway-bridge-v1').digest('hex');
  }
  return null;
}

function timingSafeHexEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function pruneMap(map, ttlMs) {
  const now = Date.now();
  for (const [k, entry] of map.entries()) {
    if (now - entry.createdAt > ttlMs) {
      map.delete(k);
    }
  }
  while (map.size > MAX_CACHE_SIZE) {
    const first = map.keys().next().value;
    if (!first) break;
    map.delete(first);
  }
}

export function verifyHs256Jwt(token, secret) {
  if (!token || typeof token !== 'string' || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const [encodedHeader, encodedPayload, encodedSig] = parts;
    const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8'));
    // Strict algorithm whitelist — prevents JWT Algorithm Confusion (alg: none / RS256)
    if (!header || header.alg !== 'HS256' || header.typ !== 'JWT') {
      return null;
    }

    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(`${encodedHeader}.${encodedPayload}`)
      .digest('base64url');

    if (!timingSafeHexEquals(encodedSig, expectedSig)) {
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

export function createGatewayRouter(client, broadcastEvent) {
  const router = express.Router();

  // Reject XML / unsafe Content-Types (XXE defense)
  router.use((req, res, next) => {
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (contentType.includes('xml')) {
      return res.status(415).json({ error: 'XML payloads are not supported.' });
    }
    next();
  });

  // Capture raw body for HMAC verification and guard against prototype pollution
  router.use(
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        req.rawBody = buf.toString('utf8');
      },
    })
  );

  // Sanitize prototype pollution & NFKC normalize
  router.use((req, res, next) => {
    if (req.body && typeof req.body === 'object') {
      req.body = sanitizePlainObject(req.body);
    }
    if (req.query && typeof req.query === 'object') {
      Object.defineProperty(req, 'query', {
        value: sanitizePlainObject(req.query),
        configurable: true,
        enumerable: true,
        writable: true,
      });
    }
    next();
  });

  // Timing-safe HMAC authentication middleware
  router.use((req, res, next) => {
    const secret = resolveGatewaySecret(client);
    if (!secret) {
      return res.status(503).json({ error: 'Gateway secret is not configured.' });
    }

    const timestamp = String(req.headers['x-fa-timestamp'] || '');
    const nonce = String(req.headers['x-fa-nonce'] || '');
    const signature = String(req.headers['x-fa-signature'] || '');

    const tsNum = Number(timestamp);
    if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > 60_000) {
      return res.status(401).json({ error: 'Stale or invalid gateway timestamp.' });
    }

    if (!nonce || nonce.length < 16 || nonce.length > 128) {
      return res.status(401).json({ error: 'Invalid gateway nonce.' });
    }

    pruneMap(usedNonces, 120_000);
    if (usedNonces.has(nonce)) {
      return res.status(401).json({ error: 'Replayed gateway request.' });
    }

    const bodyHash = crypto
      .createHash('sha256')
      .update(req.rawBody || '')
      .digest('hex');

    const canonical = `${req.method.toUpperCase()}:${req.originalUrl}:${timestamp}:${nonce}:${bodyHash}`;
    const expected = crypto.createHmac('sha256', secret).update(canonical).digest('hex');

    if (!timingSafeHexEquals(signature, expected)) {
      return res.status(401).json({ error: 'Invalid gateway signature.' });
    }

    usedNonces.set(nonce, { createdAt: Date.now() });
    next();
  });

  // Health
  router.get('/health', (_req, res) => {
    const dbStatus = client.db?.getStatus?.() || { connectionType: 'none', isDegraded: true };
    const lavalinkNodes = client.riffy?.nodeMap ? [...client.riffy.nodeMap.values()] : [];
    res.json({
      ok: true,
      ready: client.isReady(),
      pingMs: client.ws?.ping ?? null,
      guildCount: client.guilds?.cache?.size ?? 0,
      commandCount: client.commands?.size ?? 0,
      database: dbStatus,
      lavalink: {
        totalNodes: lavalinkNodes.length,
        connectedNodes: lavalinkNodes.filter((n) => n.connected).length,
      },
    });
  });

  // Commands catalog
  router.get('/commands', (_req, res) => {
    const registry = buildCommandRegistry(client);
    const categories = [...registry.values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
    res.json({ categories });
  });

  // Guild member permission status
  router.get('/guilds/:guildId/member/:userId', async (req, res, next) => {
    try {
      const guildId = SnowflakeSchema.parse(req.params.guildId);
      const userId = SnowflakeSchema.parse(req.params.userId);
      const status = await getGuildMemberStatus(client, guildId, userId);
      res.json(status);
    } catch (error) {
      next(error);
    }
  });

  // Live guild metadata (channels, roles, emojis, music state, panel health)
  router.get('/guilds/:guildId/metadata', async (req, res, next) => {
    try {
      assertCircuitClosed();
      const guildId = SnowflakeSchema.parse(req.params.guildId);
      const actorUserId = req.query.actorUserId ? SnowflakeSchema.parse(String(req.query.actorUserId)) : null;
      const meta = await getGuildLiveMetadata(client, guildId, actorUserId);
      recordCircuitSuccess();
      res.json(meta);
    } catch (error) {
      recordCircuitFailure(error);
      next(error);
    }
  });

  // Full guild dashboard bundle
  router.get('/guilds/:guildId/bundle', async (req, res, next) => {
    try {
      const guildId = SnowflakeSchema.parse(req.params.guildId);
      const actorUserId = req.query.actorUserId ? SnowflakeSchema.parse(String(req.query.actorUserId)) : null;
      const [metadata, guildConfig, welcomeConfig, jtcConfig, reactionRoles, giveaways, counters, ticketStats, birthdays, modCases, warnings, xpLeaderboard, transcripts] = await Promise.all([
        getGuildLiveMetadata(client, guildId, actorUserId),
        getGuildConfig(client, guildId),
        getWelcomeConfig(client, guildId),
        getJoinToCreateConfig(client, guildId),
        getAllReactionRoleMessages(client, guildId).catch(() => []),
        getGuildGiveaways(client, guildId).catch(() => []),
        getServerCounters(client, guildId).catch(() => []),
        getGuildTicketStats(guildId).catch(() => ({ openCount: 0, closedCount: 0 })),
        getGuildBirthdays(client, guildId).catch(() => ({})),
        getModerationCasesPage(guildId, { page: 1, pageSize: 20 }),
        WarningService.getGuildWarnings(guildId, { limit: 100 }).catch(() => []),
        getLeaderboard(client, guildId, 25).catch(() => []),
        listTicketTranscripts(client, guildId, { limit: 25 }).catch(() => []),
      ]);

      const commandAccess = getCommandAccessSnapshot(client, guildConfig);

      // List active/closed tickets in guild
      let tickets = [];
      if (db.isAvailable() && pgDb.pool) {
        const tRes = await pgDb.pool
          .query(`SELECT channel_id, data FROM ticket_data WHERE guild_id = $1 ORDER BY created_at DESC LIMIT 50`, [guildId])
          .catch(() => ({ rows: [] }));
        tickets = tRes.rows.map((r) => ({ channelId: r.channel_id, ...(r.data || {}) }));
      }

      // Economy leaderboard
      let economyLeaderboard = [];
      if (db.isAvailable() && typeof pgDb.getTopEconomy === 'function') {
        economyLeaderboard = (await pgDb.getTopEconomy(guildId, 25)) || [];
      }

      res.json({
        metadata,
        guildConfig,
        welcomeConfig,
        jtcConfig,
        reactionRoles,
        giveaways,
        counters,
        ticketStats,
        tickets,
        transcripts,
        birthdays,
        modCases,
        warnings,
        xpLeaderboard,
        economyLeaderboard,
        commandAccess,
      });
    } catch (error) {
      next(error);
    }
  });

  // Patch guild config + immediate cache & runtime refresh
  router.patch('/guilds/:guildId/config', async (req, res, next) => {
    try {
      const guildId = SnowflakeSchema.parse(req.params.guildId);
      const actorUserId = req.body?.actorUserId ? SnowflakeSchema.parse(String(req.body.actorUserId)) : null;
      const domain = String(req.body?.domain || 'all');
      const patch = req.body?.patch;

      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        return res.status(400).json({ error: 'Invalid config patch.' });
      }

      // Validate role hierarchy on role-assignment fields if guild is cached
      const guild = client.guilds.cache.get(guildId);
      if (guild && actorUserId) {
        const actorMember = guild.members.cache.get(actorUserId) || (await guild.members.fetch(actorUserId).catch(() => null));
        const roleChecks = [];
        if (patch.autoRole) roleChecks.push(patch.autoRole);
        if (patch.automod?.mutedRoleId) roleChecks.push(patch.automod.mutedRoleId);
        if (patch.leveling?.roleRewards && typeof patch.leveling.roleRewards === 'object') {
          roleChecks.push(...Object.values(patch.leveling.roleRewards));
        }
        if (patch.verification?.roleId) roleChecks.push(patch.verification.roleId);
        for (const rid of roleChecks) {
          if (typeof rid === 'string' && /^\d{17,20}$/.test(rid)) {
            assertRoleHierarchyForAssignment(guild, actorMember, rid, { blockDangerous: true });
          }
        }
      }

      const updated = await patchGuildConfig(client, guildId, patch);
      await refreshGuildRuntimeState(client, guildId, domain, updated);
      broadcastEvent(guildId, 'guild:configUpdated', { guildId, domain, updatedAt: Date.now() });
      res.json({ ok: true, config: updated, guildConfig: updated });
    } catch (error) {
      next(error);
    }
  });

  // Explicit cache invalidation (when DB was updated externally by serverless API)
  router.post('/guilds/:guildId/cache/invalidate', async (req, res, next) => {
    try {
      const guildId = SnowflakeSchema.parse(req.params.guildId);
      const domain = String(req.body?.domain || 'all');
      const cfg = await refreshGuildRuntimeState(client, guildId, domain);
      broadcastEvent(guildId, 'guild:configUpdated', { guildId, domain, updatedAt: Date.now() });
      res.json({ ok: true, domain, refreshed: Boolean(cfg) });
    } catch (error) {
      next(error);
    }
  });

  // Paginated mod cases + warnings + case/warning resolution
  router.get('/guilds/:guildId/cases', async (req, res, next) => {
    try {
      const guildId = SnowflakeSchema.parse(req.params.guildId);
      const page = Number(req.query.page || 1);
      const pageSize = Number(req.query.pageSize || 20);
      const action = req.query.action ? String(req.query.action) : undefined;
      const userId = req.query.userId ? SnowflakeSchema.parse(String(req.query.userId)) : undefined;
      const status = req.query.status ? String(req.query.status) : undefined;

      const data = await getModerationCasesPage(guildId, { page, pageSize, action, userId, status });
      res.json(data);
    } catch (error) {
      next(error);
    }
  });

  router.post('/guilds/:guildId/cases/:caseId/resolve', async (req, res, next) => {
    try {
      const guildId = SnowflakeSchema.parse(req.params.guildId);
      const caseId = String(req.params.caseId);
      const status = ['open', 'resolved', 'appealed'].includes(req.body?.status) ? req.body.status : 'resolved';
      const updated = await updateModerationCase(guildId, caseId, {
        status,
        resolvedBy: req.body?.actorUserId || null,
        resolutionNote: req.body?.note || '',
      });
      if (!updated) return res.status(404).json({ error: 'Case not found.' });
      broadcastEvent(guildId, 'guild:actionExecuted', { type: 'case_resolved', caseId, status });
      res.json({ ok: true, case: updated });
    } catch (error) {
      next(error);
    }
  });

  router.post('/guilds/:guildId/warnings/:userId/:warningId/resolve', async (req, res, next) => {
    try {
      const guildId = SnowflakeSchema.parse(req.params.guildId);
      const userId = SnowflakeSchema.parse(req.params.userId);
      const warningId = String(req.params.warningId);
      const status = ['active', 'appealed', 'resolved', 'deleted'].includes(req.body?.status) ? req.body.status : 'appealed';
      const updated = await WarningService.resolveWarning(guildId, userId, warningId, {
        status,
        resolvedBy: req.body?.actorUserId || null,
        resolutionNote: req.body?.note || '',
      });
      broadcastEvent(guildId, 'guild:actionExecuted', { type: 'warning_resolved', userId, warningId, status });
      res.json({ ok: true, warning: updated });
    } catch (error) {
      next(error);
    }
  });

  // Ticket transcripts (admin or member-scoped)
  router.get('/guilds/:guildId/transcripts', async (req, res, next) => {
    try {
      const guildId = SnowflakeSchema.parse(req.params.guildId);
      const ownerUserId = req.query.ownerUserId ? SnowflakeSchema.parse(String(req.query.ownerUserId)) : null;
      const items = await listTicketTranscripts(client, guildId, { ownerUserId, limit: 50 });
      res.json({ items });
    } catch (error) {
      next(error);
    }
  });

  router.get('/guilds/:guildId/transcripts/:channelId', async (req, res, next) => {
    try {
      const guildId = SnowflakeSchema.parse(req.params.guildId);
      const channelId = SnowflakeSchema.parse(req.params.channelId);
      const ownerUserId = req.query.ownerUserId ? SnowflakeSchema.parse(String(req.query.ownerUserId)) : null;
      const item = await getTicketTranscript(client, guildId, channelId, ownerUserId);
      if (!item) return res.status(404).json({ error: 'Transcript not found.' });
      res.json({ transcript: item });
    } catch (error) {
      next(error);
    }
  });

  // Live Discord Actions with Idempotency Keys
  router.post('/guilds/:guildId/actions/:action', async (req, res, next) => {
    try {
      assertCircuitClosed();
      const guildId = SnowflakeSchema.parse(req.params.guildId);
      const action = String(req.params.action || '').toLowerCase();
      const actorUserId = req.body?.actorUserId ? SnowflakeSchema.parse(String(req.body.actorUserId)) : null;
      const payload = req.body?.payload || req.body || {};

      const idempotencyKey = String(req.headers['idempotency-key'] || '');
      if (idempotencyKey) {
        pruneMap(idempotencyCache, 300_000);
        const cacheKey = `${guildId}:${action}:${idempotencyKey}`;
        const existing = idempotencyCache.get(cacheKey);
        if (existing) {
          return res.status(200).json({ ...existing.result, deduplicated: true });
        }
      }

      let result;
      switch (action) {
        case 'deploy-ticket-panel':
          result = await deployTicketPanelAction(client, guildId, actorUserId, payload);
          break;
        case 'deploy-reaction-role':
          result = await deployReactionRoleAction(client, guildId, actorUserId, payload);
          break;
        case 'delete-reaction-role':
          result = await deleteReactionRoleAction(client, guildId, actorUserId, payload.messageId);
          break;
        case 'launch-giveaway':
          result = await launchGiveawayAction(client, guildId, actorUserId, payload);
          break;
        case 'control-giveaway':
          result = await controlGiveawayAction(client, guildId, actorUserId, payload);
          break;
        case 'test-welcome':
          result = await sendTestGreetingAction(client, guildId, actorUserId, { type: 'welcome', channelId: payload.channelId });
          break;
        case 'test-goodbye':
          result = await sendTestGreetingAction(client, guildId, actorUserId, { type: 'goodbye', channelId: payload.channelId });
          break;
        case 'update-welcome':
          result = await updateWelcomeFromDashboard(client, guildId, actorUserId, payload);
          break;
        case 'mod-action':
          result = await executeModAction(client, guildId, actorUserId, payload);
          break;
        case 'deploy-verification-panel':
          result = await deployVerificationPanelAction(client, guildId, actorUserId, payload);
          break;
        case 'manage-counter':
          result = await manageCounterAction(client, guildId, actorUserId, payload);
          break;
        case 'music-control':
          result = await controlMusicAction(client, guildId, actorUserId, payload);
          break;
        case 'manage-ticket':
          result = await manageTicketFromDashboard(client, guildId, actorUserId, payload);
          break;
        case 'update-jtc':
          result = await manageJtcFromDashboard(client, guildId, actorUserId, payload);
          break;
        case 'set-birthday':
          result = await setBirthday(client, guildId, SnowflakeSchema.parse(payload.userId), Number(payload.month), Number(payload.day));
          break;
        case 'delete-birthday':
          result = await deleteBirthday(client, guildId, SnowflakeSchema.parse(payload.userId));
          break;
        default:
          return res.status(404).json({ error: `Unknown action: ${action}` });
      }

      const responseBody = { ok: true, action, result };
      if (idempotencyKey) {
        idempotencyCache.set(`${guildId}:${action}:${idempotencyKey}`, {
          createdAt: Date.now(),
          result: responseBody,
        });
      }

      recordCircuitSuccess();
      broadcastEvent(guildId, 'guild:actionExecuted', { guildId, action, updatedAt: Date.now() });
      res.json(responseBody);
    } catch (error) {
      recordCircuitFailure(error);
      next(error);
    }
  });

  // Member Portal data endpoint (non-admin member view)
  router.get('/guilds/:guildId/member-portal/:userId', async (req, res, next) => {
    try {
      const guildId = SnowflakeSchema.parse(req.params.guildId);
      const userId = SnowflakeSchema.parse(req.params.userId);
      const memberStatus = await getGuildMemberStatus(client, guildId, userId);
      if (!memberStatus.installed || !memberStatus.inGuild) {
        return res.status(403).json({ error: 'You are not a member of this server.' });
      }

      const { getUserLevelData, getXpForLevel } = await import('../services/leveling/leveling.js');
      const { getEconomyData, getMaxBankCapacity } = await import('../utils/economy.js');

      const [levelData, economyData, xpLeaderboard, transcripts, guildConfig] = await Promise.all([
        getUserLevelData(client, guildId, userId),
        getEconomyData(client, guildId, userId),
        getLeaderboard(client, guildId, 25),
        listTicketTranscripts(client, guildId, { ownerUserId: userId, limit: 25 }),
        getGuildConfig(client, guildId),
      ]);

      let economyLeaderboard = [];
      if (db.isAvailable() && typeof pgDb.getTopEconomy === 'function') {
        economyLeaderboard = (await pgDb.getTopEconomy(guildId, 25)) || [];
      }

      const guild = client.guilds.cache.get(guildId);
      res.json({
        guild: { id: guildId, name: guild?.name || 'Server', icon: guild?.icon || null },
        member: memberStatus,
        rank: {
          ...levelData,
          xpToNextLevel: getXpForLevel((levelData.level || 0) + 1),
          leaderboardPosition: (xpLeaderboard.find((u) => u.userId === userId)?.rank) || null,
        },
        economy: {
          wallet: economyData.wallet || 0,
          bank: economyData.bank || 0,
          maxBank: getMaxBankCapacity(economyData),
          dailyStreak: economyData.dailyStreak || 0,
          currencyName: guildConfig?.economySettings?.currencyName || 'coins',
          currencySymbol: guildConfig?.economySettings?.currencySymbol || '$',
        },
        xpLeaderboard,
        economyLeaderboard,
        transcripts,
      });
    } catch (error) {
      next(error);
    }
  });

  // Error handler
  router.use((error, _req, res, _next) => {
    const status = error?.statusCode || (error?.type === 'permission' ? 403 : error?.type === 'validation' ? 400 : 500);
    const message = error?.userMessage || error?.message || 'Gateway error';
    if (status >= 500) {
      logger.error('Gateway route error:', error);
    }
    res.status(status).json({ error: message });
  });

  return router;
}

export function attachGatewayWebSocket(httpServer, client) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const guildSockets = new Map();

  const allowedOrigins = new Set(
    [
      process.env.FRONTEND_URL,
      ...(process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : []),
      'http://localhost:5173',
      'http://localhost:3001',
      'http://127.0.0.1:5173',
    ]
      .filter(Boolean)
      .map((o) => o.trim().replace(/\/$/, ''))
  );

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname !== '/ws/gateway') {
        return;
      }

      // CSWSH protection: validate Origin header
      const origin = String(req.headers.origin || '').replace(/\/$/, '');
      if (origin && !allowedOrigins.has('*') && !allowedOrigins.has(origin)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      const token = url.searchParams.get('token');
      const secret = resolveGatewaySecret(client);
      const claims = verifyHs256Jwt(token, secret);
      if (!claims || !claims.guildId || !claims.userId) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.guildId = String(claims.guildId);
        ws.userId = String(claims.userId);
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    if (!guildSockets.has(ws.guildId)) {
      guildSockets.set(ws.guildId, new Set());
    }
    guildSockets.get(ws.guildId).add(ws);

    ws.send(JSON.stringify({ type: 'connected', guildId: ws.guildId, timestamp: Date.now() }));

    ws.on('close', () => {
      const set = guildSockets.get(ws.guildId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) guildSockets.delete(ws.guildId);
      }
    });
  });

  const broadcastEvent = (guildId, type, payload = {}) => {
    const set = guildSockets.get(guildId);
    if (!set || set.size === 0) return;
    const data = JSON.stringify({ type, ...payload });
    for (const clientWs of set) {
      if (clientWs.readyState === 1) {
        clientWs.send(data);
      }
    }
  };

  return { wss, broadcastEvent };
}
