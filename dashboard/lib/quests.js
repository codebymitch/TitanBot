// dashboard/lib/quests.js — Pause-and-Resume Instagram, Top.gg Vote/Review, 50+ Milestone, Drop Codes & Bot Owner Audit

import { detectTierForMemberCount, getTierById } from './premiumConfig.js';
import {
  ensureBillingSchema,
  getGuildEntitlementSnapshot,
  requirePool,
} from './db.js';
import { getBotToken, sendOwnerDmRest } from './discordRest.js';

const DAY_MS = 86_400_000;

export function isDashboardBotOwner(userId) {
  if (!userId) return false;
  const raw = [
    process.env.OWNER_IDS || '',
    process.env.BOT_OWNER_ID || '',
    process.env.OWNER_ID || '',
  ]
    .join(',')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return raw.includes(String(userId));
}

function getFrontendBase(frontendUrl) {
  return (frontendUrl || process.env.FRONTEND_URL || 'https://fallen-angel-ruby.vercel.app').replace(/\/$/, '');
}

async function sendOwnerQuestDm({ ownerId, guildId, guildName, title, description, color = 0x2563EB, frontendUrl }) {
  if (!ownerId || !getBotToken()) return false;
  const dashboardUrl = `${getFrontendBase(frontendUrl)}/dashboard/${guildId}/premium`;
  await sendOwnerDmRest(ownerId, {
    embeds: [
      {
        title,
        description,
        color,
        footer: { text: `Fallen Angel • ${guildName || `Server ${guildId}`}` },
        timestamp: new Date().toISOString(),
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 5,
            label: 'Open Website Dashboard',
            emoji: { name: '🌐' },
            url: dashboardUrl,
          },
        ],
      },
    ],
  }).catch(() => {});
  return true;
}

export async function verifyInstagramFollowQuest({
  guildId,
  guildName,
  memberCount = 0,
  ownerId = null,
  instagramUsername,
  frontendUrl,
}) {
  const handle = String(instagramUsername || '').trim().replace(/^@+/, '').toLowerCase();
  if (!/^[a-z0-9._]{2,30}$/.test(handle)) {
    const err = new Error('Enter a valid Instagram username (2–30 letters, numbers, dots, or underscores).');
    err.statusCode = 400;
    throw err;
  }

  const p = requirePool();
  await ensureBillingSchema();

  const client = await p.connect();
  try {
    await client.query('BEGIN');

    // Prevent the same Instagram handle from being claimed twice across different servers
    const dupRes = await client.query(
      `SELECT guild_id FROM guild_subscriptions
       WHERE LOWER(instagram_username) = $1 AND guild_id <> $2
       LIMIT 1`,
      [handle, String(guildId)]
    );
    if (dupRes.rowCount > 0) {
      await client.query('ROLLBACK');
      const err = new Error(`Instagram handle @${handle} is already linked to another server.`);
      err.statusCode = 409;
      throw err;
    }

    const curRes = await client.query(
      `SELECT * FROM guild_subscriptions WHERE guild_id = $1 FOR UPDATE`,
      [String(guildId)]
    );
    const existing = curRes.rows[0] || null;

    await client.query(
      `INSERT INTO guilds (id, created_at) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING`,
      [String(guildId)]
    ).catch(() => {});

    const tierId = detectTierForMemberCount(memberCount);
    const tierObj = getTierById(tierId);

    // Case A: Resuming previously paused Pro with exact remaining milliseconds!
    if (existing && String(existing.status).toLowerCase() === 'paused' && Number(existing.remaining_ms || 0) > 0) {
      const remMs = Number(existing.remaining_ms);
      const nextExpiresAt = Date.now() + remMs;
      const nextEndDate = new Date(nextExpiresAt).toISOString();
      const daysLeft = Math.max(1, Math.ceil(remMs / DAY_MS));

      await client.query(
        `UPDATE guild_subscriptions
         SET status = 'active',
             unlock_source = 'instagram',
             instagram_username = $2,
             expires_at = $3,
             current_period_end = $4,
             remaining_ms = 0,
             pause_reason = NULL,
             owner_id = COALESCE($5, owner_id),
             updated_at = NOW()
         WHERE guild_id = $1`,
        [String(guildId), handle, nextExpiresAt, nextEndDate, ownerId || null]
      );
      await client.query('COMMIT');

      const dmRecipient = ownerId || existing.owner_id;
      await sendOwnerQuestDm({
        ownerId: dmRecipient,
        guildId,
        guildName,
        title: `✨ Fallen Angel Pro Resumed — ${guildName || guildId}`,
        description: `Welcome back! Your Fallen Angel Pro for **${guildName || guildId}** has resumed with **${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining**.`,
        color: 0x10B981,
        frontendUrl,
      });

      return {
        ok: true,
        resumed: true,
        daysRemaining: daysLeft,
        expiresAt: nextExpiresAt,
        instagramUsername: handle,
        entitlement: await getGuildEntitlementSnapshot(guildId, memberCount),
      };
    }

    // Prevent double-claiming +7 days on the same server via Instagram
    if (existing?.instagram_username && String(existing.status).toLowerCase() === 'active') {
      await client.query('COMMIT');
      return {
        ok: true,
        alreadyActive: true,
        instagramUsername: existing.instagram_username,
        entitlement: await getGuildEntitlementSnapshot(guildId, memberCount),
      };
    }

    if (existing?.instagram_username && Number(existing.remaining_ms || 0) === 0 && String(existing.unlock_source) === 'instagram') {
      await client.query('ROLLBACK');
      const err = new Error('This server has already completed the Instagram Follow Quest.');
      err.statusCode = 409;
      throw err;
    }

    const baseMs = Math.max(
      Date.now(),
      Number(existing?.expires_at || 0),
      existing?.current_period_end ? new Date(existing.current_period_end).getTime() : 0
    );
    const nextExpiresAt = baseMs + 7 * DAY_MS;
    const nextEndDate = new Date(nextExpiresAt).toISOString();

    await client.query(
      `INSERT INTO guild_subscriptions (
         guild_id, tier, billing_cycle, currency, status, unlock_source,
         instagram_username, expires_at, remaining_ms, pause_reason, owner_id,
         provider, member_limit, auto_scale_tier, current_period_start, current_period_end
       ) VALUES ($1, $2, 'quest', 'USD', 'active', 'instagram', $3, $4, 0, NULL, $5, 'instagram', $6, TRUE, NOW(), $7)
       ON CONFLICT (guild_id) DO UPDATE SET
         tier = CASE WHEN guild_subscriptions.tier IN ('small', 'medium', 'large') THEN guild_subscriptions.tier ELSE EXCLUDED.tier END,
         status = 'active',
         unlock_source = 'instagram',
         instagram_username = EXCLUDED.instagram_username,
         expires_at = EXCLUDED.expires_at,
         remaining_ms = 0,
         pause_reason = NULL,
         owner_id = COALESCE(EXCLUDED.owner_id, guild_subscriptions.owner_id),
         current_period_end = EXCLUDED.current_period_end,
         updated_at = NOW()`,
      [String(guildId), tierId, handle, nextExpiresAt, ownerId || null, tierObj.memberLimit, nextEndDate]
    );

    await client.query('COMMIT');

    await sendOwnerQuestDm({
      ownerId: ownerId || existing?.owner_id,
      guildId,
      guildName,
      title: `📸 Instagram Quest Unlocked (+7 Days Pro) — ${guildName || guildId}`,
      description: `Thanks for following with **@${handle}**! **Fallen Angel Pro** is now active for **${guildName || guildId}** (+7 days).`,
      color: 0x2563EB,
      frontendUrl,
    });

    return {
      ok: true,
      resumed: false,
      durationDays: 7,
      expiresAt: nextExpiresAt,
      instagramUsername: handle,
      entitlement: await getGuildEntitlementSnapshot(guildId, memberCount),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function pauseInstagramByHandle({ instagramUsername, frontendUrl }) {
  const handle = String(instagramUsername || '').trim().replace(/^@+/, '').toLowerCase();
  if (!handle) {
    const err = new Error('Instagram username is required.');
    err.statusCode = 400;
    throw err;
  }

  const p = requirePool();
  await ensureBillingSchema();

  const res = await p.query(
    `SELECT * FROM guild_subscriptions
     WHERE LOWER(instagram_username) = $1 AND status = 'active'
     LIMIT 1`,
    [handle]
  );
  const row = res.rows[0];
  if (!row) {
    const err = new Error(`No active Pro server is linked to @${handle}.`);
    err.statusCode = 404;
    throw err;
  }

  const now = Date.now();
  const expiresMs = Math.max(
    Number(row.expires_at || 0),
    row.current_period_end ? new Date(row.current_period_end).getTime() : 0
  );
  const remainingMs = Math.max(0, expiresMs - now);
  const daysLeft = Math.max(1, Math.ceil(remainingMs / DAY_MS));

  await p.query(
    `UPDATE guild_subscriptions
     SET status = 'paused',
         expires_at = NULL,
         current_period_end = NULL,
         remaining_ms = $2,
         pause_reason = $3,
         updated_at = NOW()
     WHERE guild_id = $1`,
    [row.guild_id, remainingMs, `Unfollowed @${handle} on Instagram`]
  );

  await sendOwnerQuestDm({
    ownerId: row.owner_id,
    guildId: row.guild_id,
    guildName: `Server ${row.guild_id}`,
    title: `⏸️ Fallen Angel Pro Paused`,
    description: `Your Fallen Angel Pro was paused because **@${handle}** unfollowed us on Instagram. Follow back and re-verify on the dashboard anytime to resume your remaining **${daysLeft} day${daysLeft === 1 ? '' : 's'}**!`,
    color: 0xF5C418,
    frontendUrl,
  });

  return {
    ok: true,
    guildId: row.guild_id,
    instagramUsername: handle,
    remainingMs,
    daysLeft,
  };
}

export async function claimTopggQuest({
  guildId,
  guildName,
  memberCount = 0,
  userId,
  ownerId = null,
  starRating = 5,
  reviewConfirmed = true,
  frontendUrl,
}) {
  const topggToken = (process.env.TOPGG_TOKEN || '').trim();
  const botId = (process.env.DISCORD_CLIENT_ID || process.env.CLIENT_ID || process.env.BOT_ID || '').trim();
  if (!topggToken || !botId || !userId) {
    return {
      ok: false,
      verified: false,
      message: 'Top.gg vote verification is being finalized—use an Instagram Drop Code or Member Milestone for now!',
    };
  }

  if (!reviewConfirmed || Number(starRating) < 4) {
    const err = new Error('Please vote on Top.gg first to claim +7 Days Pro.');
    err.statusCode = 400;
    throw err;
  }

  const p = requirePool();
  await ensureBillingSchema();

  const [curRes, userClaimRes] = await Promise.all([
    p.query(`SELECT * FROM guild_subscriptions WHERE guild_id = $1`, [String(guildId)]),
    p.query(`SELECT * FROM topgg_vote_claims WHERE user_id = $1`, [String(userId)]),
  ]);
  const existing = curRes.rows[0] || null;
  const userClaim = userClaimRes.rows[0] || null;

  const now = Date.now();
  if (existing?.topgg_claimed_at && now - Number(existing.topgg_claimed_at) < 7 * DAY_MS) {
    const waitDays = Math.ceil((7 * DAY_MS - (now - Number(existing.topgg_claimed_at))) / DAY_MS);
    const err = new Error(`Top.gg quest was recently claimed for this server. Available again in ${waitDays} day(s).`);
    err.statusCode = 429;
    throw err;
  }
  if (userClaim?.last_claimed_at && now - Number(userClaim.last_claimed_at) < 7 * DAY_MS) {
    const waitDays = Math.ceil((7 * DAY_MS - (now - Number(userClaim.last_claimed_at))) / DAY_MS);
    const err = new Error(`You already redeemed a Top.gg vote reward recently. Available again in ${waitDays} day(s).`);
    err.statusCode = 429;
    throw err;
  }

  const checkRes = await fetch(
    `https://top.gg/api/bots/${encodeURIComponent(botId)}/check?userId=${encodeURIComponent(userId)}`,
    {
      headers: { Authorization: topggToken },
      signal: AbortSignal.timeout(5000),
    }
  ).catch(() => null);

  if (!checkRes?.ok) {
    const err = new Error('Could not reach Top.gg to verify your vote right now. Please try again in a moment.');
    err.statusCode = 502;
    throw err;
  }

  const voteData = await checkRes.json().catch(() => null);
  if (Number(voteData?.voted) !== 1) {
    const err = new Error('Top.gg vote not detected yet—please click Vote on Top.gg first and wait a few seconds.');
    err.statusCode = 400;
    throw err;
  }

  const tierId = detectTierForMemberCount(memberCount);
  const tierObj = getTierById(tierId);
  const baseMs = Math.max(
    now,
    Number(existing?.expires_at || 0),
    existing?.current_period_end ? new Date(existing.current_period_end).getTime() : 0
  );
  const nextExpiresAt = baseMs + 7 * DAY_MS;
  const nextEndDate = new Date(nextExpiresAt).toISOString();

  await p.query(`INSERT INTO guilds (id, created_at) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING`, [String(guildId)]).catch(() => {});
  await p.query(
    `INSERT INTO guild_subscriptions (
       guild_id, tier, billing_cycle, currency, status, unlock_source,
       expires_at, remaining_ms, pause_reason, owner_id, topgg_claimed_at,
       provider, member_limit, auto_scale_tier, current_period_start, current_period_end
     ) VALUES ($1, $2, 'quest', 'USD', 'active', 'topgg', $3, 0, NULL, $4, $5, 'topgg', $6, TRUE, NOW(), $7)
     ON CONFLICT (guild_id) DO UPDATE SET
       tier = CASE WHEN guild_subscriptions.tier IN ('small', 'medium', 'large') THEN guild_subscriptions.tier ELSE EXCLUDED.tier END,
       status = 'active',
       unlock_source = 'topgg',
       expires_at = EXCLUDED.expires_at,
       remaining_ms = 0,
       pause_reason = NULL,
       topgg_claimed_at = EXCLUDED.topgg_claimed_at,
       owner_id = COALESCE(EXCLUDED.owner_id, guild_subscriptions.owner_id),
       current_period_end = EXCLUDED.current_period_end,
       updated_at = NOW()`,
    [String(guildId), tierId, nextExpiresAt, ownerId || userId || null, now, tierObj.memberLimit, nextEndDate]
  );

  await p.query(
    `INSERT INTO topgg_vote_claims (user_id, last_claimed_at, last_guild_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET
       last_claimed_at = EXCLUDED.last_claimed_at,
       last_guild_id = EXCLUDED.last_guild_id`,
    [String(userId), now, String(guildId)]
  );

  await sendOwnerQuestDm({
    ownerId: ownerId || existing?.owner_id || userId,
    guildId,
    guildName,
    title: `⭐ Top.gg Quest Unlocked (+7 Days Pro) — ${guildName || guildId}`,
    description: `Thank you for voting & reviewing Fallen Angel on Top.gg! **+7 Days of Pro** added to **${guildName || guildId}**.`,
    color: 0xF5C418,
    frontendUrl,
  });

  return {
    ok: true,
    durationDays: 7,
    expiresAt: nextExpiresAt,
    entitlement: await getGuildEntitlementSnapshot(guildId, memberCount),
  };
}

export async function claimMilestone50Quest({
  guildId,
  guildName,
  memberCount = 0,
  ownerId = null,
  frontendUrl,
}) {
  if (Number(memberCount) < 50) {
    const err = new Error(`Your server has ${memberCount} members. Reach 50+ members to claim +14 Days Free Pro.`);
    err.statusCode = 400;
    throw err;
  }

  const p = requirePool();
  await ensureBillingSchema();
  const curRes = await p.query(`SELECT * FROM guild_subscriptions WHERE guild_id = $1`, [String(guildId)]);
  const existing = curRes.rows[0] || null;
  if (existing?.milestone_50_claimed) {
    const err = new Error('50+ Member Milestone reward has already been claimed for this server.');
    err.statusCode = 409;
    throw err;
  }

  const tierId = detectTierForMemberCount(memberCount);
  const tierObj = getTierById(tierId);
  const baseMs = Math.max(
    Date.now(),
    Number(existing?.expires_at || 0),
    existing?.current_period_end ? new Date(existing.current_period_end).getTime() : 0
  );
  const nextExpiresAt = baseMs + 14 * DAY_MS;
  const nextEndDate = new Date(nextExpiresAt).toISOString();

  await p.query(`INSERT INTO guilds (id, created_at) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING`, [String(guildId)]).catch(() => {});
  await p.query(
    `INSERT INTO guild_subscriptions (
       guild_id, tier, billing_cycle, currency, status, unlock_source,
       expires_at, remaining_ms, milestone_50_claimed, milestone_notified_at,
       owner_id, provider, member_limit, auto_scale_tier, current_period_start, current_period_end
     ) VALUES ($1, $2, 'quest', 'USD', 'active', 'milestone', $3, 0, TRUE, $4, $5, 'milestone', $6, TRUE, NOW(), $7)
     ON CONFLICT (guild_id) DO UPDATE SET
       tier = CASE WHEN guild_subscriptions.tier IN ('small', 'medium', 'large') THEN guild_subscriptions.tier ELSE EXCLUDED.tier END,
       status = 'active',
       unlock_source = 'milestone',
       expires_at = EXCLUDED.expires_at,
       remaining_ms = 0,
       milestone_50_claimed = TRUE,
       pause_reason = NULL,
       current_period_end = EXCLUDED.current_period_end,
       updated_at = NOW()`,
    [String(guildId), tierId, nextExpiresAt, Date.now(), ownerId || null, tierObj.memberLimit, nextEndDate]
  );

  await sendOwnerQuestDm({
    ownerId: ownerId || existing?.owner_id,
    guildId,
    guildName,
    title: `🏆 50+ Member Milestone Claimed (+14 Days Pro) — ${guildName || guildId}`,
    description: `Congrats on **${Number(memberCount).toLocaleString()} members**! Your **+14 Days Free Pro** reward is now active.`,
    color: 0x10B981,
    frontendUrl,
  });

  return {
    ok: true,
    durationDays: 14,
    expiresAt: nextExpiresAt,
    entitlement: await getGuildEntitlementSnapshot(guildId, memberCount),
  };
}

export async function createPromoCode({ code, durationDays = 7, maxUses = 25, expiresInDays = 30, createdBy = null }) {
  const cleanCode = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!cleanCode || cleanCode.length < 3) {
    const err = new Error('Code must be at least 3 alphanumeric characters.');
    err.statusCode = 400;
    throw err;
  }

  const p = requirePool();
  await ensureBillingSchema();
  const safeDays = Math.min(Math.max(1, Number(durationDays) || 7), 365);
  const safeMax = Math.min(Math.max(1, Number(maxUses) || 1), 10000);
  const expiresAt = expiresInDays ? Date.now() + Number(expiresInDays) * DAY_MS : null;

  await p.query(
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

export async function redeemPromoCode({
  guildId,
  guildName,
  memberCount = 0,
  userId = null,
  ownerId = null,
  code,
  frontendUrl,
}) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) {
    const err = new Error('Enter a drop code to redeem.');
    err.statusCode = 400;
    throw err;
  }

  const p = requirePool();
  await ensureBillingSchema();
  const client = await p.connect();
  try {
    await client.query('BEGIN');
    const codeRes = await client.query(
      `SELECT code, duration_days, max_uses, used_count, expires_at
       FROM promo_codes WHERE UPPER(code) = $1 FOR UPDATE`,
      [cleanCode]
    );
    const promo = codeRes.rows[0];
    if (!promo) {
      await client.query('ROLLBACK');
      const err = new Error(`Drop code ${cleanCode} was not found.`);
      err.statusCode = 404;
      throw err;
    }
    if (promo.expires_at && Number(promo.expires_at) <= Date.now()) {
      await client.query('ROLLBACK');
      const err = new Error(`Drop code ${cleanCode} has expired.`);
      err.statusCode = 400;
      throw err;
    }
    if (Number(promo.used_count) >= Number(promo.max_uses)) {
      await client.query('ROLLBACK');
      const err = new Error(`Drop code ${cleanCode} has reached its usage limit.`);
      err.statusCode = 400;
      throw err;
    }

    const redeemIns = await client.query(
      `INSERT INTO promo_redemptions (code, guild_id, redeemed_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (code, guild_id) DO NOTHING
       RETURNING id`,
      [promo.code, String(guildId), userId ? String(userId) : null]
    );
    if (redeemIns.rowCount === 0) {
      await client.query('ROLLBACK');
      const err = new Error(`This server has already redeemed ${promo.code}.`);
      err.statusCode = 409;
      throw err;
    }

    await client.query(`UPDATE promo_codes SET used_count = used_count + 1 WHERE code = $1`, [promo.code]);

    const subRes = await client.query(`SELECT * FROM guild_subscriptions WHERE guild_id = $1`, [String(guildId)]);
    const existing = subRes.rows[0] || null;
    const tierId = detectTierForMemberCount(memberCount);
    const tierObj = getTierById(tierId);
    const baseMs = Math.max(
      Date.now(),
      Number(existing?.expires_at || 0),
      existing?.current_period_end ? new Date(existing.current_period_end).getTime() : 0
    );
    const nextExpiresAt = baseMs + Number(promo.duration_days) * DAY_MS;
    const nextEndDate = new Date(nextExpiresAt).toISOString();

    await client.query(`INSERT INTO guilds (id, created_at) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING`, [String(guildId)]).catch(() => {});
    await client.query(
      `INSERT INTO guild_subscriptions (
         guild_id, tier, billing_cycle, currency, status, unlock_source,
         expires_at, remaining_ms, pause_reason, owner_id, provider, member_limit,
         auto_scale_tier, current_period_start, current_period_end
       ) VALUES ($1, $2, 'quest', 'USD', 'active', 'promo_code', $3, 0, NULL, $4, 'promo_code', $5, TRUE, NOW(), $6)
       ON CONFLICT (guild_id) DO UPDATE SET
         tier = CASE WHEN guild_subscriptions.tier IN ('small', 'medium', 'large') THEN guild_subscriptions.tier ELSE EXCLUDED.tier END,
         status = 'active',
         unlock_source = 'promo_code',
         expires_at = EXCLUDED.expires_at,
         remaining_ms = 0,
         pause_reason = NULL,
         owner_id = COALESCE(EXCLUDED.owner_id, guild_subscriptions.owner_id),
         current_period_end = EXCLUDED.current_period_end,
         updated_at = NOW()`,
      [String(guildId), tierId, nextExpiresAt, ownerId || userId || null, tierObj.memberLimit, nextEndDate]
    );

    await client.query('COMMIT');

    await sendOwnerQuestDm({
      ownerId: ownerId || existing?.owner_id || userId,
      guildId,
      guildName,
      title: `🎁 Drop Code ${promo.code} Redeemed — ${guildName || guildId}`,
      description: `Code **${promo.code}** added **+${promo.duration_days} days** of **Fallen Angel Pro** to **${guildName || guildId}**!`,
      color: 0xF5C418,
      frontendUrl,
    });

    return {
      ok: true,
      code: promo.code,
      durationDays: promo.duration_days,
      expiresAt: nextExpiresAt,
      entitlement: await getGuildEntitlementSnapshot(guildId, memberCount),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function getOwnerProAuditSnapshot() {
  const p = requirePool();
  await ensureBillingSchema();
  const [instaRes, codesRes] = await Promise.all([
    p.query(
      `SELECT guild_id, tier, status, unlock_source, instagram_username, expires_at, remaining_ms, pause_reason, owner_id, updated_at
       FROM guild_subscriptions
       WHERE instagram_username IS NOT NULL AND instagram_username <> ''
       ORDER BY updated_at DESC
       LIMIT 50`
    ).catch(() => ({ rows: [] })),
    p.query(
      `SELECT code, duration_days, max_uses, used_count, expires_at, created_at
       FROM promo_codes
       ORDER BY created_at DESC
       LIMIT 50`
    ).catch(() => ({ rows: [] })),
  ]);

  return {
    instagramLinks: instaRes.rows.map((r) => ({
      guildId: r.guild_id,
      tier: r.tier,
      status: r.status,
      instagramUsername: r.instagram_username,
      expiresAt: r.expires_at ? Number(r.expires_at) : null,
      remainingMs: Number(r.remaining_ms || 0),
      pauseReason: r.pause_reason || null,
      updatedAt: r.updated_at,
    })),
    promoCodes: codesRes.rows.map((c) => ({
      code: c.code,
      durationDays: Number(c.duration_days),
      maxUses: Number(c.max_uses),
      usedCount: Number(c.used_count),
      expiresAt: c.expires_at ? Number(c.expires_at) : null,
    })),
  };
}
