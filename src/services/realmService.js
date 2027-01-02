// realmService.js — Veil Server Interlink ("Me:Zero Fracture") system

import crypto from 'node:crypto';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
} from 'discord.js';
import { logger } from '../utils/logger.js';
import { pgDb } from '../utils/postgresDatabase.js';
import { pgConfig } from '../config/database/postgres.js';
import { Mutex } from '../utils/mutex.js';
import { getGuildConfig, setGuildConfig } from './config/guildConfig.js';
import { getGuildChannelLocks, saveGuildChannelLocks } from './channelLockService.js';
import { enableGuildCommunityMode } from './channelSetupService.js';
import { detectBadWord } from './moderation/autoModService.js';
import {
  assertNotJailed,
  getEconomyData,
  incrementEconomyStat,
  setEconomyData,
  toDiscordTimestamp,
} from '../utils/economy.js';
import { generatePuzzleQuestion } from '../commands/Fun/modules/puzzleBank.js';

export const REALM_ALIGNMENTS = {
  bright_golden: {
    key: 'bright_golden',
    name: 'Bright Golden Realm',
    shortName: 'Bright Golden',
    emoji: '☀️',
    badge: '☀️ Bright Golden',
    colorHex: '#F5C418',
    colorInt: 0xf5c418,
    lore: 'Creation, golden-white tree, blue sky & water.',
  },
  dark_crimson: {
    key: 'dark_crimson',
    name: 'Dark Crimson Realm',
    shortName: 'Dark Crimson',
    emoji: '🩸',
    badge: '🩸 Dark Crimson',
    colorHex: '#DC2626',
    colorInt: 0xdc2626,
    lore: 'Systems, code, crimson tree, dark water & red sky.',
  },
};

export const ME_ZERO_LORE = {
  name: 'Me:Zero',
  channelName: '🌑・me-zero',
  councilChannelName: '⚖️・me-zero-council',
  categoryName: '🌑・ME:ZERO FRACTURE',
  whiteInt: 0xffffff,
  voidInt: 0x09090b,
  description:
    'A cracked, monochrome black-and-white invisible barrier dimension where no mortal can walk and **Fallen Angel** maintains balance. Only when a dimensional mishap fractures the barrier do two realms collide.',
};

export const HARMONY_XP_MULTIPLIER = 1.15;
export const HARMONY_COIN_MULTIPLIER = 1.15;

const INVITE_CODE_TTL_MS = 15 * 60 * 1000;
const CHALLENGE_TTL_MS = 24 * 60 * 60 * 1000;
const RAID_COOLDOWN_MS = 15 * 60 * 1000;
const CROSS_ROB_COOLDOWN_MS = 2 * 60 * 60 * 1000;
const REBALANCE_COOLDOWN_MS = 30 * 60 * 1000;
const REBALANCE_DURATION_MS = 30 * 60 * 1000;
const REBALANCE_SHIELD_MS = 5 * 60 * 1000;
const REBALANCE_MULTIPLIER = 1.75;
const LINK_CACHE_TTL_MS = 25_000;

const DURATION_MAP_MS = {
  '24h': 24 * 60 * 60 * 1000,
  '3d': 3 * 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
};

const TERMS_LABELS = {
  peace_ceasefire: 'Peace Ceasefire',
  tribute: 'Treasury Tribute',
  war_rules: 'War Rules',
  joint_event: 'Joint Event',
};

// In-memory fallback stores (used automatically if PostgreSQL is degraded/unavailable)
const memLinks = new Map();
const memRequests = new Map();
const memCouncils = new Map();

// Runtime caches & transient state
const activeLinkCache = new Map(); // guildId -> { link, expiresAt }
const webhookCache = new Map(); // channelId -> Webhook
const relaySpamTracker = new Map(); // `${guildId}:${userId}` -> number[]
const raidCooldowns = new Map(); // `${guildId}:${userId}` -> expiresAt
const crossRobCooldowns = new Map(); // `${guildId}:${userId}` -> expiresAt
const activeJointGiveaways = new Map(); // giveawayId -> state
const activePuzzleSkirmishes = new Map(); // skirmishId -> state

let realmTablesReady = false;

/**
 * Build an EmbedBuilder bypassing embeds.js prototype emoji-stripping and footer truncation,
 * preserving monochrome #FFFFFF / #09090B and realm #F5C418 / #DC2626 styling.
 */
export function createRealmEmbed({
  title = '',
  description = '',
  color = ME_ZERO_LORE.whiteInt,
  fields = [],
  footer = null,
  author = null,
  thumbnail = null,
  image = null,
  timestamp = true,
} = {}) {
  const data = {
    color: typeof color === 'number' ? color : ME_ZERO_LORE.whiteInt,
  };
  if (title) data.title = String(title).slice(0, 256);
  if (description) data.description = String(description).slice(0, 4096);
  if (Array.isArray(fields) && fields.length > 0) {
    data.fields = fields
      .filter((f) => f && f.name && f.value)
      .slice(0, 25)
      .map((f) => ({
        name: String(f.name).slice(0, 256),
        value: String(f.value).slice(0, 1024),
        inline: Boolean(f.inline),
      }));
  }
  if (footer) {
    const text = typeof footer === 'string' ? footer : footer.text;
    if (text) data.footer = { text: String(text).slice(0, 2048) };
  }
  if (author && author.name) {
    data.author = {
      name: String(author.name).slice(0, 256),
      ...(author.iconURL ? { icon_url: author.iconURL } : {}),
    };
  }
  if (thumbnail) data.thumbnail = typeof thumbnail === 'string' ? { url: thumbnail } : thumbnail;
  if (image) data.image = typeof image === 'string' ? { url: image } : image;
  if (timestamp) data.timestamp = new Date().toISOString();

  const embed = new EmbedBuilder();
  embed.data = data;
  return embed;
}

export function getAlignmentMeta(alignmentKey) {
  return REALM_ALIGNMENTS[alignmentKey] || REALM_ALIGNMENTS.bright_golden;
}

export function getOpposingAlignment(alignmentKey) {
  return alignmentKey === 'dark_crimson' ? 'bright_golden' : 'dark_crimson';
}

function normalizeChannelName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function sanitizeJson(val, fallback) {
  if (val && typeof val === 'object') return val;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

async function ensureTables() {
  if (!pgDb.isAvailable()) return false;
  if (realmTablesReady) return true;
  await pgDb.ensureRealmTables();
  realmTablesReady = true;
  return true;
}

function invalidateLinkCacheForLink(link) {
  if (!link) return;
  if (link.guildAId) activeLinkCache.delete(link.guildAId);
  if (link.guildBId) activeLinkCache.delete(link.guildBId);
}

function mapLinkRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    guildAId: row.guild_a_id,
    guildBId: row.guild_b_id,
    guildAAlignment: row.guild_a_alignment || 'bright_golden',
    guildBAlignment: row.guild_b_alignment || 'dark_crimson',
    guildAChannelId: row.guild_a_channel_id || null,
    guildBChannelId: row.guild_b_channel_id || null,
    guildACouncilChannelId: row.guild_a_council_channel_id || null,
    guildBCouncilChannelId: row.guild_b_council_channel_id || null,
    mode: row.mode || 'peace',
    status: row.status || 'active',
    guildAScore: Number(row.guild_a_score || 0),
    guildBScore: Number(row.guild_b_score || 0),
    guildARaids: Number(row.guild_a_raids || 0),
    guildBRaids: Number(row.guild_b_raids || 0),
    guildAGifts: Number(row.guild_a_gifts || 0),
    guildBGifts: Number(row.guild_b_gifts || 0),
    rebalanceSide: row.rebalance_side || null,
    rebalanceMultiplier: Number(row.rebalance_multiplier || 1),
    rebalanceShieldUntil: Number(row.rebalance_shield_until || 0),
    rebalanceExpiresAt: Number(row.rebalance_expires_at || 0),
    activeTreatyId: row.active_treaty_id || null,
    ceasefireUntil: Number(row.ceasefire_until || 0),
    oathBreakerGuildId: row.oath_breaker_guild_id || null,
    metadata: sanitizeJson(row.metadata, {}),
    linkedAt: row.linked_at ? new Date(row.linked_at).getTime() : Date.now(),
    sealedAt: row.sealed_at ? new Date(row.sealed_at).getTime() : null,
  };
}

function mapRequestRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    requestType: row.request_type,
    code: row.code || null,
    fromGuildId: row.from_guild_id,
    toGuildId: row.to_guild_id || null,
    fromOwnerId: row.from_owner_id,
    toOwnerId: row.to_owner_id || null,
    fromAlignment: row.from_alignment || 'bright_golden',
    requestedMode: row.requested_mode || 'peace',
    status: row.status || 'pending',
    dmMessageId: row.dm_message_id || null,
    dmChannelId: row.dm_channel_id || null,
    alertMessageId: row.alert_message_id || null,
    alertChannelId: row.alert_channel_id || null,
    expiresAt: Number(row.expires_at || 0),
    metadata: sanitizeJson(row.metadata, {}),
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
  };
}

function mapCouncilRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    linkId: row.link_id,
    sessionType: row.session_type || 'decree',
    topic: row.topic || '',
    termsType: row.terms_type || null,
    durationKey: row.duration_key || null,
    durationMs: Number(row.duration_ms || 0),
    proposerGuildId: row.proposer_guild_id,
    proposerUserId: row.proposer_user_id,
    guildASignedBy: row.guild_a_signed_by || null,
    guildASignedAt: row.guild_a_signed_at ? Number(row.guild_a_signed_at) : null,
    guildBSignedBy: row.guild_b_signed_by || null,
    guildBSignedAt: row.guild_b_signed_at ? Number(row.guild_b_signed_at) : null,
    status: row.status || 'open',
    effectiveUntil: Number(row.effective_until || 0),
    tributeAmount: Number(row.tribute_amount || 0),
    tributePaid: Boolean(row.tribute_paid),
    violatorGuildId: row.violator_guild_id || null,
    violationReason: row.violation_reason || null,
    chronicle: sanitizeJson(row.chronicle, []),
    messageAId: row.message_a_id || null,
    messageBId: row.message_b_id || null,
    metadata: sanitizeJson(row.metadata, {}),
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
  };
}

// ============================================================
// PUBLIC COMMUNITY ENFORCEMENT
// ============================================================

/**
 * Veil Server Interlink (Me:Zero) is ONLY for Public Community servers.
 * If someone runs this on a private server, Fallen Angel automatically upgrades it to Public Community.
 */
export async function ensurePublicCommunity(client, guild) {
  if (!guild?.id) {
    return { ok: false, converted: false, error: 'Server could not be resolved.' };
  }

  const guildConfig = await getGuildConfig(client, guild.id).catch(() => ({}));
  const hasDiscordCommunity = Boolean(guild.features?.includes('COMMUNITY'));
  const isPrivateConfig = guildConfig?.serverMode === 'private';

  if (hasDiscordCommunity && !isPrivateConfig) {
    return { ok: true, converted: false };
  }

  const locks = await getGuildChannelLocks(client, guild.id).catch(() => null);
  let converted = false;

  if (!hasDiscordCommunity) {
    const res = await enableGuildCommunityMode(
      guild,
      locks?.rulesChannelId || locks?.createdIds?.channels?.rulesChannelId,
      locks?.announcementsChannelId || locks?.createdIds?.channels?.announcementsChannelId,
    );

    if (!res?.enabled) {
      return {
        ok: false,
        converted: false,
        reason: res?.reason || 'community_enable_failed',
        error:
          `Veil Server Interlink (\`Me:Zero\`) is restricted to **Public Community** servers. ` +
          `Fallen Angel tried to convert **${guild.name}** from Private to Public Community, but Discord rejected it ` +
          `(${res?.message || res?.reason || 'missing Manage Server / Manage Channels permissions'}).`,
      };
    }

    converted = !res.alreadyCommunity;
    if (locks && (res.rulesChannelId || res.announcementsChannelId)) {
      await saveGuildChannelLocks(client, guild.id, {
        ...locks,
        rulesChannelId: locks.rulesChannelId || res.rulesChannelId || null,
        announcementsChannelId: locks.announcementsChannelId || res.announcementsChannelId || null,
      }).catch(() => {});
    }
  }

  if (isPrivateConfig || converted) {
    await setGuildConfig(client, guild.id, {
      ...(guildConfig || {}),
      serverMode: 'public',
    }).catch(() => {});
    converted = true;
  }

  return { ok: true, converted };
}

// ============================================================
// DATABASE CRUD LAYER
// ============================================================

export async function getActiveRealmLink(guildId, { bypassCache = false } = {}) {
  if (!guildId) return null;

  if (!bypassCache) {
    const cached = activeLinkCache.get(guildId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.link;
    }
  }

  let link = null;
  if (await ensureTables()) {
    const res = await pgDb._query(
      `SELECT * FROM ${pgConfig.tables.realm_links}
       WHERE status = 'active' AND (guild_a_id = $1 OR guild_b_id = $1)
       ORDER BY linked_at DESC
       LIMIT 1`,
      [guildId],
    );
    link = res.rows[0] ? mapLinkRow(res.rows[0]) : null;
  } else {
    for (const candidate of memLinks.values()) {
      if (candidate.status === 'active' && (candidate.guildAId === guildId || candidate.guildBId === guildId)) {
        link = candidate;
        break;
      }
    }
  }

  activeLinkCache.set(guildId, {
    link,
    expiresAt: Date.now() + LINK_CACHE_TTL_MS,
  });
  return link;
}

async function getRealmLinkById(linkId) {
  if (!linkId) return null;
  if (await ensureTables()) {
    const res = await pgDb._query(
      `SELECT * FROM ${pgConfig.tables.realm_links} WHERE id = $1 LIMIT 1`,
      [linkId],
    );
    return res.rows[0] ? mapLinkRow(res.rows[0]) : null;
  }
  return memLinks.get(linkId) || null;
}

async function listActiveRealmLinks() {
  if (await ensureTables()) {
    const res = await pgDb._query(
      `SELECT * FROM ${pgConfig.tables.realm_links} WHERE status = 'active'`,
    );
    return res.rows.map(mapLinkRow);
  }
  return [...memLinks.values()].filter((l) => l.status === 'active');
}

async function insertRealmLink(link) {
  if (await ensureTables()) {
    const res = await pgDb._query(
      `INSERT INTO ${pgConfig.tables.realm_links} (
        id, guild_a_id, guild_b_id, guild_a_alignment, guild_b_alignment,
        guild_a_channel_id, guild_b_channel_id, guild_a_council_channel_id, guild_b_council_channel_id,
        mode, status, guild_a_score, guild_b_score, guild_a_raids, guild_b_raids,
        guild_a_gifts, guild_b_gifts, rebalance_side, rebalance_multiplier,
        rebalance_shield_until, rebalance_expires_at, active_treaty_id, ceasefire_until,
        oath_breaker_guild_id, metadata
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9,
        $10, $11, $12, $13, $14, $15,
        $16, $17, $18, $19,
        $20, $21, $22, $23,
        $24, $25
      ) RETURNING *`,
      [
        link.id,
        link.guildAId,
        link.guildBId,
        link.guildAAlignment,
        link.guildBAlignment,
        link.guildAChannelId,
        link.guildBChannelId,
        link.guildACouncilChannelId,
        link.guildBCouncilChannelId,
        link.mode,
        link.status,
        link.guildAScore || 0,
        link.guildBScore || 0,
        link.guildARaids || 0,
        link.guildBRaids || 0,
        link.guildAGifts || 0,
        link.guildBGifts || 0,
        link.rebalanceSide || null,
        link.rebalanceMultiplier || 1,
        link.rebalanceShieldUntil || 0,
        link.rebalanceExpiresAt || 0,
        link.activeTreatyId || null,
        link.ceasefireUntil || 0,
        link.oathBreakerGuildId || null,
        JSON.stringify(link.metadata || {}),
      ],
    );
    const saved = mapLinkRow(res.rows[0]);
    invalidateLinkCacheForLink(saved);
    return saved;
  }

  memLinks.set(link.id, link);
  invalidateLinkCacheForLink(link);
  return link;
}

async function updateRealmLink(linkId, patch) {
  const existing = await getRealmLinkById(linkId);
  if (!existing) return null;

  const updated = {
    ...existing,
    ...patch,
    metadata: patch.metadata !== undefined ? patch.metadata : existing.metadata,
  };

  if (await ensureTables()) {
    const res = await pgDb._query(
      `UPDATE ${pgConfig.tables.realm_links} SET
        guild_a_channel_id = $2,
        guild_b_channel_id = $3,
        guild_a_council_channel_id = $4,
        guild_b_council_channel_id = $5,
        mode = $6,
        status = $7,
        guild_a_score = $8,
        guild_b_score = $9,
        guild_a_raids = $10,
        guild_b_raids = $11,
        guild_a_gifts = $12,
        guild_b_gifts = $13,
        rebalance_side = $14,
        rebalance_multiplier = $15,
        rebalance_shield_until = $16,
        rebalance_expires_at = $17,
        active_treaty_id = $18,
        ceasefire_until = $19,
        oath_breaker_guild_id = $20,
        metadata = $21,
        sealed_at = $22
       WHERE id = $1
       RETURNING *`,
      [
        linkId,
        updated.guildAChannelId,
        updated.guildBChannelId,
        updated.guildACouncilChannelId,
        updated.guildBCouncilChannelId,
        updated.mode,
        updated.status,
        Number(updated.guildAScore || 0),
        Number(updated.guildBScore || 0),
        Number(updated.guildARaids || 0),
        Number(updated.guildBRaids || 0),
        Number(updated.guildAGifts || 0),
        Number(updated.guildBGifts || 0),
        updated.rebalanceSide || null,
        Number(updated.rebalanceMultiplier || 1),
        Number(updated.rebalanceShieldUntil || 0),
        Number(updated.rebalanceExpiresAt || 0),
        updated.activeTreatyId || null,
        Number(updated.ceasefireUntil || 0),
        updated.oathBreakerGuildId || null,
        JSON.stringify(updated.metadata || {}),
        updated.sealedAt ? new Date(updated.sealedAt) : null,
      ],
    );
    const saved = mapLinkRow(res.rows[0]);
    invalidateLinkCacheForLink(saved);
    return saved;
  }

  memLinks.set(linkId, updated);
  invalidateLinkCacheForLink(updated);
  return updated;
}

async function insertRealmRequest(req) {
  if (await ensureTables()) {
    const res = await pgDb._query(
      `INSERT INTO ${pgConfig.tables.realm_requests} (
        id, request_type, code, from_guild_id, to_guild_id,
        from_owner_id, to_owner_id, from_alignment, requested_mode,
        status, dm_message_id, dm_channel_id, alert_message_id, alert_channel_id,
        expires_at, metadata
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9,
        $10, $11, $12, $13, $14,
        $15, $16
      ) RETURNING *`,
      [
        req.id,
        req.requestType,
        req.code || null,
        req.fromGuildId,
        req.toGuildId || null,
        req.fromOwnerId,
        req.toOwnerId || null,
        req.fromAlignment || 'bright_golden',
        req.requestedMode || 'peace',
        req.status || 'pending',
        req.dmMessageId || null,
        req.dmChannelId || null,
        req.alertMessageId || null,
        req.alertChannelId || null,
        Number(req.expiresAt),
        JSON.stringify(req.metadata || {}),
      ],
    );
    return mapRequestRow(res.rows[0]);
  }
  memRequests.set(req.id, req);
  return req;
}

async function getRealmRequestById(id) {
  if (!id) return null;
  if (await ensureTables()) {
    const res = await pgDb._query(
      `SELECT * FROM ${pgConfig.tables.realm_requests} WHERE id = $1 LIMIT 1`,
      [id],
    );
    return res.rows[0] ? mapRequestRow(res.rows[0]) : null;
  }
  return memRequests.get(id) || null;
}

async function getRealmRequestByCode(code) {
  const normalized = String(code || '').trim().toUpperCase();
  if (!normalized) return null;
  if (await ensureTables()) {
    const res = await pgDb._query(
      `SELECT * FROM ${pgConfig.tables.realm_requests}
       WHERE UPPER(code) = $1 AND status = 'pending'
       LIMIT 1`,
      [normalized],
    );
    return res.rows[0] ? mapRequestRow(res.rows[0]) : null;
  }
  for (const r of memRequests.values()) {
    if (String(r.code || '').toUpperCase() === normalized && r.status === 'pending') {
      return r;
    }
  }
  return null;
}

async function updateRealmRequest(id, patch) {
  const existing = await getRealmRequestById(id);
  if (!existing) return null;
  const updated = {
    ...existing,
    ...patch,
    metadata: patch.metadata !== undefined ? patch.metadata : existing.metadata,
  };
  if (await ensureTables()) {
    const res = await pgDb._query(
      `UPDATE ${pgConfig.tables.realm_requests} SET
        status = $2,
        to_guild_id = $3,
        to_owner_id = $4,
        dm_message_id = $5,
        dm_channel_id = $6,
        alert_message_id = $7,
        alert_channel_id = $8,
        metadata = $9
       WHERE id = $1
       RETURNING *`,
      [
        id,
        updated.status,
        updated.toGuildId || null,
        updated.toOwnerId || null,
        updated.dmMessageId || null,
        updated.dmChannelId || null,
        updated.alertMessageId || null,
        updated.alertChannelId || null,
        JSON.stringify(updated.metadata || {}),
      ],
    );
    return res.rows[0] ? mapRequestRow(res.rows[0]) : updated;
  }
  memRequests.set(id, updated);
  return updated;
}

async function insertRealmCouncil(council) {
  if (await ensureTables()) {
    const res = await pgDb._query(
      `INSERT INTO ${pgConfig.tables.realm_councils} (
        id, link_id, session_type, topic, terms_type, duration_key, duration_ms,
        proposer_guild_id, proposer_user_id, guild_a_signed_by, guild_a_signed_at,
        guild_b_signed_by, guild_b_signed_at, status, effective_until,
        tribute_amount, tribute_paid, violator_guild_id, violation_reason,
        chronicle, message_a_id, message_b_id, metadata
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11,
        $12, $13, $14, $15,
        $16, $17, $18, $19,
        $20, $21, $22, $23
      ) RETURNING *`,
      [
        council.id,
        council.linkId,
        council.sessionType || 'decree',
        council.topic || null,
        council.termsType || null,
        council.durationKey || null,
        Number(council.durationMs || 0),
        council.proposerGuildId,
        council.proposerUserId,
        council.guildASignedBy || null,
        council.guildASignedAt || null,
        council.guildBSignedBy || null,
        council.guildBSignedAt || null,
        council.status || 'open',
        Number(council.effectiveUntil || 0),
        Number(council.tributeAmount || 0),
        Boolean(council.tributePaid),
        council.violatorGuildId || null,
        council.violationReason || null,
        JSON.stringify(council.chronicle || []),
        council.messageAId || null,
        council.messageBId || null,
        JSON.stringify(council.metadata || {}),
      ],
    );
    return mapCouncilRow(res.rows[0]);
  }
  memCouncils.set(council.id, council);
  return council;
}

async function getRealmCouncilById(id) {
  if (!id) return null;
  if (await ensureTables()) {
    const res = await pgDb._query(
      `SELECT * FROM ${pgConfig.tables.realm_councils} WHERE id = $1 LIMIT 1`,
      [id],
    );
    return res.rows[0] ? mapCouncilRow(res.rows[0]) : null;
  }
  return memCouncils.get(id) || null;
}

async function getLatestCouncilForLink(linkId, sessionType = null) {
  if (!linkId) return null;
  if (await ensureTables()) {
    const res = sessionType
      ? await pgDb._query(
          `SELECT * FROM ${pgConfig.tables.realm_councils}
           WHERE link_id = $1 AND session_type = $2
           ORDER BY created_at DESC LIMIT 1`,
          [linkId, sessionType],
        )
      : await pgDb._query(
          `SELECT * FROM ${pgConfig.tables.realm_councils}
           WHERE link_id = $1
           ORDER BY created_at DESC LIMIT 1`,
          [linkId],
        );
    return res.rows[0] ? mapCouncilRow(res.rows[0]) : null;
  }
  const rows = [...memCouncils.values()]
    .filter((c) => c.linkId === linkId && (!sessionType || c.sessionType === sessionType))
    .sort((a, b) => b.createdAt - a.createdAt);
  return rows[0] || null;
}

async function listCouncilsForLink(linkId, limit = 15) {
  if (!linkId) return [];
  if (await ensureTables()) {
    const res = await pgDb._query(
      `SELECT * FROM ${pgConfig.tables.realm_councils}
       WHERE link_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [linkId, Math.max(1, Math.min(50, limit))],
    );
    return res.rows.map(mapCouncilRow);
  }
  return [...memCouncils.values()]
    .filter((c) => c.linkId === linkId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit);
}

async function updateRealmCouncil(id, patch) {
  const existing = await getRealmCouncilById(id);
  if (!existing) return null;
  const updated = {
    ...existing,
    ...patch,
    chronicle: patch.chronicle !== undefined ? patch.chronicle : existing.chronicle,
    metadata: patch.metadata !== undefined ? patch.metadata : existing.metadata,
  };
  if (await ensureTables()) {
    const res = await pgDb._query(
      `UPDATE ${pgConfig.tables.realm_councils} SET
        guild_a_signed_by = $2,
        guild_a_signed_at = $3,
        guild_b_signed_by = $4,
        guild_b_signed_at = $5,
        status = $6,
        effective_until = $7,
        tribute_paid = $8,
        violator_guild_id = $9,
        violation_reason = $10,
        chronicle = $11,
        message_a_id = $12,
        message_b_id = $13,
        metadata = $14
       WHERE id = $1
       RETURNING *`,
      [
        id,
        updated.guildASignedBy || null,
        updated.guildASignedAt || null,
        updated.guildBSignedBy || null,
        updated.guildBSignedAt || null,
        updated.status,
        Number(updated.effectiveUntil || 0),
        Boolean(updated.tributePaid),
        updated.violatorGuildId || null,
        updated.violationReason || null,
        JSON.stringify(updated.chronicle || []),
        updated.messageAId || null,
        updated.messageBId || null,
        JSON.stringify(updated.metadata || {}),
      ],
    );
    return res.rows[0] ? mapCouncilRow(res.rows[0]) : updated;
  }
  memCouncils.set(id, updated);
  return updated;
}

async function appendChronicleEntry(link, entry) {
  try {
    let targetCouncil = await getLatestCouncilForLink(link.id);
    if (!targetCouncil) {
      targetCouncil = await insertRealmCouncil({
        id: `council_${crypto.randomBytes(6).toString('hex')}`,
        linkId: link.id,
        sessionType: 'session',
        topic: 'Me:Zero Council Chronicle',
        proposerGuildId: link.guildAId,
        proposerUserId: entry.authorId || 'system',
        status: 'open',
        chronicle: [],
      });
    }
    const nextLog = Array.isArray(targetCouncil.chronicle) ? [...targetCouncil.chronicle] : [];
    nextLog.push({
      ts: Date.now(),
      ...entry,
    });
    if (nextLog.length > 200) {
      nextLog.splice(0, nextLog.length - 200);
    }
    return await updateRealmCouncil(targetCouncil.id, { chronicle: nextLog });
  } catch (err) {
    logger.debug('Failed to append Council Chronicle entry:', err?.message || err);
    return null;
  }
}

// ============================================================
// LINK HELPERS & FAST CHECKS
// ============================================================

export function getGuildSide(link, guildId) {
  if (!link || !guildId) return null;
  if (link.guildAId === guildId) {
    return {
      side: 'A',
      guildId: link.guildAId,
      partnerGuildId: link.guildBId,
      alignment: link.guildAAlignment,
      partnerAlignment: link.guildBAlignment,
      channelId: link.guildAChannelId,
      partnerChannelId: link.guildBChannelId,
      councilChannelId: link.guildACouncilChannelId,
      partnerCouncilChannelId: link.guildBCouncilChannelId,
      score: link.guildAScore,
      partnerScore: link.guildBScore,
      raids: link.guildARaids,
      partnerRaids: link.guildBRaids,
    };
  }
  if (link.guildBId === guildId) {
    return {
      side: 'B',
      guildId: link.guildBId,
      partnerGuildId: link.guildAId,
      alignment: link.guildBAlignment,
      partnerAlignment: link.guildAAlignment,
      channelId: link.guildBChannelId,
      partnerChannelId: link.guildAChannelId,
      councilChannelId: link.guildBCouncilChannelId,
      partnerCouncilChannelId: link.guildACouncilChannelId,
      score: link.guildBScore,
      partnerScore: link.guildAScore,
      raids: link.guildBRaids,
      partnerRaids: link.guildARaids,
    };
  }
  return null;
}

export async function isGuildInPeaceHarmony(guildId) {
  if (!guildId) return false;
  const link = await getActiveRealmLink(guildId).catch(() => null);
  return Boolean(link && link.status === 'active' && link.mode === 'peace');
}

export async function isMeZeroChannelForGuild(guildId, channelId) {
  if (!guildId || !channelId) return false;
  const link = await getActiveRealmLink(guildId).catch(() => null);
  if (!link || link.status !== 'active') return false;
  return link.guildAChannelId === channelId || link.guildBChannelId === channelId;
}

// ============================================================
// CHANNEL PROVISIONING & MONOCHROME COLLISION EMBED
// ============================================================

async function ensureGuildRealmChannels(client, guild, partnerGuild, alignment, partnerAlignment) {
  await guild.channels.fetch().catch(() => {});
  const botId = client.user?.id;
  const guildConfig = await getGuildConfig(client, guild.id).catch(() => ({}));

  let category = guild.channels.cache.find(
    (c) =>
      c.type === ChannelType.GuildCategory &&
      ['mezerofracture', 'mezero'].includes(normalizeChannelName(c.name)),
  );
  if (!category) {
    category = await guild.channels
      .create({
        name: ME_ZERO_LORE.categoryName,
        type: ChannelType.GuildCategory,
        reason: 'Me:Zero Fracture — Veil Server Interlink',
      })
      .catch(() => null);
  }

  let meZeroChannel = guild.channels.cache.find(
    (c) => c.isTextBased?.() && normalizeChannelName(c.name) === 'mezero',
  );
  const meZeroOverwrites = [
    {
      id: guild.id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
    },
    ...(botId
      ? [
          {
            id: botId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.EmbedLinks,
              PermissionFlagsBits.ManageMessages,
              PermissionFlagsBits.ManageWebhooks,
            ],
          },
        ]
      : []),
  ];

  const alignMeta = getAlignmentMeta(alignment);
  const partnerMeta = getAlignmentMeta(partnerAlignment);
  const meZeroTopic = `🌑 Me:Zero Fracture | ${alignMeta.badge} (${guild.name}) ⇄ ${partnerMeta.badge} (${partnerGuild.name}) | Medium Auto-Mod Active`;

  if (!meZeroChannel) {
    meZeroChannel = await guild.channels.create({
      name: ME_ZERO_LORE.channelName,
      type: ChannelType.GuildText,
      parent: category?.id || undefined,
      topic: meZeroTopic.slice(0, 1024),
      permissionOverwrites: meZeroOverwrites,
      reason: 'Me:Zero Fracture — Cross-Realm Collision Channel',
    });
  } else {
    await meZeroChannel
      .edit({
        parent: category?.id || meZeroChannel.parentId || undefined,
        topic: meZeroTopic.slice(0, 1024),
        permissionOverwrites: meZeroOverwrites,
      })
      .catch(() => {});
  }

  let councilChannel = guild.channels.cache.find(
    (c) => c.isTextBased?.() && normalizeChannelName(c.name) === 'mezerocouncil',
  );

  const councilOverwrites = [
    {
      id: guild.id,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    {
      id: guild.ownerId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    },
    ...(botId
      ? [
          {
            id: botId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.EmbedLinks,
              PermissionFlagsBits.ReadMessageHistory,
            ],
          },
        ]
      : []),
  ];

  for (const roleId of [guildConfig?.adminRole, guildConfig?.modRole].filter(Boolean)) {
    if (guild.roles.cache.has(roleId)) {
      councilOverwrites.push({
        id: roleId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      });
    }
  }

  const councilTopic = `⚖️ Me:Zero Council Chamber — Owners & Delegates Only | Fallen Angel presides as Listener & Arbiter`;
  if (!councilChannel) {
    councilChannel = await guild.channels.create({
      name: ME_ZERO_LORE.councilChannelName,
      type: ChannelType.GuildText,
      parent: category?.id || undefined,
      topic: councilTopic,
      permissionOverwrites: councilOverwrites,
      reason: 'Me:Zero Fracture — Private Council Chamber',
    });
  } else {
    await councilChannel
      .edit({
        parent: category?.id || councilChannel.parentId || undefined,
        topic: councilTopic,
        permissionOverwrites: councilOverwrites,
      })
      .catch(() => {});
  }

  return { meZeroChannel, councilChannel };
}

function buildFractureCollisionEmbed({
  guildA,
  guildB,
  alignmentA,
  alignmentB,
  mode,
  sameOwner,
  convertedNames = [],
}) {
  const metaA = getAlignmentMeta(alignmentA);
  const metaB = getAlignmentMeta(alignmentB);
  const modeLabel = mode === 'war' ? '⚔️ Realm War (Dimensional Collision)' : '🕊️ Peace Treaty (Harmony Across the Fracture)';

  const lines = [
    ME_ZERO_LORE.description,
    '',
    '```',
    '  [ ☀️ BRIGHT GOLDEN ]  <── 🌑 ME:ZERO FRACTURE ──>  [ 🩸 DARK CRIMSON ]',
    '```',
  ];
  if (convertedNames.length > 0) {
    lines.push(
      `> 🌐 **Public Community Upgrade:** ${convertedNames.map((n) => `**${n}**`).join(' & ')} converted from Private to **Public Community** to enter \`Me:Zero\`.`,
    );
  }

  return createRealmEmbed({
    title: '🌑 Fracture Detected in Me:Zero — Two Realms Have Collided',
    description: lines.join('\n'),
    color: ME_ZERO_LORE.whiteInt,
    fields: [
      {
        name: `${metaA.badge} (${metaA.name})`,
        value: `**${guildA.name}**\n*${metaA.lore}*`,
        inline: true,
      },
      {
        name: `${metaB.badge} (${metaB.name})`,
        value: `**${guildB.name}**\n*${metaB.lore}*`,
        inline: true,
      },
      {
        name: 'Dimensional State',
        value: modeLabel,
        inline: false,
      },
      {
        name: 'Interlink Method',
        value: sameOwner ? '⚡ Instant Same-Owner Link' : '🤝 Mutual Owner-Consented Fracture',
        inline: true,
      },
      {
        name: 'Arbiter of Balance',
        value: '🖤 **Fallen Angel** (Medium Auto-Mod & Balance Enforcement)',
        inline: true,
      },
    ],
    footer: 'Me:Zero • Talk here to relay across realms • /realm status for live balance',
  });
}

async function activateRealmLink(client, {
  guildA,
  guildB,
  alignmentA = 'bright_golden',
  alignmentB = 'dark_crimson',
  mode = 'peace',
  linkedBy,
  sameOwner = false,
  convertedNames = [],
}) {
  const lockKey = `realm_link:${[guildA.id, guildB.id].sort().join(':')}`;
  return await Mutex.runExclusive(lockKey, async () => {
    const [existingA, existingB] = await Promise.all([
      getActiveRealmLink(guildA.id, { bypassCache: true }),
      getActiveRealmLink(guildB.id, { bypassCache: true }),
    ]);

    if (existingA) {
      return { ok: false, error: `**${guildA.name}** already has an active Me:Zero fracture. Run \`/realm unlink\` first.` };
    }
    if (existingB) {
      return { ok: false, error: `**${guildB.name}** already has an active Me:Zero fracture.` };
    }

    const [channelsA, channelsB] = await Promise.all([
      ensureGuildRealmChannels(client, guildA, guildB, alignmentA, alignmentB),
      ensureGuildRealmChannels(client, guildB, guildA, alignmentB, alignmentA),
    ]);

    const link = await insertRealmLink({
      id: `link_${crypto.randomBytes(8).toString('hex')}`,
      guildAId: guildA.id,
      guildBId: guildB.id,
      guildAAlignment: alignmentA,
      guildBAlignment: alignmentB,
      guildAChannelId: channelsA.meZeroChannel.id,
      guildBChannelId: channelsB.meZeroChannel.id,
      guildACouncilChannelId: channelsA.councilChannel.id,
      guildBCouncilChannelId: channelsB.councilChannel.id,
      mode: mode === 'war' ? 'war' : 'peace',
      status: 'active',
      guildAScore: 0,
      guildBScore: 0,
      guildARaids: 0,
      guildBRaids: 0,
      guildAGifts: 0,
      guildBGifts: 0,
      rebalanceSide: null,
      rebalanceMultiplier: 1,
      rebalanceShieldUntil: 0,
      rebalanceExpiresAt: 0,
      activeTreatyId: null,
      ceasefireUntil: 0,
      oathBreakerGuildId: null,
      metadata: {
        sameOwner: Boolean(sameOwner),
        linkedBy,
        guildAName: guildA.name,
        guildBName: guildB.name,
      },
    });

    const collisionEmbed = buildFractureCollisionEmbed({
      guildA,
      guildB,
      alignmentA,
      alignmentB,
      mode: link.mode,
      sameOwner,
      convertedNames,
    });

    const councilIntroEmbed = createRealmEmbed({
      title: '⚖️ The Me:Zero Council Chamber Is Open',
      description: [
        'This private chamber connects the **Owners & Staff Delegates** of both collided realms.',
        'Fallen Angel presides silently as **Listener & Arbiter** — every word and decree spoken here is inscribed into the **Council Chronicle**.',
        '',
        '• `/realm council summon topic:<topic>` — Convene an official Council Session',
        '• `/realm council propose terms:<Peace Ceasefire | Tribute | War Rules | Joint Event> duration:<24h | 3d | 7d>` — Issue a Binding Decree (`✍️ Sign Oath`)',
        '• `/realm council chronicle` — Inspect the official Council Chronicle',
      ].join('\n'),
      color: ME_ZERO_LORE.voidInt,
      footer: 'Me:Zero Council • Silent Arbitration Active',
    });

    await Promise.all([
      channelsA.meZeroChannel.send({ embeds: [collisionEmbed] }).catch(() => {}),
      channelsB.meZeroChannel.send({ embeds: [collisionEmbed] }).catch(() => {}),
      channelsA.councilChannel.send({ embeds: [councilIntroEmbed] }).catch(() => {}),
      channelsB.councilChannel.send({ embeds: [councilIntroEmbed] }).catch(() => {}),
    ]);

    return {
      ok: true,
      link,
      channelsA,
      channelsB,
    };
  });
}

// ============================================================
// CASE A (SAME OWNER) & CASE B (CODES / CHALLENGES)
// ============================================================

export async function createInviteCode(client, guild, ownerId, alignment = 'bright_golden', mode = 'peace') {
  if (guild.ownerId !== ownerId) {
    return { ok: false, error: 'Only the **Server Owner** can generate a Me:Zero fracture code.' };
  }

  const communityCheck = await ensurePublicCommunity(client, guild);
  if (!communityCheck.ok) {
    return { ok: false, error: communityCheck.error };
  }

  const existingLink = await getActiveRealmLink(guild.id, { bypassCache: true });
  if (existingLink) {
    return { ok: false, error: 'This server already has an active Me:Zero fracture. Run `/realm unlink` first.' };
  }

  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  const code = `ZERO-${rand}`;
  const expiresAt = Date.now() + INVITE_CODE_TTL_MS;

  const request = await insertRealmRequest({
    id: `req_${crypto.randomBytes(8).toString('hex')}`,
    requestType: 'invite_code',
    code,
    fromGuildId: guild.id,
    fromOwnerId: ownerId,
    fromAlignment: alignment === 'dark_crimson' ? 'dark_crimson' : 'bright_golden',
    requestedMode: mode === 'war' ? 'war' : 'peace',
    status: 'pending',
    expiresAt,
    metadata: {
      fromGuildName: guild.name,
    },
  });

  return {
    ok: true,
    request,
    convertedToPublic: communityCheck.converted,
  };
}

export async function linkViaTargetGuild(client, sourceGuild, targetGuildId, actorId, options = {}) {
  if (sourceGuild.ownerId !== actorId) {
    return { ok: false, error: 'Only the **Server Owner** can initiate a Me:Zero realm link.' };
  }

  if (!targetGuildId || targetGuildId === sourceGuild.id) {
    return { ok: false, error: 'Provide a different target server ID where Fallen Angel is present.' };
  }

  const targetGuild =
    client.guilds.cache.get(targetGuildId) ||
    (await client.guilds.fetch(targetGuildId).catch(() => null));

  if (!targetGuild) {
    return {
      ok: false,
      error: `Fallen Angel is not present in server \`${targetGuildId}\`. Invite Fallen Angel to both servers first.`,
    };
  }

  // Case B guard: different owners cannot instant-link without invite code or accepted challenge
  if (sourceGuild.ownerId !== targetGuild.ownerId) {
    return {
      ok: false,
      requiresHandshake: true,
      error:
        `**${targetGuild.name}** belongs to a different Server Owner (<@${targetGuild.ownerId}>).\n\n` +
        `• Use \`/realm challenge server_id:${targetGuild.id} mode:${options.mode === 'war' ? 'war' : 'peace'}\` to send an official **Me:Zero Fracture Challenge** to its owner, OR\n` +
        `• Ask that owner for a 15-minute \`ZERO-XXXX\` code and run \`/realm link code:ZERO-XXXX\`.`,
    };
  }

  // Case A: Same Owner — verify Public Community on BOTH servers (auto-upgrade private servers!)
  const convertedNames = [];
  const checkA = await ensurePublicCommunity(client, sourceGuild);
  if (!checkA.ok) return { ok: false, error: checkA.error };
  if (checkA.converted) convertedNames.push(sourceGuild.name);

  const checkB = await ensurePublicCommunity(client, targetGuild);
  if (!checkB.ok) return { ok: false, error: checkB.error };
  if (checkB.converted) convertedNames.push(targetGuild.name);

  const alignmentA = options.alignment === 'dark_crimson' ? 'dark_crimson' : 'bright_golden';
  const alignmentB = getOpposingAlignment(alignmentA);

  const res = await activateRealmLink(client, {
    guildA: sourceGuild,
    guildB: targetGuild,
    alignmentA,
    alignmentB,
    mode: options.mode === 'war' ? 'war' : 'peace',
    linkedBy: actorId,
    sameOwner: true,
    convertedNames,
  });

  return { ...res, convertedNames, sameOwner: true };
}

export async function linkViaInviteCode(client, currentGuild, actorId, rawCode, options = {}) {
  if (currentGuild.ownerId !== actorId) {
    return { ok: false, error: 'Only the **Server Owner** can redeem a Me:Zero fracture code.' };
  }

  const req = await getRealmRequestByCode(rawCode);
  if (!req || req.requestType !== 'invite_code') {
    return { ok: false, error: `Invalid or already used fracture code \`${rawCode}\`.` };
  }

  if (req.expiresAt <= Date.now()) {
    await updateRealmRequest(req.id, { status: 'expired' });
    return { ok: false, error: `Fracture code \`${req.code}\` has expired (15-minute limit). Ask for a fresh code.` };
  }

  if (req.fromGuildId === currentGuild.id) {
    return { ok: false, error: 'You cannot link a server to itself! Run `/realm link` inside the *other* server.' };
  }

  const sourceGuild =
    client.guilds.cache.get(req.fromGuildId) ||
    (await client.guilds.fetch(req.fromGuildId).catch(() => null));
  if (!sourceGuild) {
    return { ok: false, error: 'The originating server is no longer accessible to Fallen Angel.' };
  }

  const convertedNames = [];
  const checkSource = await ensurePublicCommunity(client, sourceGuild);
  if (!checkSource.ok) return { ok: false, error: checkSource.error };
  if (checkSource.converted) convertedNames.push(sourceGuild.name);

  const checkCurrent = await ensurePublicCommunity(client, currentGuild);
  if (!checkCurrent.ok) return { ok: false, error: checkCurrent.error };
  if (checkCurrent.converted) convertedNames.push(currentGuild.name);

  const alignmentA = req.fromAlignment || 'bright_golden';
  const alignmentB = getOpposingAlignment(alignmentA);
  const sameOwner = sourceGuild.ownerId === currentGuild.ownerId;

  const res = await activateRealmLink(client, {
    guildA: sourceGuild,
    guildB: currentGuild,
    alignmentA,
    alignmentB,
    mode: options.mode || req.requestedMode || 'peace',
    linkedBy: actorId,
    sameOwner,
    convertedNames,
  });

  if (!res.ok) return res;

  await updateRealmRequest(req.id, {
    status: 'accepted',
    toGuildId: currentGuild.id,
    toOwnerId: currentGuild.ownerId,
  });

  return { ...res, convertedNames, sameOwner, codeUsed: req.code };
}

export async function sendFractureChallenge(client, sourceGuild, targetGuildId, actorId, mode = 'peace', alignment = 'bright_golden') {
  if (sourceGuild.ownerId !== actorId) {
    return { ok: false, error: 'Only the **Server Owner** can issue a Me:Zero Fracture Challenge.' };
  }

  if (!targetGuildId || targetGuildId === sourceGuild.id) {
    return { ok: false, error: 'Target server ID must be a different server where Fallen Angel is present.' };
  }

  const targetGuild =
    client.guilds.cache.get(targetGuildId) ||
    (await client.guilds.fetch(targetGuildId).catch(() => null));
  if (!targetGuild) {
    return { ok: false, error: `Fallen Angel is not in server \`${targetGuildId}\`.` };
  }

  // Case A shortcut if the user actually owns BOTH servers
  if (sourceGuild.ownerId === targetGuild.ownerId) {
    return await linkViaTargetGuild(client, sourceGuild, targetGuildId, actorId, { mode, alignment });
  }

  const sourceCommunity = await ensurePublicCommunity(client, sourceGuild);
  if (!sourceCommunity.ok) return { ok: false, error: sourceCommunity.error };

  const [existingA, existingB] = await Promise.all([
    getActiveRealmLink(sourceGuild.id, { bypassCache: true }),
    getActiveRealmLink(targetGuild.id, { bypassCache: true }),
  ]);
  if (existingA) {
    return { ok: false, error: `**${sourceGuild.name}** is already linked in Me:Zero. Run \`/realm unlink\` first.` };
  }
  if (existingB) {
    return { ok: false, error: `**${targetGuild.name}** is already linked to another realm.` };
  }

  const requestId = `req_${crypto.randomBytes(8).toString('hex')}`;
  const expiresAt = Date.now() + CHALLENGE_TTL_MS;
  const resolvedMode = mode === 'war' ? 'war' : 'peace';
  const resolvedAlignment = alignment === 'dark_crimson' ? 'dark_crimson' : 'bright_golden';
  const challengerMeta = getAlignmentMeta(resolvedAlignment);
  const targetMeta = getAlignmentMeta(getOpposingAlignment(resolvedAlignment));

  const challengeEmbed = createRealmEmbed({
    title: '🌑 Official Me:Zero Fracture Challenge',
    description: [
      `**${sourceGuild.name}** has summoned Fallen Angel at the invisible barrier of **Me:Zero** to challenge **${targetGuild.name}**!`,
      '',
      `> ${ME_ZERO_LORE.description}`,
      '',
      `**Challenger Realm:** ${challengerMeta.badge} — **${sourceGuild.name}** (\`${sourceGuild.id}\`)`,
      `**Your Realm Alignment:** ${targetMeta.badge} — **${targetGuild.name}**`,
      `**Proposed State:** ${resolvedMode === 'war' ? '⚔️ Realm War (Dimensional Collision)' : '🕊️ Peace Treaty (Harmony Across the Fracture)'}`,
      `**Expires:** ${toDiscordTimestamp(expiresAt, 'R')}`,
      '',
      `Only **<@${targetGuild.ownerId}>** (Owner of **${targetGuild.name}**) can accept or seal the barrier.`,
      `*(If **${targetGuild.name}** is currently private, accepting will convert it into a Public Community to enter Me:Zero.)*`,
    ].join('\n'),
    color: ME_ZERO_LORE.whiteInt,
    footer: `Me:Zero Challenge ID: ${requestId}`,
  });

  const actionRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`realm_challenge_accept:${requestId}`)
      .setLabel('Accept Collision')
      .setEmoji('⚔️')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`realm_challenge_decline:${requestId}`)
      .setLabel('Seal the Barrier (Decline)')
      .setEmoji('🛡️')
      .setStyle(ButtonStyle.Danger),
  );

  let dmMessage = null;
  let dmChannelId = null;
  const targetOwnerUser = await client.users.fetch(targetGuild.ownerId).catch(() => null);
  if (targetOwnerUser) {
    dmMessage = await targetOwnerUser
      .send({ embeds: [challengeEmbed], components: [actionRow] })
      .catch(() => null);
    dmChannelId = dmMessage?.channelId || null;
  }

  // Admin alert in target server's staff/system/logs channel
  let alertMessage = null;
  let alertChannelId = null;
  const locks = await getGuildChannelLocks(client, targetGuild.id).catch(() => null);
  const candidateChannelId = locks?.staffChannelId || locks?.modLogsChannelId || targetGuild.systemChannelId;
  const alertChannel = candidateChannelId
    ? targetGuild.channels.cache.get(candidateChannelId) ||
      (await targetGuild.channels.fetch(candidateChannelId).catch(() => null))
    : null;

  if (alertChannel?.isTextBased?.()) {
    alertMessage = await alertChannel
      .send({
        content: `<@${targetGuild.ownerId}>`,
        embeds: [challengeEmbed],
        components: [actionRow],
      })
      .catch(() => null);
    alertChannelId = alertMessage?.channelId || null;
  }

  if (!dmMessage && !alertMessage) {
    return {
      ok: false,
      error: `Could not reach <@${targetGuild.ownerId}> via DM or find a writable alert channel in **${targetGuild.name}**. Ask them to generate a \`/realm invite-code\` instead.`,
    };
  }

  const request = await insertRealmRequest({
    id: requestId,
    requestType: 'challenge',
    code: null,
    fromGuildId: sourceGuild.id,
    toGuildId: targetGuild.id,
    fromOwnerId: sourceGuild.ownerId,
    toOwnerId: targetGuild.ownerId,
    fromAlignment: resolvedAlignment,
    requestedMode: resolvedMode,
    status: 'pending',
    dmMessageId: dmMessage?.id || null,
    dmChannelId,
    alertMessageId: alertMessage?.id || null,
    alertChannelId,
    expiresAt,
    metadata: {
      fromGuildName: sourceGuild.name,
      toGuildName: targetGuild.name,
    },
  });

  return {
    ok: true,
    request,
    dmSent: Boolean(dmMessage),
    alertSent: Boolean(alertMessage),
    targetGuild,
    convertedToPublic: sourceCommunity.converted,
  };
}

export async function handleChallengeButton(interaction, client, action, requestId) {
  const req = await getRealmRequestById(requestId);
  if (!req) {
    return await interaction.reply({
      content: 'This Me:Zero Fracture Challenge no longer exists.',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (req.status !== 'pending') {
    return await interaction.reply({
      content: `This fracture challenge has already been **${req.status}**.`,
      flags: MessageFlags.Ephemeral,
    });
  }

  if (req.expiresAt <= Date.now()) {
    await updateRealmRequest(req.id, { status: 'expired' });
    return await interaction.reply({
      content: 'This Me:Zero Fracture Challenge has expired.',
      flags: MessageFlags.Ephemeral,
    });
  }

  const targetGuild =
    client.guilds.cache.get(req.toGuildId) ||
    (await client.guilds.fetch(req.toGuildId).catch(() => null));
  const sourceGuild =
    client.guilds.cache.get(req.fromGuildId) ||
    (await client.guilds.fetch(req.fromGuildId).catch(() => null));

  const authorizedOwnerId = targetGuild?.ownerId || req.toOwnerId;
  if (interaction.user.id !== authorizedOwnerId) {
    return await interaction.reply({
      content: `Only the Server Owner (<@${authorizedOwnerId}>) can respond to this Me:Zero Fracture Challenge.`,
      flags: MessageFlags.Ephemeral,
    });
  }

  await interaction.deferUpdate().catch(() => {});

  const disabledRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`realm_challenge_accept:${req.id}`)
      .setLabel('Accept Collision')
      .setEmoji('⚔️')
      .setStyle(ButtonStyle.Success)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(`realm_challenge_decline:${req.id}`)
      .setLabel('Seal the Barrier (Decline)')
      .setEmoji('🛡️')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(true),
  );

  if (action === 'decline') {
    await updateRealmRequest(req.id, { status: 'declined' });
    const declinedEmbed = createRealmEmbed({
      title: '🛡️ Barrier Sealed — Challenge Declined',
      description: `**${targetGuild?.name || req.metadata?.toGuildName || 'Target Server'}** sealed the Me:Zero barrier against **${sourceGuild?.name || req.metadata?.fromGuildName || 'Challenger'}**. No collision occurred.`,
      color: ME_ZERO_LORE.voidInt,
    });
    await interaction.editReply({ embeds: [declinedEmbed], components: [disabledRow] }).catch(() => {});
    if (sourceGuild) {
      const srcOwner = await client.users.fetch(sourceGuild.ownerId).catch(() => null);
      if (srcOwner) {
        await srcOwner.send({ embeds: [declinedEmbed] }).catch(() => {});
      }
    }
    return;
  }

  if (!sourceGuild || !targetGuild) {
    await updateRealmRequest(req.id, { status: 'cancelled' });
    return await interaction.followUp({
      content: 'One of the servers is no longer reachable by Fallen Angel.',
      flags: MessageFlags.Ephemeral,
    }).catch(() => {});
  }

  const convertedNames = [];
  const checkA = await ensurePublicCommunity(client, sourceGuild);
  if (!checkA.ok) {
    return await interaction.followUp({ content: checkA.error, flags: MessageFlags.Ephemeral }).catch(() => {});
  }
  if (checkA.converted) convertedNames.push(sourceGuild.name);

  const checkB = await ensurePublicCommunity(client, targetGuild);
  if (!checkB.ok) {
    return await interaction.followUp({ content: checkB.error, flags: MessageFlags.Ephemeral }).catch(() => {});
  }
  if (checkB.converted) convertedNames.push(targetGuild.name);

  const alignmentA = req.fromAlignment || 'bright_golden';
  const alignmentB = getOpposingAlignment(alignmentA);

  const linkRes = await activateRealmLink(client, {
    guildA: sourceGuild,
    guildB: targetGuild,
    alignmentA,
    alignmentB,
    mode: req.requestedMode || 'peace',
    linkedBy: interaction.user.id,
    sameOwner: sourceGuild.ownerId === targetGuild.ownerId,
    convertedNames,
  });

  if (!linkRes.ok) {
    return await interaction.followUp({ content: linkRes.error, flags: MessageFlags.Ephemeral }).catch(() => {});
  }

  await updateRealmRequest(req.id, { status: 'accepted' });

  const acceptedEmbed = createRealmEmbed({
    title: '🌑 Collision Accepted — Me:Zero Fracture Opened!',
    description: [
      `**${sourceGuild.name}** and **${targetGuild.name}** have collided in **Me:Zero**!`,
      `Channel **#${ME_ZERO_LORE.channelName}** and private **#${ME_ZERO_LORE.councilChannelName}** are now active in both servers.`,
      convertedNames.length > 0
        ? `\n🌐 **Public Community Upgrade:** ${convertedNames.map((n) => `**${n}**`).join(' & ')} converted from Private to Public Community.`
        : '',
    ].filter(Boolean).join('\n'),
    color: ME_ZERO_LORE.whiteInt,
  });

  await interaction.editReply({ embeds: [acceptedEmbed], components: [disabledRow] }).catch(() => {});
}

// ============================================================
// UNLINK & OATH-BREAKER DETECTION
// ============================================================

export async function unlinkRealms(client, guild, actorId) {
  if (guild.ownerId !== actorId) {
    return { ok: false, error: 'Only the **Server Owner** can seal the Me:Zero fracture and unlink.' };
  }

  const link = await getActiveRealmLink(guild.id, { bypassCache: true });
  if (!link) {
    return { ok: false, error: 'This server does not have an active Me:Zero fracture.' };
  }

  // Check if an active signed Council Decree is being violated prematurely
  let oathBroken = false;
  let brokenDecree = null;
  if (link.activeTreatyId) {
    const decree = await getRealmCouncilById(link.activeTreatyId);
    if (decree && decree.status === 'active' && decree.effectiveUntil > Date.now()) {
      oathBroken = true;
      brokenDecree = decree;
      await updateRealmCouncil(decree.id, {
        status: 'violated',
        violatorGuildId: guild.id,
        violationReason: `Server Owner sealed the fracture prematurely while signed ${TERMS_LABELS[decree.termsType] || 'Council Decree'} was active.`,
      });
      await appendChronicleEntry(link, {
        guildId: guild.id,
        guildName: guild.name,
        authorId: actorId,
        authorTag: 'Server Owner',
        type: 'oath_breaker',
        content: `⚠️ OATH-BREAKER: ${guild.name} severed the Me:Zero link before ${TERMS_LABELS[decree.termsType] || 'Council Decree'} expired!`,
      });
    }
  }

  await updateRealmLink(link.id, {
    status: 'sealed',
    sealedAt: Date.now(),
    oathBreakerGuildId: oathBroken ? guild.id : link.oathBreakerGuildId,
  });

  const partnerGuildId = link.guildAId === guild.id ? link.guildBId : link.guildAId;
  const partnerGuild =
    client.guilds.cache.get(partnerGuildId) ||
    (await client.guilds.fetch(partnerGuildId).catch(() => null));

  const sealEmbed = createRealmEmbed({
    title: oathBroken
      ? '⚠️ OATH-BREAKER — Me:Zero Fracture Severed!'
      : '🛡️ Barrier Restored — Me:Zero Fracture Sealed',
    description: [
      oathBroken
        ? `**${guild.name}** unilaterally severed the dimensional link while a signed **${TERMS_LABELS[brokenDecree?.termsType] || 'Council Decree'}** was still active!\n\nFallen Angel has permanently marked **${guild.name}** as an **⚠️ Oath-Breaker** in the Council Chronicle.`
        : `**${guild.name}**'s Owner (<@${actorId}>) sealed the Me:Zero barrier. Cross-realm communication and skirmishes have ceased.`,
      '',
      'Fallen Angel returns to silent watch between the Realms.',
    ].join('\n'),
    color: oathBroken ? REALM_ALIGNMENTS.dark_crimson.colorInt : ME_ZERO_LORE.voidInt,
  });

  const channelPairs = [
    [guild, link.guildAId === guild.id ? link.guildAChannelId : link.guildBChannelId],
    [guild, link.guildAId === guild.id ? link.guildACouncilChannelId : link.guildBCouncilChannelId],
    [partnerGuild, link.guildAId === guild.id ? link.guildBChannelId : link.guildAChannelId],
    [partnerGuild, link.guildAId === guild.id ? link.guildBCouncilChannelId : link.guildACouncilChannelId],
  ];

  for (const [g, chId] of channelPairs) {
    if (!g || !chId) continue;
    const ch = g.channels.cache.get(chId) || (await g.channels.fetch(chId).catch(() => null));
    if (ch?.isTextBased?.()) {
      await ch.send({ embeds: [sealEmbed] }).catch(() => {});
    }
  }

  return {
    ok: true,
    link,
    partnerGuildName: partnerGuild?.name || partnerGuildId,
    oathBroken,
    brokenDecree,
  };
}

// ============================================================
// MEDIUM AUTO-MOD + CROSS-REALM RELAY + COUNCIL LISTENER
// ============================================================

function checkRelaySpam(guildId, userId) {
  const key = `${guildId}:${userId}`;
  const now = Date.now();
  const list = (relaySpamTracker.get(key) || []).filter((ts) => now - ts <= 6000);
  list.push(now);
  relaySpamTracker.set(key, list);
  if (relaySpamTracker.size > 5000) {
    const first = relaySpamTracker.keys().next().value;
    if (first) relaySpamTracker.delete(first);
  }
  return list.length >= 6;
}

function checkMediumAutoModContent(message) {
  const text = String(message.content || '');
  if (checkRelaySpam(message.guild.id, message.author.id)) {
    return 'Message flood detected across the Me:Zero barrier';
  }
  const badWord = detectBadWord(text);
  if (badWord) {
    return 'Prohibited profanity detected by Medium Auto-Mod';
  }
  const lower = text.toLowerCase();
  if (
    lower.includes('discord.gg/') ||
    lower.includes('discord.com/invite/') ||
    lower.includes('discordapp.com/invite/')
  ) {
    return 'Discord server invites cannot cross the Me:Zero barrier';
  }
  if (/@everyone|@here/i.test(text)) {
    return 'Mass pings (@everyone/@here) are blocked at the Me:Zero barrier';
  }
  return null;
}

async function getOrCreateRelayWebhook(channel, client) {
  const cached = webhookCache.get(channel.id);
  if (cached) return cached;

  const hooks = await channel.fetchWebhooks().catch(() => null);
  if (!hooks) return null;

  let hook = hooks.find((w) => w.owner?.id === client.user?.id && w.name === 'Me:Zero Relay');
  if (!hook) {
    hook = await channel
      .createWebhook({
        name: 'Me:Zero Relay',
        avatar: client.user?.displayAvatarURL({ extension: 'png', size: 256 }),
        reason: 'Me:Zero Cross-Realm Chat Relay',
      })
      .catch(() => null);
  }
  if (hook) {
    webhookCache.set(channel.id, hook);
  }
  return hook;
}

async function relayToPartnerChannel(client, targetChannel, {
  username,
  avatarURL,
  alignmentMeta,
  sourceGuildName,
  content,
  attachmentUrls = [],
}) {
  const safeContent = String(content || '').trim().slice(0, 1900);
  const files = attachmentUrls.slice(0, 3);
  const webhook = await getOrCreateRelayWebhook(targetChannel, client);

  if (webhook) {
    try {
      await webhook.send({
        username: `${alignmentMeta.emoji} ${username} [${alignmentMeta.shortName}]`.slice(0, 80),
        avatarURL,
        content: safeContent || (files.length > 0 ? '*[Attachment]*' : ' '),
        files,
        allowedMentions: { parse: [] },
      });
      return true;
    } catch {
      webhookCache.delete(targetChannel.id);
    }
  }

  const fallbackEmbed = createRealmEmbed({
    author: {
      name: `${alignmentMeta.badge} • ${username} (${sourceGuildName})`,
      iconURL: avatarURL,
    },
    description: safeContent || '*[Attachment]*',
    color: alignmentMeta.colorInt,
    image: files[0] || null,
    footer: `Me:Zero Fracture • Relayed from ${sourceGuildName}`,
  });

  await targetChannel
    .send({
      embeds: [fallbackEmbed],
      allowedMentions: { parse: [] },
    })
    .catch(() => {});
  return true;
}

export async function handleRealmMessageCreate(message, client) {
  if (!message?.guild || message.author?.bot || message.webhookId) return false;

  const link = await getActiveRealmLink(message.guild.id).catch(() => null);
  if (!link || link.status !== 'active') return false;

  const sideInfo = getGuildSide(link, message.guild.id);
  if (!sideInfo) return false;

  const isMeZeroChat = message.channel.id === sideInfo.channelId;
  const isCouncilChat = message.channel.id === sideInfo.councilChannelId;
  if (!isMeZeroChat && !isCouncilChat) return false;

  // Medium Auto-Mod filter before crossing realms
  if (isMeZeroChat) {
    const violationReason = checkMediumAutoModContent(message);
    if (violationReason) {
      await message.delete().catch(() => {});
      const warn = await message.channel
        .send({
          content: `🛡️ <@${message.author.id}>, your message was filtered at the **Me:Zero** barrier: *${violationReason}*.`,
        })
        .catch(() => null);
      if (warn) {
        setTimeout(() => warn.delete().catch(() => {}), 5000).unref?.();
      }
      return true;
    }
  }

  const attachmentUrls = [...(message.attachments?.values() || [])]
    .map((a) => a.url)
    .filter(Boolean);
  const rawContent = String(message.content || '').trim();
  if (!rawContent && attachmentUrls.length === 0) return false;

  const alignMeta = getAlignmentMeta(sideInfo.alignment);
  const displayName = message.member?.displayName || message.author.username;
  const avatarURL = message.author.displayAvatarURL({ extension: 'png', size: 256 });

  let replyQuote = '';
  if (message.reference?.messageId) {
    const refMsg = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
    if (refMsg) {
      const refPreview = String(refMsg.content || refMsg.embeds?.[0]?.description || '').replace(/\s+/g, ' ').slice(0, 80);
      if (refPreview) {
        replyQuote = `> *Replying to ${refMsg.author?.username || 'Realm'}:* ${refPreview}\n`;
      }
    }
  }

  const partnerGuild =
    client.guilds.cache.get(sideInfo.partnerGuildId) ||
    (await client.guilds.fetch(sideInfo.partnerGuildId).catch(() => null));

  const targetChannelId = isMeZeroChat ? sideInfo.partnerChannelId : sideInfo.partnerCouncilChannelId;
  const targetChannel = partnerGuild && targetChannelId
    ? partnerGuild.channels.cache.get(targetChannelId) ||
      (await partnerGuild.channels.fetch(targetChannelId).catch(() => null))
    : null;

  if (isCouncilChat) {
    await appendChronicleEntry(link, {
      guildId: message.guild.id,
      guildName: message.guild.name,
      alignment: alignMeta.badge,
      authorId: message.author.id,
      authorTag: message.author.tag || displayName,
      type: 'speech',
      content: rawContent.slice(0, 400) || '[Attachment]',
    });
  }

  if (targetChannel?.isTextBased?.()) {
    await relayToPartnerChannel(client, targetChannel, {
      username: displayName,
      avatarURL,
      alignmentMeta: alignMeta,
      sourceGuildName: message.guild.name,
      content: `${replyQuote}${rawContent}`,
      attachmentUrls,
    });
  }

  return true;
}

// ============================================================
// BALANCE METER & FALLEN ANGEL REBALANCE INTERVENTION
// ============================================================

export function buildBalanceMeter(link, nameA, nameB) {
  const scoreA = Math.max(0, Number(link.guildAScore || 0));
  const scoreB = Math.max(0, Number(link.guildBScore || 0));
  const total = scoreA + scoreB;
  const ratioA = total === 0 ? 0.5 : scoreA / total;
  const filledA = Math.max(1, Math.min(9, Math.round(ratioA * 10)));
  const filledB = 10 - filledA;
  const bar = `${'🟨'.repeat(total === 0 ? 5 : filledA)}${'🟥'.repeat(total === 0 ? 5 : filledB)}`;
  const pctA = total === 0 ? 50 : Math.round(ratioA * 100);
  const pctB = 100 - pctA;

  const metaA = getAlignmentMeta(link.guildAAlignment);
  const metaB = getAlignmentMeta(link.guildBAlignment);

  return [
    `${metaA.emoji} **${nameA}** (${scoreA} pts · ${pctA}%)`,
    bar,
    `${metaB.emoji} **${nameB}** (${scoreB} pts · ${pctB}%)`,
  ].join('\n');
}

async function checkAndTriggerDimensionalRebalance(client, link) {
  if (!link || link.status !== 'active' || link.mode !== 'war') return link;

  const scoreA = Number(link.guildAScore || 0);
  const scoreB = Number(link.guildBScore || 0);
  const diff = Math.abs(scoreA - scoreB);
  const minScore = Math.min(scoreA, scoreB);
  const maxScore = Math.max(scoreA, scoreB);
  const now = Date.now();
  const lastRebalanceAt = Number(link.metadata?.lastRebalanceAt || 0);

  // Trigger if one server dominates by >= 100 pts AND >= 2x underdog score (or >= 150 lead)
  const extremeMargin = (diff >= 100 && maxScore >= Math.max(100, minScore * 2)) || diff >= 150;
  if (!extremeMargin || now - lastRebalanceAt < REBALANCE_COOLDOWN_MS) {
    return link;
  }

  const underdogSide = scoreA < scoreB ? 'A' : 'B';
  const underdogGuildId = underdogSide === 'A' ? link.guildAId : link.guildBId;
  const leaderGuildId = underdogSide === 'A' ? link.guildBId : link.guildAId;
  const underdogAlign = getAlignmentMeta(underdogSide === 'A' ? link.guildAAlignment : link.guildBAlignment);

  const shieldUntil = now + REBALANCE_SHIELD_MS;
  const expiresAt = now + REBALANCE_DURATION_MS;

  const updated = await updateRealmLink(link.id, {
    rebalanceSide: underdogSide,
    rebalanceMultiplier: REBALANCE_MULTIPLIER,
    rebalanceShieldUntil: shieldUntil,
    rebalanceExpiresAt: expiresAt,
    metadata: {
      ...(link.metadata || {}),
      lastRebalanceAt: now,
    },
  });

  const [guildA, guildB] = await Promise.all([
    client.guilds.fetch(link.guildAId).catch(() => null),
    client.guilds.fetch(link.guildBId).catch(() => null),
  ]);
  const underdogName = underdogSide === 'A' ? guildA?.name || underdogGuildId : guildB?.name || underdogGuildId;
  const leaderName = underdogSide === 'A' ? guildB?.name || leaderGuildId : guildA?.name || leaderGuildId;

  const rebalanceEmbed = createRealmEmbed({
    title: '🖤 Fallen Angel — Dimensional Rebalance',
    description: [
      `**${leaderName}** has pushed the **Me:Zero** fracture to an extreme imbalance (**${Math.max(scoreA, scoreB)}** vs **${Math.min(scoreA, scoreB)}**)!`,
      '',
      `From the monochrome void of **Me:Zero**, Fallen Angel restores equilibrium:`,
      `• **Underdog Realm:** ${underdogAlign.badge} **${underdogName}**`,
      `• **Bounty Multiplier:** **${REBALANCE_MULTIPLIER}× War Points & Coins** until ${toDiscordTimestamp(expiresAt, 'R')}`,
      `• **Dimensional Shield:** Incoming raids blocked until ${toDiscordTimestamp(shieldUntil, 'R')}`,
    ].join('\n'),
    color: ME_ZERO_LORE.whiteInt,
    footer: 'Me:Zero Balance Protocol • Equilibrium Enforced',
  });

  for (const [g, chId] of [
    [guildA, link.guildAChannelId],
    [guildB, link.guildBChannelId],
  ]) {
    if (!g || !chId) continue;
    const ch = g.channels.cache.get(chId) || (await g.channels.fetch(chId).catch(() => null));
    if (ch?.isTextBased?.()) {
      await ch.send({ embeds: [rebalanceEmbed] }).catch(() => {});
    }
  }

  return updated;
}

// ============================================================
// PEACE MECHANICS: GIFT & SHARED JOINT GIVEAWAY
// ============================================================

export async function giftCrossRealmCoins(client, sourceGuild, senderUser, targetUserId, amount) {
  const link = await getActiveRealmLink(sourceGuild.id, { bypassCache: true });
  if (!link) {
    return { ok: false, error: 'This server does not have an active Me:Zero link.' };
  }
  if (link.mode !== 'peace') {
    return { ok: false, error: 'Cross-realm coin gifting is only unlocked during **🕊️ Peace State**!' };
  }

  const sideInfo = getGuildSide(link, sourceGuild.id);
  const partnerGuild =
    client.guilds.cache.get(sideInfo.partnerGuildId) ||
    (await client.guilds.fetch(sideInfo.partnerGuildId).catch(() => null));
  if (!partnerGuild) {
    return { ok: false, error: 'Linked partner realm is currently unreachable.' };
  }

  if (!targetUserId || targetUserId === senderUser.id) {
    return { ok: false, error: 'Choose a valid member from the linked server (not yourself).' };
  }

  const targetMember = await partnerGuild.members.fetch(targetUserId).catch(() => null);
  if (!targetMember || targetMember.user?.bot) {
    return { ok: false, error: `Could not find human member \`${targetUserId}\` in **${partnerGuild.name}**.` };
  }

  const cleanAmount = Math.floor(Number(amount) || 0);
  if (cleanAmount <= 0 || cleanAmount > 1_000_000_000) {
    return { ok: false, error: 'Gift amount must be between **1** and **1,000,000,000** Coins.' };
  }

  const [senderData, receiverData] = await Promise.all([
    getEconomyData(client, sourceGuild.id, senderUser.id),
    getEconomyData(client, partnerGuild.id, targetMember.id),
  ]);

  if ((senderData.wallet || 0) < cleanAmount) {
    return {
      ok: false,
      error: `You only have **$${(senderData.wallet || 0).toLocaleString()}** in your cash wallet.`,
    };
  }

  const prevSenderWallet = senderData.wallet || 0;
  senderData.wallet = prevSenderWallet - cleanAmount;
  receiverData.wallet = Math.max(0, (receiverData.wallet || 0) + cleanAmount);

  await setEconomyData(client, sourceGuild.id, senderUser.id, senderData);
  const credited = await setEconomyData(client, partnerGuild.id, targetMember.id, receiverData);
  if (!credited) {
    senderData.wallet = prevSenderWallet;
    await setEconomyData(client, sourceGuild.id, senderUser.id, senderData).catch(() => {});
    return { ok: false, error: 'Failed to credit recipient wallet across the fracture. Your coins were refunded.' };
  }

  const giftPatch =
    sideInfo.side === 'A'
      ? { guildAGifts: Number(link.guildAGifts || 0) + cleanAmount }
      : { guildBGifts: Number(link.guildBGifts || 0) + cleanAmount };
  await updateRealmLink(link.id, giftPatch);

  const senderMeta = getAlignmentMeta(sideInfo.alignment);
  const receiverMeta = getAlignmentMeta(sideInfo.partnerAlignment);

  const broadcastEmbed = createRealmEmbed({
    title: '🕊️ Harmony Gift Across Me:Zero',
    description: [
      `${senderMeta.emoji} **${senderUser.username}** (*${sourceGuild.name}*) gifted **$${cleanAmount.toLocaleString()} Coins** across the fracture to ${receiverMeta.emoji} **${targetMember.user.username}** (*${partnerGuild.name}*)!`,
    ].join('\n'),
    color: ME_ZERO_LORE.whiteInt,
    footer: 'Me:Zero Peace State • +15% Harmony XP & Coin Bonus Active',
  });

  for (const [g, chId] of [
    [sourceGuild, sideInfo.channelId],
    [partnerGuild, sideInfo.partnerChannelId],
  ]) {
    if (!g || !chId) continue;
    const ch = g.channels.cache.get(chId) || (await g.channels.fetch(chId).catch(() => null));
    if (ch?.isTextBased?.()) {
      await ch.send({ embeds: [broadcastEmbed] }).catch(() => {});
    }
  }

  return {
    ok: true,
    amount: cleanAmount,
    recipientTag: targetMember.user.username,
    partnerGuildName: partnerGuild.name,
    newWallet: senderData.wallet,
  };
}

export async function startJointGiveaway(client, sourceGuild, hostUser, {
  prize,
  durationMinutes = 10,
  winners = 1,
  economyAmount = 0,
}) {
  const link = await getActiveRealmLink(sourceGuild.id, { bypassCache: true });
  if (!link) {
    return { ok: false, error: 'This server does not have an active Me:Zero link.' };
  }

  const jointEventActive = Number(link.metadata?.jointEventUntil || 0) > Date.now();
  if (link.mode !== 'peace' && !jointEventActive) {
    return {
      ok: false,
      error: 'Shared Joint Giveaways require **🕊️ Peace State** (or an active signed Council **Joint Event** decree)!',
    };
  }

  const sideInfo = getGuildSide(link, sourceGuild.id);
  const partnerGuild =
    client.guilds.cache.get(sideInfo.partnerGuildId) ||
    (await client.guilds.fetch(sideInfo.partnerGuildId).catch(() => null));
  if (!partnerGuild) {
    return { ok: false, error: 'Linked partner realm is currently unreachable.' };
  }

  const safeMinutes = Math.max(1, Math.min(10080, Math.floor(Number(durationMinutes) || 10)));
  const safeWinners = Math.max(1, Math.min(10, Math.floor(Number(winners) || 1)));
  const safeCoins = Math.max(0, Math.floor(Number(economyAmount) || 0));
  const giveawayId = `rgw_${crypto.randomBytes(6).toString('hex')}`;
  const endsAt = Date.now() + safeMinutes * 60 * 1000;

  const gwState = {
    id: giveawayId,
    linkId: link.id,
    hostId: hostUser.id,
    hostTag: hostUser.username,
    hostGuildId: sourceGuild.id,
    hostGuildName: sourceGuild.name,
    guildAId: link.guildAId,
    guildBId: link.guildBId,
    guildAChannelId: link.guildAChannelId,
    guildBChannelId: link.guildBChannelId,
    prize: String(prize || 'Cross-Realm Prize').slice(0, 140),
    winnerCount: safeWinners,
    economyAmount: safeCoins,
    endsAt,
    ended: false,
    participants: [], // [{ userId, guildId, username }]
    messageAId: null,
    messageBId: null,
  };

  const embed = buildJointGiveawayEmbed(gwState);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`realm_gw_join:${giveawayId}`)
      .setLabel('Join Joint Giveaway (0)')
      .setEmoji('🎉')
      .setStyle(ButtonStyle.Primary),
  );

  const [guildA, guildB] =
    link.guildAId === sourceGuild.id ? [sourceGuild, partnerGuild] : [partnerGuild, sourceGuild];
  const chA = guildA.channels.cache.get(link.guildAChannelId) || (await guildA.channels.fetch(link.guildAChannelId).catch(() => null));
  const chB = guildB.channels.cache.get(link.guildBChannelId) || (await guildB.channels.fetch(link.guildBChannelId).catch(() => null));

  const msgA = chA?.isTextBased?.() ? await chA.send({ embeds: [embed], components: [row] }).catch(() => null) : null;
  const msgB = chB?.isTextBased?.() ? await chB.send({ embeds: [embed], components: [row] }).catch(() => null) : null;
  gwState.messageAId = msgA?.id || null;
  gwState.messageBId = msgB?.id || null;

  activeJointGiveaways.set(giveawayId, gwState);
  return { ok: true, giveaway: gwState };
}

function buildJointGiveawayEmbed(gw, winnerList = null) {
  const count = gw.participants.length;
  if (!gw.ended) {
    return createRealmEmbed({
      title: `🎉 Me:Zero Joint Giveaway — ${gw.prize}`,
      description: [
        `A shared cross-realm giveaway hosted by **${gw.hostTag}** (*${gw.hostGuildName}*)!`,
        '',
        `**Ends:** ${toDiscordTimestamp(gw.endsAt, 'R')} (${toDiscordTimestamp(gw.endsAt, 'f')})`,
        `**Winners:** ${gw.winnerCount}`,
        `**Entries:** ${count}`,
        gw.economyAmount > 0 ? `**Coin Reward:** **$${gw.economyAmount.toLocaleString()}** (auto-deposited to winner's home Bank)` : '',
      ].filter(Boolean).join('\n'),
      color: ME_ZERO_LORE.whiteInt,
      footer: `Me:Zero Joint Giveaway • ID: ${gw.id}`,
    });
  }

  return createRealmEmbed({
    title: `🏆 Joint Giveaway Ended — ${gw.prize}`,
    description: [
      winnerList && winnerList.length > 0
        ? `**Winner(s):** ${winnerList.map((w) => `<@${w.userId}> (*${w.guildName}*)`).join(', ')}`
        : '*No participants entered before time expired.*',
      `**Total Entries:** ${count}`,
      gw.economyAmount > 0 && winnerList?.length
        ? `💰 **$${gw.economyAmount.toLocaleString()} Coins** deposited to each winner's home realm bank!`
        : '',
    ].filter(Boolean).join('\n'),
    color: winnerList?.length ? REALM_ALIGNMENTS.bright_golden.colorInt : ME_ZERO_LORE.voidInt,
    footer: `Me:Zero Joint Giveaway • ID: ${gw.id}`,
  });
}

export async function handleJointGiveawayButton(interaction, client, giveawayId) {
  const gw = activeJointGiveaways.get(giveawayId);
  if (!gw) {
    return await interaction.reply({
      content: 'This Joint Giveaway has already concluded or expired from memory.',
      flags: MessageFlags.Ephemeral,
    });
  }
  if (gw.ended || gw.endsAt <= Date.now()) {
    await finalizeJointGiveaway(client, gw);
    return await interaction.reply({
      content: 'This Joint Giveaway has already ended!',
      flags: MessageFlags.Ephemeral,
    });
  }

  const already = gw.participants.some((p) => p.userId === interaction.user.id);
  if (already) {
    return await interaction.reply({
      content: 'You have already entered this Me:Zero Joint Giveaway!',
      flags: MessageFlags.Ephemeral,
    });
  }

  gw.participants.push({
    userId: interaction.user.id,
    guildId: interaction.guildId || gw.hostGuildId,
    username: interaction.user.username,
  });

  const updatedEmbed = buildJointGiveawayEmbed(gw);
  const updatedRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`realm_gw_join:${gw.id}`)
      .setLabel(`Join Joint Giveaway (${gw.participants.length})`)
      .setEmoji('🎉')
      .setStyle(ButtonStyle.Primary),
  );

  await interaction.reply({
    content: `🎉 You entered **${gw.prize}** across **Me:Zero**! Good luck!`,
    flags: MessageFlags.Ephemeral,
  }).catch(() => {});

  for (const [gId, chId, msgId] of [
    [gw.guildAId, gw.guildAChannelId, gw.messageAId],
    [gw.guildBId, gw.guildBChannelId, gw.messageBId],
  ]) {
    if (!gId || !chId || !msgId) continue;
    const g = client.guilds.cache.get(gId);
    const ch = g?.channels.cache.get(chId);
    const msg = ch ? await ch.messages.fetch(msgId).catch(() => null) : null;
    if (msg) {
      await msg.edit({ embeds: [updatedEmbed], components: [updatedRow] }).catch(() => {});
    }
  }
}

async function finalizeJointGiveaway(client, gw) {
  if (gw.ended) return;
  gw.ended = true;
  activeJointGiveaways.delete(gw.id);

  const pool = [...gw.participants];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const picked = pool.slice(0, Math.min(gw.winnerCount, pool.length));
  const winnerList = [];

  for (const w of picked) {
    const homeGuild =
      client.guilds.cache.get(w.guildId) ||
      (await client.guilds.fetch(w.guildId).catch(() => null));
    if (gw.economyAmount > 0 && homeGuild) {
      const econ = await getEconomyData(client, homeGuild.id, w.userId);
      econ.bank = Math.max(0, Number(econ.bank || 0)) + gw.economyAmount;
      incrementEconomyStat(econ, 'giveawaysWon', 1);
      incrementEconomyStat(econ, 'totalEarned', gw.economyAmount);
      await setEconomyData(client, homeGuild.id, w.userId, econ);
    }
    winnerList.push({
      userId: w.userId,
      guildId: w.guildId,
      guildName: homeGuild?.name || w.guildId,
    });
  }

  const endEmbed = buildJointGiveawayEmbed(gw, winnerList);
  const disabledRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`realm_gw_join:${gw.id}`)
      .setLabel(`Ended (${gw.participants.length} Entries)`)
      .setEmoji('🎉')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
  );

  for (const [gId, chId, msgId] of [
    [gw.guildAId, gw.guildAChannelId, gw.messageAId],
    [gw.guildBId, gw.guildBChannelId, gw.messageBId],
  ]) {
    const g = client.guilds.cache.get(gId);
    const ch = g?.channels.cache.get(chId);
    if (!ch?.isTextBased?.()) continue;
    const msg = msgId ? await ch.messages.fetch(msgId).catch(() => null) : null;
    if (msg) {
      await msg.edit({ embeds: [endEmbed], components: [disabledRow] }).catch(() => {});
    }
    if (winnerList.length > 0) {
      await ch
        .send({
          content: winnerList.map((w) => `<@${w.userId}>`).join(' '),
          embeds: [endEmbed],
        })
        .catch(() => {});
    }
  }
}

// ============================================================
// WAR MECHANICS: RAID & SKIRMISHES (PUZZLE / ROB)
// ============================================================

export async function executeRealmRaid(client, guild, user) {
  const link = await getActiveRealmLink(guild.id, { bypassCache: true });
  if (!link) {
    return { ok: false, error: 'This server does not have an active Me:Zero link.' };
  }

  const now = Date.now();
  if (link.ceasefireUntil > now) {
    await appendChronicleEntry(link, {
      guildId: guild.id,
      guildName: guild.name,
      authorId: user.id,
      authorTag: user.username,
      type: 'ceasefire_block',
      content: `🛡️ Fallen Angel blocked a raid attempt by ${user.username} during active Peace Ceasefire.`,
    });
    return {
      ok: false,
      error: `🕊️ **Me:Zero Ceasefire Active:** Fallen Angel enforces the signed Council Ceasefire until ${toDiscordTimestamp(link.ceasefireUntil, 'F')}. Raids are forbidden!`,
    };
  }

  if (link.mode !== 'war') {
    return {
      ok: false,
      error: 'Cross-server raids are only unlocked during **⚔️ Realm War**! (Use `/realm council` or `/realm challenge mode:war`.)',
    };
  }

  const sideInfo = getGuildSide(link, guild.id);
  const partnerGuild =
    client.guilds.cache.get(sideInfo.partnerGuildId) ||
    (await client.guilds.fetch(sideInfo.partnerGuildId).catch(() => null));
  if (!partnerGuild) {
    return { ok: false, error: 'Opposing realm is currently unreachable.' };
  }

  // Check if opposing side has an active Fallen Angel Rebalance Shield
  const partnerSide = sideInfo.side === 'A' ? 'B' : 'A';
  if (link.rebalanceSide === partnerSide && link.rebalanceShieldUntil > now) {
    return {
      ok: false,
      error: `🛡️ **Dimensional Rebalance Shield:** Fallen Angel shields **${partnerGuild.name}** until ${toDiscordTimestamp(link.rebalanceShieldUntil, 'R')}!`,
    };
  }

  const raiderEcon = await getEconomyData(client, guild.id, user.id);
  assertNotJailed(raiderEcon, 'launch a cross-realm raid', now);

  const cdKey = `${guild.id}:${user.id}`;
  const cdUntil = raidCooldowns.get(cdKey) || 0;
  if (cdUntil > now) {
    return {
      ok: false,
      error: `⏳ Your dimensional vanguard is recovering. Next raid ready ${toDiscordTimestamp(cdUntil, 'R')}.`,
    };
  }

  raidCooldowns.set(cdKey, now + RAID_COOLDOWN_MS);

  const isUnderdog = link.rebalanceSide === sideInfo.side && link.rebalanceExpiresAt > now;
  const mult = isUnderdog ? Number(link.rebalanceMultiplier || REBALANCE_MULTIPLIER) : 1;
  const successChance = isUnderdog ? 0.68 : 0.55;
  const succeeded = Math.random() < successChance;

  const raiderMeta = getAlignmentMeta(sideInfo.alignment);
  const targetMeta = getAlignmentMeta(sideInfo.partnerAlignment);

  let updatedLink = link;
  let resultEmbed;

  if (succeeded) {
    const baseCoins = Math.floor(Math.random() * 451) + 250; // 250 - 700
    const basePts = Math.floor(Math.random() * 16) + 15; // 15 - 30
    const coinsWon = Math.round(baseCoins * mult);
    const ptsWon = Math.round(basePts * mult);

    raiderEcon.wallet = Math.max(0, Number(raiderEcon.wallet || 0) + coinsWon);
    await setEconomyData(client, guild.id, user.id, raiderEcon);

    const patch =
      sideInfo.side === 'A'
        ? {
            guildAScore: Number(link.guildAScore || 0) + ptsWon,
            guildARaids: Number(link.guildARaids || 0) + 1,
          }
        : {
            guildBScore: Number(link.guildBScore || 0) + ptsWon,
            guildBRaids: Number(link.guildBRaids || 0) + 1,
          };
    updatedLink = await updateRealmLink(link.id, patch);
    updatedLink = await checkAndTriggerDimensionalRebalance(client, updatedLink);

    const nameA = link.guildAId === guild.id ? guild.name : partnerGuild.name;
    const nameB = link.guildBId === guild.id ? guild.name : partnerGuild.name;

    resultEmbed = createRealmEmbed({
      title: `⚔️ Cross-Realm Raid Victory! (+${ptsWon} War Pts)`,
      description: [
        `${raiderMeta.emoji} **${user.username}** (*${guild.name}*) breached the **Me:Zero** barrier and raided ${targetMeta.emoji} **${partnerGuild.name}**!`,
        '',
        `💰 **Loot:** **+$${coinsWon.toLocaleString()} Coins**${isUnderdog ? ` (${mult}× Underdog Bounty!)` : ''}`,
        `🏆 **War Points:** **+${ptsWon}**`,
        '',
        '**Live Me:Zero Balance Meter**',
        buildBalanceMeter(updatedLink, nameA, nameB),
      ].join('\n'),
      color: raiderMeta.colorInt,
      footer: 'Me:Zero Realm War • Raid Report',
    });
  } else {
    const fine = Math.min(raiderEcon.wallet || 0, Math.floor(Math.random() * 151) + 100);
    if (fine > 0) {
      raiderEcon.wallet = Math.max(0, (raiderEcon.wallet || 0) - fine);
      await setEconomyData(client, guild.id, user.id, raiderEcon);
    }

    const defPts = 5;
    const patch =
      sideInfo.side === 'A'
        ? { guildBScore: Number(link.guildBScore || 0) + defPts }
        : { guildAScore: Number(link.guildAScore || 0) + defPts };
    updatedLink = await updateRealmLink(link.id, patch);
    updatedLink = await checkAndTriggerDimensionalRebalance(client, updatedLink);

    const nameA = link.guildAId === guild.id ? guild.name : partnerGuild.name;
    const nameB = link.guildBId === guild.id ? guild.name : partnerGuild.name;

    resultEmbed = createRealmEmbed({
      title: '🛡️ Raid Repelled at the Me:Zero Barrier!',
      description: [
        `${targetMeta.emoji} **${partnerGuild.name}**'s sentinels repelled ${raiderMeta.emoji} **${user.username}** (*${guild.name}*)!`,
        '',
        fine > 0 ? `💸 **Skirmish Loss:** **-$${fine.toLocaleString()} Coins**` : '💸 **Skirmish Loss:** 0 Coins',
        `🛡️ **Defender Bonus:** **+${defPts} War Pts** to **${partnerGuild.name}**`,
        '',
        '**Live Me:Zero Balance Meter**',
        buildBalanceMeter(updatedLink, nameA, nameB),
      ].join('\n'),
      color: targetMeta.colorInt,
      footer: 'Me:Zero Realm War • Raid Repelled',
    });
  }

  for (const [g, chId] of [
    [guild, sideInfo.channelId],
    [partnerGuild, sideInfo.partnerChannelId],
  ]) {
    if (!g || !chId) continue;
    const ch = g.channels.cache.get(chId) || (await g.channels.fetch(chId).catch(() => null));
    if (ch?.isTextBased?.()) {
      await ch.send({ embeds: [resultEmbed] }).catch(() => {});
    }
  }

  return { ok: true, embed: resultEmbed, link: updatedLink };
}

export async function awardWarSkirmishPoints(client, guildId, { points = 10, reason = 'Skirmish' } = {}) {
  const link = await getActiveRealmLink(guildId, { bypassCache: true });
  if (!link || link.status !== 'active' || link.mode !== 'war') return null;
  if (link.ceasefireUntil > Date.now()) return null;

  const sideInfo = getGuildSide(link, guildId);
  if (!sideInfo) return null;

  const isUnderdog = link.rebalanceSide === sideInfo.side && link.rebalanceExpiresAt > Date.now();
  const mult = isUnderdog ? Number(link.rebalanceMultiplier || REBALANCE_MULTIPLIER) : 1;
  const finalPts = Math.max(1, Math.round(points * mult));

  const patch =
    sideInfo.side === 'A'
      ? { guildAScore: Number(link.guildAScore || 0) + finalPts }
      : { guildBScore: Number(link.guildBScore || 0) + finalPts };

  let updated = await updateRealmLink(link.id, patch);
  updated = await checkAndTriggerDimensionalRebalance(client, updated);

  return { pointsAwarded: finalPts, link: updated, reason };
}

export async function startCrossRealmPuzzleSkirmish(client, guild, initiatorUser) {
  const link = await getActiveRealmLink(guild.id, { bypassCache: true });
  if (!link) return { ok: false, error: 'This server does not have an active Me:Zero link.' };
  if (link.ceasefireUntil > Date.now()) {
    return {
      ok: false,
      error: `🕊️ Peace Ceasefire active until ${toDiscordTimestamp(link.ceasefireUntil, 'F')}. War skirmishes are paused.`,
    };
  }
  if (link.mode !== 'war') {
    return { ok: false, error: 'Cross-Realm Puzzle Skirmishes unlock during **⚔️ Realm War**!' };
  }

  const sideInfo = getGuildSide(link, guild.id);
  const partnerGuild =
    client.guilds.cache.get(sideInfo.partnerGuildId) ||
    (await client.guilds.fetch(sideInfo.partnerGuildId).catch(() => null));
  if (!partnerGuild) return { ok: false, error: 'Partner realm is unreachable.' };

  const puzzle = generatePuzzleQuestion();
  const skirmishId = `rpuz_${crypto.randomBytes(6).toString('hex')}`;
  const endsAt = Date.now() + 45_000;

  const state = {
    id: skirmishId,
    linkId: link.id,
    guildAId: link.guildAId,
    guildBId: link.guildBId,
    guildAChannelId: link.guildAChannelId,
    guildBChannelId: link.guildBChannelId,
    puzzle,
    endsAt,
    solved: false,
    wrongUsers: new Set(),
    messageAId: null,
    messageBId: null,
  };

  const letters = ['A', 'B', 'C', 'D'];
  const row = new ActionRowBuilder().addComponents(
    puzzle.choices.map((choice, idx) =>
      new ButtonBuilder()
        .setCustomId(`realm_puz:${skirmishId}:${idx}`)
        .setLabel(`${letters[idx]}. ${choice}`.slice(0, 80))
        .setStyle(ButtonStyle.Primary),
    ),
  );

  const embed = createRealmEmbed({
    title: `🧩 Cross-Realm Puzzle Skirmish — ${puzzle.category}`,
    description: [
      `Initiated by **${initiatorUser.username}** (*${guild.name}*)! First solver across **EITHER** realm wins **+25 War Points** & **${puzzle.rewardCoins.toLocaleString()} Coins**!`,
      '',
      puzzle.prompt,
      '',
      `⏱️ **Ends:** ${toDiscordTimestamp(endsAt, 'R')}`,
    ].join('\n'),
    color: ME_ZERO_LORE.whiteInt,
    footer: `Me:Zero Skirmish • 1 attempt per fighter`,
  });

  const guildA = client.guilds.cache.get(link.guildAId);
  const guildB = client.guilds.cache.get(link.guildBId);
  const chA = guildA?.channels.cache.get(link.guildAChannelId);
  const chB = guildB?.channels.cache.get(link.guildBChannelId);

  const msgA = chA?.isTextBased?.() ? await chA.send({ embeds: [embed], components: [row] }).catch(() => null) : null;
  const msgB = chB?.isTextBased?.() ? await chB.send({ embeds: [embed], components: [row] }).catch(() => null) : null;
  state.messageAId = msgA?.id || null;
  state.messageBId = msgB?.id || null;

  activePuzzleSkirmishes.set(skirmishId, state);
  return { ok: true, skirmish: state };
}

export async function handleRealmPuzzleButton(interaction, client, skirmishId, choiceStr) {
  const sk = activePuzzleSkirmishes.get(skirmishId);
  if (!sk) {
    return await interaction.reply({ content: 'This Cross-Realm Puzzle Skirmish has already ended.', flags: MessageFlags.Ephemeral });
  }
  if (sk.solved || sk.endsAt <= Date.now()) {
    activePuzzleSkirmishes.delete(skirmishId);
    return await interaction.reply({ content: 'This Cross-Realm Puzzle Skirmish is already over!', flags: MessageFlags.Ephemeral });
  }
  if (sk.wrongUsers.has(interaction.user.id)) {
    return await interaction.reply({ content: '❌ You already used your single guess in this skirmish!', flags: MessageFlags.Ephemeral });
  }

  const picked = Number.parseInt(choiceStr, 10);
  if (picked !== sk.puzzle.correctIndex) {
    sk.wrongUsers.add(interaction.user.id);
    return await interaction.reply({
      content: '❌ Wrong answer! Your realm awaits another champion.',
      flags: MessageFlags.Ephemeral,
    });
  }

  sk.solved = true;
  activePuzzleSkirmishes.delete(skirmishId);

  const winnerGuildId = interaction.guildId || sk.guildAId;
  const winnerGuild = client.guilds.cache.get(winnerGuildId);

  const econ = await getEconomyData(client, winnerGuildId, interaction.user.id);
  econ.wallet = Math.max(0, Number(econ.wallet || 0) + sk.puzzle.rewardCoins);
  incrementEconomyStat(econ, 'puzzlesWon', 1);
  await setEconomyData(client, winnerGuildId, interaction.user.id, econ);

  const warRes = await awardWarSkirmishPoints(client, winnerGuildId, {
    points: 25,
    reason: 'Cross-Realm Puzzle Skirmish',
  });

  const letters = ['A', 'B', 'C', 'D'];
  const disabledRow = new ActionRowBuilder().addComponents(
    sk.puzzle.choices.map((choice, idx) =>
      new ButtonBuilder()
        .setCustomId(`realm_puz:${sk.id}:${idx}`)
        .setLabel(`${letters[idx]}. ${choice}`.slice(0, 80))
        .setStyle(idx === sk.puzzle.correctIndex ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setDisabled(true),
    ),
  );

  const winEmbed = createRealmEmbed({
    title: `🏆 Skirmish Solved by ${interaction.user.username}!`,
    description: [
      `**${interaction.user.username}** (*${winnerGuild?.name || winnerGuildId}*) claimed the **Me:Zero** Puzzle Skirmish!`,
      '',
      `💰 **Reward:** **+${sk.puzzle.rewardCoins.toLocaleString()} Coins**`,
      `⚔️ **War Points:** **+${warRes?.pointsAwarded || 25} Pts**`,
      `💡 **Solution:** ${sk.puzzle.explanation}`,
    ].join('\n'),
    color: REALM_ALIGNMENTS.bright_golden.colorInt,
  });

  await interaction.deferUpdate().catch(() => {});
  for (const [gId, chId, msgId] of [
    [sk.guildAId, sk.guildAChannelId, sk.messageAId],
    [sk.guildBId, sk.guildBChannelId, sk.messageBId],
  ]) {
    const g = client.guilds.cache.get(gId);
    const ch = g?.channels.cache.get(chId);
    const msg = ch && msgId ? await ch.messages.fetch(msgId).catch(() => null) : null;
    if (msg) {
      await msg.edit({ embeds: [winEmbed], components: [disabledRow] }).catch(() => {});
    }
  }
}

export async function executeCrossRealmRobSkirmish(client, guild, robberUser, targetUserId) {
  const link = await getActiveRealmLink(guild.id, { bypassCache: true });
  if (!link) return { ok: false, error: 'This server does not have an active Me:Zero link.' };
  const now = Date.now();
  if (link.ceasefireUntil > now) {
    return { ok: false, error: `🕊️ Peace Ceasefire active until ${toDiscordTimestamp(link.ceasefireUntil, 'F')}. Cross-realm robberies are halted.` };
  }
  if (link.mode !== 'war') {
    return { ok: false, error: 'Cross-Realm Rob Skirmishes are only unlocked during **⚔️ Realm War**!' };
  }

  const sideInfo = getGuildSide(link, guild.id);
  const partnerGuild =
    client.guilds.cache.get(sideInfo.partnerGuildId) ||
    (await client.guilds.fetch(sideInfo.partnerGuildId).catch(() => null));
  if (!partnerGuild) return { ok: false, error: 'Partner realm is unreachable.' };

  const partnerSide = sideInfo.side === 'A' ? 'B' : 'A';
  if (link.rebalanceSide === partnerSide && link.rebalanceShieldUntil > now) {
    return { ok: false, error: `🛡️ **Dimensional Rebalance Shield** protects **${partnerGuild.name}** until ${toDiscordTimestamp(link.rebalanceShieldUntil, 'R')}!` };
  }

  const robberEcon = await getEconomyData(client, guild.id, robberUser.id);
  assertNotJailed(robberEcon, 'cross the barrier for a heist', now);

  const cdKey = `${guild.id}:${robberUser.id}`;
  const cdUntil = crossRobCooldowns.get(cdKey) || 0;
  if (cdUntil > now) {
    return { ok: false, error: `⏳ Lay low — next cross-realm heist available ${toDiscordTimestamp(cdUntil, 'R')}.` };
  }

  let victimMember = targetUserId ? await partnerGuild.members.fetch(targetUserId).catch(() => null) : null;
  if (!victimMember) {
    await partnerGuild.members.fetch({ limit: 50 }).catch(() => {});
    const candidates = [...partnerGuild.members.cache.values()].filter((m) => !m.user.bot && m.id !== robberUser.id);
    if (candidates.length > 0) {
      victimMember = candidates[Math.floor(Math.random() * candidates.length)];
    }
  }
  if (!victimMember || victimMember.user?.bot || victimMember.id === robberUser.id) {
    return { ok: false, error: `Could not find an eligible target in **${partnerGuild.name}**.` };
  }

  const victimEcon = await getEconomyData(client, partnerGuild.id, victimMember.id);
  if ((victimEcon.wallet || 0) < 500) {
    return {
      ok: false,
      error: `**${victimMember.user.username}** (*${partnerGuild.name}*) only has **$${(victimEcon.wallet || 0).toLocaleString()}** cash (minimum $500 required).`,
    };
  }

  crossRobCooldowns.set(cdKey, now + CROSS_ROB_COOLDOWN_MS);
  const hasSafe = (victimEcon.inventory || {}).personal_safe || 0;
  const robberMeta = getAlignmentMeta(sideInfo.alignment);
  const targetMeta = getAlignmentMeta(sideInfo.partnerAlignment);

  if (hasSafe > 0 || Math.random() >= 0.48) {
    const fine = Math.min(robberEcon.wallet || 0, Math.max(100, Math.floor((robberEcon.wallet || 0) * 0.12)));
    robberEcon.wallet = Math.max(0, (robberEcon.wallet || 0) - fine);
    incrementEconomyStat(robberEcon, 'robFail', 1);
    await setEconomyData(client, guild.id, robberUser.id, robberEcon);

    await awardWarSkirmishPoints(client, partnerGuild.id, { points: 8, reason: 'Heist Defended' });
    return {
      ok: true,
      embed: createRealmEmbed({
        title: hasSafe > 0 ? '🔒 Cross-Realm Heist Blocked by Personal Safe!' : '🚔 Cross-Realm Heist Busted!',
        description: [
          `${robberMeta.emoji} **${robberUser.username}** tried to rob ${targetMeta.emoji} **${victimMember.user.username}** (*${partnerGuild.name}*) and was caught at the barrier!`,
          `💸 **Fine:** -$${fine.toLocaleString()} Coins`,
          `🛡️ **${partnerGuild.name}** gained **+8 Defense War Pts**!`,
        ].join('\n'),
        color: REALM_ALIGNMENTS.dark_crimson.colorInt,
      }),
    };
  }

  const stolen = Math.max(100, Math.min(5000, Math.floor((victimEcon.wallet || 0) * 0.15)));
  victimEcon.wallet = Math.max(0, (victimEcon.wallet || 0) - stolen);
  robberEcon.wallet = Math.max(0, (robberEcon.wallet || 0) + stolen);
  incrementEconomyStat(robberEcon, 'robSuccess', 1);
  incrementEconomyStat(robberEcon, 'robStolen', stolen);
  await Promise.all([
    setEconomyData(client, guild.id, robberUser.id, robberEcon),
    setEconomyData(client, partnerGuild.id, victimMember.id, victimEcon),
  ]);

  const warRes = await awardWarSkirmishPoints(client, guild.id, { points: 20, reason: 'Cross-Realm Rob Skirmish' });

  const embed = createRealmEmbed({
    title: '🕶️ Cross-Realm Heist Successful!',
    description: [
      `${robberMeta.emoji} **${robberUser.username}** (*${guild.name}*) slipped across **Me:Zero** and stole **$${stolen.toLocaleString()} Coins** from ${targetMeta.emoji} **${victimMember.user.username}** (*${partnerGuild.name}*)!`,
      `⚔️ **War Points:** +${warRes?.pointsAwarded || 20} Pts to **${guild.name}**`,
    ].join('\n'),
    color: robberMeta.colorInt,
  });

  const chA = guild.channels.cache.get(sideInfo.channelId);
  const chB = partnerGuild.channels.cache.get(sideInfo.partnerChannelId);
  await Promise.all([
    chA?.send?.({ embeds: [embed] }).catch(() => {}),
    chB?.send?.({ embeds: [embed] }).catch(() => {}),
  ]);

  return { ok: true, embed };
}

// ============================================================
// THE ME:ZERO COUNCIL (SUMMON, PROPOSE, SIGN OATH, CHRONICLE)
// ============================================================

export async function summonCouncilSession(client, guild, actorMember, topic) {
  const link = await getActiveRealmLink(guild.id, { bypassCache: true });
  if (!link) return { ok: false, error: 'This server does not have an active Me:Zero link.' };

  const sideInfo = getGuildSide(link, guild.id);
  const partnerGuild =
    client.guilds.cache.get(sideInfo.partnerGuildId) ||
    (await client.guilds.fetch(sideInfo.partnerGuildId).catch(() => null));
  if (!partnerGuild) return { ok: false, error: 'Partner realm is currently unreachable.' };

  const isStaff =
    guild.ownerId === actorMember.id ||
    actorMember.permissions?.has(PermissionFlagsBits.Administrator) ||
    actorMember.permissions?.has(PermissionFlagsBits.ManageGuild);
  if (!isStaff) {
    return { ok: false, error: 'Only Server Owners or Staff Delegates (`Manage Server` / `Administrator`) can summon the Me:Zero Council.' };
  }

  const cleanTopic = String(topic || 'Realm Balance & Diplomacy').trim().slice(0, 240);
  const councilId = `council_${crypto.randomBytes(6).toString('hex')}`;
  const alignMeta = getAlignmentMeta(sideInfo.alignment);

  const session = await insertRealmCouncil({
    id: councilId,
    linkId: link.id,
    sessionType: 'session',
    topic: cleanTopic,
    proposerGuildId: guild.id,
    proposerUserId: actorMember.id,
    status: 'open',
    chronicle: [
      {
        ts: Date.now(),
        guildId: guild.id,
        guildName: guild.name,
        alignment: alignMeta.badge,
        authorId: actorMember.id,
        authorTag: actorMember.user.tag || actorMember.user.username,
        type: 'summon',
        content: `Convened Council Session: "${cleanTopic}"`,
      },
    ],
  });

  const summonEmbed = createRealmEmbed({
    title: '⚖️ Me:Zero Council Summoned',
    description: [
      `${alignMeta.emoji} **${actorMember.user.username}** (*${guild.name}*) has convened a formal **Me:Zero Council Session**.`,
      '',
      `**Topic:** ${cleanTopic}`,
      `**Summoned Leaders:** <@${guild.ownerId}> & <@${partnerGuild.ownerId}>`,
      '',
      `🖤 *Fallen Angel sits in monochrome silence as Listener & Arbiter. Every word spoken in \`#${ME_ZERO_LORE.councilChannelName}\` is etched into the Council Chronicle.*`,
    ].join('\n'),
    color: ME_ZERO_LORE.whiteInt,
    footer: `Council Session ID: ${councilId}`,
  });

  const chA = guild.channels.cache.get(sideInfo.councilChannelId) || (await guild.channels.fetch(sideInfo.councilChannelId).catch(() => null));
  const chB = partnerGuild.channels.cache.get(sideInfo.partnerCouncilChannelId) || (await partnerGuild.channels.fetch(sideInfo.partnerCouncilChannelId).catch(() => null));

  await Promise.all([
    chA?.send?.({ content: `<@${guild.ownerId}>`, embeds: [summonEmbed] }).catch(() => {}),
    chB?.send?.({ content: `<@${partnerGuild.ownerId}>`, embeds: [summonEmbed] }).catch(() => {}),
  ]);

  return { ok: true, session, embed: summonEmbed };
}

function buildDecreeEmbed(decree, guildAName, guildBName, ownerAId, ownerBId) {
  const signedA = decree.guildASignedBy ? `✅ Signed by <@${decree.guildASignedBy}>` : `⏳ Awaiting <@${ownerAId}>`;
  const signedB = decree.guildBSignedBy ? `✅ Signed by <@${decree.guildBSignedBy}>` : `⏳ Awaiting <@${ownerBId}>`;
  const termsLabel = TERMS_LABELS[decree.termsType] || decree.termsType;

  let statusLine = '📜 **Pending Dual Signatures**';
  if (decree.status === 'active') {
    statusLine = `⚖️ **ENACTED & BINDING** (Expires ${toDiscordTimestamp(decree.effectiveUntil, 'R')})`;
  } else if (decree.status === 'violated') {
    statusLine = `⚠️ **OATH BROKEN** — ${decree.violationReason || 'Terms violated'}`;
  } else if (decree.status === 'completed') {
    statusLine = '🏁 **Completed / Expired**';
  }

  return createRealmEmbed({
    title: `⚖️ Me:Zero Binding Decree — ${termsLabel}`,
    description: [
      `By authority of the **Me:Zero Council**, the following binding decree has been placed before **Fallen Angel**:`,
      '',
      `**Terms:** ${termsLabel}`,
      `**Duration:** ${decree.durationKey || '24h'}`,
      decree.tributeAmount > 0 ? `**Treasury Tribute:** **$${decree.tributeAmount.toLocaleString()} Coins** (paid to proposing realm's owner upon dual signature)` : '',
      decree.topic ? `**Notes:** ${decree.topic}` : '',
      `**Status:** ${statusLine}`,
    ].filter(Boolean).join('\n'),
    color: decree.status === 'violated' ? REALM_ALIGNMENTS.dark_crimson.colorInt : ME_ZERO_LORE.whiteInt,
    fields: [
      { name: `☀️ ${guildAName}`, value: signedA, inline: true },
      { name: `🩸 ${guildBName}`, value: signedB, inline: true },
    ],
    footer: `Decree ID: ${decree.id} • Both Owners must click Sign Oath`,
  });
}

export async function proposeCouncilDecree(client, guild, actorMember, {
  termsType,
  durationKey = '24h',
  tributeAmount = 0,
  notes = '',
}) {
  const link = await getActiveRealmLink(guild.id, { bypassCache: true });
  if (!link) return { ok: false, error: 'This server does not have an active Me:Zero link.' };

  const isStaff =
    guild.ownerId === actorMember.id ||
    actorMember.permissions?.has(PermissionFlagsBits.Administrator) ||
    actorMember.permissions?.has(PermissionFlagsBits.ManageGuild);
  if (!isStaff) {
    return { ok: false, error: 'Only Server Owners or Staff Delegates can propose a Binding Decree.' };
  }

  const sideInfo = getGuildSide(link, guild.id);
  const partnerGuild =
    client.guilds.cache.get(sideInfo.partnerGuildId) ||
    (await client.guilds.fetch(sideInfo.partnerGuildId).catch(() => null));
  if (!partnerGuild) return { ok: false, error: 'Partner realm is currently unreachable.' };

  const durationMs = DURATION_MAP_MS[durationKey] || DURATION_MAP_MS['24h'];
  const cleanTribute = termsType === 'tribute' ? Math.max(100, Math.floor(Number(tributeAmount) || 2500)) : 0;
  const decreeId = `decree_${crypto.randomBytes(6).toString('hex')}`;

  const decree = await insertRealmCouncil({
    id: decreeId,
    linkId: link.id,
    sessionType: 'decree',
    topic: String(notes || '').trim().slice(0, 300),
    termsType,
    durationKey,
    durationMs,
    proposerGuildId: guild.id,
    proposerUserId: actorMember.id,
    status: 'open',
    tributeAmount: cleanTribute,
    chronicle: [
      {
        ts: Date.now(),
        guildId: guild.id,
        guildName: guild.name,
        authorId: actorMember.id,
        authorTag: actorMember.user.tag || actorMember.user.username,
        type: 'proposal',
        content: `Proposed ${TERMS_LABELS[termsType] || termsType} (${durationKey})${cleanTribute > 0 ? ` — $${cleanTribute.toLocaleString()} Tribute` : ''}`,
      },
    ],
  });

  const guildA = link.guildAId === guild.id ? guild : partnerGuild;
  const guildB = link.guildBId === guild.id ? guild : partnerGuild;

  const decreeEmbed = buildDecreeEmbed(decree, guildA.name, guildB.name, guildA.ownerId, guildB.ownerId);
  const signRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`realm_oath:${decree.id}`)
      .setLabel('Sign Oath')
      .setEmoji('✍️')
      .setStyle(ButtonStyle.Secondary),
  );

  const chA = guildA.channels.cache.get(link.guildACouncilChannelId) || (await guildA.channels.fetch(link.guildACouncilChannelId).catch(() => null));
  const chB = guildB.channels.cache.get(link.guildBCouncilChannelId) || (await guildB.channels.fetch(link.guildBCouncilChannelId).catch(() => null));

  const msgA = chA?.isTextBased?.() ? await chA.send({ embeds: [decreeEmbed], components: [signRow] }).catch(() => null) : null;
  const msgB = chB?.isTextBased?.() ? await chB.send({ embeds: [decreeEmbed], components: [signRow] }).catch(() => null) : null;

  await updateRealmCouncil(decree.id, {
    messageAId: msgA?.id || null,
    messageBId: msgB?.id || null,
  });

  return { ok: true, decree, embed: decreeEmbed };
}

export async function handleSignOathButton(interaction, client, councilId) {
  const decree = await getRealmCouncilById(councilId);
  if (!decree) {
    return await interaction.reply({ content: 'This Council Decree could not be found.', flags: MessageFlags.Ephemeral });
  }
  if (decree.status !== 'open') {
    return await interaction.reply({
      content: `This decree is already **${decree.status}**.`,
      flags: MessageFlags.Ephemeral,
    });
  }

  const link = await getRealmLinkById(decree.linkId);
  if (!link || link.status !== 'active') {
    return await interaction.reply({ content: 'The Me:Zero link for this decree is no longer active.', flags: MessageFlags.Ephemeral });
  }

  const [guildA, guildB] = await Promise.all([
    client.guilds.fetch(link.guildAId).catch(() => null),
    client.guilds.fetch(link.guildBId).catch(() => null),
  ]);
  if (!guildA || !guildB) {
    return await interaction.reply({ content: 'One of the linked realms is unreachable.', flags: MessageFlags.Ephemeral });
  }

  const clickedGuildId = interaction.guildId;
  const isOwnerA = interaction.user.id === guildA.ownerId;
  const isOwnerB = interaction.user.id === guildB.ownerId;

  if (!isOwnerA && !isOwnerB) {
    return await interaction.reply({
      content: `Only the Server Owners (<@${guildA.ownerId}> / <@${guildB.ownerId}>) may click **✍️ Sign Oath**.`,
      flags: MessageFlags.Ephemeral,
    });
  }

  const patch = {};
  const now = Date.now();
  const sameOwner = guildA.ownerId === guildB.ownerId;

  if (sameOwner) {
    if (!decree.guildASignedBy) {
      patch.guildASignedBy = interaction.user.id;
      patch.guildASignedAt = now;
    }
    if (!decree.guildBSignedBy) {
      patch.guildBSignedBy = interaction.user.id;
      patch.guildBSignedAt = now;
    }
  } else if (clickedGuildId === guildA.id && isOwnerA) {
    patch.guildASignedBy = interaction.user.id;
    patch.guildASignedAt = now;
  } else if (clickedGuildId === guildB.id && isOwnerB) {
    patch.guildBSignedBy = interaction.user.id;
    patch.guildBSignedAt = now;
  } else if (isOwnerA && !decree.guildASignedBy) {
    patch.guildASignedBy = interaction.user.id;
    patch.guildASignedAt = now;
  } else if (isOwnerB && !decree.guildBSignedBy) {
    patch.guildBSignedBy = interaction.user.id;
    patch.guildBSignedAt = now;
  }

  let updatedDecree = await updateRealmCouncil(decree.id, patch);
  const signerGuild = clickedGuildId === guildB.id ? guildB : guildA;
  await appendChronicleEntry(link, {
    guildId: signerGuild.id,
    guildName: signerGuild.name,
    authorId: interaction.user.id,
    authorTag: interaction.user.tag || interaction.user.username,
    type: 'oath_signed',
    content: `✍️ Signed Oath on ${TERMS_LABELS[decree.termsType] || decree.termsType}`,
  });

  // Check if BOTH owners have now signed!
  let enactedNotice = null;
  if (updatedDecree.guildASignedBy && updatedDecree.guildBSignedBy) {
    const effectiveUntil = now + (updatedDecree.durationMs || DURATION_MAP_MS['24h']);
    let finalStatus = 'active';
    let tributePaid = false;
    let violatorGuildId = null;
    let violationReason = null;

    if (updatedDecree.termsType === 'peace_ceasefire') {
      await updateRealmLink(link.id, {
        mode: 'peace',
        ceasefireUntil: effectiveUntil,
        activeTreatyId: updatedDecree.id,
      });
      enactedNotice = `🕊️ **Peace Ceasefire Enacted!** Fallen Angel enforces peace and blocks all raids until ${toDiscordTimestamp(effectiveUntil, 'F')}.`;
    } else if (updatedDecree.termsType === 'tribute' && updatedDecree.tributeAmount > 0) {
      const receiverGuild = updatedDecree.proposerGuildId === guildA.id ? guildA : guildB;
      const payerGuild = receiverGuild.id === guildA.id ? guildB : guildA;
      const payerEcon = await getEconomyData(client, payerGuild.id, payerGuild.ownerId);
      const receiverEcon = await getEconomyData(client, receiverGuild.id, receiverGuild.ownerId);
      const totalAvailable = (payerEcon.wallet || 0) + (payerEcon.bank || 0);

      if (totalAvailable < updatedDecree.tributeAmount) {
        finalStatus = 'violated';
        violatorGuildId = payerGuild.id;
        violationReason = `Failed treasury tribute of $${updatedDecree.tributeAmount.toLocaleString()} Coins (insufficient funds).`;
        await updateRealmLink(link.id, { oathBreakerGuildId: payerGuild.id });
        enactedNotice = `⚠️ **OATH-BREAKER:** **${payerGuild.name}** signed a tribute of **$${updatedDecree.tributeAmount.toLocaleString()}** but lacked the treasury funds!`;
      } else {
        let remaining = updatedDecree.tributeAmount;
        const fromWallet = Math.min(payerEcon.wallet || 0, remaining);
        payerEcon.wallet = (payerEcon.wallet || 0) - fromWallet;
        remaining -= fromWallet;
        if (remaining > 0) {
          payerEcon.bank = Math.max(0, (payerEcon.bank || 0) - remaining);
        }
        receiverEcon.bank = (receiverEcon.bank || 0) + updatedDecree.tributeAmount;
        await Promise.all([
          setEconomyData(client, payerGuild.id, payerGuild.ownerId, payerEcon),
          setEconomyData(client, receiverGuild.id, receiverGuild.ownerId, receiverEcon),
        ]);
        tributePaid = true;
        await updateRealmLink(link.id, { activeTreatyId: updatedDecree.id });
        enactedNotice = `💰 **Treasury Tribute Transferred:** **$${updatedDecree.tributeAmount.toLocaleString()} Coins** moved from **${payerGuild.name}**'s Owner to **${receiverGuild.name}**'s Owner!`;
      }
    } else if (updatedDecree.termsType === 'war_rules') {
      await updateRealmLink(link.id, {
        mode: 'war',
        ceasefireUntil: 0,
        activeTreatyId: updatedDecree.id,
        metadata: {
          ...(link.metadata || {}),
          activeWarRules: updatedDecree.topic || 'Council War Rules Active',
          warRulesUntil: effectiveUntil,
        },
      });
      enactedNotice = `⚔️ **War Rules Enacted!** Active until ${toDiscordTimestamp(effectiveUntil, 'F')}.`;
    } else if (updatedDecree.termsType === 'joint_event') {
      await updateRealmLink(link.id, {
        activeTreatyId: updatedDecree.id,
        metadata: {
          ...(link.metadata || {}),
          jointEventUntil: effectiveUntil,
        },
      });
      enactedNotice = `🎉 **Joint Event Pact Enacted!** Cross-realm Joint Giveaways unlocked until ${toDiscordTimestamp(effectiveUntil, 'F')}.`;
    }

    updatedDecree = await updateRealmCouncil(updatedDecree.id, {
      status: finalStatus,
      effectiveUntil,
      tributePaid,
      violatorGuildId,
      violationReason,
    });

    await appendChronicleEntry(link, {
      guildId: 'me-zero',
      guildName: 'Me:Zero Arbiter',
      authorId: client.user?.id || 'system',
      authorTag: 'Fallen Angel',
      type: finalStatus === 'violated' ? 'oath_breaker' : 'decree_enacted',
      content: enactedNotice,
    });
  }

  const updatedEmbed = buildDecreeEmbed(updatedDecree, guildA.name, guildB.name, guildA.ownerId, guildB.ownerId);
  const fullyDone = updatedDecree.status !== 'open';
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`realm_oath:${updatedDecree.id}`)
      .setLabel(fullyDone ? (updatedDecree.status === 'violated' ? 'Oath Broken' : 'Oath Enacted') : 'Sign Oath')
      .setEmoji(fullyDone ? (updatedDecree.status === 'violated' ? '⚠️' : '⚖️') : '✍️')
      .setStyle(fullyDone ? (updatedDecree.status === 'violated' ? ButtonStyle.Danger : ButtonStyle.Success) : ButtonStyle.Secondary)
      .setDisabled(fullyDone),
  );

  await interaction.reply({
    content: enactedNotice || '✍️ Your Oath signature has been inscribed by Fallen Angel. Awaiting the other Realm Owner.',
    flags: MessageFlags.Ephemeral,
  }).catch(() => {});

  for (const [g, chId, msgId] of [
    [guildA, link.guildACouncilChannelId, updatedDecree.messageAId],
    [guildB, link.guildBCouncilChannelId, updatedDecree.messageBId],
  ]) {
    if (!g || !chId) continue;
    const ch = g.channels.cache.get(chId) || (await g.channels.fetch(chId).catch(() => null));
    if (!ch?.isTextBased?.()) continue;
    const msg = msgId ? await ch.messages.fetch(msgId).catch(() => null) : null;
    if (msg) {
      await msg.edit({ embeds: [updatedEmbed], components: [row] }).catch(() => {});
    }
    if (enactedNotice) {
      await ch
        .send({
          embeds: [
            createRealmEmbed({
              title: updatedDecree.status === 'violated' ? '⚠️ Council Oath-Breaker Recorded' : '⚖️ Council Decree Enacted by Fallen Angel',
              description: enactedNotice,
              color: updatedDecree.status === 'violated' ? REALM_ALIGNMENTS.dark_crimson.colorInt : ME_ZERO_LORE.whiteInt,
            }),
          ],
        })
        .catch(() => {});
    }
  }
}

export async function getCouncilChronicleData(guildId, limit = 15) {
  const link = await getActiveRealmLink(guildId, { bypassCache: true });
  if (!link) return { ok: false, error: 'This server does not have an active Me:Zero link.' };
  const councils = await listCouncilsForLink(link.id, 10);
  const allEntries = [];
  for (const c of councils.reverse()) {
    for (const entry of c.chronicle || []) {
      allEntries.push(entry);
    }
  }
  const sliced = allEntries.slice(-Math.max(1, Math.min(25, limit)));
  return { ok: true, link, councils, entries: sliced };
}

export async function switchRealmMode(client, guild, actorId, targetMode) {
  if (guild.ownerId !== actorId) {
    return { ok: false, error: 'Only the **Server Owner** can shift the Me:Zero dimensional state.' };
  }
  const link = await getActiveRealmLink(guild.id, { bypassCache: true });
  if (!link) return { ok: false, error: 'This server does not have an active Me:Zero link.' };

  const now = Date.now();
  if (targetMode === 'war' && link.ceasefireUntil > now) {
    return {
      ok: false,
      error: `🕊️ A signed **Peace Ceasefire** is active until ${toDiscordTimestamp(link.ceasefireUntil, 'F')}. Fallen Angel forbids shifting to War State while the oath stands.`,
    };
  }

  const nextMode = targetMode === 'war' ? 'war' : 'peace';
  const updated = await updateRealmLink(link.id, { mode: nextMode });
  await appendChronicleEntry(link, {
    guildId: guild.id,
    guildName: guild.name,
    authorId: actorId,
    authorTag: 'Server Owner',
    type: 'mode_shift',
    content: `Shifted Me:Zero dimensional state to ${nextMode === 'war' ? '⚔️ Realm War' : '🕊️ Peace Treaty'}`,
  });

  const [guildA, guildB] = await Promise.all([
    client.guilds.fetch(link.guildAId).catch(() => null),
    client.guilds.fetch(link.guildBId).catch(() => null),
  ]);
  const shiftEmbed = createRealmEmbed({
    title: nextMode === 'war' ? '⚔️ Me:Zero Shifted to Realm War!' : '🕊️ Me:Zero Shifted to Peace Treaty!',
    description:
      nextMode === 'war'
        ? `**${guild.name}** initiated **Realm War** across the fracture! Raids and cross-realm skirmishes are now unlocked.`
        : `**${guild.name}** restored **Peace Treaty** harmony! **+15% XP & Coin Bonus**, gifting, and Joint Giveaways are active.`,
    color: nextMode === 'war' ? REALM_ALIGNMENTS.dark_crimson.colorInt : REALM_ALIGNMENTS.bright_golden.colorInt,
  });
  for (const [g, chId] of [
    [guildA, link.guildAChannelId],
    [guildB, link.guildBChannelId],
  ]) {
    if (!g || !chId) continue;
    const ch = g.channels.cache.get(chId) || (await g.channels.fetch(chId).catch(() => null));
    if (ch?.isTextBased?.()) {
      await ch.send({ embeds: [shiftEmbed] }).catch(() => {});
    }
  }

  return { ok: true, link: updated, mode: nextMode };
}

// ============================================================
// SCHEDULED EXPIRY & MAINTENANCE TICK
// ============================================================

export async function checkRealmCycles(client) {
  const now = Date.now();

  // 1. Finalize expired Joint Giveaways
  for (const gw of activeJointGiveaways.values()) {
    if (!gw.ended && gw.endsAt <= now) {
      await finalizeJointGiveaway(client, gw).catch((err) =>
        logger.warn('Failed to finalize joint giveaway:', err?.message || err),
      );
    }
  }

  // 2. Clean up expired Puzzle Skirmishes
  for (const [id, sk] of activePuzzleSkirmishes.entries()) {
    if (sk.endsAt <= now) {
      activePuzzleSkirmishes.delete(id);
    }
  }

  // 3. Expire active ceasefires & rebalances on active links
  const activeLinks = await listActiveRealmLinks().catch(() => []);
  for (const link of activeLinks) {
    const patch = {};
    let changed = false;

    if (link.ceasefireUntil > 0 && link.ceasefireUntil <= now) {
      patch.ceasefireUntil = 0;
      if (link.activeTreatyId) {
        await updateRealmCouncil(link.activeTreatyId, { status: 'completed' }).catch(() => {});
        patch.activeTreatyId = null;
      }
      changed = true;
    }

    if (link.rebalanceExpiresAt > 0 && link.rebalanceExpiresAt <= now) {
      patch.rebalanceSide = null;
      patch.rebalanceMultiplier = 1;
      patch.rebalanceShieldUntil = 0;
      patch.rebalanceExpiresAt = 0;
      changed = true;
    }

    if (changed) {
      await updateRealmLink(link.id, patch).catch(() => {});
    }
  }

  // 4. Expire stale pending requests in PostgreSQL / memory
  if (await ensureTables()) {
    await pgDb
      ._query(
        `UPDATE ${pgConfig.tables.realm_requests}
         SET status = 'expired'
         WHERE status = 'pending' AND expires_at <= $1`,
        [now],
      )
      .catch(() => {});
  } else {
    for (const req of memRequests.values()) {
      if (req.status === 'pending' && req.expiresAt <= now) {
        req.status = 'expired';
      }
    }
  }
}
