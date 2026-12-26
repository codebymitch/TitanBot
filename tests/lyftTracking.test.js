import test from 'node:test';
import assert from 'node:assert/strict';
import { ButtonStyle, PermissionFlagsBits } from 'discord.js';
import buttons from '../src/interactions/buttons/gleemart/gleemart.js';
import modal from '../src/interactions/modals/gleemart/lyftTracking.js';
import { bookWithTracking, trackingUrl } from '../src/services/gleemart/lyftTracking.js';

const link = 'https://ride.lyft.com/rsl?token=example-only';
const paid = '2026-01-01T00:00:00.000Z';
const revision = String(Date.parse(paid));
function fixture() {
  const ticket = {
    userId: '222222222222222222',
    status: 'payment_confirmed',
    paymentConfirmedAt: paid,
    quote: { ok: true, amount: 40, total: 20, discountPercent: 50 },
  };
  const state = { lyftTickets: { ride: ticket } };
  const db = new Map([['gleemart:g:state', state]]);
  const posts = [];
  const i = {
    guild: { id: 'g' },
    guildId: 'g',
    channelId: 'ride',
    user: { id: '111111111111111111' },
    member: { permissions: { has: (p) => p === PermissionFlagsBits.ManageChannels } },
    reply: (p) => p.content,
    showModal: (m) => m.toJSON(),
    deferReply: async () => {},
    editReply: (p) => p,
    fields: { getTextInputValue: () => link },
    channel: {
      send: async (p) => {
        posts.push(p);
        return { id: 'receipt' };
      },
    },
  };
  return { i, client: { db }, posts, ticket };
}

test('Mark Booked opens a required tracking field without booking or charging', async () => {
  const { i, client, ticket, posts } = fixture();
  const button = buttons.find((b) => b.name === 'lyft_booked');
  const data = await button.execute(i, client);
  assert.equal(data.custom_id, modal.name + ':' + revision);
  assert.equal(data.components[0].components[0].required, true);
  assert.equal(ticket.status, 'payment_confirmed');
  assert.equal(posts.length, 0);
  ticket.status = 'awaiting_payment';
  assert.match(await button.execute(i, client), /Confirm/);
  i.member.permissions.has = () => false;
  let denial;
  i.reply = (p) => {
    denial = p.content;
  };
  await button.execute(i, client);
  assert.match(denial, /Only staff/);
  assert.match(await modal.execute(i, client, [revision]), /Only staff/);
});

test('invalid links and stale forms do not transition or post', async () => {
  const { i, client, ticket, posts } = fixture();
  assert.equal(trackingUrl(' ' + link + ' '), link);
  for (const raw of [
    '',
    'http://ride.lyft.com/rsl?token=x',
    link.replace('.com', '.com.example.org'),
    link.replace('ride.lyft.com', 'evil.org@ride.lyft.com'),
    link + ' text',
    link + 'a'.repeat(512),
    'https://ride.lyft.com/',
    'https://ride.lyft.com/rsl?token=',
  ]) {
    assert.equal(trackingUrl(raw), null);
  }
  i.fields.getTextInputValue = () => 'https://example.org';
  assert.match(await modal.execute(i, client, [revision]), /HTTPS/);
  assert.equal(await bookWithTracking(i, client, link, 'stale'), null);
  ticket.status = 'closed';
  assert.equal(await bookWithTracking(i, client, link, revision), null);
  assert.equal(posts.length, 0);
});

test('failed delivery remains retryable, concurrent submits post one ticket receipt', async () => {
  const { i, client, ticket, posts } = fixture();
  const send = i.channel.send;
  i.channel.send = async () => {
    throw Error('offline');
  };
  const submit = () => bookWithTracking(i, client, link, revision);
  await assert.rejects(submit(), /offline/);
  assert.equal(ticket.status, 'payment_confirmed');
  i.channel.send = send;
  const winners = (await Promise.all([submit(), submit()])).filter(Boolean);
  assert.equal(winners.length, 1);
  assert.equal(winners[0].trackingMessageId, 'receipt');
  assert.equal(winners[0].status, 'awaiting_vouch');
  assert.ok(!JSON.stringify(winners[0]).includes(link));
  assert.equal(posts.length, 1);
  const row = posts[0].components[0].toJSON().components;
  assert.equal(row[0].style, ButtonStyle.Link);
  assert.equal(row[0].url, link);
  assert.deepEqual(
    row.map((b) => b.label),
    ['Track', '⭐ Leave Review', 'Show Land'],
  );
  assert.deepEqual(
    row.slice(1).map((b) => b.custom_id),
    ['vouch_request', 'show_land:lyft'],
  );
});

test(
  'paid tracking submission creates one fee and keeps link out of logs',
  { skip: !process.env.COMMISSION_PGLITE },
  async (t) => {
    const { PGlite } = await import('@electric-sql/pglite');
    const { pgDb } = await import('../src/utils/postgresDatabase.js');
    const { commissionTables } = await import('../src/utils/database/commissionTables.js');
    const pg = new PGlite();
    const original = pgDb.pool;
    t.after(async () => {
      pgDb.pool = original;
      await pg.close();
    });
    const pool = { query: (...args) => pg.query(...args), connect: async () => pool, release() {} };
    pgDb.pool = pool;
    for (const sql of commissionTables) await pg.query(sql);
    await pg.query("INSERT INTO gm_commission_settings VALUES ('g','ledger','role')");
    const { i, client, posts } = fixture();
    i.guild.ownerId = '333333333333333333';
    i.member.roles = { cache: new Set(['role']) };
    const logs = [];
    i.guild.channels = {
      fetch: async () => ({
        isTextBased: () => true,
        send: async (p) => {
          logs.push(p);
          return { id: 'msg' };
        },
      }),
    };
    client.db.get('gleemart:g:state').channels = { proof: 'proof', lyftLogs: 'logs' };
    await modal.execute(i, client, [revision]);
    assert.match(await modal.execute(i, client, [revision]), /already booked/);
    assert.equal(posts.length, 1);
    assert.equal(logs.length, 3);
    assert.ok(!JSON.stringify(logs).includes(link));
    const { rows } = await pg.query('SELECT staff,due FROM gm_commissions');
    assert.deepEqual(rows, [{ staff: i.user.id, due: 500 }]);
  },
);
