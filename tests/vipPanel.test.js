import test from 'node:test';
import assert from 'node:assert/strict';
import { vipPanel, openVipTicket } from '../src/services/gleemart/vip.js';
import { quote } from '../src/services/gleemart/pricing.js';
import { ChannelType, ButtonStyle } from 'discord.js';

test('VIP panel and both quotes match', () => {
  const panel = vipPanel();
  assert.match(panel.embeds[0].toJSON().description, /70% off Uber Eats orders and Lyft rides/);
  const button = panel.components[0].toJSON().components[0];
  assert.equal(button.custom_id, 'vip_request');
  assert.equal(button.style, ButtonStyle.Success);
  for (const service of ['lyft', 'ubereats']) {
    for (const isBooster of [true, false]) {
      assert.equal(quote({ service, amount: 50, isVip: true, isBooster }).total, 15);
      assert.equal(quote({ service, amount: 50, isBooster }).total, isBooster ? 20 : 25);
    }
  }
});

test('double click opens one private thread and one pending payment', async () => {
  let state = { channels: { vip: 'panel', vipPayments: 'staff' } };
  const client = { db: { get: async () => state, set: async (_, s) => { state = s; } } };
  const created = [], members = [], posts = [];
  const panel = { threads: { create: async opts => {
    created.push(opts);
    return { id: '123', members: { add: async id => members.push(id) }, send: async () => {} };
  } } };
  const staff = { isTextBased: () => true, send: async p => { posts.push(p); return { id: '456' }; } };
  const guild = { id: 'guild', channels: { fetch: async id => ({ panel, staff })[id] } };
  const open = () => openVipTicket(client, guild, 'customer');
  for (const result of await Promise.all([open(), open()])) assert.match(result, /<#123>/);
  assert.equal(created.length, 1);
  assert.equal(created[0].type, ChannelType.PrivateThread);
  assert.equal(created[0].invitable, false);
  assert.deepEqual(members, ['customer']);
  assert.equal(posts.length, 1);
  assert.equal(Object.values(state.vipRequests)[0].status, 'pending');
  assert.equal(state.vip.customer, undefined);
});
