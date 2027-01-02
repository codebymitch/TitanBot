import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api';
import PricingUi, { detectRecommendedTier } from '../components/PricingUi';
import PublicNavbar from '../components/PublicNavbar';
import PublicFooter from '../components/PublicFooter';
import { GoldCrownIcon } from '../components/UiPrimitives';

export default function PricingPage({
  session = null,
  onBack,
  onOpenServerPremium,
  onLogin,
  onNavigate,
  onDashboard,
}) {
  const [billingCycle, setBillingCycle] = useState('monthly');
  const [currency, setCurrency] = useState('USD');
  const [plansData, setPlansData] = useState(null);
  const [selectedGuildId, setSelectedGuildId] = useState('');
  const [selectedTier, setSelectedTier] = useState('mini');

  const manageableGuilds = (session?.guilds || []).filter((g) => g.canManage && g.installed);
  const activeGuild = manageableGuilds.find((g) => g.id === selectedGuildId) || manageableGuilds[0] || null;
  const memberCount = Number(activeGuild?.approximate_member_count || activeGuild?.memberCount || 0);
  const recommendedTier = detectRecommendedTier(memberCount);

  useEffect(() => {
    setSelectedTier(recommendedTier);
  }, [recommendedTier]);

  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const q = new URLSearchParams({ timezone: tz });
    apiRequest(`/api/billing/plans?${q.toString()}`, { timeoutMs: 6000 })
      .then((data) => {
        if (data) {
          setPlansData(data);
          if (data.currency) setCurrency(data.currency);
        }
      })
      .catch(() => {});
  }, []);

  async function handleCurrencyChange(nextCurr) {
    setCurrency(nextCurr);
    const data = await apiRequest(`/api/billing/plans?currency=${encodeURIComponent(nextCurr)}`, {
      timeoutMs: 6000,
    }).catch(() => null);
    if (data) setPlansData(data);
  }

  return (
    <div className="fa-public-pricing-shell">
      <PublicNavbar
        active="pricing"
        onNavigate={onNavigate || ((path) => path === '/' && onBack?.())}
        onDashboard={onDashboard || (() => (activeGuild && onOpenServerPremium ? onOpenServerPremium(activeGuild) : onLogin?.()))}
      />

      <main className="fa-public-pricing-main fa-public-page-content">
        <div className="fa-public-pricing-hero">
          <span className="fa-pro-crown-badge">
            <GoldCrownIcon size={13} /> Per-Server Pro &amp; Free Quests
          </span>
          <h1>Simple, transparent plans that scale with your server</h1>
          <p>
            Enjoy our generous Free Plan forever—or unlock Pro per server with Instagram, Top.gg, Milestones, Drop Codes, UPI, Apple Pay, PayPal, or Cards.
          </p>

          {manageableGuilds.length > 0 && (
            <div className="fa-public-guild-picker">
              <label htmlFor="pricing-guild-select">Previewing for server:</label>
              <select
                id="pricing-guild-select"
                className="sapphire-input"
                value={activeGuild?.id || ''}
                onChange={(e) => setSelectedGuildId(e.target.value)}
              >
                {manageableGuilds.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <PricingUi
          billingCycle={billingCycle}
          onBillingCycleChange={setBillingCycle}
          currency={currency}
          onCurrencyChange={handleCurrencyChange}
          selectedTier={selectedTier}
          onSelectTier={setSelectedTier}
          recommendedTier={recommendedTier}
          memberCount={memberCount}
          server={activeGuild}
          plansData={plansData}
          featureFlags={plansData?.featureFlags}
          ctaLabel={activeGuild ? `Upgrade ${activeGuild.name}` : 'Login with Discord to Upgrade'}
          paymentUnavailable={Boolean(plansData?.paymentAvailability && !plansData.paymentAvailability.available)}
          onUpgradeClick={() => {
            if (activeGuild && onOpenServerPremium) {
              onOpenServerPremium(activeGuild);
            } else {
              onLogin?.();
            }
          }}
        />
      </main>

      <PublicFooter onNavigate={onNavigate} />
    </div>
  );
}
