import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  authorize,
  rate,
  cents,
  balance,
  locked,
  mutate,
} from '../src/services/gleemart/commissionLedger.js';
import { recordPlacedUber, notification, report, handle } from '../src/services/gleemart/commissions.js';
import { commissionTables } from '../src/utils/database/commissionTables.js';

test('tiers use integer cents including inclusive endpoints', () => {
  for (const [service, values] of Object.entries({
    uber: [
      [3000, 500],
      [5000, 500],
      [5001, 800],
    ],
    lyft: [
      [1500, 150],
      [2499, 150],
      [2500, 300],
      [3999, 300],
      [4000, 500],
    ],
  })) {
    assert.throws(() => rate(service, values[0][0] - 1));
    for (const [amount, fee] of values) assert.equal(rate(service, amount), fee);
  }
  for (const invalid of ['1e3', '0.001', '-1', 'NaN', '']) assert.throws(() => cents(invalid));
  assert.equal(cents('50.01'), 5001);
});

test('owner and self-service policies', () => {
  for (const op of ['setup', 'staff', 'leaderboard', 'adjust', 'summary', 'settle']) {
    assert.throws(() => authorize(op, false, true, true));
    authorize(op, true, false, false);
  }
  for (const op of ['record', 'balance', 'history']) {
    assert.throws(() => authorize(op, false, false, true));
    assert.throws(() => authorize(op, false, true, false));
    authorize(op, false, true, true);
  }
});

test('private notification addresses both users and closes on payment', () => {
  const row = {
    id: 1,
    reference: 'AB',
    staff: '222222222222222222',
    original: 5000,
    customer: 1000,
    fee: 500,
    due: 500,
    recorded_at: new Date(),
    service: 'uber',
  };
  const owner = '111111111111111111';
  const before = notification(row, 800, owner);
  assert.deepEqual(before.allowedMentions.users, [owner, row.staff]);
  assert.match(before.content, /\$8\.00/);
  const button = before.components[0].toJSON().components[0];
  assert.equal(button.style, 3);
  assert.equal(button.label, 'Commission Fee Confirmed');
  const after = notification({ ...row, paid_at: new Date(), paid_by: owner }, 300, owner);
  assert.equal(after.components[0].toJSON().components[0].disabled, true);
  assert.match(after.content, /\$3\.00/);
});

// Run with COMMISSION_PGLITE=1 after installing @electric-sql/pglite locally.
test(
  'persistent ledger, Discord actions, audit and duplicate protection',
  { skip: !process.env.COMMISSION_PGLITE },
  async (t) => {
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = await mkdtemp(join(tmpdir(), 'gm-commission-'));
    let pg = new PGlite(dir);
    t.after(async () => {
      await pg.close();
      await rm(dir, { recursive: true, force: true });
    });
    const pool = { query: (...a) => pg.query(...a), connect: async () => pool, release() {} };
    for (const sql of commissionTables) await pool.query(sql);
    const owner = '111111111111111111',
      staff = '222222222222222222';
    let current,
      sent = 0;
    const log = {
      id: 'log',
      send: async (p) => {
        current = p;
        return { id: String(++sent) };
      },
      messages: {
        edit: async (id, p) => {
          current = p;
          return { id };
        },
      },
    };
    const guild = {
      id: 'g',
      ownerId: owner,
      roles: { cache: new Set(['role']) },
      members: { me: { id: 'bot' } },
      channels: {
        fetch: async (id) =>
          id ? log : { find: (fn) => [{ name: 'Staff', type: 4, id: 'cat' }].find(fn), get: () => null },
        create: async (opts) => {
          assert.equal(opts.parent, 'cat');
          assert.ok(opts.permissionOverwrites[0].deny.length);
          return log;
        },
      },
    };
    const run = async (action, user, data = {}, args) =>
      handle(
        {
          guild,
          user: { id: user },
          id: data.request || 'req',
          member: { roles: { cache: new Set(['role']) } },
          channelId: 'log',
          message: { id: '1' },
          options: {
            getSubcommand: () => action,
            getString: (k) => data[k],
            getInteger: () => null,
            getRole: () => null,
            getUser: () => null,
          },
          deferReply: async () => {},
          editReply: (p) => p.content,
        },
        pool,
        { ticketStaffRoleId: 'role' },
        args,
      );
    assert.match(await run('setup', owner), /ready/);
    const order = { service: 'uber', reference: 'ref1', original: '50.01', customer: '5' };
    assert.match(await run('record', staff, order), /8\.00/);
    assert.equal(current.components[0].toJSON().components[0].custom_id, 'gmcommission:1:800');
    assert.match(await run('record', staff, { ...order, reference: 'REF1' }), /Duplicate/);
    assert.match(
      await run('record', staff, { ...order, reference: 'ref2', service: 'lyft', original: '25' }),
      /11\.00/,
    );
    const correction = { reference: 'ref1', delta: '-1.50', reason: 'Correction' };
    assert.match(await run('adjust', owner, correction), /9\.50/);
    assert.match(await run('adjust', owner, correction), /Duplicate/);
    assert.match(await run('adjust', owner, { ...correction, delta: '-9', request: 'other' }), /Negative/);
    assert.match(await run('settle', staff, {}, ['1', '650']), /owner/);
    assert.match(await run('settle', owner, {}, ['1', '800']), /Already/);
    assert.equal(Number(await balance(pool, 'g', staff)), 950);
    assert.equal(Number(await balance(pool, 'other', staff)), 0);
    assert.match(await run('settle', owner, {}, ['1', '650']), /Remaining balance \$3\.00/);
    assert.ok(current.components[0].toJSON().components[0].disabled);
    assert.match(await run('settle', owner, {}, ['1', '650']), /Already/);
    assert.equal(sent, 2);
    const send = log.send;
    log.send = async () => {
      throw new Error('Offline');
    };
    assert.match(await run('record', staff, { ...order, reference: 'retry' }), /Entry saved/);
    log.send = send;
    assert.match(await run('setup', owner), /ready/);
    assert.equal(sent, 3);
    assert.match(
      await run('adjust', owner, { reference: 'retry', delta: '-8', reason: 'Void', request: 'void' }),
      /Cleared/,
    );
    assert.ok(current.components[0].toJSON().components[0].disabled);
    await pg.close();
    pg = new PGlite(dir);
    for (const sql of commissionTables) await pool.query(sql);
    assert.equal(Number(await balance(pool, 'g', staff)), 300);
    assert.match(await report(pool, 'g', 'history', staff, 1), /Correction/);
    assert.match(await report(pool, 'g', 'summary'), /3\.00.*6\.50/);
    assert.match(await report(pool, 'g', 'leaderboard', null, 1), /3\.00/);
    const placement = {
      stage: 'order_placed',
      paymentConfirmedAt: new Date(),
      orderPlacedAt: new Date(),
      orderPlacedBy: staff,
      finalTotal: 50.01,
      customerTotal: 25.01,
    };
    const interaction = {
      guild,
      user: { id: staff },
      channelId: '12345',
      member: { roles: { cache: new Set(['role']) } },
    };
    const post = (changes = {}) => recordPlacedUber(interaction, pool, { ...placement, ...changes });
    assert.match(await post({ paymentConfirmedAt: null }), /needs review/);
    assert.match(await post({ stage: 'cancelled' }), /needs review/);
    assert.match(await post({ finalTotal: 29.99 }), /minimum/);
    assert.equal(sent, 3);
    assert.match(await post(), /UE-12345.*8\.00/);
    assert.match(current.content, /11\.00/);
    assert.match(current.content, /25\.01/);
    assert.match(await post(), /logged/);
    assert.equal(sent, 4);
    assert.equal(Number(await balance(pool, 'g', staff)), 1100);
    const paid = (await pool.query('SELECT * FROM gm_commissions WHERE id=1')).rows[0];
    assert.equal(paid.paid_by, owner);
    assert.ok(paid.paid_at);
    await assert.rejects(
      locked(pool, 'g', (db) => mutate(db, { action: 'settle', owner: false })),
      /owner/,
    );
  },
);
