// dashboard/lib/billing.js — Multi-provider Checkout (Razorpay + Stripe), Geo Currency, Auto-Scale & ACID Webhooks

import crypto from 'node:crypto';
import Stripe from 'stripe';
import { FEATURE_FLAGS } from './featureFlags.js';
import {
  FREE_PLAN_LIMITS,
  PRO_PLAN_LIMITS,
  SERVER_TIERS,
  PRICING_CATALOG,
  compareTiers,
  computeProratedUpgradeAmount,
  computeTierPricing,
  detectCurrencyFromRequest,
  detectTierForMemberCount,
  getTierById,
} from './premiumConfig.js';
import {
  ensureBillingSchema,
  getGuildEntitlementSnapshot,
  getGuildSubscription,
  requirePool,
} from './db.js';

function getStripeClient() {
  const key = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!key) return null;
  return new Stripe(key);
}

function getRazorpayAuth() {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!keyId || !keySecret) return null;
  return { keyId, keySecret };
}

const PAYMENTS_UNAVAILABLE_MSG =
  'Online payments are temporarily unavailable. Unlock Pro free via Community Quests or a Drop Code!';

export function getPaymentGatewaysAvailability() {
  const razorpay = Boolean(getRazorpayAuth());
  const stripe = Boolean((process.env.STRIPE_SECRET_KEY || '').trim());
  return {
    available: razorpay || stripe,
    razorpay,
    stripe,
    message: PAYMENTS_UNAVAILABLE_MSG,
  };
}

export function getBillingPlansSnapshot({
  req = null,
  currencyHint = null,
  timezoneHint = null,
  memberCount = 0,
} = {}) {
  const currency = detectCurrencyFromRequest(req, currencyHint, timezoneHint);
  const currencyInfo = PRICING_CATALOG[currency] || PRICING_CATALOG.USD;
  const recommendedTier = detectTierForMemberCount(memberCount);

  const tiers = SERVER_TIERS.map((tier) => ({
    ...tier,
    recommended: tier.id === recommendedTier,
    pricing: {
      monthly: computeTierPricing(tier.id, 'monthly', currency),
      yearly: computeTierPricing(tier.id, 'yearly', currency),
    },
  }));

  return {
    currency,
    currencyInfo: {
      code: currencyInfo.code,
      symbol: currencyInfo.symbol,
      provider: currencyInfo.provider,
    },
    recommendedTier,
    memberCount: Math.max(0, Number(memberCount) || 0),
    featureFlags: FEATURE_FLAGS,
    paymentAvailability: getPaymentGatewaysAvailability(),
    freeLimits: FREE_PLAN_LIMITS,
    proLimits: PRO_PLAN_LIMITS,
    tiers,
    catalog: PRICING_CATALOG,
  };
}

async function createRazorpayOrder({ amountMinor, currency, receipt, notes }) {
  const auth = getRazorpayAuth();
  if (!auth) {
    const err = new Error(PAYMENTS_UNAVAILABLE_MSG);
    err.statusCode = 503;
    err.available = false;
    throw err;
  }

  const basic = Buffer.from(`${auth.keyId}:${auth.keySecret}`).toString('base64');
  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: amountMinor,
      currency,
      receipt: String(receipt).slice(0, 40),
      notes,
    }),
    signal: AbortSignal.timeout(5000),
  });

  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.id) {
    const err = new Error(data?.error?.description || `Razorpay error ${response.status}`);
    err.statusCode = response.status >= 400 ? response.status : 502;
    throw err;
  }

  return {
    provider: 'razorpay',
    mode: 'razorpay_order',
    keyId: auth.keyId,
    orderId: data.id,
    amountMinor: data.amount,
    currency: data.currency,
    methods: {
      upi: true,
      card: true,
      netbanking: true,
      wallet: true,
    },
  };
}

async function createStripeCheckoutSession({
  guildId,
  guildName,
  userId,
  tierInfo,
  pricing,
  billingCycle,
  frontendUrl,
  mode = 'subscription',
  metadata = {},
}) {
  const stripe = getStripeClient();
  if (!stripe) {
    const err = new Error(PAYMENTS_UNAVAILABLE_MSG);
    err.statusCode = 503;
    err.available = false;
    throw err;
  }

  const successUrl = `${frontendUrl}/dashboard/${encodeURIComponent(guildId)}/premium?checkout=success&session_id={CHECKOUT_SESSION_ID}`;
  const cancelUrl = `${frontendUrl}/dashboard/${encodeURIComponent(guildId)}/premium?checkout=canceled`;
  const currencyLower = pricing.currency.toLowerCase();

  const lineItem =
    mode === 'subscription'
      ? {
          price_data: {
            currency: currencyLower,
            product_data: {
              name: `FallenAngel Pro — ${tierInfo.name} (${tierInfo.shortRange})`,
              description: `${guildName || 'Discord Server'} • ${billingCycle === 'yearly' ? 'Annual' : 'Monthly'} Server Plan`,
            },
            unit_amount: pricing.amountMinor,
            recurring: {
              interval: billingCycle === 'yearly' ? 'year' : 'month',
            },
          },
          quantity: 1,
        }
      : {
          price_data: {
            currency: currencyLower,
            product_data: {
              name: `FallenAngel Pro Tier Upgrade — ${tierInfo.name} (${tierInfo.shortRange})`,
              description: `Prorated bracket upgrade for ${guildName || 'Discord Server'}`,
            },
            unit_amount: pricing.amountMinor,
          },
          quantity: 1,
        };

  const sessionPayload = {
    mode,
    line_items: [lineItem],
    success_url: successUrl,
    cancel_url: cancelUrl,
    allow_promotion_codes: true,
    metadata: {
      guildId: String(guildId),
      userId: String(userId || ''),
      tier: tierInfo.id,
      billingCycle,
      currency: pricing.currency,
      autoScaleTier: 'true',
      ...metadata,
    },
    ...(mode === 'subscription'
      ? {
          subscription_data: {
            metadata: {
              guildId: String(guildId),
              tier: tierInfo.id,
              billingCycle,
              currency: pricing.currency,
              autoScaleTier: 'true',
            },
          },
        }
      : {}),
  };

  // Prefer Apple Pay, Google Pay, Link, Cards, and PayPal when enabled on the Stripe account
  const session = await stripe.checkout.sessions.create({
    ...sessionPayload,
    payment_method_types: ['card', 'link', 'paypal'],
  }).catch(async (err) => {
    // Fallback gracefully if PayPal/Link isn't active on the merchant account
    if (String(err?.message || '').toLowerCase().includes('payment_method_types')) {
      return stripe.checkout.sessions.create(sessionPayload);
    }
    throw err;
  });

  return {
    provider: 'stripe',
    mode: 'stripe_redirect',
    sessionId: session.id,
    checkoutUrl: session.url,
    amountMinor: pricing.amountMinor,
    currency: pricing.currency,
  };
}

export async function createStripePaymentIntentWithAutoMethods({
  guildId,
  tier,
  billingCycle = 'monthly',
  currency = 'USD',
}) {
  const stripe = getStripeClient();
  if (!stripe) {
    const err = new Error('Stripe secret key is not configured.');
    err.statusCode = 503;
    throw err;
  }
  const pricing = computeTierPricing(tier, billingCycle, currency);
  const pi = await stripe.paymentIntents.create({
    amount: pricing.amountMinor,
    currency: pricing.currency.toLowerCase(),
    automatic_payment_methods: { enabled: true },
    metadata: {
      guildId: String(guildId),
      tier: pricing.tier,
      billingCycle: pricing.billingCycle,
      currency: pricing.currency,
      autoScaleTier: 'true',
    },
  });
  return {
    provider: 'stripe',
    paymentIntentId: pi.id,
    clientSecret: pi.client_secret,
    amountMinor: pricing.amountMinor,
    currency: pricing.currency,
  };
}

export async function createBillingCheckout({
  req,
  guildId,
  guildName,
  userId,
  memberCount = 0,
  billingCycle = 'monthly',
  currency: currencyHint = null,
  timezoneHint = null,
  frontendUrl,
  autoScaleTier = true,
}) {
  // Never trust client-supplied prices or tiers; strictly derive from live server memberCount + cycle + currency
  const serverTier = detectTierForMemberCount(memberCount);
  const tierInfo = getTierById(serverTier);
  const resolvedCurrency = detectCurrencyFromRequest(req, currencyHint, timezoneHint);
  const cycle = billingCycle === 'yearly' ? 'yearly' : 'monthly';
  const pricing = computeTierPricing(serverTier, cycle, resolvedCurrency);

  if (pricing.provider === 'razorpay') {
    const order = await createRazorpayOrder({
      amountMinor: pricing.amountMinor,
      currency: 'INR',
      receipt: `fa_${guildId.slice(-8)}_${Date.now().toString(36)}`,
      notes: {
        action: 'subscribe',
        guildId: String(guildId),
        userId: String(userId || ''),
        tier: serverTier,
        billingCycle: cycle,
        currency: 'INR',
        autoScaleTier: autoScaleTier ? 'true' : 'false',
        memberCount: String(memberCount || 0),
      },
    });
    return {
      ...order,
      tier: serverTier,
      tierName: tierInfo.name,
      billingCycle: cycle,
      pricing,
    };
  }

  const stripeSession = await createStripeCheckoutSession({
    guildId,
    guildName,
    userId,
    tierInfo,
    pricing,
    billingCycle: cycle,
    frontendUrl,
    mode: 'subscription',
    metadata: {
      action: 'subscribe',
      autoScaleTier: autoScaleTier ? 'true' : 'false',
    },
  });

  return {
    ...stripeSession,
    tier: serverTier,
    tierName: tierInfo.name,
    billingCycle: cycle,
    pricing,
  };
}

export async function createProratedUpgradeOrder({
  req,
  guildId,
  guildName,
  userId,
  memberCount = 0,
  currency: currencyHint = null,
  frontendUrl,
}) {
  const sub = await getGuildSubscription(guildId);
  if (!sub || !['active', 'trialing', 'past_due'].includes(String(sub.status || '').toLowerCase())) {
    const err = new Error('No active subscription found to upgrade.');
    err.statusCode = 400;
    throw err;
  }

  const currentTier = String(sub.tier || 'mini').toLowerCase();
  const targetTier = detectTierForMemberCount(memberCount);
  if (compareTiers(targetTier, currentTier) <= 0) {
    const err = new Error('Your server is already on the required bracket or higher.');
    err.statusCode = 400;
    throw err;
  }

  const resolvedCurrency = detectCurrencyFromRequest(req, currencyHint || sub.currency, null);
  const billingCycle = sub.billing_cycle === 'yearly' ? 'yearly' : 'monthly';
  const proration = computeProratedUpgradeAmount({
    currentTier,
    targetTier,
    billingCycle,
    currency: resolvedCurrency,
    currentPeriodStart: sub.current_period_start,
    currentPeriodEnd: sub.current_period_end,
  });

  const targetTierInfo = getTierById(targetTier);
  const minMinor = resolvedCurrency === 'INR' ? 100 : 50;
  const chargeMinor = Math.max(minMinor, proration.amountMinor);

  if (resolvedCurrency === 'INR') {
    const order = await createRazorpayOrder({
      amountMinor: chargeMinor,
      currency: 'INR',
      receipt: `faug_${guildId.slice(-6)}_${Date.now().toString(36)}`,
      notes: {
        action: 'upgrade_tier',
        guildId: String(guildId),
        userId: String(userId || ''),
        tier: targetTier,
        previousTier: currentTier,
        billingCycle,
        currency: 'INR',
        autoScaleTier: 'true',
      },
    });
    return {
      ...order,
      action: 'upgrade_tier',
      previousTier: currentTier,
      targetTier,
      targetTierName: targetTierInfo.name,
      proration,
    };
  }

  const stripeSession = await createStripeCheckoutSession({
    guildId,
    guildName,
    userId,
    tierInfo: targetTierInfo,
    pricing: {
      ...proration.targetPrice,
      amountMinor: chargeMinor,
    },
    billingCycle,
    frontendUrl,
    mode: 'payment',
    metadata: {
      action: 'upgrade_tier',
      previousTier: currentTier,
      targetTier,
    },
  });

  return {
    ...stripeSession,
    action: 'upgrade_tier',
    previousTier: currentTier,
    targetTier,
    targetTierName: targetTierInfo.name,
    proration,
  };
}

function timingSafeHexEqual(expectedHex, providedHex) {
  if (!expectedHex || !providedHex) return false;
  const a = Buffer.from(String(expectedHex).trim().toLowerCase(), 'utf8');
  const b = Buffer.from(String(providedHex).trim().toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function verifyWebhookAndNormalize({ rawBody, headers }) {
  const rzpSig = headers['x-razorpay-signature'];
  const stripeSig = headers['stripe-signature'];

  if (rzpSig) {
    const secret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      const err = new Error('Razorpay webhook secret not configured.');
      err.statusCode = 401;
      throw err;
    }
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    if (!timingSafeHexEqual(expected, rzpSig)) {
      const err = new Error('Invalid x-razorpay-signature.');
      err.statusCode = 401;
      throw err;
    }

    let payload = {};
    try {
      payload = JSON.parse(rawBody);
    } catch {
      const err = new Error('Invalid Razorpay webhook JSON.');
      err.statusCode = 400;
      throw err;
    }

    const eventType = String(payload.event || 'unknown');
    const entity =
      payload.payload?.payment?.entity ||
      payload.payload?.subscription?.entity ||
      payload.payload?.order?.entity ||
      {};
    const notes = entity.notes || payload.payload?.order?.entity?.notes || {};
    const eventId =
      headers['x-razorpay-event-id'] ||
      payload.id ||
      `rzp:${eventType}:${entity.id || crypto.createHash('sha256').update(rawBody).digest('hex')}`;

    const guildId = String(notes.guildId || '').trim();
    const isFailed =
      eventType === 'payment.failed' ||
      eventType === 'subscription.halted' ||
      entity.status === 'failed';
    const isCanceled =
      eventType === 'subscription.cancelled' ||
      eventType === 'subscription.completed' ||
      eventType === 'refund.processed';
    const isSuccess =
      !isFailed &&
      !isCanceled &&
      [
        'payment.captured',
        'order.paid',
        'subscription.activated',
        'subscription.charged',
      ].includes(eventType);

    return {
      provider: 'razorpay',
      eventId: String(eventId),
      eventType,
      guildId,
      tier: String(notes.tier || 'mini').toLowerCase(),
      billingCycle: notes.billingCycle === 'yearly' ? 'yearly' : 'monthly',
      currency: String(entity.currency || notes.currency || 'INR').toUpperCase(),
      action: notes.action || 'subscribe',
      customerId: entity.customer_id || null,
      subscriptionId: entity.subscription_id || payload.payload?.subscription?.entity?.id || null,
      paymentId: entity.id || null,
      isSuccess,
      isFailed,
      isCanceled,
      autoScaleTier: notes.autoScaleTier !== 'false',
      payload,
    };
  }

  if (stripeSig) {
    const secret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      const err = new Error('Stripe webhook secret not configured.');
      err.statusCode = 401;
      throw err;
    }

    const stripe = getStripeClient() || new Stripe('sk_test_webhook_verify_only');
    let event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, stripeSig, secret);
    } catch (e) {
      const err = new Error(`Invalid Stripe webhook signature: ${e?.message || 'mismatch'}`);
      err.statusCode = 401;
      throw err;
    }

    const obj = event.data?.object || {};
    const meta = obj.metadata || obj.subscription_details?.metadata || {};
    const eventType = String(event.type || '');
    const guildId = String(meta.guildId || '').trim();
    const isFailed =
      eventType === 'invoice.payment_failed' ||
      eventType === 'payment_intent.payment_failed' ||
      eventType === 'checkout.session.expired';
    const isCanceled =
      eventType === 'customer.subscription.deleted' ||
      eventType === 'charge.refunded';
    const isSuccess =
      !isFailed &&
      !isCanceled &&
      [
        'checkout.session.completed',
        'invoice.paid',
        'invoice.payment_succeeded',
        'payment_intent.succeeded',
        'customer.subscription.updated',
      ].includes(eventType) &&
      (eventType !== 'checkout.session.completed' || obj.payment_status === 'paid' || obj.status === 'complete');

    return {
      provider: 'stripe',
      eventId: String(event.id),
      eventType,
      guildId,
      tier: String(meta.targetTier || meta.tier || 'mini').toLowerCase(),
      billingCycle: meta.billingCycle === 'yearly' ? 'yearly' : 'monthly',
      currency: String(obj.currency || meta.currency || 'USD').toUpperCase(),
      action: meta.action || 'subscribe',
      customerId: obj.customer || null,
      subscriptionId: obj.subscription || (eventType.startsWith('customer.subscription.') ? obj.id : null),
      paymentId: obj.payment_intent || obj.id || null,
      isSuccess,
      isFailed,
      isCanceled,
      autoScaleTier: meta.autoScaleTier !== 'false',
      payload: event,
    };
  }

  const err = new Error('Missing webhook signature header.');
  err.statusCode = 401;
  throw err;
}

export async function processBillingWebhook({ rawBody, headers }) {
  const normalized = verifyWebhookAndNormalize({ rawBody, headers });
  const p = requirePool();
  await ensureBillingSchema();

  const client = await p.connect();
  try {
    await client.query('BEGIN');

    const dedupe = await client.query(
      `INSERT INTO billing_events (event_id, provider, guild_id, event_type, status, payload)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING event_id`,
      [
        normalized.eventId,
        normalized.provider,
        normalized.guildId || null,
        normalized.eventType,
        normalized.isFailed ? 'failed' : normalized.isCanceled ? 'canceled' : 'processed',
        JSON.stringify(normalized.payload || {}),
      ]
    );

    if (dedupe.rowCount === 0) {
      await client.query('COMMIT');
      return {
        ok: true,
        duplicate: true,
        eventId: normalized.eventId,
        provider: normalized.provider,
      };
    }

    if (!normalized.guildId) {
      await client.query('COMMIT');
      return {
        ok: true,
        duplicate: false,
        ignored: true,
        reason: 'missing_guild_id',
        eventId: normalized.eventId,
      };
    }

    await client.query(
      `INSERT INTO guilds (id, created_at) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING`,
      [normalized.guildId]
    ).catch(() => {});

    if (normalized.isFailed) {
      // Never unlock Premium on failed payments; keep existing free/inactive state or mark past_due only without granting Pro
      await client.query('COMMIT');
      const snapshot = await getGuildEntitlementSnapshot(normalized.guildId);
      return {
        ok: true,
        duplicate: false,
        eventId: normalized.eventId,
        status: 'payment_failed',
        entitlement: snapshot,
      };
    }

    if (normalized.isCanceled) {
      await client.query(
        `UPDATE guild_subscriptions
         SET status = 'canceled', tier = 'free', grace_period_until = NULL, grace_target_tier = NULL, updated_at = NOW()
         WHERE guild_id = $1`,
        [normalized.guildId]
      );
      await client.query('COMMIT');
      const snapshot = await getGuildEntitlementSnapshot(normalized.guildId);
      return {
        ok: true,
        duplicate: false,
        eventId: normalized.eventId,
        status: 'canceled',
        entitlement: snapshot,
      };
    }

    if (normalized.isSuccess) {
      const existingRes = await client.query(
        `SELECT tier, auto_scale_tier, grace_target_tier, current_period_end
         FROM guild_subscriptions WHERE guild_id = $1 LIMIT 1`,
        [normalized.guildId]
      );
      const existing = existingRes.rows[0] || null;
      const shouldStepUp =
        existing &&
        existing.auto_scale_tier !== false &&
        existing.grace_target_tier &&
        compareTiers(existing.grace_target_tier, normalized.tier) > 0;

      const finalTier = shouldStepUp ? existing.grace_target_tier : normalized.tier;
      const tierInfo = getTierById(finalTier);
      const now = new Date();
      const durationDays = normalized.billingCycle === 'yearly' ? 365 : 30;
      const periodEnd = new Date(now.getTime() + durationDays * 86_400_000);

      await client.query(
        `INSERT INTO guild_subscriptions (
          guild_id, tier, billing_cycle, currency, status, provider,
          provider_customer_id, provider_subscription_id, last_payment_id,
          member_limit, auto_scale_tier, grace_period_until, grace_target_tier,
          grace_notified_at, current_period_start, current_period_end,
          cancel_at_period_end, created_at, updated_at
        )
        VALUES (
          $1, $2, $3, $4, 'active', $5,
          $6, $7, $8,
          $9, $10, NULL, NULL,
          NULL, $11, $12,
          FALSE, NOW(), NOW()
        )
        ON CONFLICT (guild_id) DO UPDATE SET
          tier = EXCLUDED.tier,
          billing_cycle = EXCLUDED.billing_cycle,
          currency = EXCLUDED.currency,
          status = 'active',
          provider = EXCLUDED.provider,
          provider_customer_id = COALESCE(EXCLUDED.provider_customer_id, guild_subscriptions.provider_customer_id),
          provider_subscription_id = COALESCE(EXCLUDED.provider_subscription_id, guild_subscriptions.provider_subscription_id),
          last_payment_id = COALESCE(EXCLUDED.last_payment_id, guild_subscriptions.last_payment_id),
          member_limit = EXCLUDED.member_limit,
          auto_scale_tier = EXCLUDED.auto_scale_tier,
          grace_period_until = NULL,
          grace_target_tier = NULL,
          grace_notified_at = NULL,
          current_period_start = CASE
            WHEN $13 = 'upgrade_tier' AND guild_subscriptions.current_period_start IS NOT NULL THEN guild_subscriptions.current_period_start
            ELSE EXCLUDED.current_period_start
          END,
          current_period_end = CASE
            WHEN $13 = 'upgrade_tier' AND guild_subscriptions.current_period_end > NOW() THEN guild_subscriptions.current_period_end
            ELSE EXCLUDED.current_period_end
          END,
          cancel_at_period_end = FALSE,
          updated_at = NOW()`,
        [
          normalized.guildId,
          tierInfo.id,
          normalized.billingCycle,
          normalized.currency,
          normalized.provider,
          normalized.customerId,
          normalized.subscriptionId,
          normalized.paymentId,
          tierInfo.memberLimit,
          normalized.autoScaleTier,
          now.toISOString(),
          periodEnd.toISOString(),
          normalized.action,
        ]
      );
    }

    await client.query('COMMIT');
    const entitlement = await getGuildEntitlementSnapshot(normalized.guildId);
    return {
      ok: true,
      duplicate: false,
      eventId: normalized.eventId,
      status: 'active',
      entitlement,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
