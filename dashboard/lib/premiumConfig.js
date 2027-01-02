// dashboard/lib/premiumConfig.js — Authoritative Free limits, Server brackets, and Currency pricing

export const FREE_PLAN_LIMITS = Object.freeze({
  customCommands: 25,
  reactionRolePanels: 5,
  rolesPerReactionPanel: 20,
  activeGiveaways: 3,
  transcriptRetentionDays: 30,
  xpMultiplier: 1,
  coinMultiplier: 1,
});

export const PRO_PLAN_LIMITS = Object.freeze({
  customCommands: null,
  reactionRolePanels: null,
  rolesPerReactionPanel: 25,
  activeGiveaways: null,
  transcriptRetentionDays: null,
  xpMultiplier: 2,
  coinMultiplier: 2,
});

export const SERVER_TIERS = Object.freeze([
  {
    id: 'mini',
    name: 'Mini',
    label: '< 1,000 members',
    shortRange: '<1k',
    minMembers: 0,
    maxMembers: 999,
    memberLimit: 1000,
    tagline: 'Cozy hangouts & creator squads',
  },
  {
    id: 'small',
    name: 'Small',
    label: '1,000 – 30,000 members',
    shortRange: '1k–30k',
    minMembers: 1000,
    maxMembers: 30000,
    memberLimit: 30000,
    tagline: 'Growing communities & gaming hubs',
  },
  {
    id: 'medium',
    name: 'Medium',
    label: '30,000 – 100,000 members',
    shortRange: '30k–100k',
    minMembers: 30001,
    maxMembers: 100000,
    memberLimit: 100000,
    tagline: 'Partnered & high-traffic servers',
  },
  {
    id: 'large',
    name: 'Large',
    label: '100,000+ members',
    shortRange: '100k+',
    minMembers: 100001,
    maxMembers: null,
    memberLimit: null,
    tagline: 'Massive flagship networks',
  },
]);

export const TIER_ORDER = Object.freeze(['free', 'mini', 'small', 'medium', 'large']);

export const PRICING_CATALOG = Object.freeze({
  INR: {
    code: 'INR',
    symbol: '₹',
    decimals: 0,
    provider: 'razorpay',
    tiers: {
      mini: { monthly: 149, baseMonthly: 199 },
      small: { monthly: 299, baseMonthly: 399 },
      medium: { monthly: 499, baseMonthly: 649 },
      large: { monthly: 799, baseMonthly: 999 },
    },
  },
  USD: {
    code: 'USD',
    symbol: '$',
    decimals: 2,
    provider: 'stripe',
    tiers: {
      mini: { monthly: 2.49, baseMonthly: 3.49 },
      small: { monthly: 4.99, baseMonthly: 6.49 },
      medium: { monthly: 7.99, baseMonthly: 9.99 },
      large: { monthly: 11.99, baseMonthly: 14.99 },
    },
  },
  EUR: {
    code: 'EUR',
    symbol: '€',
    decimals: 2,
    provider: 'stripe',
    tiers: {
      mini: { monthly: 2.29, baseMonthly: 3.19 },
      small: { monthly: 4.59, baseMonthly: 5.99 },
      medium: { monthly: 7.49, baseMonthly: 9.49 },
      large: { monthly: 10.99, baseMonthly: 13.99 },
    },
  },
  GBP: {
    code: 'GBP',
    symbol: '£',
    decimals: 2,
    provider: 'stripe',
    tiers: {
      mini: { monthly: 1.99, baseMonthly: 2.79 },
      small: { monthly: 3.99, baseMonthly: 5.19 },
      medium: { monthly: 6.49, baseMonthly: 7.99 },
      large: { monthly: 9.49, baseMonthly: 11.99 },
    },
  },
});

const EU_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU',
  'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
]);

export function detectCurrencyFromRequest(req, explicitCurrency = null, timezoneHint = null) {
  const validCurrencies = new Set(['INR', 'USD', 'EUR', 'GBP']);
  if (explicitCurrency && validCurrencies.has(String(explicitCurrency).toUpperCase())) {
    return String(explicitCurrency).toUpperCase();
  }

  const country = String(
    req?.headers?.['x-vercel-ip-country'] ||
    req?.headers?.['cf-ipcountry'] ||
    ''
  ).trim().toUpperCase();

  if (country === 'IN') return 'INR';
  if (country === 'GB' || country === 'UK') return 'GBP';
  if (EU_COUNTRIES.has(country)) return 'EUR';

  const tz = String(timezoneHint || req?.headers?.['x-timezone'] || '').trim();
  if (tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta') return 'INR';
  if (tz === 'Europe/London') return 'GBP';
  if (tz.startsWith('Europe/')) return 'EUR';

  return 'USD';
}

export function getTierById(tierId) {
  return SERVER_TIERS.find((t) => t.id === tierId) || SERVER_TIERS[0];
}

export function detectTierForMemberCount(memberCount = 0) {
  const count = Math.max(0, Number(memberCount) || 0);
  if (count < 1000) return 'mini';
  if (count <= 30000) return 'small';
  if (count <= 100000) return 'medium';
  return 'large';
}

export function compareTiers(tierA, tierB) {
  const idxA = TIER_ORDER.indexOf(String(tierA || 'free').toLowerCase());
  const idxB = TIER_ORDER.indexOf(String(tierB || 'free').toLowerCase());
  return idxA - idxB;
}

export function computeTierPricing(tierId, billingCycle = 'monthly', currencyCode = 'USD') {
  const currency = PRICING_CATALOG[String(currencyCode || 'USD').toUpperCase()] || PRICING_CATALOG.USD;
  const tier = getTierById(tierId);
  const priceDef = currency.tiers[tier.id] || currency.tiers.mini;
  const cycle = billingCycle === 'yearly' ? 'yearly' : 'monthly';
  const factor = 100;

  if (cycle === 'yearly') {
    const baseYearMajor = Number((priceDef.baseMonthly * 12).toFixed(currency.decimals));
    const discountedYearRaw = priceDef.monthly * 12 * 0.8;
    const activeYearMajor =
      currency.decimals === 0
        ? Math.round(discountedYearRaw)
        : Number(discountedYearRaw.toFixed(2));
    const effectiveMonthlyMajor =
      currency.decimals === 0
        ? Math.round(activeYearMajor / 12)
        : Number((activeYearMajor / 12).toFixed(2));

    return {
      tier: tier.id,
      billingCycle: cycle,
      currency: currency.code,
      symbol: currency.symbol,
      provider: currency.provider,
      activeMajor: activeYearMajor,
      baseMajor: baseYearMajor,
      effectiveMonthlyMajor,
      amountMinor: Math.round(activeYearMajor * factor),
      baseAmountMinor: Math.round(baseYearMajor * factor),
      discountPercent: 20,
    };
  }

  return {
    tier: tier.id,
    billingCycle: cycle,
    currency: currency.code,
    symbol: currency.symbol,
    provider: currency.provider,
    activeMajor: priceDef.monthly,
    baseMajor: priceDef.baseMonthly,
    effectiveMonthlyMajor: priceDef.monthly,
    amountMinor: Math.round(priceDef.monthly * factor),
    baseAmountMinor: Math.round(priceDef.baseMonthly * factor),
    discountPercent: 0,
  };
}

export function computeProratedUpgradeAmount({
  currentTier,
  targetTier,
  billingCycle = 'monthly',
  currency = 'USD',
  currentPeriodStart = null,
  currentPeriodEnd = null,
  nowMs = Date.now(),
}) {
  const currentPrice = computeTierPricing(currentTier, billingCycle, currency);
  const targetPrice = computeTierPricing(targetTier, billingCycle, currency);
  const fullDiffMinor = Math.max(0, targetPrice.amountMinor - currentPrice.amountMinor);
  if (fullDiffMinor === 0) {
    return {
      amountMinor: 0,
      currency: targetPrice.currency,
      remainingRatio: 0,
      currentPrice,
      targetPrice,
    };
  }

  const startMs = currentPeriodStart ? new Date(currentPeriodStart).getTime() : 0;
  const endMs = currentPeriodEnd ? new Date(currentPeriodEnd).getTime() : 0;
  let remainingRatio = 1;

  if (endMs > startMs && endMs > nowMs) {
    remainingRatio = Math.max(0.05, Math.min(1, (endMs - nowMs) / (endMs - startMs)));
  }

  const proratedMinor = Math.max(100, Math.round(fullDiffMinor * remainingRatio));
  return {
    amountMinor: proratedMinor,
    activeMajor: Number((proratedMinor / 100).toFixed(currency === 'INR' ? 0 : 2)),
    currency: targetPrice.currency,
    symbol: targetPrice.symbol,
    remainingRatio: Number(remainingRatio.toFixed(4)),
    currentPrice,
    targetPrice,
  };
}
