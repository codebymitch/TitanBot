// src/services/premiumService.js — Guild Premium entitlements, Discord App Subscriptions, auto-tier scaling & perks

import { EmbedBuilder } from 'discord.js';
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

function buildFreeEntitlement(guildId) {
  return {
    guildId,
    isPro: false,
    tier: 'free',
    status: 'free',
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

async function ensureBillingTables(pool) {
  if (!pool) return false;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS guild_subscriptions (
      guild_id VARCHAR(20) PRIMARY KEY,
      tier VARCHAR(20) NOT NULL DEFAULT 'free',
      status VARCHAR(32) NOT NULL DEFAULT 'free',
      billing_cycle VARCHAR(16) NOT NULL DEFAULT 'monthly',
      currency VARCHAR(8) NOT NULL DEFAULT 'USD',
      provider VARCHAR(32),
      provider_customer_id TEXT,
      provider_subscription_id TEXT,
      discord_entitlement_id TEXT,
      subscribed_member_limit INTEGER,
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
  `).catch(() => {});
  return true;
}

function mapSubscriptionRow(row, guildId) {
  if (!row) return buildFreeEntitlement(guildId);
  const now = Date.now();
  const graceMs = row.grace_period_until ? new Date(row.grace_period_until).getTime() : 0;
  const periodEndMs = row.current_period_end ? new Date(row.current_period_end).getTime() : 0;

  const isActiveStatus = row.status === 'active' && (!periodEndMs || periodEndMs > now - 86_400_000);
  const isGraceActive = row.status === 'grace_period' && graceMs > now;
  const isPro = Boolean((isActiveStatus || isGraceActive) && row.tier && row.tier !== 'free');

  return {
    guildId,
    isPro,
    tier: isPro ? row.tier : 'free',
    status: isPro ? row.status : row.status === 'grace_period' ? 'expired' : row.status || 'free',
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
    return { amount: safeBase, boosted: false, multiplier: 1 };
  }
  const ent = await getGuildEntitlement(client, guildId).catch(() => buildFreeEntitlement(guildId));
  if (ent.isPro && ent.coinMultiplier > 1) {
    return {
      amount: Math.floor(safeBase * ent.coinMultiplier),
      boosted: true,
      multiplier: ent.coinMultiplier,
    };
  }
  return { amount: safeBase, boosted: false, multiplier: 1 };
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
