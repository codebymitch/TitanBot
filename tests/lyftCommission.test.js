import test from 'node:test';
import assert from 'node:assert/strict';
import { markBooked, recordBookedLyft } from '../src/services/gleemart/lyftCommission.js';
import { commissionTables } from '../src/utils/database/commissionTables.js';
import { balance } from '../src/services/gleemart/commissionLedger.js';
import { handle } from '../src/services/gleemart/commissions.js';

const actor = '222222222222222222';
const owner = '111111111111111111';
const ride = (amount = 40) => ({
  status: 'payment_confirmed',
  paymentConfirmedAt: new Date().toISOString(),
  paymentConfirmedBy: owner,
  quote: { ok: true, amount, total: amount / 2 },
});

test('Lyft booking needs current confirmed payment and cannot repeat', () => {
  for (const changes of [
    { status: 'cancelled' },
    { status: 'awaiting_payment' },
    { paymentConfirmedAt: null },
    { quote: { ok: false } },
  ]) {
    assert.equal(markBooked({ ...ride(), ...changes }, actor), null);
  }
  const ticket = ride();
  assert.equal(markBooked(ticket, actor).bookedBy, actor);
  assert.equal(ticket.status, 'awaiting_vouch');
  assert.equal(markBooked(ticket, owner), null);
});

test(
  'Lyft original tiers, staff attribution, replay, log recovery and owner settlement',
  { skip: !process.env.COMMISSION_PGLITE },
  async (t) => {
    const { PGlite } = await import('@electric-sql/pglite');
    const pg = new PGlite();
    t.after(() => pg.close());
    const pool = { query: (...args) => pg.query(...args), connect: async () => pool, release() {} };
    for (const sql of commissionTables) await pool.query(sql);
    let offline = false;
    const messages = [];
    const channel = {
      async send(p) {
        if (offline) throw Error('offline');
        messages.push(p);
        return { id: String(messages.length) };
      },
      messages: {
        async edit(id, p) {
          messages[Number(id) - 1] = p;
          return { id };
        },
      },
    };
    const guild = {
      id: 'guild',
      ownerId: owner,
      channels: {
        fetch: async (id) => {
          assert.equal(id, 'logs');
          return channel;
        },
      },
    };
    const i = { guild, user: { id: actor }, member: { roles: { cache: new Set(['role']) } }, channelId: '1' };
    const first = markBooked(ride(), actor);
    assert.match(await recordBookedLyft(i, pool, first), /setup/);
    await pool.query("INSERT INTO gm_commission_settings VALUES ('guild','logs','role')");
    assert.match(await recordBookedLyft({ ...i, member: null }, pool, first), /staff role/);
    assert.match(await recordBookedLyft(i, pool, markBooked(ride(14), actor)), /minimum/);
    assert.equal(messages.length, 0);
    for (const [id, amount, fee] of [
      ['1', 40, '5.00'],
      ['2', 25, '3.00'],
      ['3', 15, '1.50'],
    ]) {
      const ticket = markBooked(ride(amount), actor);
      i.channelId = id;
      if (id === '1') {
        offline = true;
        assert.match(await recordBookedLyft(i, pool, ticket), /saved/);
        offline = false;
      }
      for (let n = 0; n < 2; n++) assert.ok((await recordBookedLyft(i, pool, ticket)).endsWith('$' + fee));
    }
    assert.equal(messages.length, 3);
    assert.deepEqual(messages[0].allowedMentions.users, [owner, actor]);
    assert.match(messages[0].content, /LYFT-1/);
    assert.match(messages[0].content, /40\.00.*20\.00/);
    assert.equal(Number(await balance(pool, guild.id, actor)), 950);
    const args = messages[0].components[0].toJSON().components[0].custom_id.split(':').slice(1);
    const settle = (id) =>
      handle(
        {
          ...i,
          user: { id },
          message: { id: '1' },
          channelId: 'logs',
          deferReply: async () => {},
          editReply: (p) => p.content,
        },
        pool,
        null,
        args,
      );
    assert.match(await settle(actor), /owner/);
    assert.match(await settle(owner), /4\.50/);
    assert.match(await settle(owner), /Already/);
    assert.ok(messages[0].components[0].toJSON().components[0].disabled);
  },
);
