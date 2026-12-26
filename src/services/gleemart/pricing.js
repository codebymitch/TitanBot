import { PRICING } from './config.js';

/** Discounts replace rather than stack; VIP rewards are separate from checkout. */
export function quote({ service, amount, isVip = false, isBooster = false }) {
  const rules = PRICING[service];
  if (!rules || typeof rules !== 'object') throw new Error(`Unknown service: ${service}`);
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt <= 0) return { ok: false, reason: 'invalid', message: 'Enter a valid amount greater than $0.' };
  const amountCents = Math.round(amt * 100);
  const discountPercent = isVip ? PRICING.vipDiscountPercent : (isBooster ? PRICING.boosterDiscountPercent : rules.discountPercent);
  const discountCents = Math.round(amountCents * discountPercent / 100);
  const eligible = amountCents >= Math.round(rules.minimum * 100);
  const result = { ok: eligible, service, label: rules.label, amount: amountCents / 100,
    minimum: rules.minimum, allowance: 0, discountPercent, discount: discountCents / 100,
    total: (amountCents - discountCents) / 100,
    tier: isVip ? 'VIP' : isBooster ? 'Booster' : 'Regular' };
  if (!eligible) { result.reason = 'below_minimum'; result.message = `${rules.label} minimum is $${rules.minimum}.`; }
  return result;
}
