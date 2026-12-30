// dashboard/lib/router.js — hardened shared API & OAuth2 router for Vercel & standalone Node server

import pg from 'pg';
import {
  checkHttpRateLimit,
  clearCookie,
  getClientIp,
  normalizeText,
  parseCookies,
  randomToken,
  readJsonBody,
  sealCookieValue,
  sendJson,
  sendRedirect,
  setCookie,
  timingSafeEqualStr,
  unsealCookieValue,
  verifyCsrfAndOrigin,
} from './security.js';
import { ActionPayloadSchemas, ConfigPatchBodySchema, SnowflakeSchema } from './validators.js';
import { buildWsAuthInfo, callBotGateway, resolveBotGatewayUrl } from './gatewayClient.js';

const { Pool } = pg;

const DISCORD_API = 'https://discord.com/api/v10';
const OAUTH_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const OAUTH_TOKEN_URL = 'https://discord.com/api/oauth2/token';

const memorySessions = new Map();
const memoryStates = new Map();

let pool = null;
let schemaPromise = null;

// Circuit breaker around outbound Discord OAuth/API calls
const discordCircuit = {
  failures: 0,
  openedAt: 0,
  threshold: 6,
  resetMs: 15_000,
};

function getConfig() {
  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
  const clientId = process.env.DISCORD_CLIENT_ID || process.env.CLIENT_ID || '';
  const clientSecret = process.env.DISCORD_CLIENT_SECRET || '';
  const botToken = process.env.DISCORD_BOT_TOKEN || process.env.DISCORD_TOKEN || '';
  const sessionSecret =
    process.env.SESSION_SECRET ||
    process.env.DASHBOARD_SESSION_SECRET ||
    clientSecret ||
    'dev-insecure-fallback-change-me';

  const rawBotPermissions = (process.env.DISCORD_BOT_PERMISSIONS || '').trim();
  const botPermissions =
    /^\d+$/.test(rawBotPermissions) && BigInt(rawBotPermissions) > 0n
      ? rawBotPermissions
      : '8';

  return {
    frontendUrl,
    clientId,
    clientSecret,
    botToken,
    sessionSecret,
    redirectUri: process.env.DISCORD_REDIRECT_URI || `${frontendUrl}/auth/callback`,
    installRedirectUri: process.env.DISCORD_INSTALL_REDIRECT_URI || `${frontendUrl}/auth/install/callback`,
    botPermissions,
    dbUrl: (process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim(),
  };
}

function getPool() {
  const { dbUrl } = getConfig();
  if (!dbUrl) return null;
  if (!pool) {
    const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
    pool = new Pool({
      connectionString: dbUrl,
      max: process.env.VERCEL ? 2 : 10,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      ssl: isProd || /sslmode=require/i.test(dbUrl) ? { rejectUnauthorized: false } : false,
    });
  }
  return pool;
}

async function ensureSchema() {
  const p = getPool();
  if (!p) return;
  if (!schemaPromise) {
    schemaPromise = p
      .query(`
        CREATE TABLE IF NOT EXISTS fa_sessions (
          id TEXT PRIMARY KEY,
          data JSONB NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL
        );
        CREATE TABLE IF NOT EXISTS fa_oauth_states (
          state TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          data JSONB NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL
        );
        CREATE INDEX IF NOT EXISTS fa_sessions_expiry_idx ON fa_sessions (expires_at);
        CREATE INDEX IF NOT EXISTS fa_oauth_states_expiry_idx ON fa_oauth_states (expires_at);
      `)
      .catch((error) => {
        schemaPromise = null;
        throw error;
      });
  }
  return schemaPromise;
}

async function storeState(state, kind, data, ttlSeconds = 600) {
  const p = getPool();
  if (p) {
    await ensureSchema();
    await p.query(
      `INSERT INTO fa_oauth_states (state, kind, data, expires_at) VALUES ($1, $2, $3::jsonb, NOW() + ($4 * INTERVAL '1 second'))`,
      [state, kind, JSON.stringify(data), ttlSeconds]
    );
    return;
  }
  memoryStates.set(state, { kind, data, expiresAt: Date.now() + ttlSeconds * 1000 });
}

async function consumeState(state, kind) {
  if (!state) return null;
  const p = getPool();
  if (p) {
    await ensureSchema();
    const res = await p.query(
      `DELETE FROM fa_oauth_states WHERE state = $1 AND kind = $2 AND expires_at > NOW() RETURNING data`,
      [state, kind]
    );
    return res.rowCount ? res.rows[0].data : null;
  }
  const entry = memoryStates.get(state);
  memoryStates.delete(state);
  if (!entry || entry.kind !== kind || Date.now() > entry.expiresAt) return null;
  return entry.data;
}

async function saveSession(id, data, ttlSeconds = 86400) {
  const p = getPool();
  if (p) {
    await ensureSchema();
    await p.query(
      `INSERT INTO fa_sessions (id, data, expires_at) VALUES ($1, $2::jsonb, NOW() + ($3 * INTERVAL '1 second'))
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, expires_at = EXCLUDED.expires_at`,
      [id, JSON.stringify(data), ttlSeconds]
    );
    return;
  }
  memorySessions.set(id, { data, expiresAt: Date.now() + ttlSeconds * 1000 });
}

async function loadSessionById(id) {
  if (!id) return null;
  const p = getPool();
  if (p) {
    await ensureSchema();
    const res = await p.query(`SELECT data FROM fa_sessions WHERE id = $1 AND expires_at > NOW()`, [id]);
    if (!res.rowCount) {
      await p.query(`DELETE FROM fa_sessions WHERE id = $1`, [id]).catch(() => {});
      return null;
    }
    return res.rows[0].data;
  }
  const entry = memorySessions.get(id);
  if (!entry || Date.now() > entry.expiresAt) {
    memorySessions.delete(id);
    return null;
  }
  return entry.data;
}

async function deleteSessionById(id) {
  if (!id) return;
  const p = getPool();
  if (p) {
    await ensureSchema();
    await p.query(`DELETE FROM fa_sessions WHERE id = $1`, [id]).catch(() => {});
    return;
  }
  memorySessions.delete(id);
}

function getSessionIdFromReq(req) {
  const { sessionSecret } = getConfig();
  const sealed = parseCookies(req).fa_session;
  if (!sealed) return null;
  return unsealCookieValue(sealed, sessionSecret);
}

async function getAuthenticatedSession(req) {
  const sessionId = getSessionIdFromReq(req);
  if (!sessionId) return null;
  const data = await loadSessionById(sessionId);
  if (!data) return null;
  return { sessionId, data };
}

function canManageGuild(guild) {
  if (guild.owner === true) return true;
  try {
    const permissions = BigInt(guild.permissions_new || guild.permissions || '0');
    const MANAGE_GUILD = 0x20n;
    const ADMINISTRATOR = 0x8n;
    return (permissions & MANAGE_GUILD) === MANAGE_GUILD || (permissions & ADMINISTRATOR) === ADMINISTRATOR;
  } catch {
    return false;
  }
}

async function discordRequest(url, options = {}) {
  if (discordCircuit.openedAt > 0) {
    if (Date.now() - discordCircuit.openedAt < discordCircuit.resetMs) {
      const err = new Error('Discord API temporarily unavailable (circuit open).');
      err.statusCode = 503;
      throw err;
    }
    discordCircuit.openedAt = 0;
    discordCircuit.failures = 0;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const body = await response.text();
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      data = body;
    }
    if (!response.ok) {
      if (response.status === 429 || response.status >= 500) {
        discordCircuit.failures += 1;
        if (discordCircuit.failures >= discordCircuit.threshold) {
          discordCircuit.openedAt = Date.now();
        }
      }
      const err = new Error(`Discord API ${response.status}: ${typeof data === 'string' ? data : JSON.stringify(data)}`);
      err.statusCode = response.status;
      throw err;
    }
    discordCircuit.failures = 0;
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function exchangeOAuthCode(code, redirectUri) {
  const { clientId, clientSecret } = getConfig();
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
  });
  return discordRequest(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
}

async function botIsInGuild(guildId, userId = null) {
  // Prefer live Bot Gateway check (fast in-memory lookup)
  if (resolveBotGatewayUrl()) {
    try {
      if (userId) {
        const res = await callBotGateway('GET', `/guilds/${guildId}/member/${userId}`, null, { timeoutMs: 2500 });
        return { installed: Boolean(res?.installed), memberStatus: res };
      }
      const meta = await callBotGateway('GET', `/guilds/${guildId}/metadata`, null, { timeoutMs: 2500 });
      return { installed: Boolean(meta?.guild?.id), memberStatus: null };
    } catch {
      // fall through to Discord REST check
    }
  }

  const { botToken } = getConfig();
  if (!botToken) return { installed: false, memberStatus: null };
  try {
    await discordRequest(`${DISCORD_API}/guilds/${encodeURIComponent(guildId)}`, {
      headers: { Authorization: `Bot ${botToken}` },
    });
    return { installed: true, memberStatus: null };
  } catch {
    return { installed: false, memberStatus: null };
  }
}

async function buildGuildList(accessToken, userId) {
  const guilds = await discordRequest(`${DISCORD_API}/users/@me/guilds`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  // Check bot presence concurrently (capped gracefully)
  const mapped = await Promise.all(
    (Array.isArray(guilds) ? guilds : []).map(async (guild) => {
      const manageable = canManageGuild(guild);
      const { installed } = await botIsInGuild(guild.id, userId);
      return {
        id: guild.id,
        name: normalizeText(guild.name, 100),
        icon: guild.icon,
        owner: Boolean(guild.owner),
        canManage: manageable,
        permissions: String(guild.permissions_new || guild.permissions || '0'),
        installed,
      };
    })
  );

  return mapped;
}

async function assertGuildAdminAccess(sessionData, guildId) {
  const guild = (sessionData.guilds || []).find((g) => g.id === guildId);
  if (!guild) {
    const err = new Error('You are not a member of this server.');
    err.statusCode = 403;
    throw err;
  }

  // Verify live permission on Bot Gateway whenever available
  if (resolveBotGatewayUrl()) {
    try {
      const live = await callBotGateway('GET', `/guilds/${guildId}/member/${sessionData.user.id}`, null, { timeoutMs: 3000 });
      if (!live?.installed) {
        const err = new Error('FallenAngel is not installed in this server.');
        err.statusCode = 404;
        throw err;
      }
      if (!live.canManageGuild) {
        const err = new Error('You need Manage Server or Administrator permission in this Discord server.');
        err.statusCode = 403;
        throw err;
      }
      return guild;
    } catch (error) {
      if (error.statusCode === 403 || error.statusCode === 404) throw error;
    }
  }

  if (!guild.canManage) {
    const err = new Error('You cannot manage this server.');
    err.statusCode = 403;
    throw err;
  }
  return guild;
}

async function assertGuildMemberAccess(sessionData, guildId) {
  const guild = (sessionData.guilds || []).find((g) => g.id === guildId);
  if (!guild) {
    const err = new Error('You are not a member of this server.');
    err.statusCode = 403;
    throw err;
  }
  return guild;
}

export async function handleApiRequest(req, res, pathname, url) {
  try {
    return await routeApiRequest(req, res, pathname, url);
  } catch (error) {
    if (error?.name === 'ZodError') {
      return sendJson(req, res, 400, {
        error: error.issues?.map((i) => i.message).join('; ') || 'Invalid input.',
      });
    }
    const status = error?.statusCode || 500;
    if (status >= 500) {
      console.error('FallenAngel dashboard API error:', error);
    }
    return sendJson(req, res, status, {
      error: error?.message || 'Internal server error.',
    });
  }
}

async function routeApiRequest(req, res, pathname, url) {
  const cfg = getConfig();
  const ip = getClientIp(req);

  // Rate limit per IP
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  const limitMax = isMutating ? 60 : 180;
  const rl = checkHttpRateLimit(`${isMutating ? 'mut' : 'read'}:${ip}`, limitMax, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });
  }

  // Discord Embedded App SDK config (exposes public clientId already configured in Vercel)
  if (pathname === '/api/activity/config' && req.method === 'GET') {
    return sendJson(req, res, 200, {
      clientId: cfg.clientId || null,
    });
  }

  // Discord Embedded App SDK OAuth2 code -> access_token exchange (stateless, no session cookie)
  if (pathname === '/api/token' && req.method === 'POST') {
    const origin = req.headers.origin ? String(req.headers.origin).replace(/\/$/, '') : null;
    if (origin) {
      let originAllowed = false;
      try {
        const parsedOrigin = new URL(origin);
        const host = parsedOrigin.hostname.toLowerCase();
        const frontendHost = (() => {
          try {
            return new URL(cfg.frontendUrl).hostname.toLowerCase();
          } catch {
            return '';
          }
        })();
        originAllowed =
          host === 'localhost' ||
          host === '127.0.0.1' ||
          host === frontendHost ||
          host.endsWith('.discordsays.com') ||
          host.endsWith('.discord.com') ||
          host === 'discord.com' ||
          host.endsWith('.vercel.app');
      } catch {
        originAllowed = false;
      }
      if (!originAllowed) {
        return sendJson(req, res, 403, { error: 'Blocked cross-origin token request.' });
      }
    }

    if (!cfg.clientId || !cfg.clientSecret) {
      return sendJson(req, res, 500, { error: 'Discord OAuth credentials are not configured.' });
    }

    const body = await readJsonBody(req);
    const code = typeof body?.code === 'string' ? body.code.trim() : '';
    if (!code || code.length > 512) {
      return sendJson(req, res, 400, { error: 'Missing or invalid authorization code.' });
    }

    try {
      const tokenParams = new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        grant_type: 'authorization_code',
        code,
      });
      const tokenData = await discordRequest(OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenParams,
      });
      return sendJson(req, res, 200, {
        access_token: tokenData.access_token,
      });
    } catch (error) {
      console.error('Discord Activity token exchange error:', error);
      const status = error?.statusCode && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 502;
      return sendJson(req, res, status, { error: 'Failed to exchange Discord Activity authorization code.' });
    }
  }

  // CSRF & Origin validation on all other mutating /api/* routes
  if (pathname.startsWith('/api/') && isMutating) {
    const csrfCheck = verifyCsrfAndOrigin(req, cfg.frontendUrl);
    if (!csrfCheck.ok) {
      return sendJson(req, res, 403, { error: csrfCheck.error });
    }
  }

  // Health
  if (pathname === '/api/health' && req.method === 'GET') {
    let gatewayHealth = { connected: false };
    if (resolveBotGatewayUrl()) {
      try {
        gatewayHealth = await callBotGateway('GET', '/health', null, { timeoutMs: 2500 });
      } catch (err) {
        gatewayHealth = { connected: false, error: err.message };
      }
    }
    return sendJson(req, res, 200, {
      ok: true,
      timestamp: new Date().toISOString(),
      databaseConfigured: Boolean(cfg.dbUrl),
      gateway: gatewayHealth,
    });
  }

  // OAuth Login
  if (pathname === '/auth/discord' && req.method === 'GET') {
    if (!cfg.clientId || !cfg.clientSecret) {
      return sendJson(req, res, 500, { error: 'Discord OAuth credentials are not configured.' });
    }
    const state = randomToken(24);
    await storeState(state, 'login', { createdAt: Date.now() }, 600);
    setCookie(res, 'fa_oauth_state', state, { maxAge: 600 });

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      response_type: 'code',
      redirect_uri: cfg.redirectUri,
      scope: 'identify guilds',
      state,
    });
    return sendRedirect(res, `${OAUTH_AUTHORIZE_URL}?${params}`);
  }

  // OAuth Callback
  if (pathname === '/auth/callback' && req.method === 'GET') {
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const cookieState = parseCookies(req).fa_oauth_state;

    if (!code || !state) {
      return sendJson(req, res, 400, { error: 'Missing OAuth code or state.' });
    }
    if (!cookieState || !timingSafeEqualStr(cookieState, state)) {
      return sendJson(req, res, 400, { error: 'Invalid OAuth state. Please restart Discord login.' });
    }

    const stateData = await consumeState(state, 'login');
    if (!stateData) {
      return sendJson(req, res, 400, { error: 'OAuth session expired or already used.' });
    }

    try {
      const token = await exchangeOAuthCode(code, cfg.redirectUri);
      const user = await discordRequest(`${DISCORD_API}/users/@me`, {
        headers: { Authorization: `Bearer ${token.access_token}` },
      });
      const guilds = await buildGuildList(token.access_token, user.id);

      const sessionId = randomToken(32);
      const csrfToken = randomToken(24);
      const sessionData = {
        accessToken: token.access_token,
        csrfToken,
        user: {
          id: user.id,
          username: normalizeText(user.username, 32),
          global_name: user.global_name ? normalizeText(user.global_name, 32) : null,
          avatar: user.avatar || null,
        },
        guilds,
        createdAt: Date.now(),
      };

      await saveSession(sessionId, sessionData, 86400);
      const sealedSession = sealCookieValue(sessionId, cfg.sessionSecret);
      setCookie(res, 'fa_session', sealedSession, { maxAge: 86400, httpOnly: true });
      setCookie(res, 'fa_csrf', csrfToken, { maxAge: 86400, httpOnly: false });
      clearCookie(res, 'fa_oauth_state');

      return sendRedirect(res, `${cfg.frontendUrl}/?authenticated=1&view=servers`);
    } catch (error) {
      console.error('Discord OAuth callback error:', error);
      return sendJson(req, res, 500, { error: 'Discord authorization failed.' });
    }
  }

  // Bot Install Flow (supports optional guild_id for 1-click redirect right back into that server's dashboard!)
  if (pathname === '/auth/install' && req.method === 'GET') {
    const returnTo = url.searchParams.get('return_to') === 'dashboard' ? 'dashboard' : 'home';
    const targetGuildId = url.searchParams.get('guild_id');
    const validGuildId = targetGuildId && SnowflakeSchema.safeParse(targetGuildId).success ? targetGuildId : null;
    const state = randomToken(24);
    const sessionId = getSessionIdFromReq(req);

    await storeState(state, 'install', { returnTo, guildId: validGuildId, sessionId, createdAt: Date.now() }, 600);

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      scope: 'bot applications.commands',
      permissions: cfg.botPermissions,
      integration_type: '0',
      response_type: 'code',
      redirect_uri: cfg.installRedirectUri,
      state,
    });
    if (validGuildId) {
      params.set('guild_id', validGuildId);
      params.set('disable_guild_select', 'true');
    }
    return sendRedirect(res, `${OAUTH_AUTHORIZE_URL}?${params}`);
  }

  if (pathname === '/auth/install/callback' && req.method === 'GET') {
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const installedGuildId = url.searchParams.get('guild_id');
    const stateData = await consumeState(state, 'install');

    if (!code || !stateData) {
      return sendJson(req, res, 400, { error: 'Invalid or expired installation session.' });
    }

    try {
      await exchangeOAuthCode(code, cfg.installRedirectUri);

      if (stateData.sessionId) {
        const sessionData = await loadSessionById(stateData.sessionId);
        if (sessionData?.accessToken) {
          sessionData.guilds = await buildGuildList(sessionData.accessToken, sessionData.user.id);
          await saveSession(stateData.sessionId, sessionData, 86400);
        }
      }

      const finalGuildId =
        (installedGuildId && SnowflakeSchema.safeParse(installedGuildId).success ? installedGuildId : null) ||
        stateData.guildId;

      if (stateData.returnTo === 'dashboard' && finalGuildId) {
        return sendRedirect(res, `${cfg.frontendUrl}/?view=dashboard&guild=${encodeURIComponent(finalGuildId)}`);
      }
      return sendRedirect(res, `${cfg.frontendUrl}${stateData.returnTo === 'dashboard' ? '/?view=servers' : '/'}`);
    } catch (error) {
      console.error('Install callback error:', error);
      return sendJson(req, res, 500, { error: 'Could not complete bot installation.' });
    }
  }

  // Logout
  if (pathname === '/auth/logout' && req.method === 'GET') {
    const sessionId = getSessionIdFromReq(req);
    if (sessionId) await deleteSessionById(sessionId);
    clearCookie(res, 'fa_session', true);
    clearCookie(res, 'fa_csrf', false);
    return sendRedirect(res, cfg.frontendUrl);
  }

  // Session check (refresh CSRF cookie if missing)
  if (pathname === '/api/session' && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) {
      return sendJson(req, res, 200, { authenticated: false });
    }

    let csrfToken = auth.data.csrfToken;
    if (!csrfToken) {
      csrfToken = randomToken(24);
      auth.data.csrfToken = csrfToken;
      await saveSession(auth.sessionId, auth.data, 86400);
    }
    if (!parseCookies(req).fa_csrf) {
      setCookie(res, 'fa_csrf', csrfToken, { maxAge: 86400, httpOnly: false });
    }

    return sendJson(req, res, 200, {
      authenticated: true,
      user: auth.data.user,
      guilds: auth.data.guilds || [],
      csrfToken,
    });
  }

  // Refresh guild list on demand
  if (pathname === '/api/guilds/refresh' && req.method === 'POST') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guilds = await buildGuildList(auth.data.accessToken, auth.data.user.id);
    auth.data.guilds = guilds;
    await saveSession(auth.sessionId, auth.data, 86400);
    return sendJson(req, res, 200, { guilds });
  }

  // Guild status
  const statusMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/status$/);
  if (statusMatch && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(statusMatch[1]);
    const guild = await assertGuildMemberAccess(auth.data, guildId);
    const { installed } = await botIsInGuild(guildId, auth.data.user.id);
    guild.installed = installed;
    await saveSession(auth.sessionId, auth.data, 86400);
    return sendJson(req, res, 200, { installed });
  }

  // Guild invite URL (redirects right back into dashboard after install)
  const inviteMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/invite$/);
  if (inviteMatch && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(inviteMatch[1]);
    await assertGuildAdminAccessSafeForInvite(auth.data, guildId);

    const state = randomToken(24);
    await storeState(state, 'install', { returnTo: 'dashboard', guildId, sessionId: auth.sessionId, createdAt: Date.now() }, 600);

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      scope: 'bot applications.commands',
      permissions: cfg.botPermissions,
      guild_id: guildId,
      disable_guild_select: 'true',
      integration_type: '0',
      response_type: 'code',
      redirect_uri: cfg.installRedirectUri,
      state,
    });
    return sendJson(req, res, 200, { url: `${OAUTH_AUTHORIZE_URL}?${params}` });
  }

  // WebSocket live-sync token for authenticated guild admins
  const wsTokenMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/ws-token$/);
  if (wsTokenMatch && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(wsTokenMatch[1]);
    await assertGuildAdminAccess(auth.data, guildId);
    const wsInfo = buildWsAuthInfo(guildId, auth.data.user.id);
    if (!wsInfo) return sendJson(req, res, 200, { supported: false });
    return sendJson(req, res, 200, { supported: true, ...wsInfo });
  }

  // Admin: Full Guild Bundle
  const bundleMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/bundle$/);
  if (bundleMatch && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(bundleMatch[1]);
    await assertGuildAdminAccess(auth.data, guildId);
    const data = await callBotGateway(
      'GET',
      `/guilds/${guildId}/bundle?actorUserId=${encodeURIComponent(auth.data.user.id)}`,
      null,
      { timeoutMs: 5000 }
    );
    return sendJson(req, res, 200, data);
  }

  // Admin: Patch Guild Config
  const configMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/config$/);
  if (configMatch && (req.method === 'PATCH' || req.method === 'POST')) {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(configMatch[1]);
    await assertGuildAdminAccess(auth.data, guildId);

    const rawBody = await readJsonBody(req);
    const parsed = ConfigPatchBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }

    const result = await callBotGateway(
      'PATCH',
      `/guilds/${guildId}/config`,
      {
        actorUserId: auth.data.user.id,
        domain: parsed.data.domain,
        patch: parsed.data.patch,
      },
      { timeoutMs: 5000 }
    );
    return sendJson(req, res, 200, result);
  }

  // Admin: Paginated Mod Cases
  const casesMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/cases$/);
  if (casesMatch && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(casesMatch[1]);
    await assertGuildAdminAccess(auth.data, guildId);

    const qs = new URLSearchParams();
    for (const key of ['page', 'pageSize', 'action', 'userId', 'status']) {
      const val = url.searchParams.get(key);
      if (val) qs.set(key, val);
    }
    const data = await callBotGateway('GET', `/guilds/${guildId}/cases?${qs.toString()}`);
    return sendJson(req, res, 200, data);
  }

  // Admin: Resolve / Appeal Case
  const caseResolveMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/cases\/([^/]+)\/resolve$/);
  if (caseResolveMatch && req.method === 'POST') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(caseResolveMatch[1]);
    await assertGuildAdminAccess(auth.data, guildId);
    const body = await readJsonBody(req);
    const data = await callBotGateway('POST', `/guilds/${guildId}/cases/${encodeURIComponent(caseResolveMatch[2])}/resolve`, {
      actorUserId: auth.data.user.id,
      status: body.status,
      note: body.note,
    });
    return sendJson(req, res, 200, data);
  }

  // Admin: Resolve / Appeal Warning
  const warnResolveMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/warnings\/([^/]+)\/([^/]+)\/resolve$/);
  if (warnResolveMatch && req.method === 'POST') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(warnResolveMatch[1]);
    const targetUserId = SnowflakeSchema.parse(warnResolveMatch[2]);
    await assertGuildAdminAccess(auth.data, guildId);
    const body = await readJsonBody(req);
    const data = await callBotGateway(
      'POST',
      `/guilds/${guildId}/warnings/${targetUserId}/${encodeURIComponent(warnResolveMatch[3])}/resolve`,
      {
        actorUserId: auth.data.user.id,
        status: body.status,
        note: body.note,
      }
    );
    return sendJson(req, res, 200, data);
  }

  // Admin: View Any Guild Ticket Transcript
  const transcriptDetailMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/transcripts\/([^/]+)$/);
  if (transcriptDetailMatch && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(transcriptDetailMatch[1]);
    const channelId = SnowflakeSchema.parse(transcriptDetailMatch[2]);
    await assertGuildAdminAccess(auth.data, guildId);
    const data = await callBotGateway('GET', `/guilds/${guildId}/transcripts/${channelId}`);
    return sendJson(req, res, 200, data);
  }

  // Admin: Execute Live Discord Action
  const actionMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/actions\/([^/]+)$/);
  if (actionMatch && req.method === 'POST') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(actionMatch[1]);
    const action = actionMatch[2].toLowerCase();
    await assertGuildAdminAccess(auth.data, guildId);

    const schema = ActionPayloadSchemas[action];
    if (!schema) {
      return sendJson(req, res, 404, { error: `Unsupported action: ${action}` });
    }

    const rawBody = await readJsonBody(req);
    const parsed = schema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '),
      });
    }

    const idempotencyKey = req.headers['idempotency-key'] ? String(req.headers['idempotency-key']).slice(0, 128) : null;
    const data = await callBotGateway(
      'POST',
      `/guilds/${guildId}/actions/${action}`,
      { actorUserId: auth.data.user.id, payload: parsed.data },
      { timeoutMs: 5000, idempotencyKey }
    );
    return sendJson(req, res, 200, data);
  }

  // Member Portal (regular Discord member view — XP rank, Economy, Leaderboards, own Ticket Transcripts)
  const memberPortalMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/member-portal$/);
  if (memberPortalMatch && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(memberPortalMatch[1]);
    await assertGuildMemberAccess(auth.data, guildId);
    const data = await callBotGateway('GET', `/guilds/${guildId}/member-portal/${auth.data.user.id}`);
    return sendJson(req, res, 200, data);
  }

  const memberTranscriptMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/member-transcripts\/([^/]+)$/);
  if (memberTranscriptMatch && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(memberTranscriptMatch[1]);
    const channelId = SnowflakeSchema.parse(memberTranscriptMatch[2]);
    await assertGuildMemberAccess(auth.data, guildId);
    const data = await callBotGateway(
      'GET',
      `/guilds/${guildId}/transcripts/${channelId}?ownerUserId=${encodeURIComponent(auth.data.user.id)}`
    );
    return sendJson(req, res, 200, data);
  }

  return sendJson(req, res, 404, { error: 'Not found.' });
}

async function assertGuildAdminAccessSafeForInvite(sessionData, guildId) {
  const guild = (sessionData.guilds || []).find((g) => g.id === guildId);
  if (!guild || !guild.canManage) {
    const err = new Error('You cannot invite FallenAngel to this server.');
    err.statusCode = 403;
    throw err;
  }
  return guild;
}
