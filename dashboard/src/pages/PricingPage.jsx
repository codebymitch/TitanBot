import React, { useEffect, useState } from 'react';
import { ArrowLeft, Crown } from 'lucide-react';
import { apiRequest } from '../api';
import PricingUi, { detectRecommendedTier } from '../components/PricingUi';

export default function PricingPage({
  session = null,
  onBack,
  onOpenServerPremium,
  onLogin,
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
      <header className="fa-public-pricing-nav">
        <button type="button" className="sapphire-ghost-btn" onClick={onBack}>
          <ArrowLeft size={15} />
          <span>Back</span>
        </button>

        <div className="fa-public-pricing-brand">
          <img src="/assets/fallenangel-wings.webp" alt="Fallen Angel" width={24} height={24} />
          <span>FallenAngel Pro</span>
        </div>

        <button
          type="button"
          className="sapphire-gold-btn btn-3d"
          onClick={() => {
            if (activeGuild && onOpenServerPremium) {
              onOpenServerPremium(activeGuild);
            } else {
              onLogin?.();
            }
          }}
        >
          <Crown size={15} />
          <span>{activeGuild ? 'Open Server Billing' : 'Dashboard Login'}</span>
        </button>
      </header>

      <main className="fa-public-pricing-main">
        <div className="fa-public-pricing-hero">
          <span className="fa-pro-crown-badge">
            <Crown size={13} /> Per-Server Pricing
          </span>
          <h1>Simple, transparent plans that scale with your server</h1>
          <p>
            Enjoy our generous Free Plan forever — upgrade individual servers anytime with UPI, GPay, Apple Pay, PayPal, or Cards.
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
          onUpgradeClick={() => {
            if (activeGuild && onOpenServerPremium) {
              onOpenServerPremium(activeGuild);
            } else {
              onLogin?.();
            }
          }}
        />
      </main>
    </div>
  );
}
