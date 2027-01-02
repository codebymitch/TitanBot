// src/services/premiumService.js — Guild Premium entitlements, Discord App Subscriptions, auto-tier scaling & perks

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { logger } from '../utils/logger.js';
import { pgDb } from '../utils/postgresDatabase.js';
import { featureFlags } from '../config/featureFlags.js';
import {
  FREE_PLAN_LIMITS,
  PRO_PLAN_LIMITS,
  compareTiers,
  detectTierForMemberCount,
  getTierById,
} from '../config/premium.js';

const ENTITLEMENT_CACHE_TTL_MS = 30_000;
const entitlementCache = new Map();

function getDashboardBaseUrl() {
  return (process.env.FRONTEND_URL || 'https://fallen-angel-ruby.vercel.app').replace(/\/$/, '');
}

function buildFreeEntitlement(guildId) {
  return {
    guildId,
    isPro: false,
    tier: 'free',
    status: 'free',
    unlockSource: null,
    instagramUsername: null,
    expiresAt: null,
    remainingMs: 0,
    pauseReason: null,
    milestone50Claimed: false,
    limits: FREE_PLAN_LIMITS,
    xpMultiplier: 1,
    coinMultiplier: 1,
    gracePeriodUntil: null,
    graceTargetTier: null,
    autoScaleTier: true,
    customBotProfile: {},
    customCards: {},
    subscription: null,
  };
}

export function invalidateGuildEntitlementCache(guildId) {
  if (guildId) entitlementCache.delete(String(guildId));
}

export async function ensureBillingTables(pool) {
  if (!pool) return false;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS guild_subscriptions (
      guild_id VARCHAR(20) PRIMARY KEY,
      tier VARCHAR(20) NOT NULL DEFAULT 'free',
      status VARCHAR(32) NOT NULL DEFAULT 'free',
      unlock_source VARCHAR(32),
      instagram_username TEXT,
      expires_at BIGINT,
      remaining_ms BIGINT NOT NULL DEFAULT 0,
      pause_reason TEXT,
      owner_id TEXT,
      topgg_claimed_at BIGINT,
      milestone_50_claimed BOOLEAN NOT NULL DEFAULT false,
      milestone_notified_at BIGINT,
      billing_cycle VARCHAR(16) NOT NULL DEFAULT 'monthly',
      currency VARCHAR(8) NOT NULL DEFAULT 'USD',
      provider VARCHAR(32),
      provider_customer_id TEXT,
      provider_subscription_id TEXT,
      discord_entitlement_id TEXT,
      subscribed_member_limit INTEGER,
      member_limit INTEGER DEFAULT 1000,
      auto_scale_tier BOOLEAN NOT NULL DEFAULT true,
      grace_period_until TIMESTAMPTZ,
      grace_target_tier VARCHAR(20),
      grace_notified_at TIMESTAMPTZ,
      current_period_start TIMESTAMPTZ,
      current_period_end TIMESTAMPTZ,
      cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
      custom_bot_profile JSONB NOT NULL DEFAULT '{}',
      custom_cards JSONB NOT NULL DEFAULT '{}',
      metadata JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS tier VARCHAR(20) NOT NULL DEFAULT 'mini';
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS status VARCHAR(32) NOT NULL DEFAULT 'free';
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS member_limit INTEGER DEFAULT 1000;
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS subscribed_member_limit INTEGER;
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS auto_scale_tier BOOLEAN DEFAULT TRUE;
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS grace_period_until TIMESTAMPTZ;
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS grace_target_tier VARCHAR(20);
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS grace_notified_at TIMESTAMPTZ;
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS unlock_source VARCHAR(32);
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS instagram_username TEXT;
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS expires_at BIGINT;
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS remaining_ms BIGINT NOT NULL DEFAULT 0;
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS pause_reason TEXT;
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS owner_id TEXT;
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS topgg_claimed_at BIGINT;
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS milestone_50_claimed BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS milestone_notified_at BIGINT;
    CREATE TABLE IF NOT EXISTS billing_events (
      event_id TEXT PRIMARY KEY,
      provider VARCHAR(32) NOT NULL,
      event_type TEXT NOT NULL,
      guild_id VARCHAR(20),
      amount_minor BIGINT NOT NULL DEFAULT 0,
      currency VARCHAR(8),
      status VARCHAR(32) NOT NULL DEFAULT 'processed',
      payload JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS promo_codes (
      code TEXT PRIMARY KEY,
      duration_days INTEGER NOT NULL DEFAULT 7,
      max_uses INTEGER NOT NULL DEFAULT 1,
      used_count INTEGER NOT NULL DEFAULT 0,
      expires_at BIGINT,
      created_by TEXT,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS promo_redemptions (
      id SERIAL PRIMARY KEY,
      code TEXT NOT NULL,
      guild_id VARCHAR(20) NOT NULL,
      redeemed_by TEXT,
      redeemed_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (code, guild_id)
    );
    CREATE INDEX IF NOT EXISTS idx_guild_subscriptions_insta ON guild_subscriptions (LOWER(instagram_username));
    CREATE INDEX IF NOT EXISTS idx_promo_redemptions_guild ON promo_redemptions (guild_id);
  `).catch(() => {});
  return true;
}

function mapSubscriptionRow(row, guildId) {
  if (!row) return buildFreeEntitlement(guildId);
  const now = Date.now();
  const statusLower = String(row.status || 'free').toLowerCase();
  const graceMs = row.grace_period_until ? new Date(row.grace_period_until).getTime() : 0;
  const expiresAtMs = row.expires_at ? Number(row.expires_at) : 0;
  const periodEndMs = row.current_period_end ? new Date(row.current_period_end).getTime() : 0;
  const effectiveEndMs = Math.max(expiresAtMs, periodEndMs);

  const isPaused = statusLower === 'paused';
  const isActiveStatus =
    !isPaused &&
    statusLower === 'active' &&
    (!effectiveEndMs || effectiveEndMs > now);
  const isGraceActive = !isPaused && statusLower === 'grace_period' && graceMs > now;
  const isPro = Boolean((isActiveStatus || isGraceActive) && row.tier && row.tier !== 'free');
  const remainingMs = isPaused
    ? Math.max(0, Number(row.remaining_ms || 0))
    : isActiveStatus && effectiveEndMs > now
      ? Math.max(0, effectiveEndMs - now)
      : 0;

  return {
    guildId,
    isPro,
    tier: isPro ? row.tier : 'free',
    status: isPaused ? 'paused' : isPro ? row.status : statusLower === 'grace_period' ? 'expired' : row.status || 'free',
    unlockSource: row.unlock_source || row.provider || null,
    instagramUsername: row.instagram_username || null,
    expiresAt: effectiveEndMs || null,
    remainingMs,
    pauseReason: row.pause_reason || null,
    milestone50Claimed: Boolean(row.milestone_50_claimed),
    limits: isPro ? PRO_PLAN_LIMITS : FREE_PLAN_LIMITS,
    xpMultiplier: isPro ? PRO_PLAN_LIMITS.xpMultiplier : FREE_PLAN_LIMITS.xpMultiplier,
    coinMultiplier: isPro ? PRO_PLAN_LIMITS.coinMultiplier : FREE_PLAN_LIMITS.coinMultiplier,
    gracePeriodUntil: row.grace_period_until ? new Date(row.grace_period_until).toISOString() : null,
    graceTargetTier: row.grace_target_tier || null,
    autoScaleTier: row.auto_scale_tier !== false,
    customBotProfile: row.custom_bot_profile && typeof row.custom_bot_profile === 'object' ? row.custom_bot_profile : {},
    customCards: row.custom_cards && typeof row.custom_cards === 'object' ? row.custom_cards : {},
    subscription: {
      guildId: row.guild_id,
      tier: row.tier,
      status: row.status,
      unlockSource: row.unlock_source || row.provider || null,
      instagramUsername: row.instagram_username || null,
      expiresAt: effectiveEndMs || null,
      remainingMs,
      pauseReason: row.pause_reason || null,
      billingCycle: row.billing_cycle,
      currency: row.currency,
      provider: row.provider,
      subscribedMemberLimit: row.subscribed_member_limit,
      currentPeriodStart: row.current_period_start,
      currentPeriodEnd: row.current_period_end,
      gracePeriodUntil: row.grace_period_until,
      graceTargetTier: row.grace_target_tier,
      cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    },
  };
}

export async function getGuildEntitlement(client, guildId, { bypassCache = false } = {}) {
  if (!guildId) return buildFreeEntitlement(null);
  const key = String(guildId);

  if (!bypassCache) {
    const cached = entitlementCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }

  let entitlement = buildFreeEntitlement(key);

  if (pgDb.isAvailable() && pgDb.pool) {
    try {
      const res = await pgDb.pool.query(
        `SELECT * FROM guild_subscriptions WHERE guild_id = $1 LIMIT 1`,
        [key]
      );
      if (res.rows[0]) {
        entitlement = mapSubscriptionRow(res.rows[0], key);
      }
    } catch (error) {
      if (error?.code === '42P01') {
        await ensureBillingTables(pgDb.pool);
      } else {
        logger.debug(`Could not read guild_subscriptions for ${key}:`, error?.message || error);
      }
    }
  } else if (client?.db?.get) {
    const stored = await client.db.get(`guild:${key}:subscription`, null).catch(() => null);
    if (stored) {
      entitlement = mapSubscriptionRow(stored, key);
    }
  }

  entitlementCache.set(key, {
    value: entitlement,
    expiresAt: Date.now() + ENTITLEMENT_CACHE_TTL_MS,
  });
  return entitlement;
}

export async function applyGuildCoinBoost(client, guildId, baseAmount) {
  const safeBase = Math.max(0, Math.floor(Number(baseAmount) || 0));
  if (!guildId || safeBase <= 0) {
    return { amount: safeBase, boosted: false, harmonyBoosted: false, multiplier: 1 };
  }
  const ent = await getGuildEntitlement(client, guildId).catch(() => buildFreeEntitlement(guildId));
  const proBoosted = Boolean(ent.isPro && ent.coinMultiplier > 1);
  let finalAmount = proBoosted ? Math.floor(safeBase * ent.coinMultiplier) : safeBase;
  let multiplier = proBoosted ? ent.coinMultiplier : 1;

  let harmonyBoosted = false;
  try {
    const { isGuildInPeaceHarmony, HARMONY_COIN_MULTIPLIER } = await import('./realmService.js');
    if (await isGuildInPeaceHarmony(guildId)) {
      finalAmount = Math.max(finalAmount + 1, Math.round(finalAmount * HARMONY_COIN_MULTIPLIER));
      multiplier = Number((multiplier * HARMONY_COIN_MULTIPLIER).toFixed(2));
      harmonyBoosted = true;
    }
  } catch {
    // Non-blocking fallback
  }

  return {
    amount: finalAmount,
    boosted: proBoosted,
    harmonyBoosted,
    multiplier,
  };
}

export async function checkAndHandleMemberScale(client, guild) {
  if (!featureFlags.autoScaleTierEnabled || !guild?.id) return null;

  const ent = await getGuildEntitlement(client, guild.id, { bypassCache: true });
  if (!ent.isPro || !ent.autoScaleTier || !ent.subscription?.subscribedMemberLimit) {
    return null;
  }

  const memberCount = Number(guild.memberCount || 0);
  if (memberCount <= ent.subscription.subscribedMemberLimit) {
    return null;
  }

  const targetTierId = detectTierForMemberCount(memberCount);
  if (compareTiers(targetTierId, ent.tier) <= 0) {
    return null;
  }

  // Already in grace period targeting this tier (or higher)
  if (
    ent.status === 'grace_period' &&
    ent.graceTargetTier &&
    compareTiers(ent.graceTargetTier, targetTierId) >= 0 &&
    ent.gracePeriodUntil &&
    new Date(ent.gracePeriodUntil).getTime() > Date.now()
  ) {
    return { alreadyInGrace: true, targetTier: ent.graceTargetTier };
  }

  const graceUntil = new Date(Date.now() + featureFlags.gracePeriodDays * 86_400_000);
  let shouldNotify = false;

  if (pgDb.isAvailable() && pgDb.pool) {
    await ensureBillingTables(pgDb.pool);
    const res = await pgDb.pool.query(
      `UPDATE guild_subscriptions
       SET status = 'grace_period',
           grace_period_until = COALESCE(grace_period_until, $2),
           grace_target_tier = $3,
           updated_at = CURRENT_TIMESTAMP
       WHERE guild_id = $1
         AND (grace_notified_at IS NULL OR grace_notified_at < NOW() - INTERVAL '6 days')
       RETURNING guild_id, grace_period_until`,
      [guild.id, graceUntil, targetTierId]
    ).catch(() => ({ rowCount: 0 }));

    if (res.rowCount > 0) {
      shouldNotify = true;
      await pgDb.pool.query(
        `UPDATE guild_subscriptions SET grace_notified_at = NOW() WHERE guild_id = $1`,
        [guild.id]
      ).catch(() => {});
    }
  }

  invalidateGuildEntitlementCache(guild.id);

  if (shouldNotify && guild.ownerId) {
    const owner = await client.users.fetch(guild.ownerId).catch(() => null);
    if (owner) {
      const targetTier = getTierById(targetTierId);
      const dashboardUrl = `${(process.env.FRONTEND_URL || 'https://fallen-angel-ruby.vercel.app').replace(/\/$/, '')}/dashboard/${guild.id}/premium`;
      const embed = new EmbedBuilder()
        .setTitle('👑 Fallen Angel Pro — 7-Day Tier Scaling Grace Period')
        .setColor(0xf5c418)
        .setDescription(
          [
            `**${guild.name}** has grown to **${memberCount.toLocaleString()} members**, exceeding your current **${getTierById(ent.tier).name}** bracket.`,
            '',
            `Your Pro perks remain **100% active** for **${featureFlags.gracePeriodDays} days** (until <t:${Math.floor(graceUntil.getTime() / 1000)}:F>).`,
            `Upgrade with 1-click prorated pricing to the **${targetTier.name} (${targetTier.label})** tier:`,
            `👉 [Upgrade ${guild.name}](${dashboardUrl})`,
          ].join('\n')
        )
        .setTimestamp();
      await owner.send({ embeds: [embed] }).catch(() => {});
    }
  }

  return { gracePeriodStarted: true, targetTier: targetTierId, graceUntil };
}

export async function syncDiscordEntitlement(client, entitlement, eventType = 'ENTITLEMENT_UPDATE') {
  if (!featureFlags.discordEntitlementsEnabled) return null;
  const guildId = entitlement?.guildId;
  if (!guildId) return null;

  const eventId = `discord:${eventType}:${entitlement.id}:${entitlement.endsAtTimestamp || entitlement.startsAtTimestamp || 'active'}`;
  const isDeleted = Boolean(entitlement.deleted);
  const endsAt = entitlement.endsAtTimestamp ? new Date(entitlement.endsAtTimestamp) : null;
  const startsAt = entitlement.startsAtTimestamp ? new Date(entitlement.startsAtTimestamp) : new Date();
  const stillValid = !isDeleted && (!endsAt || endsAt.getTime() > Date.now());

  const guild = client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null));
  const detectedTier = detectTierForMemberCount(guild?.memberCount || 0);
  const tierObj = getTierById(detectedTier);

  if (pgDb.isAvailable() && pgDb.pool) {
    await ensureBillingTables(pgDb.pool);
    const pgClient = await pgDb.pool.connect();
    try {
      await pgClient.query('BEGIN');
      await pgClient.query(
        `INSERT INTO guilds (id, created_at) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING`,
        [guildId]
      );
      const evtRes = await pgClient.query(
        `INSERT INTO billing_events (event_id, provider, event_type, guild_id, amount_minor, currency, status, payload)
         VALUES ($1, 'discord', $2, $3, 0, 'USD', $4, $5::jsonb)
         ON CONFLICT (event_id) DO NOTHING
         RETURNING event_id`,
        [
          eventId,
          eventType,
          guildId,
          stillValid ? 'processed' : 'revoked',
          JSON.stringify({
            id: entitlement.id,
            skuId: entitlement.skuId,
            userId: entitlement.userId || null,
            guildId,
            deleted: isDeleted,
            startsAt: startsAt.toISOString(),
            endsAt: endsAt ? endsAt.toISOString() : null,
          }),
        ]
      );

      if (evtRes.rowCount > 0) {
        if (stillValid) {
          await pgClient.query(
            `INSERT INTO guild_subscriptions (
               guild_id, tier, status, billing_cycle, currency, provider, discord_entitlement_id,
               subscribed_member_limit, current_period_start, current_period_end, grace_period_until, grace_target_tier
             ) VALUES ($1, $2, 'active', 'monthly', 'USD', 'discord', $3, $4, $5, $6, NULL, NULL)
             ON CONFLICT (guild_id) DO UPDATE SET
               tier = EXCLUDED.tier,
               status = 'active',
               provider = 'discord',
               discord_entitlement_id = EXCLUDED.discord_entitlement_id,
               subscribed_member_limit = EXCLUDED.subscribed_member_limit,
               current_period_start = EXCLUDED.current_period_start,
               current_period_end = EXCLUDED.current_period_end,
               grace_period_until = NULL,
               grace_target_tier = NULL,
               updated_at = CURRENT_TIMESTAMP`,
            [guildId, detectedTier, entitlement.id, tierObj.memberLimit, startsAt, endsAt]
          );
        } else {
          await pgClient.query(
            `UPDATE guild_subscriptions
             SET status = 'canceled', tier = 'free', updated_at = CURRENT_TIMESTAMP
             WHERE guild_id = $1 AND provider = 'discord'`,
            [guildId]
          );
        }
      }

      await pgClient.query('COMMIT');
    } catch (err) {
      await pgClient.query('ROLLBACK').catch(() => {});
      logger.error('Failed syncing Discord entitlement:', err);
      throw err;
    } finally {
      pgClient.release();
    }
  }

  invalidateGuildEntitlementCache(guildId);
  if (typeof client.broadcastGatewayEvent === 'function') {
    client.broadcastGatewayEvent(guildId, 'guild:subscriptionUpdated', {
      guildId,
      tier: stillValid ? detectedTier : 'free',
      status: stillValid ? 'active' : 'canceled',
    });
  }

  return { guildId, active: stillValid, tier: stillValid ? detectedTier : 'free' };
}

export async function notifyGuildOwnerEvent(
  client,
  guildOrId,
  { title, description, color = 0x2563EB, premiumPage = true, extraButtons = [] } = {}
) {
  if (!client || !guildOrId) return false;
  const guild =
    typeof guildOrId === 'string'
      ? client.guilds?.cache?.get(guildOrId) || (await client.guilds?.fetch?.(guildOrId).catch(() => null))
      : guildOrId;
  if (!guild?.id) return false;

  const owner = await guild.fetchOwner().catch(() => null);
  if (!owner) return false;

  const dashboardUrl = `${getDashboardBaseUrl()}/dashboard/${guild.id}${premiumPage ? '/premium' : ''}`;
  const embed = new EmbedBuilder()
    .setTitle(title || `✨ Update for ${guild.name}`)
    .setDescription(description || '')
    .setColor(color)
    .setThumbnail(guild.iconURL({ extension: 'png', size: 128 }) || null)
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Open Website Dashboard')
      .setEmoji('🌐')
      .setStyle(ButtonStyle.Link)
      .setURL(dashboardUrl),
    ...extraButtons.slice(0, 4)
  );

  await owner.send({ embeds: [embed], components: [row] }).catch(() => null);
  return true;
}

export async function listInstagramLinkedGuilds() {
  if (!pgDb.isAvailable() || !pgDb.pool) return [];
  await ensureBillingTables(pgDb.pool);
  const res = await pgDb.pool.query(
    `SELECT guild_id, tier, status, unlock_source, instagram_username, expires_at, remaining_ms, pause_reason, owner_id, updated_at
     FROM guild_subscriptions
     WHERE instagram_username IS NOT NULL AND instagram_username <> ''
     ORDER BY updated_at DESC
     LIMIT 50`
  ).catch(() => ({ rows: [] }));
  return res.rows;
}

export async function pauseInstagramProByHandle(client, rawHandle) {
  const handle = String(rawHandle || '').trim().replace(/^@+/, '').toLowerCase();
  if (!handle) {
    return { ok: false, error: 'Provide a valid Instagram username.' };
  }
  if (!pgDb.isAvailable() || !pgDb.pool) {
    return { ok: false, error: 'PostgreSQL is unavailable.' };
  }
  await ensureBillingTables(pgDb.pool);

  const res = await pgDb.pool.query(
    `SELECT * FROM guild_subscriptions
     WHERE LOWER(instagram_username) = $1 AND status = 'active'
     LIMIT 1`,
    [handle]
  );

  const row = res.rows[0];
  if (!row) {
    return { ok: false, error: `No active Pro server is linked to @${handle}.` };
  }

  const now = Date.now();
  const expiresMs = Number(row.expires_at || (row.current_period_end ? new Date(row.current_period_end).getTime() : 0));
  const remainingMs = Math.max(0, expiresMs - now);
  const daysLeft = Math.max(1, Math.ceil(remainingMs / 86_400_000));

  await pgDb.pool.query(
    `UPDATE guild_subscriptions
     SET status = 'paused',
         expires_at = NULL,
         current_period_end = NULL,
         remaining_ms = $2,
         pause_reason = $3,
         updated_at = CURRENT_TIMESTAMP
     WHERE guild_id = $1`,
    [row.guild_id, remainingMs, `Unfollowed @${handle} on Instagram`]
  );

  invalidateGuildEntitlementCache(row.guild_id);

  const guild = client?.guilds?.cache?.get(row.guild_id) || (await client?.guilds?.fetch?.(row.guild_id).catch(() => null));
  const guildName = guild?.name || `Server ${row.guild_id}`;

  await notifyGuildOwnerEvent(client, guild || row.guild_id, {
    title: `⏸️ Fallen Angel Pro Paused — ${guildName}`,
    color: 0xf5c418,
    description: [
      `Your Fallen Angel Pro for **${guildName}** was paused because **@${handle}** unfollowed us on Instagram.`,
      '',
      `We safely saved your remaining **${daysLeft} day${daysLeft === 1 ? '' : 's'}**! Follow back and re-verify on the dashboard anytime to resume right where you left off.`,
    ].join('\n'),
    premiumPage: true,
  }).catch(() => {});

  return {
    ok: true,
    guildId: row.guild_id,
    guildName,
    instagramUsername: handle,
    remainingMs,
    daysLeft,
  };
}

export async function createDropCode(client, { code, durationDays = 7, maxUses = 25, expiresInDays = 30, createdBy = null }) {
  const cleanCode = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!cleanCode || cleanCode.length < 3) {
    return { ok: false, error: 'Code must be at least 3 characters (letters, numbers, -, _).' };
  }
  if (!pgDb.isAvailable() || !pgDb.pool) {
    return { ok: false, error: 'PostgreSQL is unavailable.' };
  }
  await ensureBillingTables(pgDb.pool);

  const safeDays = Math.min(Math.max(1, Number(durationDays) || 7), 365);
  const safeMax = Math.min(Math.max(1, Number(maxUses) || 1), 10000);
  const expiresAt = expiresInDays ? Date.now() + Number(expiresInDays) * 86_400_000 : null;

  await pgDb.pool.query(
    `INSERT INTO promo_codes (code, duration_days, max_uses, used_count, expires_at, created_by)
     VALUES ($1, $2, $3, 0, $4, $5)
     ON CONFLICT (code) DO UPDATE SET
       duration_days = EXCLUDED.duration_days,
       max_uses = EXCLUDED.max_uses,
       expires_at = EXCLUDED.expires_at`,
    [cleanCode, safeDays, safeMax, expiresAt, createdBy ? String(createdBy) : null]
  );

  return { ok: true, code: cleanCode, durationDays: safeDays, maxUses: safeMax, expiresAt };
}

export async function redeemDropCodeForGuild(client, { guildId, guildName = null, userId = null, code }) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return { ok: false, error: 'Please enter a drop code.' };
  if (!pgDb.isAvailable() || !pgDb.pool) return { ok: false, error: 'PostgreSQL is unavailable.' };

  await ensureBillingTables(pgDb.pool);
  const pgClient = await pgDb.pool.connect();
  try {
    await pgClient.query('BEGIN');

    const codeRes = await pgClient.query(
      `SELECT code, duration_days, max_uses, used_count, expires_at
       FROM promo_codes
       WHERE UPPER(code) = $1
       FOR UPDATE`,
      [cleanCode]
    );
    const promo = codeRes.rows[0];
    if (!promo) {
      await pgClient.query('ROLLBACK');
      return { ok: false, error: `Drop code \`${cleanCode}\` was not found.` };
    }
    if (promo.expires_at && Number(promo.expires_at) <= Date.now()) {
      await pgClient.query('ROLLBACK');
      return { ok: false, error: `Drop code \`${cleanCode}\` has expired.` };
    }
    if (Number(promo.used_count) >= Number(promo.max_uses)) {
      await pgClient.query('ROLLBACK');
      return { ok: false, error: `Drop code \`${cleanCode}\` has reached its maximum uses.` };
    }

    const redeemInsert = await pgClient.query(
      `INSERT INTO promo_redemptions (code, guild_id, redeemed_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (code, guild_id) DO NOTHING
       RETURNING id`,
      [promo.code, String(guildId), userId ? String(userId) : null]
    );
    if (redeemInsert.rowCount === 0) {
      await pgClient.query('ROLLBACK');
      return { ok: false, error: `This server has already redeemed \`${promo.code}\`.` };
    }

    await pgClient.query(
      `UPDATE promo_codes SET used_count = used_count + 1 WHERE code = $1`,
      [promo.code]
    );

    const guild = client?.guilds?.cache?.get(guildId) || null;
    const memberCount = Number(guild?.memberCount || 0);
    const tierId = detectTierForMemberCount(memberCount);
    const tierObj = getTierById(tierId);

    const subRes = await pgClient.query(`SELECT expires_at, current_period_end, tier FROM guild_subscriptions WHERE guild_id = $1`, [String(guildId)]);
    const existing = subRes.rows[0];
    const baseMs = Math.max(
      Date.now(),
      Number(existing?.expires_at || 0),
      existing?.current_period_end ? new Date(existing.current_period_end).getTime() : 0
    );
    const addMs = Number(promo.duration_days) * 86_400_000;
    const nextExpiresAt = baseMs + addMs;
    const nextEndDate = new Date(nextExpiresAt);

    await pgClient.query(
      `INSERT INTO guilds (id, created_at) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING`,
      [String(guildId)]
    );
    await pgClient.query(
      `INSERT INTO guild_subscriptions (
         guild_id, tier, status, unlock_source, expires_at, remaining_ms,
         pause_reason, owner_id, subscribed_member_limit, current_period_start, current_period_end
       ) VALUES ($1, $2, 'active', 'promo_code', $3, 0, NULL, $4, $5, NOW(), $6)
       ON CONFLICT (guild_id) DO UPDATE SET
         tier = CASE WHEN guild_subscriptions.tier IN ('small', 'medium', 'large') THEN guild_subscriptions.tier ELSE EXCLUDED.tier END,
         status = 'active',
         unlock_source = 'promo_code',
         expires_at = $3,
         remaining_ms = 0,
         pause_reason = NULL,
         current_period_end = $6,
         updated_at = CURRENT_TIMESTAMP`,
      [String(guildId), tierId, nextExpiresAt, guild?.ownerId || userId || null, tierObj.memberLimit, nextEndDate]
    );

    await pgClient.query('COMMIT');
    invalidateGuildEntitlementCache(guildId);

    const finalName = guildName || guild?.name || `Server ${guildId}`;
    await notifyGuildOwnerEvent(client, guild || guildId, {
      title: `🎁 Secret Drop Code Redeemed — ${finalName}`,
      color: 0xf5c418,
      description: [
        `Code **${promo.code}** unlocked **+${promo.duration_days} days** of **Fallen Angel Pro** for **${finalName}**!`,
        '',
        `Pro stays active until <t:${Math.floor(nextExpiresAt / 1000)}:F>. Customize your bot nickname, avatar, card art, and 2× boosts anytime on the dashboard:`,
      ].join('\n'),
      premiumPage: true,
    }).catch(() => {});

    return {
      ok: true,
      code: promo.code,
      durationDays: promo.duration_days,
      expiresAt: nextExpiresAt,
    };
  } catch (err) {
    await pgClient.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    pgClient.release();
  }
}

export async function claimMilestone50ForGuild(client, guild, actorUserId = null) {
  if (!guild?.id) return { ok: false, error: 'Missing server context.' };
  const memberCount = Number(guild.memberCount || 0);
  if (memberCount < 50) {
    return {
      ok: false,
      error: `Your server currently has ${memberCount} members. Reach 50 members to unlock +14 Days Free Pro!`,
    };
  }
  if (!pgDb.isAvailable() || !pgDb.pool) return { ok: false, error: 'PostgreSQL is unavailable.' };
  await ensureBillingTables(pgDb.pool);

  const existingRes = await pgDb.pool.query(
    `SELECT milestone_50_claimed, expires_at, current_period_end FROM guild_subscriptions WHERE guild_id = $1`,
    [String(guild.id)]
  );
  const existing = existingRes.rows[0];
  if (existing?.milestone_50_claimed) {
    return { ok: false, error: 'This server has already claimed the 50+ Member Milestone reward.' };
  }

  const tierId = detectTierForMemberCount(memberCount);
  const tierObj = getTierById(tierId);
  const baseMs = Math.max(
    Date.now(),
    Number(existing?.expires_at || 0),
    existing?.current_period_end ? new Date(existing.current_period_end).getTime() : 0
  );
  const nextExpiresAt = baseMs + 14 * 86_400_000;
  const nextEndDate = new Date(nextExpiresAt);

  await pgDb.pool.query(`INSERT INTO guilds (id, created_at) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING`, [String(guild.id)]);
  await pgDb.pool.query(
    `INSERT INTO guild_subscriptions (
       guild_id, tier, status, unlock_source, expires_at, remaining_ms,
       milestone_50_claimed, milestone_notified_at, owner_id, subscribed_member_limit,
       current_period_start, current_period_end
     ) VALUES ($1, $2, 'active', 'milestone', $3, 0, true, $4, $5, $6, NOW(), $7)
     ON CONFLICT (guild_id) DO UPDATE SET
       tier = CASE WHEN guild_subscriptions.tier IN ('small', 'medium', 'large') THEN guild_subscriptions.tier ELSE EXCLUDED.tier END,
       status = 'active',
       unlock_source = 'milestone',
       expires_at = $3,
       remaining_ms = 0,
       milestone_50_claimed = true,
       pause_reason = NULL,
       current_period_end = $7,
       updated_at = CURRENT_TIMESTAMP`,
    [String(guild.id), tierId, nextExpiresAt, Date.now(), guild.ownerId || actorUserId || null, tierObj.memberLimit, nextEndDate]
  );

  invalidateGuildEntitlementCache(guild.id);
  await notifyGuildOwnerEvent(client, guild, {
    title: `🎉 14-Day Free Pro Unlocked — ${guild.name}`,
    color: 0x10b981,
    description: [
      `Congratulations on reaching **${memberCount.toLocaleString()} members** in **${guild.name}**!`,
      '',
      `Your **14-Day Free Pro Milestone** is now active until <t:${Math.floor(nextExpiresAt / 1000)}:F>.`,
    ].join('\n'),
    premiumPage: true,
  }).catch(() => {});

  return { ok: true, durationDays: 14, expiresAt: nextExpiresAt };
}

export async function checkAndNotifyMilestone50(client, guild) {
  if (!guild?.id || Number(guild.memberCount || 0) < 50) return null;
  if (!pgDb.isAvailable() || !pgDb.pool) return null;
  await ensureBillingTables(pgDb.pool);

  const res = await pgDb.pool.query(
    `SELECT milestone_50_claimed, milestone_notified_at FROM guild_subscriptions WHERE guild_id = $1 LIMIT 1`,
    [String(guild.id)]
  );
  const row = res.rows[0];
  if (row?.milestone_50_claimed || row?.milestone_notified_at) return null;

  await pgDb.pool.query(`INSERT INTO guilds (id, created_at) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING`, [String(guild.id)]);
  await pgDb.pool.query(
    `INSERT INTO guild_subscriptions (guild_id, owner_id, milestone_notified_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (guild_id) DO UPDATE SET milestone_notified_at = COALESCE(guild_subscriptions.milestone_notified_at, $3)`,
    [String(guild.id), guild.ownerId || null, Date.now()]
  );

  const sent = await notifyGuildOwnerEvent(client, guild, {
    title: `🏆 50+ Member Milestone Reached — ${guild.name}!`,
    color: 0xf5c418,
    description: [
      `**${guild.name}** just passed **50 members**!`,
      '',
      'You unlocked a **free +14 Days of Fallen Angel Pro** (Custom Bot Name/Avatar/Bio, Custom Welcome & Rank Cards, 2× XP/Coins & Unlimited Panels).',
      '',
      'Claim it visually on the website dashboard or click the button below right here in Discord!',
    ].join('\n'),
    premiumPage: true,
    extraButtons: [
      new ButtonBuilder()
        .setCustomId(`milestone_claim:${guild.id}`)
        .setLabel('Claim 14-Day Pro Here')
        .setEmoji('🎁')
        .setStyle(ButtonStyle.Success),
    ],
  }).catch(() => false);

  return { notified: sent };
}

