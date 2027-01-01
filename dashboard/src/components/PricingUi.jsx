import React, { useMemo } from 'react';
import { Check } from 'lucide-react';
import {
  SolidAwardIcon as Award,
  SolidCreditCardIcon as CreditCard,
  SolidShieldCheckIcon as ShieldCheck,
  SolidSmartphoneIcon as Smartphone,
  SolidSparklesIcon as Sparkles,
  SolidUsersIcon as Users,
  SolidZapIcon as Zap,
} from './SolidPublicIcons';
import { CustomSelect, GoldCrownIcon, SegmentedTabs } from './UiPrimitives';

const CURRENCY_OPTIONS = [
  { value: 'INR', label: 'INR (₹)' },
  { value: 'USD', label: 'USD ($)' },
  { value: 'EUR', label: 'EUR (€)' },
  { value: 'GBP', label: 'GBP (£)' },
];

const FALLBACK_CATALOG = {
  INR: {
    symbol: '₹',
    decimals: 0,
    tiers: {
      mini: { monthly: 149, baseMonthly: 199 },
      small: { monthly: 299, baseMonthly: 399 },
      medium: { monthly: 499, baseMonthly: 649 },
      large: { monthly: 799, baseMonthly: 999 },
    },
  },
  USD: {
    symbol: '$',
    decimals: 2,
    tiers: {
      mini: { monthly: 2.49, baseMonthly: 3.49 },
      small: { monthly: 4.99, baseMonthly: 6.49 },
      medium: { monthly: 7.99, baseMonthly: 9.99 },
      large: { monthly: 11.99, baseMonthly: 14.99 },
    },
  },
  EUR: {
    symbol: '€',
    decimals: 2,
    tiers: {
      mini: { monthly: 2.29, baseMonthly: 3.19 },
      small: { monthly: 4.59, baseMonthly: 5.99 },
      medium: { monthly: 7.49, baseMonthly: 9.49 },
      large: { monthly: 10.99, baseMonthly: 13.99 },
    },
  },
  GBP: {
    symbol: '£',
    decimals: 2,
    tiers: {
      mini: { monthly: 1.99, baseMonthly: 2.79 },
      small: { monthly: 3.99, baseMonthly: 5.19 },
      medium: { monthly: 6.49, baseMonthly: 7.99 },
      large: { monthly: 9.49, baseMonthly: 11.99 },
    },
  },
};

const TIER_DEFS = [
  { id: 'mini', name: 'Mini', range: '< 1k members', shortRange: '<1k', hint: 'Starter & creator squads' },
  { id: 'small', name: 'Small', range: '1k – 30k members', shortRange: '1k–30k', hint: 'Growing communities & gaming hubs' },
  { id: 'medium', name: 'Medium', range: '30k – 100k members', shortRange: '30k–100k', hint: 'Partnered & high-traffic guilds' },
  { id: 'large', name: 'Large', range: '100k+ members', shortRange: '100k+', hint: 'Flagship mega-communities' },
];

const PRO_PERKS = [
  'White-Label Bot Identity (Custom Nickname, Avatar, Bio & Live Status)',
  'AI Smart Auto-Mod & Ticket Auto-Helper (Scam/Toxic Detection + Instant FAQ Replies)',
  'Custom Card Studio (Welcome, Goodbye & Rank Card Backgrounds, Fonts & Accents)',
  'Scheduled Embeds & Social Feeds (YouTube, Twitch & Instagram Alerts)',
  'Voice XP, Custom Economy Branding & 2× Server XP/Coin Boost',
  'Permanent Ticket Transcripts & Audit Logs (1-Click HTML/PDF Export)',
];

const COMPARISON_ROWS = [
  {
    feature: 'Custom Commands (Prefix + Slash)',
    free: 'Up to 25 commands',
    pro: 'Unlimited custom commands',
  },
  {
    feature: 'Reaction Role Panels',
    free: '5 panels (up to 20 roles each)',
    pro: 'Unlimited panels (up to 25 roles each)',
  },
  {
    feature: 'Concurrent Active Giveaways',
    free: 'Up to 3 active giveaways',
    pro: 'Unlimited active giveaways',
  },
  {
    feature: 'Ticket Transcripts Retention',
    free: '30-Day Transcripts',
    pro: 'Permanent Cloud Transcripts & Logs',
  },
  {
    feature: 'Core Suite (/setup, Auto-Mod, Moderation, Economy/Crime/Casino)',
    free: '100% Free Forever',
    pro: '100% Included',
  },
  {
    feature: 'All 12+ Chat Mini-Games, Voice 3D/2D Arcade & Birthdays',
    free: '100% Free Forever',
    pro: '100% Included',
  },
  {
    feature: 'Leveling (6 Tiers + 5 Habit Roles) & 135+ App Emojis',
    free: '100% Free Forever',
    pro: 'Included + 2× XP & Coin Boost',
  },
  {
    feature: 'Per-Server Bot Nickname, Avatar & Bio',
    free: 'Default FallenAngel identity',
    pro: 'Full Custom Identity via Discord REST',
  },
  {
    feature: 'Welcome & Level-Up Card Art',
    free: 'Crisp Sapphire preset card',
    pro: 'Custom Card Art URL & Accent Color',
  },
];

export function detectRecommendedTier(memberCount = 0) {
  const c = Math.max(0, Number(memberCount) || 0);
  if (c < 1000) return 'mini';
  if (c <= 30000) return 'small';
  if (c <= 100000) return 'medium';
  return 'large';
}

function formatPrice(amount, currencyInfo) {
  if (currencyInfo.decimals === 0) {
    return `${currencyInfo.symbol}${Math.round(amount).toLocaleString()}`;
  }
  return `${currencyInfo.symbol}${Number(amount).toFixed(2)}`;
}

export default function PricingUi({
  billingCycle = 'monthly',
  onBillingCycleChange,
  currency = 'USD',
  onCurrencyChange,
  selectedTier = 'mini',
  onSelectTier,
  recommendedTier = 'mini',
  memberCount = 0,
  server = null,
  entitlement = null,
  plansData = null,
  featureFlags = {},
  onUpgradeClick,
  upgrading = false,
  ctaLabel = null,
  showHelpLink = true,
  paymentUnavailable: explicitUnavailable = false,
}) {
  const catalog = plansData?.catalog || FALLBACK_CATALOG;
  const currencyInfo = catalog[currency] || FALLBACK_CATALOG.USD;
  const activeTierDef = TIER_DEFS.find((t) => t.id === selectedTier) || TIER_DEFS[0];
  const availability = plansData?.paymentAvailability;
  const isGatewayConfigured = availability
    ? currency === 'INR'
      ? Boolean(availability.razorpay)
      : Boolean(availability.stripe)
    : true;
  const paymentUnavailable = Boolean(explicitUnavailable || (availability && !isGatewayConfigured));

  const getTierPriceView = useMemo(() => {
    return (tierId) => {
      const def = currencyInfo.tiers?.[tierId] || FALLBACK_CATALOG.USD.tiers.mini;
      if (billingCycle === 'yearly') {
        const effectiveMonthlyRaw = def.monthly * 0.8;
        const effectiveMonthly =
          currencyInfo.decimals === 0
            ? Math.round(effectiveMonthlyRaw)
            : Number(effectiveMonthlyRaw.toFixed(2));
        const yearlyTotal =
          currencyInfo.decimals === 0
            ? Math.round(def.monthly * 12 * 0.8)
            : Number((def.monthly * 12 * 0.8).toFixed(2));
        const yearlyBaseTotal =
          currencyInfo.decimals === 0
            ? Math.round(def.baseMonthly * 12)
            : Number((def.baseMonthly * 12).toFixed(2));
        return {
          baseStr: `${formatPrice(yearlyBaseTotal, currencyInfo)}/yr`,
          activeStr: `${formatPrice(yearlyTotal, currencyInfo)}`,
          cycleUnit: '/ year',
          pillStr: `${formatPrice(yearlyTotal, currencyInfo)}/yr`,
          monthlyEqStr: `${formatPrice(effectiveMonthly, currencyInfo)}/mo equivalent`,
          subNote: `Billed annually as ${formatPrice(yearlyTotal, currencyInfo)}/yr (Save 20%)`,
        };
      }
      return {
        baseStr: `${formatPrice(def.baseMonthly, currencyInfo)}/mo`,
        activeStr: `${formatPrice(def.monthly, currencyInfo)}`,
        cycleUnit: '/ mo',
        pillStr: `${formatPrice(def.monthly, currencyInfo)}/mo`,
        monthlyEqStr: null,
        subNote: 'Billed monthly • Cancel anytime',
      };
    };
  }, [billingCycle, currencyInfo]);

  const activePricing = getTierPriceView(activeTierDef.id);
  const promoEnabled = featureFlags?.seasonalPromoEnabled ?? featureFlags?.enableSeasonalPromo ?? true;
  const promoLabel =
    featureFlags?.seasonalPromoBadge ||
    featureFlags?.seasonalPromoLabel ||
    'Founding Server Offer: Lock in 20% off Yearly + Free Auto-Scaling Grace Period';

  const guildIcon = server?.icon
    ? `https://cdn.discordapp.com/icons/${server.id}/${server.icon}.png?size=64`
    : null;

  const isCurrentActiveTier = Boolean(
    entitlement?.isPro && String(entitlement?.tier || '').toLowerCase() === activeTierDef.id
  );

  return (
    <div className="fa-pricing-wrap">
      {promoEnabled && (
        <div className="fa-promo-banner" role="status">
          <Sparkles size={14} style={{ color: '#F5C418', flexShrink: 0 }} />
          <span>{promoLabel}</span>
        </div>
      )}

      {/* Top Controls Row: Unified Rounded Pill Switcher + Currency Switcher on same horizontal row */}
      <div className="fa-pricing-controls">
        <SegmentedTabs
          className="fa-pricing-cycle-pill"
          activeTab={billingCycle}
          onChange={onBillingCycleChange}
          tabs={[
            { key: 'monthly', label: 'Monthly' },
            { key: 'yearly', label: 'Yearly', count: '20% OFF' },
          ]}
        />

        <div className="fa-pricing-controls-right">
          <div className="fa-currency-select-wrap">
            <CustomSelect
              value={currency}
              onChange={(val) => val && onCurrencyChange?.(val)}
              options={CURRENCY_OPTIONS}
              allowClear={false}
              searchable={false}
              ariaLabel="Select billing currency"
            />
          </div>

          {showHelpLink && (
            <a
              href="/docs/pro-billing"
              className="sapphire-help-btn"
              aria-label="Read Pro & Quest Unlock guide"
              title="Pro Quests, Pause/Resume & Billing Guide"
            >
              ?
            </a>
          )}
        </div>
      </div>

      {/* Sapphire 2-Column Selector Card */}
      <div className="fa-pricing-grid">
        {/* Left Column: Member Bracket Selector */}
        <div className="fa-pricing-left">
          <div className="fa-pricing-col-head">
            <span className="fa-pricing-col-eyebrow">
              <Users size={13} /> Server Size Brackets
            </span>
            <h3>Choose or match your member count</h3>
          </div>

          <div className="fa-tier-stack">
            {TIER_DEFS.map((tier) => {
              const pv = getTierPriceView(tier.id);
              const isSelected = selectedTier === tier.id;
              const isRecommended = recommendedTier === tier.id;
              return (
                <button
                  key={tier.id}
                  type="button"
                  className={`fa-tier-option ${isSelected ? 'is-selected' : ''} ${isRecommended ? 'is-recommended' : ''}`}
                  onClick={() => onSelectTier?.(tier.id)}
                >
                  <div className="fa-tier-option-top">
                    <div className="fa-tier-name-row">
                      <span className="fa-tier-name">{tier.name}</span>
                      <span className="fa-tier-range">{tier.shortRange}</span>
                    </div>
                    <div className="fa-tier-price-pill">
                      <span className="fa-tier-price-base">{pv.baseStr}</span>
                      <span className="fa-tier-price-active">{pv.pillStr}</span>
                    </div>
                  </div>
                  <div className="fa-tier-option-meta">
                    <span>{tier.hint}</span>
                    {isRecommended && (
                      <span className="fa-tier-your-plan">
                        <GoldCrownIcon size={11} /> Your server&apos;s plan
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Column: Active Plan Perks + Server Footer + Checkout State */}
        <div className="fa-pricing-right">
          <div className="fa-pricing-right-top">
            <div className="fa-pricing-badge-row">
              <span className="fa-pro-crown-badge">
                <GoldCrownIcon size={13} /> FallenAngel Pro • {activeTierDef.name}
              </span>
              {recommendedTier !== activeTierDef.id && server && (
                <span className="fa-tier-match-note">
                  Server bracket: {TIER_DEFS.find((t) => t.id === recommendedTier)?.name} ({Number(memberCount || 0).toLocaleString()} members)
                </span>
              )}
            </div>

            <div className="fa-pricing-price-hero">
              <span className="fa-price-strike">{activePricing.baseStr}</span>
              <span className="fa-price-live">
                {activePricing.activeStr}
                <span className="fa-price-cycle-unit">{activePricing.cycleUnit}</span>
              </span>
            </div>
            {activePricing.monthlyEqStr && (
              <span className="fa-price-monthly-eq">{activePricing.monthlyEqStr}</span>
            )}
            <p className="fa-price-subnote">{activePricing.subNote}</p>
          </div>

          <ul className="fa-perks-list">
            {PRO_PERKS.map((perk) => (
              <li key={perk} className="fa-perk-item">
                <span className="fa-perk-check" aria-hidden="true">
                  <Check size={13} strokeWidth={3} />
                </span>
                <span>{perk}</span>
              </li>
            ))}
          </ul>

          <div className="fa-pricing-right-footer">
            <div className="fa-server-target-row">
              <div className="fa-server-target-id">
                <span className="fa-server-target-avatar">
                  {guildIcon ? (
                    <img src={guildIcon} alt="" />
                  ) : (
                    <span>{(server?.name || 'S').charAt(0).toUpperCase()}</span>
                  )}
                </span>
                <div>
                  <div className="fa-server-target-name">
                    {server?.name || 'Select a server in Dashboard'}
                  </div>
                  <div className="fa-server-target-members">
                    {server
                      ? `${Number(memberCount || 0).toLocaleString()} members • Auto-scale enabled`
                      : 'Sign in with Discord to upgrade a server'}
                  </div>
                </div>
              </div>
              {isCurrentActiveTier && (
                <span className="fa-active-pro-chip">
                  <Zap size={12} /> Active
                </span>
              )}
            </div>

            {paymentUnavailable ? (
              <div className="fa-payments-unavailable-box" role="status">
                <strong>Online Payments Temporarily Unavailable</strong>
                <p>
                  Direct card &amp; UPI billing is currently paused while payment gateways are being finalized. Use the Free Community Quests or an Instagram Drop Code above to unlock full Pro perks immediately!
                </p>
              </div>
            ) : (
              <button
                type="button"
                className="sapphire-blue-btn btn-3d fa-upgrade-cta"
                disabled={upgrading}
                onClick={onUpgradeClick}
              >
                <GoldCrownIcon size={16} />
                <span>
                  {upgrading
                    ? 'Opening Secure Checkout...'
                    : ctaLabel || (isCurrentActiveTier ? 'Pro Active on This Server' : 'Upgrade This Server')}
                </span>
              </button>
            )}

            <div className="fa-payment-badges" aria-label="Supported payment methods">
              <span className="fa-pay-pill">
                <Smartphone size={12} /> UPI • GPay
              </span>
              <span className="fa-pay-pill">Apple Pay</span>
              <span className="fa-pay-pill">PayPal</span>
              <span className="fa-pay-pill">
                <CreditCard size={12} /> Debit / Credit Cards
              </span>
            </div>
            <div className="fa-security-footnote">
              <ShieldCheck size={13} style={{ color: '#A1A1AA' }} />
              <span>Verified HMAC webhook provisioning • Discord App Subscriptions supported</span>
            </div>
          </div>
        </div>
      </div>

      {/* Generous Free vs. Pro Comparison Table */}
      <section className="fa-compare-section" aria-label="Free vs Pro Comparison">
        <div className="fa-compare-head">
          <div>
            <span className="fa-pricing-col-eyebrow">
              <Award size={13} /> Generous Free Forever Plan
            </span>
            <h3>Free vs. FallenAngel Pro</h3>
            <p>
              Core moderation, Auto-Mod, Economy, Crime, Casino, all 12+ Chat Mini-Games, 3D/2D Voice Arcade, Leveling, Birthdays &amp; 135+ App Emojis stay 100% Free.
            </p>
          </div>
        </div>

        <div className="fa-compare-table-wrap">
          <table className="fa-compare-table">
            <thead>
              <tr>
                <th>Feature</th>
                <th>Free Plan</th>
                <th className="is-pro-col">
                  <GoldCrownIcon size={14} /> FallenAngel Pro
                </th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.feature}>
                  <td className="fa-compare-feat">{row.feature}</td>
                  <td className="fa-compare-free">{row.free}</td>
                  <td className="fa-compare-pro">
                    <Check size={14} style={{ color: '#2563EB', flexShrink: 0 }} />
                    <span>{row.pro}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
