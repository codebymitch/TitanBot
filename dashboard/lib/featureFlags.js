// dashboard/lib/featureFlags.js — Runtime feature flags (synced with src/config/featureFlags.js)

function parseBoolEnv(val, defaultVal = true) {
  if (val === undefined || val === null || val === '') return defaultVal;
  const norm = String(val).trim().toLowerCase();
  if (['false', '0', 'no', 'off'].includes(norm)) return false;
  if (['true', '1', 'yes', 'on'].includes(norm)) return true;
  return defaultVal;
}

export const featureFlags = {
  seasonalPromoEnabled: parseBoolEnv(process.env.FEATURE_SEASONAL_PROMO, true),
  seasonalPromoCode: process.env.SEASONAL_PROMO_CODE || 'FOUNDING20',
  seasonalPromoBadge:
    process.env.SEASONAL_PROMO_BADGE ||
    '🎉 Founding Server Offer: Lock in 20% off Yearly + Free Auto-Scaling Grace Period',
  seasonalPromoEndsAt: process.env.SEASONAL_PROMO_ENDS_AT || null,
  autoScaleTierEnabled: parseBoolEnv(process.env.FEATURE_AUTO_SCALE_TIER, true),
  gracePeriodDays: Math.max(1, Number.parseInt(process.env.PREMIUM_GRACE_DAYS || '7', 10) || 7),
  discordEntitlementsEnabled: parseBoolEnv(process.env.FEATURE_DISCORD_ENTITLEMENTS, true),
  razorpayEnabled: parseBoolEnv(process.env.FEATURE_RAZORPAY, true),
  stripeEnabled: parseBoolEnv(process.env.FEATURE_STRIPE, true),
};

export function getPublicFeatureFlags() {
  return {
    seasonalPromoEnabled: featureFlags.seasonalPromoEnabled,
    seasonalPromoCode: featureFlags.seasonalPromoCode,
    seasonalPromoBadge: featureFlags.seasonalPromoBadge,
    seasonalPromoEndsAt: featureFlags.seasonalPromoEndsAt,
    autoScaleTierEnabled: featureFlags.autoScaleTierEnabled,
    gracePeriodDays: featureFlags.gracePeriodDays,
    discordEntitlementsEnabled: featureFlags.discordEntitlementsEnabled,
  };
}

export const FEATURE_FLAGS = featureFlags;

