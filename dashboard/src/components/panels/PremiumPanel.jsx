import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ExternalLink,
  Gift,
  Instagram,
  Loader2,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Star,
  Ticket,
} from 'lucide-react';
import { apiRequest } from '../../api';
import {
  GoldCrownIcon,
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

function formatRemainingDays(ms) {
  const days = Math.max(1, Math.ceil((Number(ms) || 0) / 86_400_000));
  return `${days} day${days === 1 ? '' : 's'}`;
}

export default function PremiumPanel({
  server,
  user = null,
  bundle,
  reloadBundle,
  addToast,
  onOpenProCustomization,
}) {
  const guildId = server?.id;
  const memberCount = Number(bundle?.metadata?.guild?.memberCount || 0);
  const recommendedTier = detectRecommendedTier(memberCount);
  const initialEntitlement = bundle?.entitlement || { isPro: false, tier: 'free', status: 'free' };

  const [billingCycle, setBillingCycle] = useState('monthly');
  const [currency, setCurrency] = useState(bundle?.entitlement?.currency || 'USD');
  const [selectedTier, setSelectedTier] = useState(recommendedTier);
  const [plansData, setPlansData] = useState(null);
  const [entitlement, setEntitlement] = useState(initialEntitlement);
  const [upgrading, setUpgrading] = useState(false);
  const [prorating, setProrating] = useState(false);
  const [checkoutBanner, setCheckoutBanner] = useState(null);

  // Free Quests State
  const [instaHandle, setInstaHandle] = useState(bundle?.entitlement?.instagramUsername || '');
  const [verifyingInsta, setVerifyingInsta] = useState(false);
  const [claimingTopgg, setClaimingTopgg] = useState(false);
  const [claimingMilestone, setClaimingMilestone] = useState(false);
  const [dropCode, setDropCode] = useState('');
  const [redeemingCode, setRedeemingCode] = useState(false);
  const [paymentUnavailable, setPaymentUnavailable] = useState(false);

  // Bot Owner Private Audit Panel State
  const isBotOwner = Boolean(user?.isBotOwner);
  const [auditData, setAuditData] = useState(null);
  const [pausingHandle, setPausingHandle] = useState('');
  const [newCodeForm, setNewCodeForm] = useState({ code: '', durationDays: 7, maxUses: 25 });
  const [creatingCode, setCreatingCode] = useState(false);

  const notifyError = useCallback(
    (title, errOrMessage) => {
      const msg = typeof errOrMessage === 'string' ? errOrMessage : errOrMessage?.message || 'Please try again.';
      addToast?.({
        type: 'error',
        title,
        message: msg,
        dedupeKey: `prem-err:${title}`,
      });
    },
    [addToast]
  );

  useEffect(() => {
    setEntitlement(bundle?.entitlement || { isPro: false, tier: 'free', status: 'free' });
    setSelectedTier(detectRecommendedTier(bundle?.metadata?.guild?.memberCount || 0));
    if (bundle?.entitlement?.instagramUsername) {
      setInstaHandle(bundle.entitlement.instagramUsername);
    }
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
        if (res.plans.paymentAvailability && !res.plans.paymentAvailability.available) {
          setPaymentUnavailable(true);
        }
        if (!explicitCurr && res.plans.currency) {
          setCurrency(res.plans.currency);
        }
      }
      return res;
    } catch {
      return null;
    }
  }, [guildId]);

  const loadOwnerAudit = useCallback(async () => {
    if (!isBotOwner) return;
    const data = await apiRequest('/api/admin/pro-audit', { timeoutMs: 6000 }).catch(() => null);
    if (data) setAuditData(data);
  }, [isBotOwner]);

  useEffect(() => {
    if (!guildId) return;
    fetchPlansAndStatus();
    loadOwnerAudit();
  }, [guildId, fetchPlansAndStatus, loadOwnerAudit]);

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
          message: `Verified ${String(statusRes.entitlement.tier || 'pro').toUpperCase()} tier unlocked for ${server.name}.`,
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
          message: 'Your payment provider webhook is taking a moment. Click Refresh above.',
        });
      }
    };

    poll();
    return () => {
      stopped = true;
    };
  }, [guildId, server?.name, fetchPlansAndStatus, reloadBundle]);

  async function launchCheckout(endpoint, body) {
    const res = await apiRequest(endpoint, { method: 'POST', body, timeoutMs: 12000 });
    const order = res?.checkout || res?.upgrade;
    if (!order) throw new Error('Failed to create checkout session.');

    if (order.mode === 'stripe_redirect' && order.checkoutUrl) {
      window.location.href = order.checkoutUrl;
      return;
    }

    if (order.mode === 'razorpay_order') {
      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) throw new Error('Could not load Razorpay Checkout SDK.');
      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amountMinor,
        currency: order.currency,
        name: 'FallenAngel Pro',
        description: `${server?.name || 'Discord Server'} • ${order.tierName || order.targetTierName} Plan`,
        order_id: order.orderId,
        theme: { color: '#2563EB' },
        handler: () => {
          window.history.replaceState({}, '', `/dashboard/${encodeURIComponent(guildId)}/premium?checkout=success`);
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
          ondismiss: () => addToast?.({ type: 'info', title: 'Checkout closed', message: 'No changes applied.' }),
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
      if (err?.status === 503 || err?.data?.available === false || String(err?.message || '').toLowerCase().includes('temporarily unavailable')) {
        setPaymentUnavailable(true);
      } else {
        notifyError('Checkout Unavailable', err);
      }
    } finally {
      setUpgrading(false);
    }
  }

  async function handleProratedUpgrade() {
    if (!guildId) return;
    setProrating(true);
    try {
      await launchCheckout('/api/billing/upgrade-tier', { guildId, currency });
    } catch (err) {
      if (err?.status === 503 || err?.data?.available === false || String(err?.message || '').toLowerCase().includes('temporarily unavailable')) {
        setPaymentUnavailable(true);
      } else {
        notifyError('Upgrade Could Not Start', err);
      }
    } finally {
      setProrating(false);
    }
  }

  async function handleVerifyInstagram(e) {
    e.preventDefault();
    if (!instaHandle.trim()) return notifyError('Instagram Handle Required', 'Enter your Instagram @username first.');
    setVerifyingInsta(true);
    try {
      const res = await apiRequest(`/api/guilds/${guildId}/quests/instagram`, {
        method: 'POST',
        body: { instagramUsername: instaHandle.trim() },
      });
      if (res?.entitlement) setEntitlement(res.entitlement);
      addToast?.({
        type: 'success',
        title: res?.resumed ? 'Pro Resumed!' : 'Instagram Quest Completed!',
        message: res?.resumed
          ? `Resumed with ${res.daysRemaining} day(s) remaining.`
          : 'Unlocked +7 Days of Fallen Angel Pro.',
      });
      await reloadBundle?.();
      loadOwnerAudit();
    } catch (err) {
      notifyError('Instagram Quest Failed', err);
    } finally {
      setVerifyingInsta(false);
    }
  }

  async function handleClaimTopgg() {
    setClaimingTopgg(true);
    try {
      const res = await apiRequest('/api/billing/quests/topgg', {
        method: 'POST',
        body: { guildId, starRating: 5, reviewConfirmed: true },
      });
      if (res?.verified === false || res?.ok === false) {
        addToast?.({
          type: 'error',
          title: 'Top.gg Vote Verification',
          message:
            res?.message ||
            'Top.gg vote verification is being finalized—use an Instagram Drop Code or Member Milestone for now!',
        });
        return;
      }
      if (res?.entitlement) setEntitlement(res.entitlement);
      addToast?.({
        type: 'success',
        title: 'Top.gg Reward Claimed!',
        message: 'Added +7 Days of Fallen Angel Pro to this server.',
      });
      await reloadBundle?.();
    } catch (err) {
      notifyError('Top.gg Quest Failed', err);
    } finally {
      setClaimingTopgg(false);
    }
  }

  async function handleClaimMilestone() {
    setClaimingMilestone(true);
    try {
      const res = await apiRequest(`/api/guilds/${guildId}/quests/milestone`, { method: 'POST', body: {} });
      if (res?.entitlement) setEntitlement(res.entitlement);
      addToast?.({
        type: 'success',
        title: 'Milestone Reward Claimed!',
        message: 'Added +14 Days of Fallen Angel Pro for hitting 50+ members.',
      });
      await reloadBundle?.();
    } catch (err) {
      notifyError('Milestone Not Ready', err);
    } finally {
      setClaimingMilestone(false);
    }
  }

  async function handleRedeemCode(e) {
    e.preventDefault();
    if (!dropCode.trim()) return notifyError('Drop Code Required', 'Enter a drop code (e.g. ANGEL50).');
    setRedeemingCode(true);
    try {
      const res = await apiRequest(`/api/guilds/${guildId}/quests/redeem`, {
        method: 'POST',
        body: { code: dropCode.trim() },
      });
      if (res?.entitlement) setEntitlement(res.entitlement);
      setDropCode('');
      addToast?.({
        type: 'success',
        title: `Redeemed ${res.code}!`,
        message: `Added +${res.durationDays} days of Fallen Angel Pro.`,
      });
      await reloadBundle?.();
    } catch (err) {
      notifyError('Could Not Redeem Code', err);
    } finally {
      setRedeemingCode(false);
    }
  }

  async function handleOwnerPauseInsta(handle) {
    setPausingHandle(handle);
    try {
      const res = await apiRequest('/api/admin/pause-insta', {
        method: 'POST',
        body: { instagramUsername: handle },
      });
      addToast?.({
        type: 'success',
        title: `Paused @${res.instagramUsername}`,
        message: `Saved ${res.daysLeft} day(s) remaining and notified server owner.`,
      });
      await loadOwnerAudit();
      if (String(res.guildId) === String(guildId)) {
        await reloadBundle?.();
      }
    } catch (err) {
      notifyError('Could Not Pause Handle', err);
    } finally {
      setPausingHandle('');
    }
  }

  async function handleCreateDropCode(e) {
    e.preventDefault();
    setCreatingCode(true);
    try {
      const res = await apiRequest('/api/admin/create-code', {
        method: 'POST',
        body: {
          code: newCodeForm.code.trim(),
          durationDays: Number(newCodeForm.durationDays) || 7,
          maxUses: Number(newCodeForm.maxUses) || 25,
          expiresInDays: 30,
        },
      });
      setNewCodeForm({ code: '', durationDays: 7, maxUses: 25 });
      addToast?.({
        type: 'success',
        title: `Drop Code ${res.code} Created`,
        message: `+${res.durationDays} days • ${res.maxUses} max uses`,
      });
      await loadOwnerAudit();
    } catch (err) {
      notifyError('Could Not Create Drop Code', err);
    } finally {
      setCreatingCode(false);
    }
  }

  const isPaused = entitlement?.status === 'paused';
  const isPro = Boolean(entitlement?.isPro);

  return (
    <div className="sapphire-panel-stack fa-stack">
      <ModuleHeader
        icon={GoldCrownIcon}
        title="FallenAngel Pro"
        description="Unlock Fallen Angel Pro free with Instagram, Top.gg & Member Milestones—or subscribe per-server with UPI, GPay, Apple Pay, PayPal, or Cards."
        docsSlug="pro-billing"
        rightSlot={
          <button
            type="button"
            className="sapphire-icon-btn"
            title="Refresh plans & server entitlement"
            aria-label="Refresh plans & server entitlement"
            onClick={async () => {
              await fetchPlansAndStatus(currency);
              await reloadBundle?.();
            }}
          >
            <RefreshCw size={15} strokeWidth={2.2} />
          </button>
        }
      />

      {isPaused && (
        <div className="fa-grace-banner" role="alert">
          <div className="fa-grace-copy">
            <PauseCircle size={18} style={{ color: '#F5C418', flexShrink: 0 }} />
            <div>
              <strong>
                Fallen Angel Pro Paused — {formatRemainingDays(entitlement.remainingMs)} Saved!
              </strong>
              <p>
                {entitlement.pauseReason || 'Linked Instagram account unfollowed.'} Re-follow Fallen Angel on Instagram and click{' '}
                <b>Resume Remaining Days</b> below to restore your exact unused time immediately.
              </p>
            </div>
          </div>
        </div>
      )}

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
              </p>
            </div>
          </div>
          <button
            type="button"
            className="sapphire-blue-btn btn-3d"
            disabled={prorating}
            onClick={handleProratedUpgrade}
          >
            <Sparkles size={15} />
            <span>{prorating ? 'Calculating Proration...' : '1-Click Prorated Upgrade'}</span>
          </button>
        </div>
      )}

      {/* Free Quests Section */}
      <SettingsCard
        title="Unlock Pro Free — Community Quests"
        description="Earn full per-server Pro days without a credit card. Pausing preserves every unused millisecond."
        action={
          <div className="fa-quest-head-actions">
            {isPro && onOpenProCustomization && (
              <button
                type="button"
                className="sapphire-ghost-btn fa-quest-btn"
                onClick={onOpenProCustomization}
              >
                <GoldCrownIcon size={14} />
                <span>Pro Customization</span>
              </button>
            )}
            <span className={`fa-plan-cap-pill ${isPro ? 'is-pro' : ''}`}>
              {isPro && entitlement?.expiresAt
                ? `Pro Active • ${formatRemainingDays(entitlement.remainingMs)} left`
                : isPaused
                  ? `Paused • ${formatRemainingDays(entitlement.remainingMs)} saved`
                  : 'Free Tier Active'}
            </span>
          </div>
        }
      >
        <SettingRow
          className="fa-quest-row"
          title="1. Instagram Follow Quest (+7 Days Pro)"
          description={
            isPaused
              ? `Paused with ${formatRemainingDays(entitlement.remainingMs)} saved. Follow back and verify to resume.`
              : 'Follow @fallenangel.bot on Instagram and link your handle (1 server per handle).'
          }
        >
          <form onSubmit={handleVerifyInstagram} className="fa-quest-inline-form">
            <input
              type="text"
              className="sapphire-input fa-quest-input"
              value={instaHandle}
              onChange={(e) => setInstaHandle(e.target.value)}
              placeholder="@username"
              maxLength={40}
            />
            <button type="submit" className="sapphire-blue-btn btn-3d fa-quest-btn" disabled={verifyingInsta}>
              {isPaused ? <PlayCircle size={15} /> : <Instagram size={15} />}
              <span>
                {verifyingInsta
                  ? 'Checking...'
                  : isPaused
                    ? `Resume (${formatRemainingDays(entitlement.remainingMs)})`
                    : 'Verify Follow'}
              </span>
            </button>
          </form>
        </SettingRow>

        <SettingRow
          className="fa-quest-row"
          title="2. Top.gg Vote & 4–5★ Review Quest (+7 Days Pro)"
          description="Vote for Fallen Angel on Top.gg and leave a 4–5 star review to add +7 days cleanly."
        >
          <div className="fa-quest-inline-form">
            <a
              href="https://top.gg"
              target="_blank"
              rel="noopener noreferrer"
              className="sapphire-ghost-btn fa-quest-btn"
            >
              <span>Vote on Top.gg</span>
              <ExternalLink size={14} />
            </a>
            <button
              type="button"
              className="sapphire-blue-btn btn-3d fa-quest-btn"
              disabled={claimingTopgg}
              onClick={handleClaimTopgg}
            >
              <Star size={14} />
              <span>{claimingTopgg ? 'Verifying...' : 'Claim +7 Days'}</span>
            </button>
          </div>
        </SettingRow>

        <SettingRow
          className="fa-quest-row"
          title="3. Server Growth Milestone (+14 Days Pro)"
          description={`Reach 50+ members in ${server?.name || 'your server'} to unlock a free 14-day Pro reward (${Math.min(memberCount, 50)} / 50 members).`}
        >
          {entitlement?.milestone50Claimed ? (
            <span className="fa-quest-status-pill is-claimed">
              <CheckCircle2 size={14} />
              <span>Milestone Claimed</span>
            </span>
          ) : memberCount >= 50 ? (
            <button
              type="button"
              className="sapphire-blue-btn btn-3d fa-quest-btn"
              disabled={claimingMilestone}
              onClick={handleClaimMilestone}
            >
              <Award size={15} />
              <span>{claimingMilestone ? 'Claiming...' : 'Claim +14 Days'}</span>
            </button>
          ) : (
            <span className="fa-quest-status-pill">
              <span>{memberCount} / 50 Members</span>
            </span>
          )}
        </SettingRow>

        <SettingRow
          className="fa-quest-row"
          title="4. Instagram Secret Drop Code"
          description="Catch limited drop codes on Instagram Stories/Reels (e.g. ANGEL50) or use /redeem in Discord."
        >
          <form onSubmit={handleRedeemCode} className="fa-quest-inline-form">
            <input
              type="text"
              className="sapphire-input fa-quest-input"
              value={dropCode}
              onChange={(e) => setDropCode(e.target.value.toUpperCase())}
              placeholder="ANGEL50"
              maxLength={40}
            />
            <button type="submit" className="sapphire-blue-btn btn-3d fa-quest-btn" disabled={redeemingCode}>
              <Ticket size={15} />
              <span>{redeemingCode ? 'Redeeming...' : 'Redeem Code'}</span>
            </button>
          </form>
        </SettingRow>
      </SettingsCard>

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
        showHelpLink={false}
        paymentUnavailable={paymentUnavailable}
      />

      {/* Private Bot Owner Audit Panel (Strictly hidden unless user.isBotOwner === true) */}
      {isBotOwner && (
        <SettingsCard
          title="Bot Owner Audit Panel — Instagram Unfollow Enforcement & Drop Codes"
          description="Visible exclusively to configured Bot Owners. Pause unfollowers while preserving exact unused milliseconds or mint Secret Drop Codes."
          action={<span className="fa-plan-cap-pill is-pro"><ShieldAlert size={12} /> Bot Owner Only</span>}
        >
          <SettingRow
            className="fa-quest-row"
            title="Create Secret Drop Code"
            description="Mint a limited-use promo code redeemable via /redeem or Dashboard."
          >
            <form onSubmit={handleCreateDropCode} className="fa-quest-inline-form">
              <input
                type="text"
                className="sapphire-input fa-quest-input"
                placeholder="ANGEL50"
                value={newCodeForm.code}
                onChange={(e) => setNewCodeForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                required
              />
              <input
                type="number"
                className="sapphire-input sapphire-number-input"
                min={1}
                max={365}
                value={newCodeForm.durationDays}
                onChange={(e) => setNewCodeForm((f) => ({ ...f, durationDays: e.target.value }))}
                title="Duration Days"
              />
              <input
                type="number"
                className="sapphire-input sapphire-number-input"
                min={1}
                max={10000}
                value={newCodeForm.maxUses}
                onChange={(e) => setNewCodeForm((f) => ({ ...f, maxUses: e.target.value }))}
                title="Max Uses"
              />
              <button type="submit" className="sapphire-blue-btn btn-3d fa-quest-btn" disabled={creatingCode}>
                <Gift size={14} />
                <span>{creatingCode ? 'Creating...' : 'Create Code'}</span>
              </button>
            </form>
          </SettingRow>

          <div style={{ padding: '18px 24px' }}>
            <h4 style={{ margin: '0 0 10px', color: '#FFFFFF', fontSize: 14.5 }}>
              Linked Instagram Handles ({auditData?.instagramLinks?.length || 0})
            </h4>
            {!auditData?.instagramLinks?.length ? (
              <p className="fa-muted" style={{ margin: 0, fontSize: 14 }}>No Instagram quest claims recorded yet.</p>
            ) : (
              <div className="fa-table-list">
                {auditData.instagramLinks.map((row) => {
                  const remMs = row.status === 'paused'
                    ? row.remainingMs
                    : Math.max(0, (row.expiresAt || 0) - Date.now());
                  return (
                    <div key={`${row.guildId}:${row.instagramUsername}`} className="fa-list-row">
                      <div>
                        <strong>@{row.instagramUsername} · Guild {row.guildId}</strong>
                        <small>
                          Status: {row.status} · {formatRemainingDays(remMs)} remaining
                        </small>
                      </div>
                      {row.status === 'active' && (
                        <button
                          type="button"
                          className="sapphire-ghost-btn fa-quest-btn"
                          disabled={pausingHandle === row.instagramUsername}
                          onClick={() => handleOwnerPauseInsta(row.instagramUsername)}
                        >
                          <PauseCircle size={14} />
                          <span>{pausingHandle === row.instagramUsername ? 'Pausing...' : 'Pause Unfollower'}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </SettingsCard>
      )}
    </div>
  );
}
