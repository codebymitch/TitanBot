// dashboard/lib/router.js — Direct Neon PostgreSQL + Discord v10 REST API router (zero Railway dependency)

import crypto from 'node:crypto';
import {
  checkHttpRateLimit,
  clearCookie,
  getClientIp,
  normalizeText,
  parseCookies,
  randomToken,
  readJsonBody,
  readRawBody,
  sealCookieValue,
  sendJson,
  sendRedirect,
  setCookie,
  timingSafeEqualStr,
  unsealCookieValue,
  verifyCsrfAndOrigin,
} from './security.js';
import {
  ActionPayloadSchemas,
  AdminCreateCodeBodySchema,
  AdminPauseInstaBodySchema,
  BillingCheckoutBodySchema,
  BillingUpgradeTierSchema,
  BotProfileBodySchema,
  ConfigPatchBodySchema,
  CreateAppEmojiBodySchema,
  CreateGuildEmojiBodySchema,
  DropCodeRedeemBodySchema,
  EntityIdSchema,
  InstagramQuestBodySchema,
  PremiumCardsBodySchema,
  RenameGuildEmojiBodySchema,
  ResolveStatusBodySchema,
  SnowflakeSchema,
  TopggQuestBodySchema,
} from './validators.js';
import { buildWsAuthInfo, notifyBotGateway, resolveBotGatewayUrl } from './gatewayClient.js';
import { buildCommandAccessSnapshot } from './commandCatalog.js';
import { FEATURE_FLAGS } from './featureFlags.js';
import { FREE_PLAN_LIMITS } from './premiumConfig.js';
import {
  DEFAULT_AUTOMOD_PRESET,
  DEFAULT_LEVELING_PRESET,
  DEFAULT_REACTION_ROLE,
  DEFAULT_RULES_EMBEDS,
  DEFAULT_TICKET_PANEL,
  DEFAULT_WELCOME_TEMPLATE,
} from './botDefaults.js';
import {
  createBillingCheckout,
  createProratedUpgradeOrder,
  getBillingPlansSnapshot,
  processBillingWebhook,
} from './billing.js';
import {
  claimMilestone50Quest,
  claimTopggQuest,
  createPromoCode,
  getOwnerProAuditSnapshot,
  isDashboardBotOwner,
  pauseInstagramByHandle,
  redeemPromoCode,
  verifyInstagramFollowQuest,
} from './quests.js';
import {
  addDashboardAuditLog,
  addModCase,
  addWarning,
  deleteBirthday,
  deleteCustomCommand,
  deleteGiveaway,
  deleteReactionRole,
  ensureAuthSchema,
  ensureBillingSchema,
  evaluateGuildGracePeriod,
  getAutomodStrikes,
  getBirthdays,
  getCounters,
  getDashboardAuditLogs,
  getDbUrl,
  getEconomyLeaderboard,
  getGiveaways,
  getGuildChannelLocks,
  getGuildConfig,
  getGuildCriminals,
  getGuildEntitlementSnapshot,
  getGuildSubscription,
  getGuildSyncStatus,
  getGuildWarnings,
  getJoinToCreateConfig,
  getMemberPortalData,
  getModCasesPage,
  getPool,
  getReactionRoles,
  getTicketsAndStats,
  getTranscript,
  getWelcomeConfig,
  getXpLeaderboard,
  listCustomCommands,
  listTranscripts,
  patchGuildConfig,
  resolveModCase,
  resolveWarning,
  saveCounters,
  saveReactionRole,
  setBirthday,
  updateTicketStatus,
  upsertCustomCommand,
  upsertGiveaway,
  upsertGuildChannelLocks,
  upsertGuildSyncStatus,
  upsertJoinToCreateConfig,
  upsertWelcomeConfig,
} from './db.js';
import {
  botRest,
  checkBotInGuild,
  createApplicationEmojiRest,
  createDiscordChannel,
  createDiscordRole,
  createGuildEmojiRest,
  deleteApplicationEmojiRest,
  deleteDiscordChannel,
  deleteDiscordMessage,
  deleteGuildEmojiRest,
  discordFetch,
  executeModActionRest,
  fetchApplicationEmojisRest,
  fetchBotGuildIds,
  fetchEmojiDataUriFromCdn,
  fetchGuildEmojisRest,
  fetchGuildLiveMetadata,
  fetchMemberPermissions,
  getBotToken,
  hexToInt,
  invalidateGuildLiveCache,
  patchDiscordChannel,
  patchGuildBotProfile,
  renameGuildEmojiRest,
  sendOrEditMessage,
  sendOwnerDmRest,
} from './discordRest.js';

const DISCORD_API = 'https://discord.com/api/v10';
const OAUTH_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const OAUTH_TOKEN_URL = 'https://discord.com/api/oauth2/token';

const memorySessions = new Map();
const memoryStates = new Map();
let appEmojisCache = { items: null, expiresAt: 0 };

function resolveFrontendUrl(req) {
  const configured = (process.env.NEXT_PUBLIC_APP_URL || process.env.FRONTEND_URL || '').trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim().replace(/\/+$/, '')}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL.trim().replace(/\/+$/, '')}`;
  }
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  if (!isProd && req?.headers?.host) {
    const rawHost = String(req.headers.host).split(',')[0].trim();
    if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawHost)) {
      return `http://${rawHost}`;
    }
  }
  return isProd ? 'https://fallen-angel-ruby.vercel.app' : 'http://localhost:5173';
}

function getConfig(req = null) {
  const frontendUrl = resolveFrontendUrl(req);
  const clientId = (process.env.DISCORD_CLIENT_ID || process.env.CLIENT_ID || '').trim();
  const clientSecret = (process.env.DISCORD_CLIENT_SECRET || '').trim();
  const botToken = getBotToken();
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const sessionSecret =
    process.env.SESSION_SECRET ||
    process.env.DASHBOARD_SESSION_SECRET ||
    clientSecret ||
    (isProd ? '' : 'dev-local-session-secret');

  if (isProd && !sessionSecret) {
    const err = new Error('Server session secret is not configured.');
    err.statusCode = 500;
    throw err;
  }

  const rawBotPermissions = (process.env.DISCORD_BOT_PERMISSIONS || '').trim();
  const botPermissions =
    /^\d+$/.test(rawBotPermissions) && BigInt(rawBotPermissions) > 0n
      ? rawBotPermissions
      : '8';

  const rawRedirectUri = (process.env.DISCORD_REDIRECT_URI || `${frontendUrl}/auth/callback`).trim().replace(/\/+$/, '');
  const rawInstallRedirectUri = (process.env.DISCORD_INSTALL_REDIRECT_URI || `${frontendUrl}/auth/install/callback`)
    .trim()
    .replace(/\/+$/, '');

  return {
    frontendUrl,
    clientId,
    clientSecret,
    botToken,
    sessionSecret,
    redirectUri: rawRedirectUri,
    installRedirectUri: rawInstallRedirectUri,
    botPermissions,
    dbUrl: getDbUrl(),
  };
}

async function storeState(state, kind, data, ttlSeconds = 600) {
  const p = getPool();
  if (p) {
    await ensureAuthSchema();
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
    await ensureAuthSchema();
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
    await ensureAuthSchema();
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
    await ensureAuthSchema();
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
    await ensureAuthSchema();
    await p.query(`DELETE FROM fa_sessions WHERE id = $1`, [id]).catch(() => {});
    return;
  }
  memorySessions.delete(id);
}

function getSessionIdFromReq(req) {
  const { sessionSecret } = getConfig(req);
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

async function exchangeOAuthCode(code, redirectUri, req = null) {
  const { clientId, clientSecret } = getConfig(req);
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
  });
  return discordFetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  }, { timeoutMs: 15_000 });
}

async function buildGuildList(userAccessToken, { bypassCache = false, bypassBotCache = false } = {}) {
  const resolvedBypassCache = Boolean(bypassCache || bypassBotCache);
  const [guilds, botGuildIds] = await Promise.all([
    discordFetch(
      `${DISCORD_API}/users/@me/guilds`,
      {
        headers: { Authorization: `Bearer ${userAccessToken}` },
      },
      { timeoutMs: 15_000 }
    ),
    fetchBotGuildIds({ bypassCache: resolvedBypassCache }),
  ]);

  return (Array.isArray(guilds) ? guilds : []).map((guild) => ({
    id: guild.id,
    name: normalizeText(guild.name, 100),
    icon: guild.icon || null,
    owner: Boolean(guild.owner),
    canManage: canManageGuild(guild),
    permissions: String(guild.permissions_new || guild.permissions || '0'),
    installed: botGuildIds.has(String(guild.id)),
  }));
}

async function assertGuildAdminAccess(sessionData, guildId) {
  const guild = (sessionData.guilds || []).find((g) => g.id === guildId);
  if (!guild) {
    const err = new Error('You are not a member of this server.');
    err.statusCode = 403;
    throw err;
  }
  if (!guild.canManage) {
    const err = new Error('You need Manage Server or Administrator permission in this Discord server.');
    err.statusCode = 403;
    throw err;
  }

  // Live verify bot presence & member permissions via Discord REST if DISCORD_TOKEN is present
  if (getBotToken()) {
    const live = await fetchMemberPermissions(guildId, sessionData.user.id);
    if (!live) {
      const botIn = await checkBotInGuild(guildId);
      if (!botIn) {
        const err = new Error('Fallen Angel is not installed in this server.');
        err.statusCode = 404;
        throw err;
      }
      const err = new Error('Could not verify your server permissions with Discord.');
      err.statusCode = 403;
      throw err;
    }
    if (!live.inGuild) {
      const err = new Error('You are not a member of this server.');
      err.statusCode = 403;
      throw err;
    }
    if (!live.canManageGuild) {
      const err = new Error('You need Manage Server or Administrator permission in this Discord server.');
      err.statusCode = 403;
      throw err;
    }
  }

  return guild;
}

export async function requireGuildAdmin(req, guildId) {
  const auth = await getAuthenticatedSession(req);
  if (!auth) {
    const err = new Error('Not authenticated.');
    err.statusCode = 401;
    throw err;
  }
  const parsedGuildId = SnowflakeSchema.parse(guildId);
  const guild = await assertGuildAdminAccess(auth.data, parsedGuildId);
  return { auth, guild, guildId: parsedGuildId };
}

function checkUserRateLimit(res, userId, bucket = 'mut', maxAttempts = 45, windowMs = 60_000) {
  const rl = checkHttpRateLimit(`user:${bucket}:${userId}`, maxAttempts, windowMs);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return rl;
  }
  return rl;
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

function parseDurationToMs(durationStr) {
  const match = String(durationStr || '').trim().match(/^(\d+)([smhd])$/i);
  if (!match) return 3600_000;
  const n = Number(match[1]);
  const unit = match[2].toLowerCase();
  const mult = unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3600_000 : 86400_000;
  return Math.max(10_000, Math.min(n * mult, 30 * 86400_000));
}

const LEVEL_TIER_ROLES = [
  { key: 'tier_2', level: 2, name: '🌱・Shy', color: 0x86efac },
  { key: 'tier_5', level: 5, name: '💬・Chatter', color: 0x60a5fa },
  { key: 'tier_10', level: 10, name: '✨・Engager', color: 0xa78bfa },
  { key: 'tier_15', level: 15, name: '🔥・Regular', color: 0xfb923c },
  { key: 'tier_25', level: 25, name: '⚡・Yapper', color: 0xfacc15 },
  { key: 'tier_40', level: 40, name: '👑・Server Legend', color: 0xf472b6 },
];

const ACHIEVEMENT_ROLES = [
  { key: 'gambler', name: '🎰・Gambler', color: 0xf43f5e },
  { key: 'investor', name: '📈・Investor', color: 0x10b981 },
  { key: 'miner', name: '⛏️・Miner', color: 0xf59e0b },
  { key: 'puzzle_master', name: '🧩・Puzzle Master', color: 0x38bdf8 },
  { key: 'dedicated', name: '🔥・Dedicated', color: 0xfb7185 },
];

function formatDiscordSyncError(err) {
  const code = Number(err?.discordCode || 0);
  const status = Number(err?.statusCode || 0);
  if (status === 403 || code === 50013 || code === 50001) {
    return {
      isPermissionError: true,
      statusCode: 403,
      message:
        'Missing Discord Permissions: grant FallenAngel Manage Roles, Manage Channels, and Send Messages in the target channel.',
    };
  }
  if (status === 404 || code === 10003 || code === 10008) {
    return {
      isPermissionError: false,
      statusCode: 404,
      message: 'Selected Discord channel or message no longer exists.',
    };
  }
  return {
    isPermissionError: false,
    statusCode: status || 500,
    message: err?.message || 'Could not sync change to Discord.',
  };
}

async function recordSyncAndAudit({
  guildId,
  actorUser,
  module,
  summary,
  status = 'synced',
  detail = null,
  sendLogEmbed = true,
}) {
  const userId = actorUser?.id || '0';
  const userTag = actorUser?.global_name || actorUser?.username || 'Admin';
  const saved = await addDashboardAuditLog({
    guildId,
    userId,
    userTag,
    module,
    summary,
    status,
    detail,
  });

  if (sendLogEmbed) {
    getGuildConfig(guildId)
      .then((cfg) => {
        const auditChannel = cfg?.logging?.channels?.audit;
        if (!cfg?.logging?.enabled || !auditChannel) return null;
        const isWarn = status !== 'synced';
        return sendOrEditMessage(auditChannel, {
          embeds: [
            {
              title: isWarn ? '⚠️ Dashboard Sync Warning' : '🛠️ Dashboard Update Applied',
              description: `**By:** <@${userId}> (${userTag})\n**Module:** \`${module}\`\n**Change:** ${summary}${detail ? `\n**Detail:** ${detail}` : ''}`,
              color: isWarn ? 0xf5c418 : 0x22c55e,
              footer: { text: 'FallenAngel Dashboard Audit' },
              timestamp: new Date().toISOString(),
            },
          ],
        }).catch(() => {});
      })
      .catch(() => {});
  }

  return saved;
}

async function executeDashboardAction(guildId, action, actorUser, payload) {
  const actorUserId = actorUser.id;
  const actorLabel = `${actorUser.username} (${actorUserId})`;

  switch (action) {
    case 'deploy-ticket-panel': {
      const cfg = await getGuildConfig(guildId);
      const channelId = payload.channelId || cfg.ticketPanelChannelId;
      const title = payload.panelTitle || cfg.templates?.ticketPanel?.title || DEFAULT_TICKET_PANEL.title;
      const description =
        payload.panelMessage ||
        cfg.ticketPanelMessage ||
        cfg.templates?.ticketPanel?.description ||
        DEFAULT_TICKET_PANEL.description;
      const buttonLabel = payload.buttonLabel || cfg.ticketButtonLabel || DEFAULT_TICKET_PANEL.buttonLabel;
      const colorHex = payload.color || cfg.templates?.ticketPanel?.color || DEFAULT_TICKET_PANEL.color;
      const footerText = payload.footer || cfg.templates?.ticketPanel?.footer || DEFAULT_TICKET_PANEL.footer;
      const existingMsgId =
        payload.updateExisting && cfg.ticketPanelChannelId === channelId ? cfg.ticketPanelMessageId : null;

      const msg = await sendOrEditMessage(
        channelId,
        {
          embeds: [
            {
              title: title.slice(0, 256),
              description: description.slice(0, 4000),
              color: hexToInt(colorHex, 0x2ecc71),
              footer: { text: footerText.slice(0, 500) },
            },
          ],
          components: [
            {
              type: 1,
              components: [
                {
                  type: 2,
                  style: 3,
                  custom_id: 'create_ticket',
                  label: buttonLabel.slice(0, 80),
                  emoji: { name: '🎟️' },
                },
              ],
            },
          ],
        },
        existingMsgId
      );

      await patchGuildConfig(guildId, {
        ticketPanelChannelId: channelId,
        ticketPanelMessageId: msg.id,
        ticketPanelMessage: description,
        ticketButtonLabel: buttonLabel,
        templates: {
          ...(cfg.templates || {}),
          ticketPanel: {
            ...(cfg.templates?.ticketPanel || {}),
            title,
            color: colorHex,
            description,
            footer: footerText,
            buttonLabel,
          },
        },
      });
      await upsertGuildChannelLocks(guildId, {
        ticketChannelId: channelId,
        ticketPanelMessageId: msg.id,
      }).catch(() => {});

      return {
        messageId: msg.id,
        channelId,
        url: `https://discord.com/channels/${guildId}/${channelId}/${msg.id}`,
      };
    }

    case 'deploy-reaction-role': {
      const entitlement = await getGuildEntitlementSnapshot(guildId).catch(() => ({ isPro: false }));
      const uniqueIds = [...new Set(payload.roleIds)];
      if (!entitlement.isPro) {
        const existingPanels = await getReactionRoles(guildId, { limit: 200 });
        if (existingPanels.length >= FREE_PLAN_LIMITS.reactionRolePanels) {
          const err = new Error(
            `Free Plan allows up to ${FREE_PLAN_LIMITS.reactionRolePanels} Reaction Role panels. Upgrade to Pro for unlimited panels.`
          );
          err.statusCode = 403;
          throw err;
        }
        if (uniqueIds.length > FREE_PLAN_LIMITS.rolesPerReactionPanel) {
          const err = new Error(
            `Free Plan allows up to ${FREE_PLAN_LIMITS.rolesPerReactionPanel} roles per Reaction Role panel. Upgrade to Pro for up to 25 roles.`
          );
          err.statusCode = 403;
          throw err;
        }
      }

      const roles = await botRest(`/guilds/${encodeURIComponent(guildId)}/roles`);
      const roleMap = new Map((Array.isArray(roles) ? roles : []).map((r) => [String(r.id), r]));
      const resolvedRoles = uniqueIds
        .map((id) => roleMap.get(String(id)))
        .filter(Boolean);

      if (resolvedRoles.length === 0) {
        const err = new Error('No valid roles found in this server.');
        err.statusCode = 400;
        throw err;
      }

      const parseDiscordEmoji = (raw) => {
        if (!raw || typeof raw !== 'string') return undefined;
        const val = raw.trim();
        if (!val) return undefined;
        const customMatch = val.match(/^<(a?):([a-zA-Z0-9_]{1,64}):(\d{17,20})>$/);
        if (customMatch) {
          return {
            id: customMatch[3],
            name: customMatch[2],
            ...(customMatch[1] ? { animated: true } : {}),
          };
        }
        const idNameMatch = val.match(/^(\d{17,20}):([a-zA-Z0-9_]{1,64})$/);
        if (idNameMatch) {
          return { id: idNameMatch[1], name: idNameMatch[2] };
        }
        if (/^\d{17,20}$/.test(val)) {
          return { id: val };
        }
        return { name: val.slice(0, 32) };
      };

      const roleEmojis = payload.roleEmojis || {};

      const embed = {
        title: payload.title.slice(0, 256),
        description: payload.description.slice(0, 2000),
        color: hexToInt(payload.color, 0x2563eb),
        fields: [
          {
            name: 'Available Roles',
            value: resolvedRoles
              .map((r) => {
                const rawEmoji = roleEmojis[String(r.id)];
                return rawEmoji ? `${rawEmoji} <@&${r.id}>` : `• <@&${r.id}>`;
              })
              .join('\n')
              .slice(0, 1024),
          },
        ],
      };

      const selectMenu = {
        type: 3,
        custom_id: 'reaction_roles',
        placeholder: 'Choose roles to toggle...',
        min_values: 0,
        max_values: resolvedRoles.length,
        options: resolvedRoles.slice(0, 25).map((r) => {
          const emoji = parseDiscordEmoji(roleEmojis[String(r.id)]);
          return {
            label: String(r.name).slice(0, 100),
            value: String(r.id),
            description: `Toggle the ${r.name} role`.slice(0, 100),
            ...(emoji ? { emoji } : {}),
          };
        }),
      };

      const msg = await sendOrEditMessage(payload.channelId, {
        embeds: [embed],
        components: [{ type: 1, components: [selectMenu] }],
      });

      const saved = await saveReactionRole(guildId, {
        guildId,
        channelId: payload.channelId,
        messageId: msg.id,
        roles: resolvedRoles.map((r) => r.id),
        roleEmojis,
        title: payload.title,
        createdAt: new Date().toISOString(),
      });

      return { ...saved, url: `https://discord.com/channels/${guildId}/${payload.channelId}/${msg.id}` };
    }

    case 'delete-reaction-role': {
      const panels = await getReactionRoles(guildId);
      const target = panels.find((p) => String(p.messageId) === String(payload.messageId));
      if (target?.channelId) {
        await deleteDiscordMessage(target.channelId, target.messageId).catch(() => {});
      }
      await deleteReactionRole(guildId, payload.messageId);
      return { deleted: true, messageId: payload.messageId };
    }

    case 'create-channel': {
      const discordType = payload.type === 'voice' ? 2 : payload.type === 'category' ? 4 : 0;
      const body = {
        name: payload.name.slice(0, 100),
        type: discordType,
        ...(payload.parentId && discordType !== 4 ? { parent_id: payload.parentId } : {}),
        ...(payload.topic && discordType === 0 ? { topic: payload.topic.slice(0, 1024) } : {}),
      };
      const ch = await createDiscordChannel(guildId, body);
      return {
        id: String(ch.id),
        name: ch.name,
        type: ch.type,
        parentId: ch.parent_id ? String(ch.parent_id) : null,
      };
    }

    case 'create-role': {
      const body = {
        name: payload.name.slice(0, 100),
        color: payload.color ? hexToInt(payload.color, 0) : 0,
        hoist: Boolean(payload.hoist),
        mentionable: Boolean(payload.mentionable),
      };
      const role = await createDiscordRole(guildId, body);
      return {
        id: String(role.id),
        name: role.name,
        color: role.color,
      };
    }

    case 'launch-giveaway': {
      const entitlement = await getGuildEntitlementSnapshot(guildId).catch(() => ({ isPro: false }));
      if (!entitlement.isPro) {
        const existingGiveaways = await getGiveaways(guildId, { limit: 200 });
        const activeCount = existingGiveaways.filter((g) => !g.ended && (!g.endsAt || Number(g.endsAt) > Date.now())).length;
        if (activeCount >= FREE_PLAN_LIMITS.activeGiveaways) {
          const err = new Error(
            `Free Plan allows up to ${FREE_PLAN_LIMITS.activeGiveaways} concurrent active giveaways. Upgrade to Pro for unlimited giveaways.`
          );
          err.statusCode = 403;
          throw err;
        }
      }

      const durationMs = parseDurationToMs(payload.duration);
      const endsAtMs = Date.now() + durationMs;
      const endsAtSec = Math.floor(endsAtMs / 1000);

      const msg = await sendOrEditMessage(payload.channelId, {
        embeds: [
          {
            title: `🎉 ${payload.prize}`,
            description: `Click **Enter Giveaway** below to join!\n\n• **Winners:** ${payload.winners}\n• **Ends:** <t:${endsAtSec}:R> (<t:${endsAtSec}:F>)\n• **Host:** <@${actorUserId}>`,
            color: 0xf5c418,
            footer: { text: `${payload.winners} winner(s) • Fallen Angel Giveaways` },
            timestamp: new Date(endsAtMs).toISOString(),
          },
        ],
        components: [
          {
            type: 1,
            components: [
              { type: 2, style: 1, custom_id: 'giveaway_join', label: 'Enter Giveaway', emoji: { name: '🎉' } },
              { type: 2, style: 2, custom_id: 'giveaway_participants', label: 'Entries' },
            ],
          },
        ],
      });

      const gw = await upsertGiveaway(guildId, {
        messageId: msg.id,
        guildId,
        channelId: payload.channelId,
        hostId: actorUserId,
        prize: payload.prize,
        winnerCount: payload.winners,
        ended: false,
        participants: [],
        endsAt: endsAtMs,
      });

      return gw;
    }

    case 'control-giveaway': {
      const list = await getGiveaways(guildId);
      const gw = list.find((g) => String(g.messageId) === String(payload.messageId));
      if (!gw) {
        const err = new Error('Giveaway not found.');
        err.statusCode = 404;
        throw err;
      }

      if (payload.action === 'delete') {
        if (gw.channelId) await deleteDiscordMessage(gw.channelId, gw.messageId).catch(() => {});
        await deleteGiveaway(guildId, gw.messageId);
        return { deleted: true, messageId: gw.messageId };
      }

      const pool = Array.isArray(gw.participants) ? [...gw.participants] : [];
      const winners = [];
      const count = Math.min(pool.length, Number(gw.winnerCount) || 1);
      for (let i = 0; i < count; i++) {
        const idx = crypto.randomInt(pool.length);
        winners.push(pool.splice(idx, 1)[0]);
      }

      const updated = await upsertGiveaway(guildId, {
        ...gw,
        ended: true,
        winners,
        endedAt: Date.now(),
      });

      if (gw.channelId) {
        const winnerMentions = winners.length ? winners.map((id) => `<@${id}>`).join(', ') : 'No valid entries';
        await sendOrEditMessage(
          gw.channelId,
          {
            embeds: [
              {
                title: `🎉 Giveaway Ended — ${gw.prize}`,
                description: `**Winner(s):** ${winnerMentions}\n**Entries:** ${(gw.participants || []).length}`,
                color: 0x3b82f6,
                footer: { text: payload.action === 'reroll' ? 'Rerolled from Dashboard' : 'Ended from Dashboard' },
              },
            ],
            components: [],
          },
          gw.messageId
        ).catch(() => {});
      }

      return updated;
    }

    case 'update-welcome': {
      const saved = await upsertWelcomeConfig(guildId, payload);
      const cfgPatch = {};
      if (payload.channelId !== undefined) cfgPatch.welcomeChannel = payload.channelId;
      if (payload.welcomeMessage !== undefined) cfgPatch.welcomeMessage = payload.welcomeMessage;
      if (Array.isArray(payload.roleIds)) cfgPatch.autoRole = payload.roleIds[0] || null;
      if (payload.boostMessage !== undefined || payload.boostChannelId !== undefined) {
        const cfg = await getGuildConfig(guildId);
        cfgPatch.templates = {
          ...(cfg.templates || {}),
          ...(payload.boostMessage !== undefined ? { boostMessage: payload.boostMessage } : {}),
          ...(payload.boostChannelId !== undefined ? { boostChannelId: payload.boostChannelId } : {}),
        };
      }
      if (Object.keys(cfgPatch).length) {
        await patchGuildConfig(guildId, cfgPatch);
      }
      return saved;
    }

    case 'test-welcome': {
      const welcome = await getWelcomeConfig(guildId);
      const channelId = payload.channelId || welcome.channelId;
      if (!channelId) {
        const err = new Error('Select a Welcome channel first.');
        err.statusCode = 400;
        throw err;
      }
      const guild = await botRest(`/guilds/${encodeURIComponent(guildId)}?with_counts=true`);
      const text = (welcome.welcomeMessage || 'Welcome {user} to {server}!')
        .replace(/\{user\}/g, `<@${actorUserId}>`)
        .replace(/\{username\}/g, actorUser.username)
        .replace(/\{server\}/g, guild.name || 'Server')
        .replace(/\{memberCount\}/g, String(guild.approximate_member_count || guild.member_count || 1));

      const msg = await sendOrEditMessage(channelId, {
        content: welcome.welcomePing ? `<@${actorUserId}>` : undefined,
        embeds: [
          {
            title: welcome.welcomeEmbed?.title || '🎉 Welcome!',
            description: text,
            color: hexToInt(welcome.welcomeEmbed?.color, 0x57f287),
            footer: { text: (welcome.welcomeEmbed?.footer || 'Welcome to {server}!').replace(/\{server\}/g, guild.name || 'Server') },
            ...(welcome.welcomeImage ? { image: { url: welcome.welcomeImage } } : {}),
          },
        ],
      });
      return { sent: true, messageId: msg.id, channelId };
    }

    case 'test-goodbye': {
      const welcome = await getWelcomeConfig(guildId);
      const channelId = payload.channelId || welcome.goodbyeChannelId;
      if (!channelId) {
        const err = new Error('Select a Goodbye channel first.');
        err.statusCode = 400;
        throw err;
      }
      const guild = await botRest(`/guilds/${encodeURIComponent(guildId)}`);
      const text = (welcome.leaveMessage || '{user.tag} has left the server.')
        .replace(/\{user\.tag\}/g, actorUser.username)
        .replace(/\{user\}/g, actorUser.username)
        .replace(/\{server\}/g, guild.name || 'Server');

      const msg = await sendOrEditMessage(channelId, {
        embeds: [
          {
            title: welcome.leaveEmbed?.title || '👋 Goodbye',
            description: text,
            color: hexToInt(welcome.leaveEmbed?.color, 0xed4245),
            footer: { text: (welcome.leaveEmbed?.footer || 'Goodbye from {server}!').replace(/\{server\}/g, guild.name || 'Server') },
          },
        ],
      });
      return { sent: true, messageId: msg.id, channelId };
    }

    case 'test-rules': {
      const [cfg, locks] = await Promise.all([getGuildConfig(guildId), getGuildChannelLocks(guildId)]);
      const savedRules = Array.isArray(cfg.templates?.rulesEmbeds) && cfg.templates.rulesEmbeds.length
        ? cfg.templates.rulesEmbeds
        : DEFAULT_RULES_EMBEDS;
      const savedFirst = savedRules[0] || DEFAULT_RULES_EMBEDS[0];
      const channelId = payload.channelId || savedFirst?.channelId || locks.rulesChannelId;
      if (!channelId) {
        const err = new Error('Select a target Rules channel first.');
        err.statusCode = 400;
        throw err;
      }

      const embedsList = Array.isArray(payload.rulesEmbeds) && payload.rulesEmbeds.length
        ? payload.rulesEmbeds.slice(0, 4)
        : !payload.title && !payload.description
          ? savedRules.slice(0, 4)
          : [
              {
                title: payload.title || savedFirst?.title || DEFAULT_RULES_EMBEDS[0].title,
                description: payload.description || savedFirst?.description || DEFAULT_RULES_EMBEDS[0].description,
                color: payload.color || savedFirst?.color || DEFAULT_RULES_EMBEDS[0].color,
                footer: payload.footer ?? savedFirst?.footer ?? 'Rules Test Preview',
              },
            ];

      const discordEmbeds = embedsList.map((item, idx) => ({
        title: (idx === 0 ? `[PREVIEW] ${item.title}` : item.title).slice(0, 256),
        description: String(item.description || '').slice(0, 4000),
        color: hexToInt(item.color, 0x2563eb),
        ...(item.footer || idx === embedsList.length - 1
          ? { footer: { text: (item.footer || 'Fallen Angel • Rules Preview').slice(0, 500) } }
          : {}),
      }));

      const msg = await sendOrEditMessage(channelId, {
        content: `*(Test Preview by <@${actorUserId}> — safe to delete)*`,
        embeds: discordEmbeds,
      });
      return { sent: true, messageId: msg.id, channelId };
    }

    case 'test-ticket': {
      const [cfg, locks] = await Promise.all([getGuildConfig(guildId), getGuildChannelLocks(guildId)]);
      const channelId = payload.channelId || cfg.ticketPanelChannelId || locks.ticketChannelId;
      if (!channelId) {
        const err = new Error('Select a Ticket Panel channel first.');
        err.statusCode = 400;
        throw err;
      }
      const title = payload.panelTitle || cfg.templates?.ticketPanel?.title || DEFAULT_TICKET_PANEL.title;
      const description =
        payload.panelMessage ||
        cfg.ticketPanelMessage ||
        cfg.templates?.ticketPanel?.description ||
        DEFAULT_TICKET_PANEL.description;
      const buttonLabel = payload.buttonLabel || cfg.ticketButtonLabel || DEFAULT_TICKET_PANEL.buttonLabel;
      const colorHex = payload.color || cfg.templates?.ticketPanel?.color || DEFAULT_TICKET_PANEL.color;
      const footerText = payload.footer || cfg.templates?.ticketPanel?.footer || DEFAULT_TICKET_PANEL.footer;

      const msg = await sendOrEditMessage(channelId, {
        content: `*(Ticket Panel Preview by <@${actorUserId}> — button disabled in preview)*`,
        embeds: [
          {
            title: `[PREVIEW] ${title}`.slice(0, 256),
            description: description.slice(0, 4000),
            color: hexToInt(colorHex, 0x2ecc71),
            footer: { text: `${footerText} • Test Preview`.slice(0, 500) },
          },
        ],
        components: [
          {
            type: 1,
            components: [
              {
                type: 2,
                style: 3,
                custom_id: 'preview_ticket_btn',
                label: buttonLabel.slice(0, 80),
                emoji: { name: '🎟️' },
                disabled: true,
              },
            ],
          },
        ],
      });
      return { sent: true, messageId: msg.id, channelId };
    }

    case 'test-levelup': {
      const [cfg, locks] = await Promise.all([getGuildConfig(guildId), getGuildChannelLocks(guildId)]);
      const channelId = payload.channelId || cfg.leveling?.levelUpChannel || locks.levelChannelId;
      if (!channelId) {
        const err = new Error('Select a Level-Up Channel first before sending a preview.');
        err.statusCode = 400;
        throw err;
      }
      const template =
        payload.template || cfg.leveling?.levelUpMessage || '{user} has leveled up to level {level}!';
      const rendered = template
        .replace(/\{user\}/g, `<@${actorUserId}>`)
        .replace(/\{level\}/g, '5')
        .replace(/\{xp\}/g, '420');

      const accent = cfg.premiumCards?.levelUpAccent || '#F5C418';
      const msg = await sendOrEditMessage(channelId, {
        content: `*(Level-Up Test Preview by <@${actorUserId}>)*`,
        embeds: [
          {
            title: '⬆️ Level Up! (Test Preview)',
            description: rendered.slice(0, 2000),
            color: hexToInt(accent, 0xf5c418),
            ...(cfg.premiumCards?.levelUpBanner ? { image: { url: cfg.premiumCards.levelUpBanner } } : {}),
            footer: { text: 'Fallen Angel Leveling Preview' },
          },
        ],
      });
      return { sent: true, messageId: msg.id, channelId };
    }

    case 'mod-action': {
      const restResult = await executeModActionRest(
        guildId,
        payload.action,
        payload.targetUserId,
        payload.reason,
        payload.durationMinutes,
        payload.deleteDays
      );

      if (payload.action === 'warn') {
        await addWarning(guildId, payload.targetUserId, actorUserId, payload.reason);
      }

      const modCase = await addModCase(guildId, {
        action: restResult.actionLabel,
        target: `<@${payload.targetUserId}> (${payload.targetUserId})`,
        executor: actorLabel,
        reason: payload.reason,
        duration: restResult.duration,
        targetUserId: payload.targetUserId,
        moderatorId: actorUserId,
      });

      return { executed: true, case: modCase };
    }

    case 'deploy-verification-panel': {
      const title = '✅ Server Verification';
      const description =
        payload.message || 'Click the button below to verify your account and unlock the server.';
      const buttonLabel = payload.buttonText || 'Verify Me';

      const msg = await sendOrEditMessage(payload.channelId, {
        embeds: [
          {
            title,
            description,
            color: 0x2563eb,
            footer: { text: 'Fallen Angel Verification' },
          },
        ],
        components: [
          {
            type: 1,
            components: [
              {
                type: 2,
                style: 3,
                custom_id: 'verify_user',
                label: buttonLabel.slice(0, 80),
                emoji: { name: '✅' },
              },
            ],
          },
        ],
      });

      await patchGuildConfig(guildId, {
        verification: {
          enabled: true,
          channelId: payload.channelId,
          roleId: payload.roleId,
          messageId: msg.id,
          message: description,
          buttonText: buttonLabel,
        },
      });

      return {
        messageId: msg.id,
        channelId: payload.channelId,
        url: `https://discord.com/channels/${guildId}/${payload.channelId}/${msg.id}`,
      };
    }

    case 'manage-counter': {
      const counters = await getCounters(guildId);
      const guild = await botRest(`/guilds/${encodeURIComponent(guildId)}?with_counts=true`);
      const totalMembers = Number(guild.approximate_member_count || guild.member_count || 0);

      if (payload.action === 'create') {
        const type = payload.type || 'members';
        const label =
          type === 'bots' ? `🤖・Bots: —` : type === 'members_only' ? `👤・Humans: ${totalMembers}` : `🗺️・Members: ${totalMembers}`;
        const ch = await createDiscordChannel(guildId, {
          name: label,
          type: payload.channelType === 'text' ? 0 : 2,
          parent_id: payload.categoryId || undefined,
          permission_overwrites:
            payload.channelType === 'text'
              ? []
              : [{ id: guildId, type: 0, deny: String(0x100000n) }],
        });

        const entry = {
          id: `cnt_${Date.now()}`,
          type,
          channelType: payload.channelType || 'voice',
          channelId: ch.id,
          categoryId: payload.categoryId || null,
          createdAt: new Date().toISOString(),
        };
        const next = [...counters, entry];
        await saveCounters(guildId, next);
        return entry;
      }

      if (payload.action === 'delete') {
        const target = counters.find((c) => c.id === payload.counterId);
        if (target?.channelId) {
          await deleteDiscordChannel(target.channelId).catch(() => {});
        }
        const next = counters.filter((c) => c.id !== payload.counterId);
        await saveCounters(guildId, next);
        return { deleted: true, counterId: payload.counterId };
      }

      // refresh
      for (const c of counters) {
        if (!c.channelId) continue;
        const name = c.type === 'members' ? `🗺️・Members: ${totalMembers}` : undefined;
        if (name) {
          await patchDiscordChannel(c.channelId, { name }).catch(() => {});
        }
      }
      return { refreshed: counters.length };
    }

    case 'music-control': {
      return { ok: true, note: 'Playback commands are handled live inside Discord voice channels via /music.' };
    }

    case 'manage-ticket': {
      if (payload.action === 'close') {
        const cfg = await getGuildConfig(guildId);
        await patchDiscordChannel(payload.channelId, {
          ...(cfg.ticketClosedCategoryId ? { parent_id: cfg.ticketClosedCategoryId } : {}),
        }).catch(() => {});
        await sendOrEditMessage(payload.channelId, {
          embeds: [
            {
              title: '🔒 Ticket Closed',
              description: `Closed from Dashboard by <@${actorUserId}>${payload.reason ? `\n**Reason:** ${payload.reason}` : ''}`,
              color: 0xf5c418,
            },
          ],
        }).catch(() => {});
        await updateTicketStatus(guildId, payload.channelId, 'closed');
        return { closed: true, channelId: payload.channelId };
      }

      await updateTicketStatus(guildId, payload.channelId, 'deleted');
      await deleteDiscordChannel(payload.channelId).catch(() => {});
      return { deleted: true, channelId: payload.channelId };
    }

    case 'update-jtc': {
      return upsertJoinToCreateConfig(guildId, payload);
    }

    case 'set-birthday': {
      return setBirthday(guildId, payload.userId, payload.month, payload.day);
    }

    case 'delete-birthday': {
      return deleteBirthday(guildId, payload.userId);
    }

    case 'save-message-template': {
      const cfg = await getGuildConfig(guildId);
      const templates = { ...(cfg.templates || {}) };
      const locks = await getGuildChannelLocks(guildId);
      let deployedMessage = null;

      if (payload.publishNow && payload.channelId) {
        const rows = [];
        if (payload.templateKey === 'ticket') {
          rows.push({
            type: 1,
            components: [
              {
                type: 2,
                style: 3,
                custom_id: 'create_ticket',
                label: (payload.buttonLabel || DEFAULT_TICKET_PANEL.buttonLabel).slice(0, 80),
                emoji: { name: '🎟️' },
              },
            ],
          });
        }
        if (Array.isArray(payload.linkButtons) && payload.linkButtons.length > 0) {
          rows.push({
            type: 1,
            components: payload.linkButtons.slice(0, 5).map((btn) => ({
              type: 2,
              style: 5,
              label: btn.label.slice(0, 80),
              url: btn.url,
            })),
          });
        }

        const multiRules =
          payload.templateKey === 'rules' && Array.isArray(payload.rulesEmbeds) && payload.rulesEmbeds.length > 0
            ? payload.rulesEmbeds.slice(0, 4)
            : null;

        const discordEmbeds = multiRules
          ? multiRules.map((item, idx) => ({
              title: String(item.title || '').slice(0, 256),
              description: String(item.description || '').slice(0, 4000),
              color: hexToInt(item.color, 0x2563eb),
              ...(item.footer ? { footer: { text: String(item.footer).slice(0, 500) } } : {}),
              ...(idx === 0 && payload.thumbnailUrl ? { thumbnail: { url: payload.thumbnailUrl } } : {}),
              ...(idx === multiRules.length - 1 && payload.imageUrl ? { image: { url: payload.imageUrl } } : {}),
            }))
          : [
              {
                title: payload.title.slice(0, 256),
                description: payload.description.slice(0, 4000),
                color: hexToInt(
                  payload.color || (payload.templateKey === 'ticket' ? DEFAULT_TICKET_PANEL.color : '#2563EB'),
                  payload.templateKey === 'ticket' ? 0x2ecc71 : 0x2563eb
                ),
                ...(payload.footer ? { footer: { text: payload.footer.slice(0, 500) } } : {}),
                ...(payload.imageUrl ? { image: { url: payload.imageUrl } } : {}),
                ...(payload.thumbnailUrl ? { thumbnail: { url: payload.thumbnailUrl } } : {}),
              },
            ];

        deployedMessage = await sendOrEditMessage(
          payload.channelId,
          {
            embeds: discordEmbeds,
            ...(rows.length ? { components: rows } : {}),
          },
          payload.messageId || null
        );
      }

      if (payload.templateKey === 'rules') {
        const list =
          Array.isArray(payload.rulesEmbeds) && payload.rulesEmbeds.length > 0
            ? payload.rulesEmbeds.slice(0, 4)
            : [
                {
                  title: payload.title,
                  description: payload.description,
                  footer: payload.footer || '',
                  color: payload.color || '#2563EB',
                },
              ];
        templates.rulesEmbeds = list.map((item, idx) => ({
          title: item.title,
          description: item.description,
          footer: item.footer || '',
          color: item.color || '#2563EB',
          imageUrl: idx === list.length - 1 ? payload.imageUrl || null : null,
          thumbnailUrl: idx === 0 ? payload.thumbnailUrl || null : null,
          linkButtons: idx === 0 ? payload.linkButtons || [] : [],
          channelId: payload.channelId || null,
          messageId: deployedMessage?.id || payload.messageId || null,
        }));
        if (payload.channelId || deployedMessage?.id) {
          await upsertGuildChannelLocks(guildId, {
            rulesChannelId: payload.channelId || locks.rulesChannelId,
            rulesMessageId: deployedMessage?.id || locks.rulesMessageId,
          }).catch(() => {});
        }
      } else if (payload.templateKey === 'ticket') {
        templates.ticketPanel = {
          title: payload.title,
          color: payload.color || DEFAULT_TICKET_PANEL.color,
          description: payload.description,
          footer: payload.footer || DEFAULT_TICKET_PANEL.footer,
          buttonLabel: payload.buttonLabel || DEFAULT_TICKET_PANEL.buttonLabel,
          imageUrl: payload.imageUrl || null,
          thumbnailUrl: payload.thumbnailUrl || null,
        };
        await patchGuildConfig(guildId, {
          ticketPanelChannelId: payload.channelId || cfg.ticketPanelChannelId,
          ticketPanelMessageId: deployedMessage?.id || cfg.ticketPanelMessageId,
          ticketPanelMessage: payload.description,
          ticketButtonLabel: payload.buttonLabel || DEFAULT_TICKET_PANEL.buttonLabel,
          templates,
        });
        return {
          saved: true,
          messageId: deployedMessage?.id || null,
          url: deployedMessage ? `https://discord.com/channels/${guildId}/${payload.channelId}/${deployedMessage.id}` : null,
          templates,
        };
      } else if (payload.templateKey === 'info_guide') {
        const list = Array.isArray(templates.infoGuides) ? [...templates.infoGuides] : [];
        const entry = {
          id: `guide_${Date.now()}`,
          title: payload.title,
          description: payload.description,
          footer: payload.footer || '',
          color: payload.color || '#F5C418',
          imageUrl: payload.imageUrl || null,
          thumbnailUrl: payload.thumbnailUrl || null,
          linkButtons: payload.linkButtons || [],
          channelId: payload.channelId || null,
          messageId: deployedMessage?.id || payload.messageId || null,
          updatedAt: new Date().toISOString(),
        };
        templates.infoGuides = [entry, ...list.filter((g) => g.title !== payload.title)].slice(0, 10);
      } else {
        const list = Array.isArray(templates.customEmbeds) ? [...templates.customEmbeds] : [];
        const entry = {
          id: `embed_${Date.now()}`,
          title: payload.title,
          description: payload.description,
          footer: payload.footer || '',
          color: payload.color || '#2563EB',
          imageUrl: payload.imageUrl || null,
          thumbnailUrl: payload.thumbnailUrl || null,
          linkButtons: payload.linkButtons || [],
          channelId: payload.channelId || null,
          messageId: deployedMessage?.id || payload.messageId || null,
          updatedAt: new Date().toISOString(),
        };
        templates.customEmbeds = [entry, ...list].slice(0, 25);
      }

      const updatedCfg = await patchGuildConfig(guildId, { templates });
      return {
        saved: true,
        messageId: deployedMessage?.id || null,
        url: deployedMessage ? `https://discord.com/channels/${guildId}/${payload.channelId}/${deployedMessage.id}` : null,
        templates: updatedCfg.templates,
      };
    }

    case 'update-channel-locks': {
      return upsertGuildChannelLocks(guildId, payload);
    }

    case 'sync-progression-roles': {
      const locks = await getGuildChannelLocks(guildId);
      const nextTierRoles = { ...(locks.levelTierRoles || {}), ...(payload.levelTierRoles || {}) };
      const nextAchRoles = { ...(locks.achievementRoles || {}), ...(payload.achievementRoles || {}) };
      const createdRoleIds = [...(locks.createdRoleIds || [])];

      if (payload.createMissing) {
        const existingRoles = await botRest(`/guilds/${encodeURIComponent(guildId)}/roles`);
        const byName = new Map((Array.isArray(existingRoles) ? existingRoles : []).map((r) => [r.name.toLowerCase(), r]));

        if (payload.includeLevelTiers) {
          for (const tier of LEVEL_TIER_ROLES) {
            if (nextTierRoles[String(tier.level)]) continue;
            let found = byName.get(tier.name.toLowerCase());
            if (!found) {
              found = await createDiscordRole(guildId, {
                name: tier.name,
                color: tier.color,
                hoist: false,
                mentionable: false,
              }).catch(() => null);
              if (found?.id) createdRoleIds.push(found.id);
            }
            if (found?.id) nextTierRoles[String(tier.level)] = found.id;
          }
        }

        if (payload.includeAchievements) {
          for (const ach of ACHIEVEMENT_ROLES) {
            if (nextAchRoles[ach.key]) continue;
            let found = byName.get(ach.name.toLowerCase());
            if (!found) {
              found = await createDiscordRole(guildId, {
                name: ach.name,
                color: ach.color,
                hoist: false,
                mentionable: false,
              }).catch(() => null);
              if (found?.id) createdRoleIds.push(found.id);
            }
            if (found?.id) nextAchRoles[ach.key] = found.id;
          }
        }
      }

      const savedLocks = await upsertGuildChannelLocks(guildId, {
        levelTierRoles: nextTierRoles,
        achievementRoles: nextAchRoles,
        createdRoleIds: [...new Set(createdRoleIds)],
      });

      // Also sync level tier roles into guildConfig.leveling.roleRewards
      const cfg = await getGuildConfig(guildId);
      const cleanTierRewards = Object.fromEntries(
        Object.entries(nextTierRoles).filter(([, v]) => Boolean(v))
      );
      await patchGuildConfig(guildId, {
        leveling: {
          ...(cfg.leveling || {}),
          roleRewards: { ...(cfg.leveling?.roleRewards || {}), ...cleanTierRewards },
        },
      });

      return savedLocks;
    }

    case 'upsert-custom-command': {
      const entitlement = await getGuildEntitlementSnapshot(guildId).catch(() => ({ isPro: false }));
      if (!entitlement.isPro) {
        const normalized = String(payload.name || '')
          .trim()
          .toLowerCase()
          .replace(/\s+/g, '-')
          .replace(/[^a-z0-9_-]/g, '')
          .slice(0, 32);
        const [slashCmds, cfg] = await Promise.all([
          listCustomCommands(guildId, { limit: 500 }),
          getGuildConfig(guildId),
        ]);
        const prefixCmds = Array.isArray(cfg?.customCommands) ? cfg.customCommands : [];
        const exists = slashCmds.some((c) => String(c.name).toLowerCase() === normalized);
        const totalCount = slashCmds.length + prefixCmds.length;
        if (!exists && totalCount >= FREE_PLAN_LIMITS.customCommands) {
          const err = new Error(
            `Free Plan allows up to ${FREE_PLAN_LIMITS.customCommands} Custom Commands. Upgrade to Pro for unlimited custom commands.`
          );
          err.statusCode = 403;
          throw err;
        }
      }

      return upsertCustomCommand(guildId, {
        name: payload.name,
        title: payload.title || null,
        response: payload.response,
        createdBy: actorUserId,
      });
    }

    case 'delete-custom-command': {
      await deleteCustomCommand(guildId, payload.name);
      return { deleted: true, name: payload.name };
    }

    case 'run-one-click-setup': {
      const [cfg, locks, welcome, counters, rawChannels, rawRoles, guildMeta] = await Promise.all([
        getGuildConfig(guildId),
        getGuildChannelLocks(guildId),
        getWelcomeConfig(guildId),
        getCounters(guildId),
        botRest(`/guilds/${encodeURIComponent(guildId)}/channels`, {}, 8000),
        botRest(`/guilds/${encodeURIComponent(guildId)}/roles`, {}, 8000),
        botRest(`/guilds/${encodeURIComponent(guildId)}?with_counts=true`, {}, 8000),
      ]);

      const channels = Array.isArray(rawChannels) ? [...rawChannels] : [];
      const roles = Array.isArray(rawRoles) ? [...rawRoles] : [];
      const cleanName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

      const findChannelByNames = (candidates, type) => {
        const wanted = candidates.map(cleanName);
        return channels.find((c) => c.type === type && wanted.some((w) => cleanName(c.name) === w || cleanName(c.name).includes(w)));
      };

      const ensureChannel = async ({ name, candidates, type = 0, parentId = null, topic = null, permissionOverwrites = null }) => {
        const existing = findChannelByNames(candidates, type);
        if (existing) return { channel: existing, created: false };
        if (payload.mode === 'panels_only') return { channel: null, created: false };
        const created = await createDiscordChannel(guildId, {
          name,
          type,
          ...(parentId ? { parent_id: parentId } : {}),
          ...(topic ? { topic } : {}),
          ...(permissionOverwrites ? { permission_overwrites: permissionOverwrites } : {}),
        }).catch(() => null);
        if (created?.id) channels.push(created);
        return { channel: created, created: Boolean(created?.id) };
      };

      let staffRole = roles.find((r) => cleanName(r.name) === 'supportstaff' || cleanName(r.name) === 'staff');
      let createdCount = 0;

      if (!staffRole && payload.mode === 'full') {
        staffRole = await createDiscordRole(guildId, {
          name: 'Support Staff',
          color: 0x2ecc71,
          hoist: false,
          mentionable: true,
        }).catch(() => null);
        if (staffRole?.id) createdCount += 1;
      }

      const infoCat = await ensureChannel({ name: '📌 INFORMATION', candidates: ['information', 'info'], type: 4 });
      const communityCat = await ensureChannel({ name: '💬 COMMUNITY', candidates: ['community', 'general'], type: 4 });
      const supportCat = await ensureChannel({ name: '🎟️ SUPPORT', candidates: ['support', 'tickets'], type: 4 });
      const logsCat = await ensureChannel({ name: '📋 LOGS', candidates: ['logs', 'serverlogs'], type: 4 });

      const rulesChRes = await ensureChannel({
        name: '📜・rules',
        candidates: ['rules'],
        parentId: infoCat.channel?.id || null,
        topic: 'Official server rules and community guidelines.',
      });
      const welcomeChRes = await ensureChannel({
        name: '👋・welcome',
        candidates: ['welcome', 'arrivals'],
        parentId: infoCat.channel?.id || null,
        topic: 'Welcome new members and server boosts.',
      });
      const selfRolesChRes = await ensureChannel({
        name: '🎭・self-roles',
        candidates: ['selfroles', 'reactionroles', 'roles'],
        parentId: infoCat.channel?.id || null,
        topic: 'Pick notification ping roles and community tags.',
      });
      const levelChRes = await ensureChannel({
        name: '📈・level-ups',
        candidates: ['levelups', 'levels', 'rank'],
        parentId: communityCat.channel?.id || null,
        topic: 'Rank cards and level-up announcements.',
      });
      const ticketChRes = await ensureChannel({
        name: '🎟️・support-tickets',
        candidates: ['supporttickets', 'tickets', 'support'],
        parentId: supportCat.channel?.id || null,
        topic: 'Open a private support ticket with staff.',
      });
      const logsChRes = await ensureChannel({
        name: '📬・server-logs',
        candidates: ['serverlogs', 'modlogs', 'logs'],
        parentId: logsCat.channel?.id || null,
        topic: 'Moderation and dashboard audit logs.',
        permissionOverwrites: [
          { id: guildId, type: 0, deny: String(0x400n) },
          ...(staffRole?.id ? [{ id: staffRole.id, type: 0, allow: String(0x400n) }] : []),
        ],
      });

      for (const r of [infoCat, communityCat, supportCat, logsCat, rulesChRes, welcomeChRes, selfRolesChRes, levelChRes, ticketChRes, logsChRes]) {
        if (r.created) createdCount += 1;
      }

      const rulesChannelId = rulesChRes.channel?.id || locks.rulesChannelId || null;
      const ticketChannelId = ticketChRes.channel?.id || cfg.ticketPanelChannelId || locks.ticketChannelId || null;
      const welcomeChannelId = welcomeChRes.channel?.id || cfg.welcomeChannel || locks.welcomeChannelId || null;
      const logsChannelId = logsChRes.channel?.id || locks.modLogsChannelId || cfg.ticketLogsChannelId || null;
      const levelChannelId = levelChRes.channel?.id || cfg.leveling?.levelUpChannel || locks.levelChannelId || null;
      const selfRolesChannelId = selfRolesChRes.channel?.id || locks.selfrolesChannelId || null;

      let rulesMsg = null;
      if (rulesChannelId) {
        const existingRulesMsgId =
          Array.isArray(cfg.templates?.rulesEmbeds) && cfg.templates.rulesEmbeds[0]?.channelId === rulesChannelId
            ? cfg.templates.rulesEmbeds[0].messageId
            : locks.rulesChannelId === rulesChannelId
              ? locks.rulesMessageId
              : null;
        rulesMsg = await sendOrEditMessage(
          rulesChannelId,
          {
            embeds: DEFAULT_RULES_EMBEDS.map((e) => ({
              title: e.title.slice(0, 256),
              description: e.description.slice(0, 4000),
              color: hexToInt(e.color, 0x2563eb),
              ...(e.footer ? { footer: { text: e.footer } } : {}),
            })),
          },
          existingRulesMsgId
        ).catch(() => null);
      }

      let ticketMsg = null;
      if (ticketChannelId) {
        const existingTicketMsgId =
          cfg.ticketPanelChannelId === ticketChannelId ? cfg.ticketPanelMessageId : null;
        ticketMsg = await sendOrEditMessage(
          ticketChannelId,
          {
            embeds: [
              {
                title: DEFAULT_TICKET_PANEL.title,
                description: DEFAULT_TICKET_PANEL.description,
                color: hexToInt(DEFAULT_TICKET_PANEL.color, 0x2ecc71),
                footer: { text: DEFAULT_TICKET_PANEL.footer },
              },
            ],
            components: [
              {
                type: 1,
                components: [
                  {
                    type: 2,
                    style: 3,
                    custom_id: 'create_ticket',
                    label: DEFAULT_TICKET_PANEL.buttonLabel,
                    emoji: { name: '🎟️' },
                  },
                ],
              },
            ],
          },
          existingTicketMsgId
        ).catch(() => null);
      }

      // Ensure live member counter in voice if missing during full setup
      const nextCounters = Array.isArray(counters) ? [...counters] : [];
      if (payload.mode === 'full' && !nextCounters.some((c) => c.type === 'members')) {
        const totalMembers = Number(guildMeta?.approximate_member_count || guildMeta?.member_count || 0);
        const cntCh = await createDiscordChannel(guildId, {
          name: `🗺️・Members: ${totalMembers}`,
          type: 2,
          ...(infoCat.channel?.id ? { parent_id: infoCat.channel.id } : {}),
          permission_overwrites: [{ id: guildId, type: 0, deny: String(0x100000n) }],
        }).catch(() => null);
        if (cntCh?.id) {
          createdCount += 1;
          nextCounters.push({
            id: `cnt_${Date.now()}`,
            type: 'members',
            channelType: 'voice',
            channelId: cntCh.id,
            categoryId: infoCat.channel?.id || null,
            createdAt: new Date().toISOString(),
          });
          await saveCounters(guildId, nextCounters).catch(() => {});
        }
      }

      const nextTemplates = {
        ...(cfg.templates || {}),
        welcomeMessage: DEFAULT_WELCOME_TEMPLATE.welcomeMessage,
        boostMessage: DEFAULT_WELCOME_TEMPLATE.boostMessage,
        boostChannelId: welcomeChannelId || cfg.templates?.boostChannelId || null,
        rulesEmbeds: DEFAULT_RULES_EMBEDS.map((item) => ({
          ...item,
          channelId: rulesChannelId,
          messageId: rulesMsg?.id || locks.rulesMessageId || null,
        })),
        ticketPanel: { ...DEFAULT_TICKET_PANEL },
      };

      await Promise.all([
        patchGuildConfig(guildId, {
          welcomeChannel: welcomeChannelId,
          welcomeMessage: DEFAULT_WELCOME_TEMPLATE.welcomeMessage,
          ticketCategoryId: supportCat.channel?.id || cfg.ticketCategoryId || null,
          ticketStaffRoleId: staffRole?.id || cfg.ticketStaffRoleId || null,
          ticketPanelChannelId: ticketChannelId,
          ticketPanelMessageId: ticketMsg?.id || cfg.ticketPanelMessageId || null,
          ticketLogsChannelId: logsChannelId || cfg.ticketLogsChannelId || null,
          ticketPanelMessage: DEFAULT_TICKET_PANEL.description,
          ticketButtonLabel: DEFAULT_TICKET_PANEL.buttonLabel,
          automod: { ...(cfg.automod || {}), ...DEFAULT_AUTOMOD_PRESET, configuredInDashboard: true },
          leveling: { ...(cfg.leveling || {}), ...DEFAULT_LEVELING_PRESET, levelUpChannel: levelChannelId },
          templates: nextTemplates,
        }),
        upsertWelcomeConfig(guildId, {
          enabled: Boolean(welcomeChannelId),
          channelId: welcomeChannelId,
          welcomeMessage: DEFAULT_WELCOME_TEMPLATE.welcomeMessage,
          welcomeEmbed: { ...DEFAULT_WELCOME_TEMPLATE.welcomeEmbed },
          leaveMessage: DEFAULT_WELCOME_TEMPLATE.leaveMessage,
          leaveEmbed: { ...DEFAULT_WELCOME_TEMPLATE.leaveEmbed },
          boostEnabled: Boolean(welcomeChannelId),
          boostChannelId: welcomeChannelId,
          boostMessage: DEFAULT_WELCOME_TEMPLATE.boostMessage,
        }),
        upsertGuildChannelLocks(guildId, {
          rulesChannelId,
          rulesMessageId: rulesMsg?.id || locks.rulesMessageId || null,
          welcomeChannelId,
          selfrolesChannelId,
          levelChannelId,
          ticketChannelId,
          ticketPanelMessageId: ticketMsg?.id || locks.ticketPanelMessageId || null,
          modLogsChannelId: logsChannelId || locks.modLogsChannelId || null,
          memberLogsChannelId: logsChannelId || locks.memberLogsChannelId || null,
        }),
      ]);

      invalidateGuildLiveCache(guildId);
      notifyBotGateway({ type: 'guild_setup_sync', guildId }).catch(() => {});

      return {
        setupComplete: true,
        createdCount,
        rulesDeployed: Boolean(rulesMsg?.id),
        ticketDeployed: Boolean(ticketMsg?.id),
        channels: {
          rulesChannelId,
          ticketChannelId,
          welcomeChannelId,
          logsChannelId,
          levelChannelId,
        },
      };
    }

    case 'apply-fallen-angel-defaults': {
      const [cfg, locks, welcome] = await Promise.all([
        getGuildConfig(guildId),
        getGuildChannelLocks(guildId),
        getWelcomeConfig(guildId),
      ]);
      const scope = payload.scope || 'all';
      const applyAll = scope === 'all';
      const patch = {};
      const nextTemplates = { ...(cfg.templates || {}) };
      const deployed = {};

      if (applyAll || scope === 'tickets') {
        nextTemplates.ticketPanel = { ...DEFAULT_TICKET_PANEL };
        patch.ticketPanelMessage = DEFAULT_TICKET_PANEL.description;
        patch.ticketButtonLabel = DEFAULT_TICKET_PANEL.buttonLabel;
        const targetCh = cfg.ticketPanelChannelId || locks.ticketChannelId;
        if (payload.deployPanels && targetCh) {
          const existingMsgId = cfg.ticketPanelChannelId === targetCh ? cfg.ticketPanelMessageId : null;
          const msg = await sendOrEditMessage(
            targetCh,
            {
              embeds: [
                {
                  title: DEFAULT_TICKET_PANEL.title,
                  description: DEFAULT_TICKET_PANEL.description,
                  color: hexToInt(DEFAULT_TICKET_PANEL.color, 0x2ecc71),
                  footer: { text: DEFAULT_TICKET_PANEL.footer },
                },
              ],
              components: [
                {
                  type: 1,
                  components: [
                    {
                      type: 2,
                      style: 3,
                      custom_id: 'create_ticket',
                      label: DEFAULT_TICKET_PANEL.buttonLabel,
                      emoji: { name: '🎟️' },
                    },
                  ],
                },
              ],
            },
            existingMsgId
          ).catch(() => null);
          if (msg?.id) {
            patch.ticketPanelChannelId = targetCh;
            patch.ticketPanelMessageId = msg.id;
            deployed.ticketMessageId = msg.id;
          }
        }
      }

      if (applyAll || scope === 'rules') {
        const targetCh =
          (Array.isArray(cfg.templates?.rulesEmbeds) && cfg.templates.rulesEmbeds[0]?.channelId) ||
          locks.rulesChannelId ||
          null;
        let rulesMsg = null;
        if (payload.deployPanels && targetCh) {
          const existingMsgId =
            (Array.isArray(cfg.templates?.rulesEmbeds) && cfg.templates.rulesEmbeds[0]?.messageId) ||
            (locks.rulesChannelId === targetCh ? locks.rulesMessageId : null);
          rulesMsg = await sendOrEditMessage(
            targetCh,
            {
              embeds: DEFAULT_RULES_EMBEDS.map((e) => ({
                title: e.title.slice(0, 256),
                description: e.description.slice(0, 4000),
                color: hexToInt(e.color, 0x2563eb),
                ...(e.footer ? { footer: { text: e.footer } } : {}),
              })),
            },
            existingMsgId
          ).catch(() => null);
          if (rulesMsg?.id) {
            deployed.rulesMessageId = rulesMsg.id;
            await upsertGuildChannelLocks(guildId, {
              rulesChannelId: targetCh,
              rulesMessageId: rulesMsg.id,
            }).catch(() => {});
          }
        }
        nextTemplates.rulesEmbeds = DEFAULT_RULES_EMBEDS.map((item) => ({
          ...item,
          channelId: targetCh,
          messageId: rulesMsg?.id || locks.rulesMessageId || null,
        }));
      }

      if (applyAll || scope === 'welcome') {
        nextTemplates.welcomeMessage = DEFAULT_WELCOME_TEMPLATE.welcomeMessage;
        nextTemplates.boostMessage = DEFAULT_WELCOME_TEMPLATE.boostMessage;
        patch.welcomeMessage = DEFAULT_WELCOME_TEMPLATE.welcomeMessage;
        await upsertWelcomeConfig(guildId, {
          ...welcome,
          welcomeMessage: DEFAULT_WELCOME_TEMPLATE.welcomeMessage,
          welcomeEmbed: { ...DEFAULT_WELCOME_TEMPLATE.welcomeEmbed },
          leaveMessage: DEFAULT_WELCOME_TEMPLATE.leaveMessage,
          leaveEmbed: { ...DEFAULT_WELCOME_TEMPLATE.leaveEmbed },
          boostMessage: DEFAULT_WELCOME_TEMPLATE.boostMessage,
        });
      }

      if (applyAll || scope === 'automod') {
        patch.automod = { ...(cfg.automod || {}), ...DEFAULT_AUTOMOD_PRESET, configuredInDashboard: true };
      }

      if (applyAll || scope === 'leveling') {
        patch.leveling = { ...(cfg.leveling || {}), ...DEFAULT_LEVELING_PRESET };
      }

      if (applyAll || scope === 'reaction-roles') {
        nextTemplates.reactionRolePreset = { ...DEFAULT_REACTION_ROLE };
      }

      patch.templates = nextTemplates;
      await patchGuildConfig(guildId, patch);
      notifyBotGateway({ type: 'guild_config_updated', guildId, scope }).catch(() => {});

      return {
        applied: true,
        scope,
        deployed,
        templates: nextTemplates,
      };
    }

    default: {
      const err = new Error(`Unsupported action: ${action}`);
      err.statusCode = 404;
      throw err;
    }
  }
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
    if (error?.available === false) {
      return sendJson(req, res, error.statusCode || 503, {
        ok: false,
        available: false,
        message: error.message || 'Online payments are temporarily unavailable. Unlock Pro free via Community Quests or a Drop Code!',
        error: error.message || 'Online payments are temporarily unavailable. Unlock Pro free via Community Quests or a Drop Code!',
      });
    }
    const status = error?.statusCode || 500;
    if (status >= 500) {
      console.error('FallenAngel dashboard API error:', error);
    }
    const rawMsg = String(error?.message || 'Internal server error.');
    const looksLikeSqlError =
      /^(42|22|23|08)/.test(String(error?.code || '')) ||
      /\b(relation|column|syntax error at|pg_catalog|violates .* constraint)\b/i.test(rawMsg);
    return sendJson(req, res, status, {
      error: looksLikeSqlError
        ? 'A temporary database error occurred. Please try again in a moment.'
        : rawMsg,
    });
  }
}

async function routeApiRequest(req, res, pathname, url) {
  const cfg = getConfig(req);
  const ip = getClientIp(req);

  // Rate limit per IP
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  const limitMax = isMutating ? 60 : 180;
  const rl = checkHttpRateLimit(`${isMutating ? 'mut' : 'read'}:${ip}`, limitMax, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });
  }

  // Discord Embedded App SDK config (kept intact for /activity)
  if (pathname === '/api/activity/config' && req.method === 'GET') {
    return sendJson(req, res, 200, {
      clientId: cfg.clientId || null,
    });
  }

  // Discord Embedded App SDK OAuth2 code -> access_token exchange (kept intact for /activity)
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
      const tokenData = await discordFetch(OAUTH_TOKEN_URL, {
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

  // Payment Webhooks (Razorpay & Stripe) — verified strictly via cryptographic signature, no CSRF cookie
  if (pathname === '/api/billing/webhook' && req.method === 'POST') {
    const rawBody = await readRawBody(req, 512 * 1024);
    const result = await processBillingWebhook({ rawBody, headers: req.headers });
    return sendJson(req, res, 200, result);
  }

  // CSRF & Origin validation on all other mutating /api/* routes
  if (pathname.startsWith('/api/') && isMutating) {
    const csrfCheck = verifyCsrfAndOrigin(req, cfg.frontendUrl);
    if (!csrfCheck.ok) {
      return sendJson(req, res, 403, { error: csrfCheck.error });
    }
  }

  // Health (reports Neon Postgres + Discord REST readiness, never requires BOT_GATEWAY_URL)
  if (pathname === '/api/health' && req.method === 'GET') {
    let dbOk = false;
    const p = getPool();
    if (p) {
      try {
        await p.query('SELECT 1');
        dbOk = true;
      } catch {
        dbOk = false;
      }
    }
    return sendJson(req, res, 200, {
      ok: true,
      mode: 'direct-postgres-rest',
      timestamp: new Date().toISOString(),
      databaseConfigured: Boolean(cfg.dbUrl),
      databaseConnected: dbOk,
      discordTokenConfigured: Boolean(cfg.botToken),
      webhookConfigured: Boolean(resolveBotGatewayUrl()),
      billingConfigured: {
        razorpay: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
        stripe: Boolean(process.env.STRIPE_SECRET_KEY),
      },
      featureFlags: FEATURE_FLAGS,
    });
  }

  // Public Billing Plans & Geo/Timezone Currency Catalog
  if (pathname === '/api/billing/plans' && req.method === 'GET') {
    const currencyHint = url.searchParams.get('currency') || null;
    const timezoneHint = url.searchParams.get('timezone') || null;
    const memberCount = Number(url.searchParams.get('memberCount') || 0) || 0;
    const snapshot = getBillingPlansSnapshot({ req, currencyHint, timezoneHint, memberCount });
    return sendJson(req, res, 200, snapshot);
  }

  // Admin: Poll Guild Billing Status (never unlocks on redirect — only reads verified DB state)
  if (pathname === '/api/billing/status' && req.method === 'GET') {
    const rawGuildId = url.searchParams.get('guildId');
    if (!rawGuildId) return sendJson(req, res, 400, { error: 'Missing guildId parameter.' });
    const { auth, guild, guildId } = await requireGuildAdmin(req, rawGuildId);

    const guildConfig = await getGuildConfig(guildId).catch(() => ({}));
    const liveMeta = getBotToken()
      ? await fetchGuildLiveMetadata(guildId, auth.data.user.id, guildConfig).catch(() => null)
      : null;
    const memberCount = Number(liveMeta?.guild?.memberCount || 0);

    const entitlement = await evaluateGuildGracePeriod({
      guildId,
      memberCount,
      onGraceStarted: async ({ currentTier, requiredTier, gracePeriodUntil }) => {
        if (liveMeta?.guild?.ownerId) {
          await sendOwnerDmRest(
            liveMeta.guild.ownerId,
            `⚠️ **FallenAngel 7-Day Grace Period Notice** for **${guild.name}**\n` +
            `Your server now has **${memberCount.toLocaleString()} members**, which exceeds your **${currentTier}** bracket.\n` +
            `All Pro features remain active during a **7-day grace period** until **${new Date(gracePeriodUntil).toDateString()}**.\n` +
            `Visit ${cfg.frontendUrl}/dashboard/${guildId}/premium for a 1-click prorated upgrade to **${requiredTier}**.`
          ).catch(() => {});
        }
      },
    });
    const subscription = await getGuildSubscription(guildId);
    const plans = getBillingPlansSnapshot({
      req,
      currencyHint: url.searchParams.get('currency') || null,
      timezoneHint: url.searchParams.get('timezone') || null,
      memberCount,
    });

    return sendJson(req, res, 200, {
      ok: true,
      guild: {
        id: guildId,
        name: liveMeta?.guild?.name || guild.name,
        icon: liveMeta?.guild?.icon || guild.icon || null,
        memberCount,
      },
      entitlement,
      subscription,
      plans,
    });
  }

  // Admin: Create Checkout Session / Razorpay Order (backend strictly derives tier & price)
  if (pathname === '/api/billing/checkout' && req.method === 'POST') {
    const rawBody = await readJsonBody(req);
    const parsed = BillingCheckoutBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }

    const { auth, guild, guildId } = await requireGuildAdmin(req, parsed.data.guildId);
    const rl = checkUserRateLimit(res, auth.data.user.id, 'billing', 12, 60_000);
    if (!rl.allowed) {
      return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });
    }

    await ensureBillingSchema().catch(() => {});
    const guildConfig = await getGuildConfig(guildId).catch(() => ({}));
    const liveMeta = getBotToken()
      ? await fetchGuildLiveMetadata(guildId, auth.data.user.id, guildConfig).catch(() => null)
      : null;
    const memberCount = Number(liveMeta?.guild?.memberCount || 0);

    const session = await createBillingCheckout({
      req,
      guildId,
      guildName: liveMeta?.guild?.name || guild.name,
      userId: auth.data.user.id,
      memberCount,
      billingCycle: parsed.data.billingCycle,
      currency: parsed.data.currency || null,
      timezoneHint: parsed.data.timezone || null,
      frontendUrl: cfg.frontendUrl,
      autoScaleTier: parsed.data.autoScaleTier !== false,
    });

    return sendJson(req, res, 200, { ok: true, checkout: session });
  }

  // Admin: 1-Click Prorated Tier Upgrade during 7-day grace period
  if (pathname === '/api/billing/upgrade-tier' && req.method === 'POST') {
    const rawBody = await readJsonBody(req);
    const parsed = BillingUpgradeTierSchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }

    const { auth, guild, guildId } = await requireGuildAdmin(req, parsed.data.guildId);
    const rl = checkUserRateLimit(res, auth.data.user.id, 'billing', 12, 60_000);
    if (!rl.allowed) {
      return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });
    }

    const guildConfig = await getGuildConfig(guildId).catch(() => ({}));
    const liveMeta = getBotToken()
      ? await fetchGuildLiveMetadata(guildId, auth.data.user.id, guildConfig).catch(() => null)
      : null;
    const memberCount = Number(liveMeta?.guild?.memberCount || 0);

    const upgradeOrder = await createProratedUpgradeOrder({
      req,
      guildId,
      guildName: liveMeta?.guild?.name || guild.name,
      userId: auth.data.user.id,
      memberCount,
      currency: parsed.data.currency || null,
      frontendUrl: cfg.frontendUrl,
    });

    return sendJson(req, res, 200, { ok: true, upgrade: upgradeOrder });
  }

  // Admin (Pro): Per-Guild Bot Profile Customization via PATCH /guilds/{guild.id}/members/@me
  const botProfileMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/bot-profile$/);
  if (botProfileMatch && req.method === 'POST') {
    const { auth, guildId } = await requireGuildAdmin(req, botProfileMatch[1]);
    const rl = checkUserRateLimit(res, auth.data.user.id, 'bot_profile', 12, 60_000);
    if (!rl.allowed) {
      return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });
    }

    const entitlement = await getGuildEntitlementSnapshot(guildId);
    if (!entitlement.isPro) {
      return sendJson(req, res, 403, { error: 'White-Label Bot Identity requires FallenAngel Pro.' });
    }

    const rawBody = await readJsonBody(req, 1024 * 1024);
    const parsed = BotProfileBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }

    const discordPayload = {};
    if (parsed.data.nick !== undefined) discordPayload.nick = parsed.data.nick;
    if (parsed.data.bio !== undefined) discordPayload.bio = parsed.data.bio;
    if (parsed.data.avatarDataUri !== undefined) discordPayload.avatar = parsed.data.avatarDataUri;

    if (Object.keys(discordPayload).length > 0) {
      try {
        await patchGuildBotProfile(guildId, discordPayload);
      } catch (err) {
        const formatted = formatDiscordSyncError(err);
        await recordSyncAndAudit({
          guildId,
          actorUser: auth.data.user,
          module: 'pro-studio',
          summary: 'Failed to update Bot White-Label Identity in Discord',
          status: formatted.isPermissionError ? 'permission_error' : 'error',
          detail: formatted.message,
        }).catch(() => {});
        const outErr = new Error(formatted.message);
        outErr.statusCode = formatted.statusCode;
        throw outErr;
      }
    }
    const existingCfg = await getGuildConfig(guildId);
    const nextBotProfile = {
      ...(existingCfg.botProfile || {}),
      ...(parsed.data.nick !== undefined ? { nick: parsed.data.nick } : {}),
      ...(parsed.data.bio !== undefined ? { bio: parsed.data.bio } : {}),
      ...(parsed.data.statusText !== undefined ? { statusText: parsed.data.statusText } : {}),
      ...(parsed.data.presenceStatus !== undefined ? { presenceStatus: parsed.data.presenceStatus } : {}),
      updatedAt: new Date().toISOString(),
    };
    const updatedCfg = await patchGuildConfig(guildId, { botProfile: nextBotProfile });
    const auditRes = await recordSyncAndAudit({
      guildId,
      actorUser: auth.data.user,
      module: 'pro-studio',
      summary: `Updated Bot Identity${parsed.data.nick ? ` (Nick: ${parsed.data.nick})` : ''}`,
      status: 'synced',
    }).catch(() => ({ syncStatus: null }));
    notifyBotGateway(guildId, 'pro_features', 'bot_profile').catch(() => {});
    return sendJson(req, res, 200, { ok: true, botProfile: updatedCfg.botProfile, syncStatus: auditRes?.syncStatus });
  }

  // Admin (Pro): Custom Welcome, Goodbye & Level-Up Card Art Studio
  const premiumCardsMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/premium-cards$/);
  if (premiumCardsMatch && req.method === 'POST') {
    const { auth, guildId } = await requireGuildAdmin(req, premiumCardsMatch[1]);
    const rl = checkUserRateLimit(res, auth.data.user.id, 'premium_cards', 20, 60_000);
    if (!rl.allowed) {
      return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });
    }

    const entitlement = await getGuildEntitlementSnapshot(guildId);
    if (!entitlement.isPro) {
      return sendJson(req, res, 403, { error: 'Custom Card Studio requires FallenAngel Pro.' });
    }

    const rawBody = await readJsonBody(req);
    const parsed = PremiumCardsBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }

    const existingCfg = await getGuildConfig(guildId);
    const nextCards = {
      ...(existingCfg.premiumCards || {}),
      ...parsed.data,
      updatedAt: new Date().toISOString(),
    };
    const updatedCfg = await patchGuildConfig(guildId, { premiumCards: nextCards });
    const auditRes = await recordSyncAndAudit({
      guildId,
      actorUser: auth.data.user,
      module: 'pro-studio',
      summary: 'Updated Custom Card Studio styling',
      status: 'synced',
    }).catch(() => ({ syncStatus: null }));
    notifyBotGateway(guildId, 'pro_features', 'premium_cards').catch(() => {});
    return sendJson(req, res, 200, { ok: true, premiumCards: updatedCfg.premiumCards, syncStatus: auditRes?.syncStatus });
  }

  // Authenticated: Browse Fallen Angel Application Emoji Vault (135+ built-in emojis / 2,000 slots)
  if (pathname === '/api/app-emojis' && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const forceRefresh = url.searchParams.get('refresh') === '1';
    if (forceRefresh || !appEmojisCache.items || Date.now() > appEmojisCache.expiresAt) {
      const items = cfg.clientId ? await fetchApplicationEmojisRest(cfg.clientId).catch(() => []) : [];
      appEmojisCache = { items, expiresAt: Date.now() + 45_000 };
    }
    return sendJson(req, res, 200, {
      ok: true,
      items: appEmojisCache.items || [],
      maxSlots: 2000,
      isBotOwner: isDashboardBotOwner(auth.data.user.id),
    });
  }

  // Bot Owner Only: Bulk-upload Application Emojis into Fallen Angel's 2,000 app slots
  if (pathname === '/api/app-emojis' && req.method === 'POST') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    if (!isDashboardBotOwner(auth.data.user.id)) {
      return sendJson(req, res, 403, { error: 'Bot Owner access required to upload Application Emojis.' });
    }
    const rl = checkUserRateLimit(res, auth.data.user.id, 'app_emojis_upload', 12, 60_000);
    if (!rl.allowed) return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });
    if (!cfg.clientId) return sendJson(req, res, 500, { error: 'DISCORD_CLIENT_ID is not configured.' });

    const rawBody = await readJsonBody(req, 8 * 1024 * 1024);
    const parsed = CreateAppEmojiBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }

    const created = [];
    const errors = [];
    for (const item of parsed.data.items) {
      try {
        const emoji = await createApplicationEmojiRest(cfg.clientId, item);
        created.push(emoji);
      } catch (err) {
        errors.push({ name: item.name, error: err?.message || 'Upload failed' });
      }
    }
    appEmojisCache = { items: null, expiresAt: 0 };
    return sendJson(req, res, 200, { ok: true, created, errors });
  }

  const appEmojiDeleteMatch = pathname.match(/^\/api\/app-emojis\/([^/]+)$/);
  if (appEmojiDeleteMatch && req.method === 'DELETE') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    if (!isDashboardBotOwner(auth.data.user.id)) {
      return sendJson(req, res, 403, { error: 'Bot Owner access required.' });
    }
    const emojiId = SnowflakeSchema.parse(appEmojiDeleteMatch[1]);
    await deleteApplicationEmojiRest(cfg.clientId, emojiId);
    appEmojisCache = { items: null, expiresAt: 0 };
    return sendJson(req, res, 200, { ok: true, deleted: true, id: emojiId });
  }

  // Guild Admin: List or Upload/Clone Guild Emojis
  const guildEmojisMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/emojis$/);
  if (guildEmojisMatch && req.method === 'GET') {
    const { guildId } = await requireGuildAdmin(req, guildEmojisMatch[1]);
    const emojis = await fetchGuildEmojisRest(guildId);
    return sendJson(req, res, 200, { ok: true, emojis });
  }

  if (guildEmojisMatch && req.method === 'POST') {
    const { auth, guildId } = await requireGuildAdmin(req, guildEmojisMatch[1]);
    const rl = checkUserRateLimit(res, auth.data.user.id, 'guild_emojis', 20, 60_000);
    if (!rl.allowed) return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });

    const rawBody = await readJsonBody(req, 1024 * 1024);
    const parsed = CreateGuildEmojiBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }

    const imageDataUri =
      parsed.data.imageDataUri ||
      (await fetchEmojiDataUriFromCdn(parsed.data.sourceEmojiId, Boolean(parsed.data.animated)));
    const emoji = await createGuildEmojiRest(guildId, {
      name: parsed.data.name,
      imageDataUri,
    });
    return sendJson(req, res, 200, { ok: true, emoji });
  }

  // Guild Admin: Rename or Delete Guild Emoji
  const guildEmojiItemMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/emojis\/([^/]+)$/);
  if (guildEmojiItemMatch && req.method === 'PATCH') {
    const { auth, guildId } = await requireGuildAdmin(req, guildEmojiItemMatch[1]);
    const rl = checkUserRateLimit(res, auth.data.user.id, 'guild_emojis', 25, 60_000);
    if (!rl.allowed) return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });

    const emojiId = SnowflakeSchema.parse(guildEmojiItemMatch[2]);
    const rawBody = await readJsonBody(req);
    const parsed = RenameGuildEmojiBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }
    const emoji = await renameGuildEmojiRest(guildId, emojiId, parsed.data.name);
    return sendJson(req, res, 200, { ok: true, emoji });
  }

  if (guildEmojiItemMatch && req.method === 'DELETE') {
    const { auth, guildId } = await requireGuildAdmin(req, guildEmojiItemMatch[1]);
    const rl = checkUserRateLimit(res, auth.data.user.id, 'guild_emojis', 25, 60_000);
    if (!rl.allowed) return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });

    const emojiId = SnowflakeSchema.parse(guildEmojiItemMatch[2]);
    await deleteGuildEmojiRest(guildId, emojiId);
    return sendJson(req, res, 200, { ok: true, deleted: true, id: emojiId });
  }

  // Admin: Free Pro Quests (Instagram Follow + Resume, Top.gg Vote/Review, 50+ Milestone, Secret Drop Codes)
  const questInstaMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/quests\/instagram$/);
  if (questInstaMatch && req.method === 'POST') {
    const { auth, guild, guildId } = await requireGuildAdmin(req, questInstaMatch[1]);
    const rl = checkUserRateLimit(res, auth.data.user.id, 'quests', 15, 60_000);
    if (!rl.allowed) return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });

    const rawBody = await readJsonBody(req);
    const parsed = InstagramQuestBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }

    const guildConfig = await getGuildConfig(guildId).catch(() => ({}));
    const liveMeta = getBotToken()
      ? await fetchGuildLiveMetadata(guildId, auth.data.user.id, guildConfig).catch(() => null)
      : null;

    const result = await verifyInstagramFollowQuest({
      guildId,
      guildName: liveMeta?.guild?.name || guild.name,
      memberCount: Number(liveMeta?.guild?.memberCount || 0),
      ownerId: liveMeta?.guild?.ownerId || auth.data.user.id,
      instagramUsername: parsed.data.instagramUsername,
      frontendUrl: cfg.frontendUrl,
    });
    return sendJson(req, res, 200, result);
  }

  const questTopggMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/quests\/topgg$/);
  if ((questTopggMatch || pathname === '/api/billing/quests/topgg') && req.method === 'POST') {
    const rawBody = await readJsonBody(req);
    const targetGuildId = questTopggMatch ? questTopggMatch[1] : rawBody?.guildId;
    if (!targetGuildId) {
      return sendJson(req, res, 400, { error: 'Missing guildId.' });
    }
    const { auth, guild, guildId } = await requireGuildAdmin(req, targetGuildId);
    const rl = checkUserRateLimit(res, auth.data.user.id, 'quests', 15, 60_000);
    if (!rl.allowed) return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });

    const parsed = TopggQuestBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }

    const guildConfig = await getGuildConfig(guildId).catch(() => ({}));
    const liveMeta = getBotToken()
      ? await fetchGuildLiveMetadata(guildId, auth.data.user.id, guildConfig).catch(() => null)
      : null;

    const result = await claimTopggQuest({
      guildId,
      guildName: liveMeta?.guild?.name || guild.name,
      memberCount: Number(liveMeta?.guild?.memberCount || 0),
      userId: auth.data.user.id,
      ownerId: liveMeta?.guild?.ownerId || auth.data.user.id,
      starRating: parsed.data.starRating,
      reviewConfirmed: parsed.data.reviewConfirmed,
      frontendUrl: cfg.frontendUrl,
    });
    return sendJson(req, res, 200, result);
  }

  const questMilestoneMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/quests\/milestone$/);
  if (questMilestoneMatch && req.method === 'POST') {
    const { auth, guild, guildId } = await requireGuildAdmin(req, questMilestoneMatch[1]);
    const rl = checkUserRateLimit(res, auth.data.user.id, 'quests', 15, 60_000);
    if (!rl.allowed) return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });

    const guildConfig = await getGuildConfig(guildId).catch(() => ({}));
    const liveMeta = getBotToken()
      ? await fetchGuildLiveMetadata(guildId, auth.data.user.id, guildConfig).catch(() => null)
      : null;
    const memberCount = Number(liveMeta?.guild?.memberCount || guild.approximate_member_count || 0);

    const result = await claimMilestone50Quest({
      guildId,
      guildName: liveMeta?.guild?.name || guild.name,
      memberCount,
      ownerId: liveMeta?.guild?.ownerId || auth.data.user.id,
      frontendUrl: cfg.frontendUrl,
    });
    return sendJson(req, res, 200, result);
  }

  const questRedeemMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/quests\/redeem$/);
  if (questRedeemMatch && req.method === 'POST') {
    const { auth, guild, guildId } = await requireGuildAdmin(req, questRedeemMatch[1]);
    const rl = checkUserRateLimit(res, auth.data.user.id, 'quests', 15, 60_000);
    if (!rl.allowed) return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });

    const rawBody = await readJsonBody(req);
    const parsed = DropCodeRedeemBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }

    const guildConfig = await getGuildConfig(guildId).catch(() => ({}));
    const liveMeta = getBotToken()
      ? await fetchGuildLiveMetadata(guildId, auth.data.user.id, guildConfig).catch(() => null)
      : null;

    const result = await redeemPromoCode({
      guildId,
      guildName: liveMeta?.guild?.name || guild.name,
      memberCount: Number(liveMeta?.guild?.memberCount || 0),
      userId: auth.data.user.id,
      ownerId: liveMeta?.guild?.ownerId || auth.data.user.id,
      code: parsed.data.code,
      frontendUrl: cfg.frontendUrl,
    });
    return sendJson(req, res, 200, result);
  }

  // Bot Owner Only: Private Pro Audit Panel & Pause/Create-Code Controls
  if (pathname === '/api/admin/pro-audit' && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    if (!isDashboardBotOwner(auth.data.user.id)) {
      return sendJson(req, res, 403, { error: 'Bot Owner access required.' });
    }
    const audit = await getOwnerProAuditSnapshot();
    return sendJson(req, res, 200, { ok: true, ...audit });
  }

  if (pathname === '/api/admin/pause-insta' && req.method === 'POST') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    if (!isDashboardBotOwner(auth.data.user.id)) {
      return sendJson(req, res, 403, { error: 'Bot Owner access required.' });
    }
    const rawBody = await readJsonBody(req);
    const parsed = AdminPauseInstaBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }
    const result = await pauseInstagramByHandle({
      instagramUsername: parsed.data.instagramUsername,
      frontendUrl: cfg.frontendUrl,
    });
    return sendJson(req, res, 200, result);
  }

  if (pathname === '/api/admin/create-code' && req.method === 'POST') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    if (!isDashboardBotOwner(auth.data.user.id)) {
      return sendJson(req, res, 403, { error: 'Bot Owner access required.' });
    }
    const rawBody = await readJsonBody(req);
    const parsed = AdminCreateCodeBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }
    const result = await createPromoCode({
      ...parsed.data,
      createdBy: auth.data.user.id,
    });
    return sendJson(req, res, 200, result);
  }

  // OAuth Login (/auth/discord and /api/auth/login)
  if ((pathname === '/auth/discord' || pathname === '/api/auth/login') && req.method === 'GET') {
    if (!cfg.clientId || !cfg.clientSecret) {
      return sendRedirect(res, `${cfg.frontendUrl}/?auth=error&reason=config`);
    }
    const state = randomToken(24);
    await storeState(state, 'login', { createdAt: Date.now(), redirectUri: cfg.redirectUri }, 600);
    setCookie(res, 'fa_oauth_state', state, { maxAge: 600, req });

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      response_type: 'code',
      redirect_uri: cfg.redirectUri,
      scope: 'identify guilds',
      state,
    });
    return sendRedirect(res, `${OAUTH_AUTHORIZE_URL}?${params}`);
  }

  // OAuth Callback (/auth/callback and /api/auth/callback)
  if ((pathname === '/auth/callback' || pathname === '/api/auth/callback') && req.method === 'GET') {
    const oauthError = url.searchParams.get('error');
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const cookieState = parseCookies(req).fa_oauth_state;

    if (oauthError) {
      clearCookie(res, 'fa_oauth_state', true, { req });
      return sendRedirect(res, `${cfg.frontendUrl}/?auth=cancelled`);
    }

    if (!code || !state) {
      clearCookie(res, 'fa_oauth_state', true, { req });
      return sendRedirect(res, `${cfg.frontendUrl}/?auth=cancelled`);
    }

    if (cookieState && !timingSafeEqualStr(cookieState, state)) {
      clearCookie(res, 'fa_oauth_state', true, { req });
      return sendRedirect(res, `${cfg.frontendUrl}/?auth=error&reason=state`);
    }

    const stateData = await consumeState(state, 'login');
    if (!stateData) {
      clearCookie(res, 'fa_oauth_state', true, { req });
      return sendRedirect(res, `${cfg.frontendUrl}/?auth=error&reason=expired`);
    }

    try {
      const exactRedirectUri = (stateData.redirectUri || cfg.redirectUri).replace(/\/+$/, '');
      const token = await exchangeOAuthCode(code, exactRedirectUri, req);
      const user = await discordFetch(
        `${DISCORD_API}/users/@me`,
        {
          headers: { Authorization: `Bearer ${token.access_token}` },
        },
        { timeoutMs: 15_000 }
      );
      const guilds = await buildGuildList(token.access_token, { bypassCache: true, bypassBotCache: true });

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
      setCookie(res, 'fa_session', sealedSession, { maxAge: 86400, httpOnly: true, req });
      setCookie(res, 'fa_csrf', csrfToken, { maxAge: 86400, httpOnly: false, req });
      clearCookie(res, 'fa_oauth_state', true, { req });

      return sendRedirect(res, `${cfg.frontendUrl}/servers?authenticated=1`);
    } catch (error) {
      console.error('Discord OAuth callback error:', error);
      clearCookie(res, 'fa_oauth_state', true, { req });
      return sendRedirect(res, `${cfg.frontendUrl}/?auth=error`);
    }
  }

  // Bot Install Flow
  if ((pathname === '/auth/install' || pathname === '/api/auth/install') && req.method === 'GET') {
    const returnTo = url.searchParams.get('return_to') === 'dashboard' ? 'dashboard' : 'home';
    const targetGuildId = url.searchParams.get('guild_id');
    const validGuildId = targetGuildId && SnowflakeSchema.safeParse(targetGuildId).success ? targetGuildId : null;
    const state = randomToken(24);
    const sessionId = getSessionIdFromReq(req);

    await storeState(
      state,
      'install',
      { returnTo, guildId: validGuildId, sessionId, redirectUri: cfg.installRedirectUri, createdAt: Date.now() },
      600
    );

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

  if ((pathname === '/auth/install/callback' || pathname === '/api/auth/install/callback') && req.method === 'GET') {
    const oauthError = url.searchParams.get('error');
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const installedGuildId = url.searchParams.get('guild_id');

    if (oauthError || !code || !state) {
      return sendRedirect(res, `${cfg.frontendUrl}/?auth=cancelled`);
    }

    const stateData = await consumeState(state, 'install');
    if (!stateData) {
      return sendRedirect(res, `${cfg.frontendUrl}/?auth=error&reason=expired`);
    }

    try {
      const exactInstallRedirectUri = (stateData.redirectUri || cfg.installRedirectUri).replace(/\/+$/, '');
      await exchangeOAuthCode(code, exactInstallRedirectUri, req);

      if (stateData.sessionId) {
        const sessionData = await loadSessionById(stateData.sessionId);
        if (sessionData?.accessToken) {
          sessionData.guilds = await buildGuildList(sessionData.accessToken, { bypassBotCache: true });
          await saveSession(stateData.sessionId, sessionData, 86400);
        }
      }

      const finalGuildId =
        (installedGuildId && SnowflakeSchema.safeParse(installedGuildId).success ? installedGuildId : null) ||
        stateData.guildId;

      if (stateData.returnTo === 'dashboard' && finalGuildId) {
        return sendRedirect(res, `${cfg.frontendUrl}/dashboard/${encodeURIComponent(finalGuildId)}`);
      }
      return sendRedirect(res, `${cfg.frontendUrl}${stateData.returnTo === 'dashboard' ? '/servers' : '/'}`);
    } catch (error) {
      console.error('Install callback error:', error);
      return sendRedirect(res, `${cfg.frontendUrl}/?auth=error`);
    }
  }

  // Logout (/auth/logout and /api/auth/logout)
  if ((pathname === '/auth/logout' || pathname === '/api/auth/logout') && req.method === 'GET') {
    const sessionId = getSessionIdFromReq(req);
    if (sessionId) await deleteSessionById(sessionId);
    clearCookie(res, 'fa_session', true, { req });
    clearCookie(res, 'fa_csrf', false, { req });
    clearCookie(res, 'fa_oauth_state', true, { req });
    return sendRedirect(res, cfg.frontendUrl);
  }

  // Session check
  if (pathname === '/api/session' && req.method === 'GET') {
    try {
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
        setCookie(res, 'fa_csrf', csrfToken, { maxAge: 86400, httpOnly: false, req });
      }

      const botOwner = isDashboardBotOwner(auth.data.user.id);
      return sendJson(req, res, 200, {
        authenticated: true,
        isBotOwner: botOwner,
        user: { ...auth.data.user, isBotOwner: botOwner },
        guilds: auth.data.guilds || [],
        csrfToken,
      });
    } catch (error) {
      console.error('Session check error (cold-start/DB):', error);
      return sendJson(req, res, 503, {
        authenticated: false,
        error: 'Session service temporarily unavailable while waking up. Please try again.',
      });
    }
  }

  // Refresh guild list on demand (checks live Discord bot presence via Discord REST)
  if (pathname === '/api/guilds/refresh' && req.method === 'POST') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const urlCheck = checkUserRateLimit(res, auth.data.user.id, 'refresh', 12, 60_000);
    if (!urlCheck.allowed) {
      return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${urlCheck.retryAfterSec}s.` });
    }
    const guilds = await buildGuildList(auth.data.accessToken, { bypassBotCache: true });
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
    const installed = await checkBotInGuild(guildId);
    guild.installed = installed;
    await saveSession(auth.sessionId, auth.data, 86400);
    return sendJson(req, res, 200, { installed });
  }

  // Guild invite URL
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

  // Optional WebSocket token (returns supported: false cleanly when BOT_GATEWAY_URL is absent)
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

  // Admin: Full Guild Bundle (Direct Neon PostgreSQL + Discord REST API)
  const bundleMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/bundle$/);
  if (bundleMatch && req.method === 'GET') {
    const { auth, guild: sessionGuild, guildId } = await requireGuildAdmin(req, bundleMatch[1]);

    const guildConfig = await getGuildConfig(guildId);
    const [
      metadata,
      welcomeConfig,
      jtcConfig,
      channelLocks,
      reactionRoles,
      giveaways,
      counters,
      ticketBundle,
      transcripts,
      birthdays,
      modCases,
      warnings,
      automodStrikes,
      criminals,
      xpLeaderboard,
      economyLeaderboard,
      slashCustomCommands,
      subscription,
      syncStatus,
      dashboardAuditLogs,
    ] = await Promise.all([
      fetchGuildLiveMetadata(guildId, auth.data.user.id, guildConfig).catch(() => ({
        guild: { id: guildId, name: sessionGuild.name, icon: sessionGuild.icon, memberCount: 0 },
        channels: [],
        roles: [],
        emojis: [],
        panels: { ticket: { exists: false }, verification: { exists: false } },
        musicState: { connected: false, playing: false, paused: false, volume: 75 },
      })),
      getWelcomeConfig(guildId),
      getJoinToCreateConfig(guildId),
      getGuildChannelLocks(guildId),
      getReactionRoles(guildId, { limit: 25 }),
      getGiveaways(guildId, { limit: 25 }),
      getCounters(guildId),
      getTicketsAndStats(guildId),
      listTranscripts(guildId, { limit: 25 }),
      getBirthdays(guildId),
      getModCasesPage(guildId, { page: 1, pageSize: 25 }),
      getGuildWarnings(guildId, 25),
      getAutomodStrikes(guildId, 25),
      getGuildCriminals(guildId, 25),
      getXpLeaderboard(guildId, 25),
      getEconomyLeaderboard(guildId, 25),
      listCustomCommands(guildId, { limit: 25 }),
      getGuildSubscription(guildId),
      getGuildSyncStatus(guildId),
      getDashboardAuditLogs(guildId, 50),
    ]);

    const memberCount = Number(metadata?.guild?.memberCount || 0);
    const entitlement = await evaluateGuildGracePeriod({
      guildId,
      memberCount,
      onGraceStarted: async ({ currentTier, requiredTier, gracePeriodUntil }) => {
        if (metadata?.guild?.ownerId) {
          await sendOwnerDmRest(
            metadata.guild.ownerId,
            `⚠️ **FallenAngel 7-Day Grace Period Notice** for **${metadata.guild.name || sessionGuild.name}**\n` +
            `Your server has grown to **${memberCount.toLocaleString()} members**, exceeding your **${currentTier}** plan limit.\n` +
            `Your Pro perks remain unlocked until **${new Date(gracePeriodUntil).toDateString()}**.\n` +
            `Visit ${cfg.frontendUrl}/dashboard/${guildId}/premium for a 1-click prorated upgrade to **${requiredTier}**.`
          ).catch(() => {});
        }
      },
    });

    const commandAccess = buildCommandAccessSnapshot(guildConfig);

    return sendJson(req, res, 200, {
      metadata,
      guildConfig,
      welcomeConfig,
      jtcConfig,
      channelLocks,
      reactionRoles,
      giveaways,
      counters,
      ticketStats: ticketBundle.ticketStats,
      tickets: ticketBundle.tickets,
      transcripts,
      birthdays,
      modCases,
      warnings,
      automodStrikes,
      criminals,
      xpLeaderboard,
      economyLeaderboard,
      slashCustomCommands,
      commandAccess,
      entitlement,
      subscription,
      syncStatus,
      dashboardAuditLogs,
      featureFlags: FEATURE_FLAGS,
      freeLimits: FREE_PLAN_LIMITS,
    });
  }

  // Admin: Fetch Dashboard Changes Audit Logs
  const auditLogsMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/audit-logs$/);
  if (auditLogsMatch && req.method === 'GET') {
    const { guildId } = await requireGuildAdmin(req, auditLogsMatch[1]);
    const [logs, syncStatus] = await Promise.all([
      getDashboardAuditLogs(guildId, Number(url.searchParams.get('limit') || 60)),
      getGuildSyncStatus(guildId),
    ]);
    return sendJson(req, res, 200, { ok: true, logs, syncStatus });
  }

  // Admin: Patch Guild Config
  const configMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/config$/);
  if (configMatch && (req.method === 'PATCH' || req.method === 'POST')) {
    const { auth, guildId } = await requireGuildAdmin(req, configMatch[1]);
    const rl = checkUserRateLimit(res, auth.data.user.id, 'config', 45, 60_000);
    if (!rl.allowed) return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });

    const rawBody = await readJsonBody(req);
    const parsed = ConfigPatchBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return sendJson(req, res, 400, {
        error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      });
    }

    if (Array.isArray(parsed.data.patch.customCommands)) {
      const entitlement = await getGuildEntitlementSnapshot(guildId).catch(() => ({ isPro: false }));
      if (!entitlement.isPro) {
        const slashCmds = await listCustomCommands(guildId, { limit: 500 });
        const total = parsed.data.patch.customCommands.length + slashCmds.length;
        if (total > FREE_PLAN_LIMITS.customCommands) {
          return sendJson(req, res, 403, {
            error: `Free Plan allows up to ${FREE_PLAN_LIMITS.customCommands} Custom Commands (${slashCmds.length} slash + ${parsed.data.patch.customCommands.length} prefix). Upgrade to Pro for unlimited custom commands.`,
          });
        }
      }
    }

    const updated = await patchGuildConfig(guildId, parsed.data.patch);
    const changedKeys = Object.keys(parsed.data.patch || {}).join(', ') || 'settings';
    const auditRes = await recordSyncAndAudit({
      guildId,
      actorUser: auth.data.user,
      module: parsed.data.domain || 'general',
      summary: `Updated ${parsed.data.domain || 'server'} config (${changedKeys})`,
      status: 'synced',
    }).catch(() => ({ syncStatus: null, entry: null }));
    notifyBotGateway(guildId, parsed.data.domain, 'config_patch').catch(() => {});

    return sendJson(req, res, 200, {
      ok: true,
      config: updated,
      guildConfig: updated,
      syncStatus: auditRes?.syncStatus || null,
      auditEntry: auditRes?.entry || null,
    });
  }

  // Admin: Paginated Mod Cases
  const casesMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/cases$/);
  if (casesMatch && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(casesMatch[1]);
    await assertGuildAdminAccess(auth.data, guildId);

    const data = await getModCasesPage(guildId, {
      page: url.searchParams.get('page') || 1,
      pageSize: url.searchParams.get('pageSize') || 20,
      action: url.searchParams.get('action') || undefined,
      userId: url.searchParams.get('userId') || undefined,
      status: url.searchParams.get('status') || undefined,
    });
    return sendJson(req, res, 200, data);
  }

  // Admin: Resolve / Appeal Case
  const caseResolveMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/cases\/([^/]+)\/resolve$/);
  if (caseResolveMatch && req.method === 'POST') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const rl = checkUserRateLimit(res, auth.data.user.id, 'resolve', 30, 60_000);
    if (!rl.allowed) return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });
    const guildId = SnowflakeSchema.parse(caseResolveMatch[1]);
    const caseId = EntityIdSchema.parse(caseResolveMatch[2]);
    await assertGuildAdminAccess(auth.data, guildId);
    const bodyParsed = ResolveStatusBodySchema.safeParse(await readJsonBody(req));
    if (!bodyParsed.success) {
      return sendJson(req, res, 400, { error: 'Invalid case resolution payload.' });
    }
    const updated = await resolveModCase(guildId, caseId, {
      actorUserId: auth.data.user.id,
      status: bodyParsed.data.status,
      note: bodyParsed.data.note,
    });
    if (!updated) return sendJson(req, res, 404, { error: 'Case not found.' });
    notifyBotGateway(guildId, 'moderation', 'case_resolved').catch(() => {});
    return sendJson(req, res, 200, { ok: true, case: updated });
  }

  // Admin: Resolve / Appeal Warning
  const warnResolveMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/warnings\/([^/]+)\/([^/]+)\/resolve$/);
  if (warnResolveMatch && req.method === 'POST') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const rl = checkUserRateLimit(res, auth.data.user.id, 'resolve', 30, 60_000);
    if (!rl.allowed) return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });
    const guildId = SnowflakeSchema.parse(warnResolveMatch[1]);
    const targetUserId = SnowflakeSchema.parse(warnResolveMatch[2]);
    const warningId = EntityIdSchema.parse(warnResolveMatch[3]);
    await assertGuildAdminAccess(auth.data, guildId);
    const bodyParsed = ResolveStatusBodySchema.safeParse(await readJsonBody(req));
    if (!bodyParsed.success) {
      return sendJson(req, res, 400, { error: 'Invalid warning resolution payload.' });
    }
    const updated = await resolveWarning(guildId, targetUserId, warningId, {
      actorUserId: auth.data.user.id,
      status: bodyParsed.data.status,
      note: bodyParsed.data.note,
    });
    notifyBotGateway(guildId, 'moderation', 'warning_resolved').catch(() => {});
    return sendJson(req, res, 200, { ok: true, warning: updated });
  }

  // Admin: View Guild Ticket Transcript
  const transcriptDetailMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/transcripts\/([^/]+)$/);
  if (transcriptDetailMatch && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(transcriptDetailMatch[1]);
    const channelId = SnowflakeSchema.parse(transcriptDetailMatch[2]);
    await assertGuildAdminAccess(auth.data, guildId);
    const transcript = await getTranscript(guildId, channelId);
    if (!transcript) return sendJson(req, res, 404, { error: 'Transcript not found.' });
    return sendJson(req, res, 200, { transcript });
  }

  // Admin: Execute Live Discord REST Action
  const actionMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/actions\/([^/]+)$/);
  if (actionMatch && req.method === 'POST') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const rl = checkUserRateLimit(res, auth.data.user.id, 'action', 25, 60_000);
    if (!rl.allowed) return sendJson(req, res, 429, { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` });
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

    let result;
    try {
      result = await executeDashboardAction(guildId, action, auth.data.user, parsed.data);
    } catch (err) {
      const formatted = formatDiscordSyncError(err);
      await recordSyncAndAudit({
        guildId,
        actorUser: auth.data.user,
        module: action,
        summary: `Failed action: ${action}`,
        status: formatted.isPermissionError ? 'permission_error' : 'error',
        detail: formatted.message,
      }).catch(() => {});
      const outErr = new Error(formatted.message);
      outErr.statusCode = formatted.statusCode;
      throw outErr;
    }
    const auditRes = await recordSyncAndAudit({
      guildId,
      actorUser: auth.data.user,
      module: action,
      summary: `Executed ${action}${parsed.data?.title ? ` ("${String(parsed.data.title).slice(0, 60)}")` : ''}`,
      status: 'synced',
    }).catch(() => ({ syncStatus: null, entry: null }));
    notifyBotGateway(guildId, 'all', action).catch(() => {});
    return sendJson(req, res, 200, {
      ok: true,
      action,
      result,
      syncStatus: auditRes?.syncStatus || null,
      auditEntry: auditRes?.entry || null,
    });
  }

  // Member Portal (direct Neon PostgreSQL + session guild)
  const memberPortalMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/member-portal$/);
  if (memberPortalMatch && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(memberPortalMatch[1]);
    const guild = await assertGuildMemberAccess(auth.data, guildId);
    const data = await getMemberPortalData(guildId, auth.data.user.id);

    return sendJson(req, res, 200, {
      guild: { id: guild.id, name: guild.name, icon: guild.icon || null },
      member: {
        displayName: auth.data.user.global_name || auth.data.user.username,
        avatar: auth.data.user.avatar || null,
      },
      ...data,
    });
  }

  const memberTranscriptMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/member-transcripts\/([^/]+)$/);
  if (memberTranscriptMatch && req.method === 'GET') {
    const auth = await getAuthenticatedSession(req);
    if (!auth) return sendJson(req, res, 401, { error: 'Not authenticated.' });
    const guildId = SnowflakeSchema.parse(memberTranscriptMatch[1]);
    const channelId = SnowflakeSchema.parse(memberTranscriptMatch[2]);
    await assertGuildMemberAccess(auth.data, guildId);
    const transcript = await getTranscript(guildId, channelId, auth.data.user.id);
    if (!transcript) return sendJson(req, res, 404, { error: 'Transcript not found.' });
    return sendJson(req, res, 200, { transcript });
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
