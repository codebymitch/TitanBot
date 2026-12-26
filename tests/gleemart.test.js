import test from 'node:test';
import assert from 'node:assert/strict';
import { quote } from '../src/services/gleemart/pricing.js';
import { addOneMonth, VIP_ROLE_ID } from '../src/services/gleemart/vip.js';
import { BOOSTER_ROLE_ID, isBooster } from '../src/services/gleemart/boosters.js';
import { LAYOUT, PRICING } from '../src/services/gleemart/config.js';
import { queueVipReward, redeemVipReward } from '../src/services/gleemart/rewards.js';

const vipUser = '1576000000000000001';
const staffUser = '1576000000000000002';
const ticket1 = '1576000000000000003';
const ticket2 = '1576000000000000004';

test('role IDs do not overlap', () => {
  assert.equal(VIP_ROLE_ID, '1576785008872657028');
  assert.equal(BOOSTER_ROLE_ID, '1284454953502376048');
  assert.notEqual(VIP_ROLE_ID, BOOSTER_ROLE_ID);
  assert.equal(isBooster({ roles: { cache: new Map([[BOOSTER_ROLE_ID, true]]) } }), true);
  assert.equal(isBooster({ roles: { cache: new Map([[VIP_ROLE_ID, true]]) } }), false);
});
test('service minimums and no maximum', () => {
  assert.equal(quote({ service: 'lyft', amount: 14.99 }).ok, false);
  assert.equal(quote({ service: 'lyft', amount: 15 }).ok, true);
  assert.equal(quote({ service: 'ubereats', amount: 29 }).ok, false);
  assert.equal(quote({ service: 'ubereats', amount: 30 }).ok, true);
  assert.equal(quote({ service: 'lyft', amount: 1e6 }).ok, true);
});
test('regular and VIP 50%, Booster 60%, no stacking', () => {
  for (const service of ['lyft', 'ubereats']) {
    assert.equal(quote({ service, amount: 100 }).total, 50);
    assert.equal(quote({ service, amount: 100, isVip: true }).total, 50);
    assert.equal(quote({ service, amount: 100, isBooster: true }).total, 40);
    assert.equal(quote({ service, amount: 100, isVip: true, isBooster: true }).total, 40);
    assert.equal(quote({ service, amount: 30.01, isBooster: true }).total, 12);
  }
  assert.equal(quote({ service: 'ubereats', amount: 29, isBooster: true }).ok, false);
  assert.equal(PRICING.vipRewardMaxUsd, 40);
});
test('one month expiry', () => {
  assert.equal(addOneMonth(new Date('2026-01-31T10:00:00Z')).toISOString(), '2026-02-28T10:00:00.000Z');
  assert.equal(addOneMonth(new Date('2026-12-15T10:00:00Z')).toISOString(), '2027-01-15T10:00:00.000Z');
});
test('layout has no Uber Eats entries', () => {
  assert.ok(!JSON.stringify(LAYOUT).toLowerCase().includes('uber'));
});
test('VIP rewards require completed payment and are redeemed only once', async () => {
  const store = new Map();
  const client = { db: {
    get: async (k) => store.get(k),
    set: async (k, v) => { store.set(k, structuredClone(v)); },
  } };
  store.set('gleemart:g1:state', { vip: { [vipUser]: { expiresAt: '2099-01-01T00:00:00Z' } } });
  assert.equal((await queueVipReward(client, 'g1', { service: 'ubereats', ticketId: ticket1, userId: vipUser, completedAt: '2026-12-02T01:00:00Z' })).kind, 'ineligible');
  const order = { service: 'ubereats', ticketId: ticket1, userId: vipUser, paymentConfirmedAt: '2026-12-02T00:00:00Z', completedAt: '2026-12-02T01:00:00Z' };
  assert.equal((await queueVipReward(client, 'g1', order)).kind, 'created');
  assert.equal((await queueVipReward(client, 'g1', order)).kind, 'already');
  const redemption = { service: 'ubereats', ticketId: ticket1, amount: 40, merchant: 'Partner merchant', authorization: 'merchant-001', staffId: staffUser };
  assert.equal((await redeemVipReward(client, 'g1', redemption)).kind, 'redeemed');
  assert.equal((await redeemVipReward(client, 'g1', { ...redemption, authorization: 'merchant-002' })).kind, 'already');
  assert.equal((await queueVipReward(client, 'g1', { ...order, ticketId: ticket2 })).kind, 'created');
  assert.equal((await redeemVipReward(client, 'g1', { ...redemption, ticketId: ticket2 })).kind, 'duplicate_reference');
  assert.equal((await redeemVipReward(client, 'g1', { ...redemption, ticketId: ticket2, amount: 40.01, authorization: 'merchant-003' })).kind, 'invalid');
  assert.equal((await redeemVipReward(client, 'g1', { ...redemption, ticketId: ticket2, amount: 39.99, authorization: 'merchant-004' })).kind, 'redeemed');
});
