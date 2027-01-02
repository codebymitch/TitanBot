#!/usr/bin/env node
// scripts/verify-production-security.mjs — Automated Security & Billing Suite (6 Required Checks)

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';

const requireFromDashboard = createRequire(new URL('../dashboard/package.json', import.meta.url));
const Stripe = requireFromDashboard('stripe');

// Configure deterministic test environment before importing router/security/db
process.env.NODE_ENV = 'production';
process.env.FRONTEND_URL = 'https://fallen-angel-ruby.vercel.app';
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef';
process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_test_webhook_secret_987654321';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_stripe_secret_987654321';
process.env.DATABASE_URL = 'postgres://local-mock/fallenangel';

const { setPoolForTesting, getGuildEntitlementSnapshot } = await import('../dashboard/lib/db.js');
const { sealCookieValue, setCookie } = await import('../dashboard/lib/security.js');
const { handleApiRequest } = await import('../dashboard/lib/router.js');
const { computeTierPricing } = await import('../dashboard/lib/premiumConfig.js');

/**
 * Stateful in-memory ACID PostgreSQL Pool mock supporting BEGIN / COMMIT / ROLLBACK,
 * billing_events ON CONFLICT (event_id) DO NOTHING, guild_subscriptions, fa_sessions, and guilds.
 */
function createInMemoryAcidPgPool() {
  const state = {
    fa_sessions: new Map(),
    fa_oauth_states: new Map(),
    guilds: new Map(),
    guild_subscriptions: new Map(),
    billing_events: new Map(),
    custom_commands: new Map(),
    temp_data: new Map(),
  };

  let txSnapshot = null;

  function cloneState(src) {
    return {
      fa_sessions: new Map([...src.fa_sessions].map(([k, v]) => [k, structuredClone(v)])),
      fa_oauth_states: new Map([...src.fa_oauth_states].map(([k, v]) => [k, structuredClone(v)])),
      guilds: new Map([...src.guilds].map(([k, v]) => [k, structuredClone(v)])),
      guild_subscriptions: new Map([...src.guild_subscriptions].map(([k, v]) => [k, structuredClone(v)])),
      billing_events: new Map([...src.billing_events].map(([k, v]) => [k, structuredClone(v)])),
      custom_commands: new Map([...src.custom_commands].map(([k, v]) => [k, structuredClone(v)])),
      temp_data: new Map([...src.temp_data].map(([k, v]) => [k, structuredClone(v)])),
    };
  }

  async function execQuery(sql, params = []) {
    const q = String(sql).trim();
    const upper = q.toUpperCase();

    if (upper === 'BEGIN') {
      txSnapshot = cloneState(state);
      return { rows: [], rowCount: 0 };
    }
    if (upper === 'COMMIT') {
      txSnapshot = null;
      return { rows: [], rowCount: 0 };
    }
    if (upper === 'ROLLBACK') {
      if (txSnapshot) {
        Object.assign(state, txSnapshot);
        txSnapshot = null;
      }
      return { rows: [], rowCount: 0 };
    }
    if (upper === 'SELECT 1') {
      return { rows: [{ '?column?': 1 }], rowCount: 1 };
    }
    if (upper.startsWith('CREATE TABLE') || upper.startsWith('CREATE INDEX')) {
      return { rows: [], rowCount: 0 };
    }

    // fa_sessions
    if (upper.includes('FROM FA_SESSIONS WHERE ID = $1')) {
      const row = state.fa_sessions.get(String(params[0]));
      if (!row || new Date(row.expires_at).getTime() <= Date.now()) return { rows: [], rowCount: 0 };
      return { rows: [{ data: row.data }], rowCount: 1 };
    }
    if (upper.startsWith('INSERT INTO FA_SESSIONS')) {
      state.fa_sessions.set(String(params[0]), {
        id: String(params[0]),
        data: typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1],
        expires_at: new Date(Date.now() + (Number(params[2]) || 3600) * 1000).toISOString(),
      });
      return { rows: [], rowCount: 1 };
    }

    // guilds
    if (upper.startsWith('INSERT INTO GUILDS')) {
      const gid = String(params[0]);
      if (!state.guilds.has(gid)) {
        state.guilds.set(gid, { id: gid, settings: {}, config: {} });
      }
      return { rows: [], rowCount: 1 };
    }
    if (upper.includes('FROM GUILDS WHERE ID = $1')) {
      const g = state.guilds.get(String(params[0]));
      return g ? { rows: [g], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (upper.startsWith('UPDATE GUILDS SET')) {
      const gid = String(params[0]);
      const g = state.guilds.get(gid) || { id: gid, settings: {}, config: {} };
      const parsed = typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1];
      g.settings = parsed;
      g.config = parsed;
      state.guilds.set(gid, g);
      return { rows: [g], rowCount: 1 };
    }

    // billing_events ON CONFLICT (event_id) DO NOTHING
    if (upper.startsWith('INSERT INTO BILLING_EVENTS')) {
      const eventId = String(params[0]);
      if (state.billing_events.has(eventId)) {
        return { rows: [], rowCount: 0 };
      }
      state.billing_events.set(eventId, {
        event_id: eventId,
        provider: params[1],
        guild_id: params[2],
        event_type: params[3],
        status: params[4],
        payload: typeof params[5] === 'string' ? JSON.parse(params[5]) : params[5],
        created_at: new Date().toISOString(),
      });
      return { rows: [{ event_id: eventId }], rowCount: 1 };
    }

    // guild_subscriptions
    if (upper.includes('FROM GUILD_SUBSCRIPTIONS') && upper.includes('WHERE GUILD_ID = $1')) {
      const row = state.guild_subscriptions.get(String(params[0]));
      return row ? { rows: [structuredClone(row)], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (upper.startsWith('INSERT INTO GUILD_SUBSCRIPTIONS')) {
      const gid = String(params[0]);
      const existing = state.guild_subscriptions.get(gid);
      const action = params[12];
      const next = {
        guild_id: gid,
        tier: params[1],
        billing_cycle: params[2],
        currency: params[3],
        status: 'active',
        provider: params[4],
        provider_customer_id: params[5] || existing?.provider_customer_id || null,
        provider_subscription_id: params[6] || existing?.provider_subscription_id || null,
        last_payment_id: params[7] || existing?.last_payment_id || null,
        member_limit: params[8],
        auto_scale_tier: params[9],
        grace_period_until: null,
        grace_target_tier: null,
        grace_notified_at: null,
        current_period_start:
          action === 'upgrade_tier' && existing?.current_period_start
            ? existing.current_period_start
            : params[10],
        current_period_end:
          action === 'upgrade_tier' && existing?.current_period_end && new Date(existing.current_period_end).getTime() > Date.now()
            ? existing.current_period_end
            : params[11],
        cancel_at_period_end: false,
        updated_at: new Date().toISOString(),
      };
      state.guild_subscriptions.set(gid, next);
      return { rows: [next], rowCount: 1 };
    }
    if (upper.startsWith('UPDATE GUILD_SUBSCRIPTIONS')) {
      const gid = String(params[0]);
      const existing = state.guild_subscriptions.get(gid);
      if (existing) {
        if (upper.includes("STATUS = 'CANCELED'")) {
          existing.status = 'canceled';
          existing.tier = 'free';
          existing.grace_period_until = null;
          existing.grace_target_tier = null;
        }
        state.guild_subscriptions.set(gid, existing);
      }
      return { rows: existing ? [existing] : [], rowCount: existing ? 1 : 0 };
    }

    // custom_commands / temp_data / other fallbacks
    if (upper.includes('FROM CUSTOM_COMMANDS')) return { rows: [], rowCount: 0 };
    if (upper.includes('FROM TEMP_DATA')) return { rows: [], rowCount: 0 };

    return { rows: [], rowCount: 0 };
  }

  return {
    state,
    query: execQuery,
    connect: async () => ({
      query: execQuery,
      release: () => {},
    }),
  };
}

function createMockResponse() {
  const headers = new Map();
  let bodyText = '';
  let resolved;
  const done = new Promise((r) => {
    resolved = r;
  });

  const res = {
    statusCode: 200,
    setHeader(name, value) {
      headers.set(String(name).toLowerCase(), value);
    },
    getHeader(name) {
      return headers.get(String(name).toLowerCase());
    },
    end(chunk = '') {
      bodyText += chunk ? String(chunk) : '';
      resolved({
        status: res.statusCode,
        headers,
        text: bodyText,
        json: (() => {
          try {
            return JSON.parse(bodyText);
          } catch {
            return null;
          }
        })(),
      });
    },
  };
  return { res, done };
}

async function dispatch({ method = 'GET', path = '/', headers = {}, rawBody = null, jsonBody = null }) {
  const bodyStr =
    rawBody !== null ? rawBody : jsonBody !== null ? JSON.stringify(jsonBody) : '';
  const req = Readable.from(bodyStr ? [Buffer.from(bodyStr, 'utf8')] : []);
  req.method = method;
  req.url = path;
  req.headers = {
    host: 'fallen-angel-ruby.vercel.app',
    ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
  };
  req.socket = { remoteAddress: '127.0.0.1' };

  const url = new URL(`https://fallen-angel-ruby.vercel.app${path}`);
  const { res, done } = createMockResponse();
  await handleApiRequest(req, res, url.pathname, url);
  return done;
}

function createAuthHeaders(sessionId, csrfToken = 'csrf_token_test_12345') {
  const sealedSession = sealCookieValue(sessionId, process.env.SESSION_SECRET);
  return {
    origin: 'https://fallen-angel-ruby.vercel.app',
    'x-csrf-token': csrfToken,
    'content-type': 'application/json',
    cookie: `fa_session=${encodeURIComponent(sealedSession)}; fa_csrf=${encodeURIComponent(csrfToken)}`,
  };
}

// ---------------------------------------------------------------------------
// Test Setup
// ---------------------------------------------------------------------------
const mockPool = createInMemoryAcidPgPool();
setPoolForTesting(mockPool);

const ADMIN_GUILD_ID = '111111111111111111';
const FREE_GUILD_ID = '222222222222222222';
const NON_ADMIN_GUILD_ID = '333333333333333333';

await mockPool.query('INSERT INTO guilds (id) VALUES ($1)', [ADMIN_GUILD_ID]);
await mockPool.query('INSERT INTO guilds (id) VALUES ($1)', [FREE_GUILD_ID]);
await mockPool.query('INSERT INTO guilds (id) VALUES ($1)', [NON_ADMIN_GUILD_ID]);

await mockPool.query('INSERT INTO fa_sessions (id, data, expires_at) VALUES ($1, $2, $3)', [
  'sess_admin_1',
  {
    user: { id: '900000000000000001', username: 'AdminOwner' },
    guilds: [
      { id: ADMIN_GUILD_ID, name: 'Test Admin Server', canManage: true, installed: true },
      { id: FREE_GUILD_ID, name: 'Test Free Server', canManage: true, installed: true },
      { id: NON_ADMIN_GUILD_ID, name: 'Member Only Server', canManage: false, installed: true },
    ],
  },
  3600,
]);

await mockPool.query('INSERT INTO fa_sessions (id, data, expires_at) VALUES ($1, $2, $3)', [
  'sess_member_1',
  {
    user: { id: '900000000000000002', username: 'RegularMember' },
    guilds: [
      { id: ADMIN_GUILD_ID, name: 'Test Admin Server', canManage: false, installed: true },
    ],
  },
  3600,
]);

const results = [];
async function runCheck(name, fn) {
  try {
    await fn();
    results.push({ name, pass: true });
    console.log(`PASS: ${name}`);
  } catch (err) {
    results.push({ name, pass: false, error: err?.message || String(err) });
    console.error(`FAIL: ${name} -> ${err?.stack || err}`);
  }
}

// ---------------------------------------------------------------------------
// 1. Forged Webhook 401
// ---------------------------------------------------------------------------
await runCheck('1. Forged Webhook Rejected with 401 (Razorpay & Stripe)', async () => {
  const rzpBody = JSON.stringify({
    event: 'payment.captured',
    payload: { payment: { entity: { id: 'pay_forged_1', currency: 'INR', notes: { guildId: FREE_GUILD_ID, tier: 'mini' } } } },
  });
  const res1 = await dispatch({
    method: 'POST',
    path: '/api/billing/webhook',
    headers: { 'x-razorpay-signature': '0000deadbeef_forged_sig', 'content-type': 'application/json' },
    rawBody: rzpBody,
  });
  assert.equal(res1.status, 401, `Expected 401 for forged Razorpay signature, got ${res1.status}`);

  const res2 = await dispatch({
    method: 'POST',
    path: '/api/billing/webhook',
    headers: { 'stripe-signature': 't=12345,v1=forgedsig', 'content-type': 'application/json' },
    rawBody: JSON.stringify({ id: 'evt_forged', type: 'checkout.session.completed', data: { object: { metadata: { guildId: FREE_GUILD_ID } } } }),
  });
  assert.equal(res2.status, 401, `Expected 401 for forged Stripe signature, got ${res2.status}`);

  const res3 = await dispatch({
    method: 'POST',
    path: '/api/billing/webhook',
    headers: { 'content-type': 'application/json' },
    rawBody: rzpBody,
  });
  assert.equal(res3.status, 401, `Expected 401 for missing signature header, got ${res3.status}`);

  const snap = await getGuildEntitlementSnapshot(FREE_GUILD_ID);
  assert.equal(snap.isPro, false, 'Forged webhooks must NEVER unlock Pro');
});

// ---------------------------------------------------------------------------
// 2. Failed Payment Stays Free
// ---------------------------------------------------------------------------
await runCheck('2. Failed Payment Keeps Server Free', async () => {
  const failedBody = JSON.stringify({
    event: 'payment.failed',
    payload: {
      payment: {
        entity: {
          id: 'pay_failed_1',
          status: 'failed',
          currency: 'INR',
          notes: { guildId: FREE_GUILD_ID, tier: 'small', billingCycle: 'monthly' },
        },
      },
    },
  });
  const sig = crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(failedBody)
    .digest('hex');

  const res = await dispatch({
    method: 'POST',
    path: '/api/billing/webhook',
    headers: {
      'x-razorpay-signature': sig,
      'x-razorpay-event-id': 'evt_rzp_failed_1',
      'content-type': 'application/json',
    },
    rawBody: failedBody,
  });
  assert.equal(res.status, 200);
  assert.equal(res.json?.status, 'payment_failed');

  const snap = await getGuildEntitlementSnapshot(FREE_GUILD_ID);
  assert.equal(snap.isPro, false, 'Failed payment must stay Free');

  // Verify ?checkout=success query param on /api/billing/status NEVER unlocks Pro without verified webhook
  const statusRes = await dispatch({
    method: 'GET',
    path: `/api/billing/status?guildId=${FREE_GUILD_ID}&checkout=success`,
    headers: createAuthHeaders('sess_admin_1'),
  });
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.json?.entitlement?.isPro, false, '?checkout=success alone must NOT unlock Pro');
});

// ---------------------------------------------------------------------------
// 3. Duplicate Webhook Idempotency (ACID BEGIN ... COMMIT + ON CONFLICT DO NOTHING)
// ---------------------------------------------------------------------------
await runCheck('3. Duplicate Webhook Idempotency (Razorpay & Stripe)', async () => {
  const rzpSuccess = JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: 'pay_ok_1',
          status: 'captured',
          currency: 'INR',
          notes: { guildId: ADMIN_GUILD_ID, tier: 'small', billingCycle: 'yearly', autoScaleTier: 'true' },
        },
      },
    },
  });
  const rzpSig = crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(rzpSuccess)
    .digest('hex');

  const first = await dispatch({
    method: 'POST',
    path: '/api/billing/webhook',
    headers: {
      'x-razorpay-signature': rzpSig,
      'x-razorpay-event-id': 'evt_rzp_idem_001',
      'content-type': 'application/json',
    },
    rawBody: rzpSuccess,
  });
  assert.equal(first.status, 200);
  assert.equal(first.json?.duplicate, false);
  assert.equal(first.json?.entitlement?.isPro, true);
  assert.equal(first.json?.entitlement?.tier, 'small');

  const replay = await dispatch({
    method: 'POST',
    path: '/api/billing/webhook',
    headers: {
      'x-razorpay-signature': rzpSig,
      'x-razorpay-event-id': 'evt_rzp_idem_001',
      'content-type': 'application/json',
    },
    rawBody: rzpSuccess,
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.json?.duplicate, true, 'Replayed webhook event must be skipped idempotently');
  assert.equal(mockPool.state.billing_events.size, 2, 'Should have exactly 1 failed + 1 captured event row');

  // Verify Stripe valid signature construction & idempotency too
  const stripePayload = JSON.stringify({
    id: 'evt_stripe_idem_001',
    object: 'event',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_test_1',
        payment_status: 'paid',
        status: 'complete',
        currency: 'usd',
        customer: 'cus_1',
        subscription: 'sub_1',
        metadata: { guildId: ADMIN_GUILD_ID, tier: 'medium', billingCycle: 'monthly', currency: 'USD' },
      },
    },
  });
  const stripeHeader = Stripe.webhooks.generateTestHeaderString({
    payload: stripePayload,
    secret: process.env.STRIPE_WEBHOOK_SECRET,
  });

  const s1 = await dispatch({
    method: 'POST',
    path: '/api/billing/webhook',
    headers: { 'stripe-signature': stripeHeader, 'content-type': 'application/json' },
    rawBody: stripePayload,
  });
  assert.equal(s1.status, 200);
  assert.equal(s1.json?.duplicate, false);
  assert.equal(s1.json?.entitlement?.tier, 'medium');

  const s2 = await dispatch({
    method: 'POST',
    path: '/api/billing/webhook',
    headers: { 'stripe-signature': stripeHeader, 'content-type': 'application/json' },
    rawBody: stripePayload,
  });
  assert.equal(s2.status, 200);
  assert.equal(s2.json?.duplicate, true);
});

// ---------------------------------------------------------------------------
// 4. Client Price Tampering Blocked
// ---------------------------------------------------------------------------
await runCheck('4. Client Price & Tier Tampering Blocked', async () => {
  const tamperedRes = await dispatch({
    method: 'POST',
    path: '/api/billing/checkout',
    headers: createAuthHeaders('sess_admin_1'),
    jsonBody: {
      guildId: ADMIN_GUILD_ID,
      billingCycle: 'monthly',
      currency: 'INR',
      price: 1,
      amountMinor: 100,
      tier: 'mini',
    },
  });
  assert.equal(tamperedRes.status, 400, `Expected 400 for extra price/tier fields, got ${tamperedRes.status}`);

  // Also assert backend catalog pricing is deterministic
  const inrMini = computeTierPricing('mini', 'monthly', 'INR');
  const usdLargeYearly = computeTierPricing('large', 'yearly', 'USD');
  assert.equal(inrMini.amountMinor, 14900);
  assert.equal(usdLargeYearly.discountPercent, 20);
});

// ---------------------------------------------------------------------------
// 5. Non-Admin 403 & Unauth 401 + Secure Cookie Flags
// ---------------------------------------------------------------------------
await runCheck('5. Non-Admin 403, Unauth 401, and Secure Cookie Flags Enforced', async () => {
  const unauthRes = await dispatch({
    method: 'GET',
    path: `/api/guilds/${ADMIN_GUILD_ID}/bundle`,
  });
  assert.equal(unauthRes.status, 401, `Expected 401 unauthenticated, got ${unauthRes.status}`);

  // Regular member lacking Manage Guild / Admin in ADMIN_GUILD_ID
  const memberRes = await dispatch({
    method: 'GET',
    path: `/api/billing/status?guildId=${ADMIN_GUILD_ID}`,
    headers: createAuthHeaders('sess_member_1'),
  });
  assert.equal(memberRes.status, 403, `Expected 403 for non-admin user, got ${memberRes.status}`);

  // Non-admin guild in admin's session
  const nonAdminCheckout = await dispatch({
    method: 'POST',
    path: '/api/billing/checkout',
    headers: createAuthHeaders('sess_admin_1'),
    jsonBody: { guildId: NON_ADMIN_GUILD_ID, billingCycle: 'monthly' },
  });
  assert.equal(nonAdminCheckout.status, 403, `Expected 403 for guild without Manage Guild, got ${nonAdminCheckout.status}`);

  // Verify HttpOnly; Secure; SameSite=Lax; Path=/ cookie flags
  const cookieHeaders = new Map();
  const fakeRes = {
    getHeader: (n) => cookieHeaders.get(n.toLowerCase()),
    setHeader: (n, v) => cookieHeaders.set(n.toLowerCase(), v),
  };
  setCookie(fakeRes, 'fa_test', 'val', { maxAge: 60 });
  const setCookieVal = cookieHeaders.get('set-cookie')?.[0] || '';
  assert.match(setCookieVal, /HttpOnly/i);
  assert.match(setCookieVal, /Secure/i);
  assert.match(setCookieVal, /SameSite=Lax/i);
  assert.match(setCookieVal, /Path=\//i);
});

// ---------------------------------------------------------------------------
// 6. SQL Injection & Prototype Pollution Blocked
// ---------------------------------------------------------------------------
await runCheck('6. SQL Injection & Prototype Pollution Blocked', async () => {
  const sqliRes = await dispatch({
    method: 'GET',
    path: `/api/billing/status?guildId=${encodeURIComponent("111111111111111111' OR '1'='1")}`,
    headers: createAuthHeaders('sess_admin_1'),
  });
  assert.equal(sqliRes.status, 400, `Expected 400 for SQLi guildId parameter, got ${sqliRes.status}`);

  // Prototype pollution attempt in JSON body
  const protoPayload = '{"guildId":"111111111111111111","billingCycle":"monthly","__proto__":{"polluted":true},"constructor":{"prototype":{"hacked":true}}}';
  const protoRes = await dispatch({
    method: 'POST',
    path: '/api/billing/checkout',
    headers: createAuthHeaders('sess_admin_1'),
    rawBody: protoPayload,
  });
  assert.equal(({}).polluted, undefined, 'Object.prototype must not be polluted via __proto__');
  assert.equal(({}).hacked, undefined, 'Object.prototype must not be polluted via constructor.prototype');
  assert.ok([200, 400, 503].includes(protoRes.status));
});

const failed = results.filter((r) => !r.pass);
console.log(`\nSecurity Suite Summary: ${results.length - failed.length}/${results.length} passed`);
if (failed.length > 0) {
  process.exit(1);
}
