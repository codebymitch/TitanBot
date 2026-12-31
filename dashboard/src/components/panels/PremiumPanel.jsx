import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Crown,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../../api';
import {
  ColorPickerField,
  ErrorBanner,
  ModuleHeader,
  SettingRow,
  SettingsCard,
} from '../UiPrimitives';
import PricingUi, { detectRecommendedTier } from '../PricingUi';

function loadRazorpayScript() {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function PremiumPanel({ server, bundle, reloadBundle, addToast }) {
  const guildId = server?.id;
  const memberCount = Number(bundle?.metadata?.guild?.memberCount || 0);
  const recommendedTier = detectRecommendedTier(memberCount);
  const initialEntitlement = bundle?.entitlement || { isPro: false, tier: 'free' };

  const [billingCycle, setBillingCycle] = useState('monthly');
  const [currency, setCurrency] = useState(bundle?.entitlement?.currency || 'USD');
  const [selectedTier, setSelectedTier] = useState(recommendedTier);
  const [plansData, setPlansData] = useState(null);
  const [entitlement, setEntitlement] = useState(initialEntitlement);
  const [upgrading, setUpgrading] = useState(false);
  const [prorating, setProrating] = useState(false);
  const [checkoutBanner, setCheckoutBanner] = useState(null);
  const [error, setError] = useState(null);

  // Pro Studio: Per-Guild Bot Profile
  const [botNick, setBotNick] = useState(bundle?.guildConfig?.botProfile?.nick || '');
  const [botBio, setBotBio] = useState(bundle?.guildConfig?.botProfile?.bio || '');
  const [botAvatarDataUri, setBotAvatarDataUri] = useState('');
  const [savingBotProfile, setSavingBotProfile] = useState(false);

  // Pro Studio: Custom Welcome & Level-Up Card Art
  const [welcomeArtUrl, setWelcomeArtUrl] = useState(bundle?.guildConfig?.premiumCards?.welcomeCardArtUrl || '');
  const [levelArtUrl, setLevelArtUrl] = useState(bundle?.guildConfig?.premiumCards?.levelUpCardArtUrl || '');
  const [cardAccentColor, setCardAccentColor] = useState(bundle?.guildConfig?.premiumCards?.accentColor || '#2563EB');
  const [savingCards, setSavingCards] = useState(false);

  useEffect(() => {
    setEntitlement(bundle?.entitlement || { isPro: false, tier: 'free' });
    setSelectedTier(detectRecommendedTier(bundle?.metadata?.guild?.memberCount || 0));
    setBotNick(bundle?.guildConfig?.botProfile?.nick || '');
    setBotBio(bundle?.guildConfig?.botProfile?.bio || '');
    setWelcomeArtUrl(bundle?.guildConfig?.premiumCards?.welcomeCardArtUrl || '');
    setLevelArtUrl(bundle?.guildConfig?.premiumCards?.levelUpCardArtUrl || '');
    setCardAccentColor(bundle?.guildConfig?.premiumCards?.accentColor || '#2563EB');
  }, [bundle]);

  const fetchPlansAndStatus = useCallback(async (explicitCurr = null) => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      const q = new URLSearchParams({
        guildId,
        timezone: tz,
        ...(explicitCurr ? { currency: explicitCurr } : {}),
      });
      const res = await apiRequest(`/api/billing/status?${q.toString()}`, { timeoutMs: 8000 });
      if (res?.entitlement) setEntitlement(res.entitlement);
      if (res?.plans) {
        setPlansData(res.plans);
        if (!explicitCurr && res.plans.currency) {
          setCurrency(res.plans.currency);
        }
      }
      return res;
    } catch {
      return null;
    }
  }, [guildId]);

  useEffect(() => {
    if (!guildId) return;
    fetchPlansAndStatus();
  }, [guildId, fetchPlansAndStatus]);

  // Zero Redirect Trust: ?checkout=success ONLY polls GET /api/billing/status?guildId=...
  useEffect(() => {
    if (typeof window === 'undefined' || !guildId) return;
    const params = new URLSearchParams(window.location.search);
    const checkoutState = params.get('checkout');
    if (checkoutState === 'canceled') {
      setCheckoutBanner({
        type: 'info',
        title: 'Checkout canceled',
        message: 'No charges were made. Your current plan remains unchanged.',
      });
      return;
    }
    if (checkoutState !== 'success') return;

    let stopped = false;
    let attempts = 0;
    setCheckoutBanner({
      type: 'polling',
      title: 'Confirming verified payment webhook...',
      message: 'Polling server entitlement status securely from PostgreSQL.',
    });

    const poll = async () => {
      attempts += 1;
      const statusRes = await fetchPlansAndStatus();
      if (stopped) return;
      if (statusRes?.entitlement?.isPro && !statusRes?.entitlement?.inGracePeriod) {
        setCheckoutBanner({
          type: 'success',
          title: 'FallenAngel Pro is now active!',
          message: `Verified ${statusRes.entitlement.tier.toUpperCase()} tier unlocked for ${server.name}.`,
        });
        await reloadBundle?.();
        return;
      }
      if (attempts < 10) {
        setTimeout(poll, 2000);
      } else {
        setCheckoutBanner({
          type: 'info',
          title: 'Awaiting webhook confirmation',
          message: 'Your payment provider webhook is taking a moment. Click Refresh Status below.',
        });
      }
    };

    poll();
    return () => {
      stopped = true;
    };
  }, [guildId, server?.name, fetchPlansAndStatus, reloadBundle]);

  async function launchCheckout(endpoint, body) {
    setError(null);
    const res = await apiRequest(endpoint, {
      method: 'POST',
      body,
      timeoutMs: 12000,
    });

    const order = res?.checkout || res?.upgrade;
    if (!order) throw new Error('Failed to create checkout session.');

    if (order.mode === 'stripe_redirect' && order.checkoutUrl) {
      window.location.href = order.checkoutUrl;
      return;
    }

    if (order.mode === 'razorpay_order') {
      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error('Could not load Razorpay Checkout SDK.');
      }

      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amountMinor,
        currency: order.currency,
        name: 'FallenAngel Pro',
        description: `${server?.name || 'Discord Server'} • ${order.tierName || order.targetTierName} Plan`,
        order_id: order.orderId,
        theme: { color: '#2563EB' },
        handler: () => {
          // Never trust client callback alone; navigate with ?checkout=success so status polls webhook-verified DB state
          const nextUrl = `/dashboard/${encodeURIComponent(guildId)}/premium?checkout=success`;
          window.history.replaceState({}, '', nextUrl);
          setCheckoutBanner({
            type: 'polling',
            title: 'Payment submitted — verifying Razorpay webhook...',
            message: 'Waiting for HMAC-verified webhook unlock.',
          });
          setTimeout(async () => {
            await fetchPlansAndStatus();
            await reloadBundle?.();
          }, 1800);
        },
        modal: {
          ondismiss: () => {
            addToast?.({ type: 'info', title: 'Checkout closed', message: 'No changes applied.' });
          },
        },
      });
      rzp.open();
    }
  }

  async function handleUpgradeServer() {
    if (!guildId) return;
    setUpgrading(true);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      await launchCheckout('/api/billing/checkout', {
        guildId,
        billingCycle,
        currency,
        timezone: tz,
        autoScaleTier: true,
      });
    } catch (err) {
      setError(err.message || 'Unable to start checkout.');
    } finally {
      setUpgrading(false);
    }
  }

  async function handleProratedUpgrade() {
    if (!guildId) return;
    setProrating(true);
    try {
      await launchCheckout('/api/billing/upgrade-tier', {
        guildId,
        currency,
      });
    } catch (err) {
      setError(err.message || 'Unable to start prorated upgrade.');
    } finally {
      setProrating(false);
    }
  }

  function handleAvatarFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 400_000) {
      setError('Server bot avatar image must be under 400 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setBotAvatarDataUri(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function saveBotProfile() {
    setSavingBotProfile(true);
    setError(null);
    try {
      const payload = {
        nick: botNick.trim() || null,
        bio: botBio.trim() || null,
        ...(botAvatarDataUri ? { avatarDataUri: botAvatarDataUri } : {}),
      };
      await apiRequest(`/api/guilds/${guildId}/bot-profile`, {
        method: 'POST',
        body: payload,
        timeoutMs: 10000,
      });
      setBotAvatarDataUri('');
      addToast?.({ type: 'success', title: 'Bot Profile Updated', message: 'Discord server nickname, bio & avatar synced.' });
      await reloadBundle?.();
    } catch (err) {
      setError(err.message || 'Failed to update bot profile.');
    } finally {
      setSavingBotProfile(false);
    }
  }

  async function savePremiumCards() {
    setSavingCards(true);
    setError(null);
    try {
      await apiRequest(`/api/guilds/${guildId}/premium-cards`, {
        method: 'POST',
        body: {
          welcomeCardArtUrl: welcomeArtUrl.trim() || null,
          levelUpCardArtUrl: levelArtUrl.trim() || null,
          accentColor: cardAccentColor,
        },
        timeoutMs: 8000,
      });
      addToast?.({ type: 'success', title: 'Card Art Saved', message: 'Custom Welcome & Level-Up card art is live.' });
      await reloadBundle?.();
    } catch (err) {
      setError(err.message || 'Failed to save custom card art.');
    } finally {
      setSavingCards(false);
    }
  }

  return (
    <div className="sapphire-panel-stack">
      <ModuleHeader
        icon={Crown}
        title="FallenAngel Pro & Billing"
        description="Per-server Pro unlocks custom bot identity, unlimited commands & panels, custom card art, permanent transcripts, and 2× XP/Coin boosts."
        docsSlug="getting-started"
        actions={
          <button
            type="button"
            className="sapphire-ghost-btn"
            onClick={async () => {
              await fetchPlansAndStatus(currency);
              await reloadBundle?.();
            }}
          >
            <RefreshCw size={14} />
            <span>Refresh Status</span>
          </button>
        }
      />

      <ErrorBanner error={error} onRetry={() => setError(null)} />

      {checkoutBanner && (
        <div className={`fa-checkout-status-banner is-${checkoutBanner.type}`}>
          {checkoutBanner.type === 'polling' ? (
            <Loader2 size={18} className="fa-spin" />
          ) : (
            <CheckCircle2 size={18} />
          )}
          <div>
            <strong>{checkoutBanner.title}</strong>
            <p>{checkoutBanner.message}</p>
          </div>
        </div>
      )}

      {(entitlement?.inGracePeriod || entitlement?.graceExpired) && (
        <div className="fa-grace-banner" role="alert">
          <div className="fa-grace-copy">
            <AlertTriangle size={18} style={{ color: '#F5C418', flexShrink: 0 }} />
            <div>
              <strong>
                {entitlement.inGracePeriod
                  ? `7-Day Growth Grace Period Active (${entitlement.graceDaysRemaining} day${entitlement.graceDaysRemaining === 1 ? '' : 's'} remaining)`
                  : 'Server Bracket Exceeded — Grace Period Expired'}
              </strong>
              <p>
                {server?.name} reached {Number(memberCount).toLocaleString()} members and moved from{' '}
                <b>{entitlement.tier}</b> to <b>{entitlement.graceTargetTier || recommendedTier}</b>.
                Upgrade with a 1-click prorated charge so Pro never pauses.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="sapphire-gold-btn btn-3d"
            disabled={prorating}
            onClick={handleProratedUpgrade}
          >
            <Sparkles size={15} />
            <span>{prorating ? 'Calculating Proration...' : '1-Click Prorated Upgrade'}</span>
          </button>
        </div>
      )}

      <PricingUi
        billingCycle={billingCycle}
        onBillingCycleChange={setBillingCycle}
        currency={currency}
        onCurrencyChange={(nextCurr) => {
          setCurrency(nextCurr);
          fetchPlansAndStatus(nextCurr);
        }}
        selectedTier={selectedTier}
        onSelectTier={setSelectedTier}
        recommendedTier={recommendedTier}
        memberCount={memberCount}
        server={server}
        entitlement={entitlement}
        plansData={plansData}
        featureFlags={bundle?.featureFlags || plansData?.featureFlags}
        onUpgradeClick={handleUpgradeServer}
        upgrading={upgrading}
      />

      {/* Pro Studio Cards */}
      <SettingsCard
        title="Per-Server Bot Identity Studio"
        description="Customize FallenAngel's nickname, bio, and avatar exclusively inside this server via Discord PATCH /guilds/{guild.id}/members/@me."
        badge={entitlement?.isPro ? 'Pro Unlocked' : 'Pro Required'}
      >
        <SettingRow
          title="Server Bot Nickname"
          description="Displayed in member lists and message headers for this server only."
        >
          <input
            type="text"
            className="sapphire-input"
            maxLength={32}
            disabled={!entitlement?.isPro}
            value={botNick}
            onChange={(e) => setBotNick(e.target.value)}
            placeholder="e.g. FallenGuardian"
          />
        </SettingRow>

        <SettingRow
          title="Server Bot Bio"
          description="Custom server-specific bot About Me bio (up to 190 chars)."
        >
          <input
            type="text"
            className="sapphire-input"
            maxLength={190}
            disabled={!entitlement?.isPro}
            value={botBio}
            onChange={(e) => setBotBio(e.target.value)}
            placeholder="Custom automated concierge for this community"
          />
        </SettingRow>

        <SettingRow
          title="Server Bot Avatar"
          description="Upload a PNG/JPG/WebP/GIF avatar (< 400 KB) for this server."
        >
          <label className={`sapphire-ghost-btn ${!entitlement?.isPro ? 'is-disabled' : ''}`}>
            <Upload size={14} />
            <span>{botAvatarDataUri ? 'Image Ready' : 'Choose Avatar'}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              disabled={!entitlement?.isPro}
              onChange={handleAvatarFile}
              style={{ display: 'none' }}
            />
          </label>
        </SettingRow>

        <div className="fa-studio-actions">
          <button
            type="button"
            className="sapphire-blue-btn btn-3d"
            disabled={!entitlement?.isPro || savingBotProfile}
            onClick={saveBotProfile}
          >
            <Bot size={15} />
            <span>{savingBotProfile ? 'Syncing to Discord...' : 'Sync Server Bot Profile'}</span>
          </button>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Custom Welcome & Level-Up Card Art"
        description="Override default card backgrounds with custom HTTPS artwork and accent branding."
        badge={entitlement?.isPro ? 'Pro Unlocked' : 'Pro Required'}
      >
        <SettingRow
          title="Welcome Card Art URL"
          description="Direct HTTPS image URL rendered behind member avatars on join cards."
        >
          <input
            type="url"
            className="sapphire-input"
            disabled={!entitlement?.isPro}
            value={welcomeArtUrl}
            onChange={(e) => setWelcomeArtUrl(e.target.value)}
            placeholder="https://cdn.example.com/welcome-bg.png"
          />
        </SettingRow>

        <SettingRow
          title="Level-Up / Rank Card Art URL"
          description="Direct HTTPS image URL for /rank and level-up celebration cards."
        >
          <input
            type="url"
            className="sapphire-input"
            disabled={!entitlement?.isPro}
            value={levelArtUrl}
            onChange={(e) => setLevelArtUrl(e.target.value)}
            placeholder="https://cdn.example.com/level-bg.png"
          />
        </SettingRow>

        <SettingRow
          title="Card Accent Color"
          description="Primary highlight glow used across your server's custom card art."
        >
          <ColorPickerField
            label="Card accent color"
            value={cardAccentColor}
            disabled={!entitlement?.isPro}
            onChange={setCardAccentColor}
          />
        </SettingRow>

        <div className="fa-studio-actions">
          <button
            type="button"
            className="sapphire-blue-btn btn-3d"
            disabled={!entitlement?.isPro || savingCards}
            onClick={savePremiumCards}
          >
            <ImageIcon size={15} />
            <Save size={14} />
            <span>{savingCards ? 'Saving Card Art...' : 'Save Custom Card Art'}</span>
          </button>
        </div>
      </SettingsCard>
    </div>
  );
}
