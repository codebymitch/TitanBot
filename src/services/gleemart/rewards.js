import { PRICING } from './config.js';
import { updateState } from './state.js';

const eligibleServices = new Set(['ubereats', 'lyft']);
const keyFor = (service, ticketId) => `${service}:${ticketId}`;

/**
 * Queue one eligibility record per completed, paid ticket. No cash, voucher
 * or merchant credit is created here: fulfillment requires an independently
 * authorized, merchant-funded reward reference supplied by staff.
 */
export async function queueVipReward(client, guildId, { service, ticketId, userId, paymentConfirmedAt, completedAt }) {
  if (!eligibleServices.has(service) || !/^\d+$/.test(String(ticketId)) ||
      !/^\d+$/.test(String(userId)) || !paymentConfirmedAt || !completedAt ||
      !Number.isFinite(Date.parse(paymentConfirmedAt)) || !Number.isFinite(Date.parse(completedAt)) ||
      Date.parse(completedAt) < Date.parse(paymentConfirmedAt)) {
    return { kind: 'ineligible', message: 'A completed, verified paid transaction is required.' };
  }
  return updateState(client, guildId, (s) => {
    const vip = s.vip?.[userId];
    if (!vip || Date.parse(vip.expiresAt) <= Date.parse(completedAt)) {
      return { kind: 'ineligible', message: 'No active paid VIP membership at completion.' };
    }
    s.vipRewards ||= {};
    const id = keyFor(service, ticketId);
    if (s.vipRewards[id]) return { kind: 'already', record: s.vipRewards[id] };
    const record = { id, service, ticketId: String(ticketId), userId: String(userId),
      status: 'pending_merchant_authorization', maxUsd: PRICING.vipRewardMaxUsd,
      paymentConfirmedAt, completedAt, createdAt: new Date().toISOString() };
    s.vipRewards[id] = record;
    return { kind: 'created', record };
  });
}

/**
 * Record a merchant-authorized reward once only. The staff member must have
 * verified merchant funding externally before supplying the authorization.
 * We do not claim to independently validate merchant references.
 */
export async function redeemVipReward(client, guildId, { service, ticketId, amount, merchant, authorization, staffId }) {
  const value = Number(amount);
  const issuer = String(merchant || '').trim();
  const reference = String(authorization || '').trim();
  if (!eligibleServices.has(service) || !/^\d+$/.test(String(ticketId)) ||
      !Number.isFinite(value) || value <= 0 || Math.abs(value * 100 - Math.round(value * 100)) > 1e-6 ||
      value > PRICING.vipRewardMaxUsd || issuer.length < 2 || reference.length < 5 ||
      !/^\d+$/.test(String(staffId))) {
    return { kind: 'invalid', message: 'Provide a valid ticket, authorized merchant, unique reference (5+ characters), and reward amount from $0.01 to $40.' };
  }
  return updateState(client, guildId, (s) => {
    const rewards = s.vipRewards || {};
    const record = rewards[keyFor(service, ticketId)];
    if (!record) return { kind: 'missing', message: 'No eligible completed paid VIP transaction for that service/ticket.' };
    if (record.status === 'redeemed') return { kind: 'already', message: 'This transaction already has a redeemed VIP reward.' };
    if (Object.values(rewards).some((r) => r.status === 'redeemed' &&
        r.merchant?.toLowerCase() === issuer.toLowerCase() &&
        r.authorization?.toLowerCase() === reference.toLowerCase())) {
      return { kind: 'duplicate_reference', message: 'This merchant authorization reference has already been redeemed.' };
    }
    Object.assign(record, {
      status: 'redeemed', amount: value, merchant: issuer, authorization: reference,
      redeemedBy: String(staffId), redeemedAt: new Date().toISOString(),
    });
    return { kind: 'redeemed', record: { ...record } };
  });
}
