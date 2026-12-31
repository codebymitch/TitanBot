import React, { useCallback, useEffect, useState } from 'react';
import { Activity, CheckCircle2, CreditCard, Database, Gamepad2, RefreshCw, Server, XCircle } from 'lucide-react';
import { apiRequest } from '../api';
import PublicNavbar from '../components/PublicNavbar';
import PublicFooter from '../components/PublicFooter';

export default function StatusPage({ onNavigate, onDashboard }) {
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [checkedAt, setCheckedAt] = useState(null);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest('/api/health', { timeoutMs: 6000 });
      setHealth(data);
      setCheckedAt(new Date().toLocaleTimeString());
    } catch {
      setHealth({ ok: false });
      setCheckedAt(new Date().toLocaleTimeString());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  const services = [
    {
      name: 'Web Dashboard & API Gateway',
      icon: Server,
      ok: Boolean(health?.ok),
      detail: health?.ok ? 'Responding cleanly via Vercel Edge + REST' : 'Checking connectivity...',
    },
    {
      name: 'Neon PostgreSQL Persistence',
      icon: Database,
      ok: Boolean(health?.databaseConnected),
      detail: health?.databaseConnected
        ? 'Connected & indexed (subscriptions, quests, transcripts)'
        : health?.databaseConfigured
          ? 'Configured — awaiting connection'
          : 'Database URL missing',
    },
    {
      name: 'Discord v10 REST & Activity SDK',
      icon: Gamepad2,
      ok: Boolean(health?.discordTokenConfigured),
      detail: health?.discordTokenConfigured
        ? 'Bot token & /api/token handshake active'
        : 'Bot REST token not configured',
    },
    {
      name: 'Billing Webhooks (Razorpay & Stripe)',
      icon: CreditCard,
      ok: Boolean(health?.billingConfigured?.razorpay || health?.billingConfigured?.stripe),
      detail: `Razorpay: ${health?.billingConfigured?.razorpay ? 'Ready' : 'Standby'} · Stripe: ${health?.billingConfigured?.stripe ? 'Ready' : 'Standby'}`,
    },
  ];

  return (
    <div className="fa-public-pricing-shell">
      <PublicNavbar active="status" onNavigate={onNavigate} onDashboard={onDashboard} />

      <main className="fa-public-pricing-main fa-public-page-content">
        <div className="fa-public-pricing-hero">
          <span className="fa-pro-crown-badge">
            <Activity size={13} /> Live Infrastructure Telemetry
          </span>
          <h1>System Status</h1>
          <p>
            Real-time health checks from <code>/api/health</code> across PostgreSQL, Discord REST, Payment Webhooks, and the 3D Voice Arcade.
          </p>
        </div>

        <div className="fa-status-summary-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {health?.ok ? (
              <CheckCircle2 size={20} style={{ color: '#34D399' }} />
            ) : (
              <XCircle size={20} style={{ color: '#F5C418' }} />
            )}
            <strong>{loading ? 'Checking live systems...' : health?.ok ? 'All Core Systems Operational' : 'Degraded or Offline'}</strong>
          </div>

          <button type="button" className="sapphire-ghost-btn" onClick={loadHealth} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'fa-spin' : ''} />
            <span>{checkedAt ? `Checked ${checkedAt}` : 'Refresh'}</span>
          </button>
        </div>

        <div className="fa-status-grid">
          {services.map((svc) => {
            const Icon = svc.icon;
            return (
              <div key={svc.name} className="fa-status-card">
                <div className="fa-status-card-top">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Icon size={18} style={{ color: '#60A5FA' }} />
                    <strong>{svc.name}</strong>
                  </div>
                  <span className={`fa-status-badge ${svc.ok ? 'is-up' : 'is-warn'}`}>
                    {svc.ok ? 'Operational' : 'Standby'}
                  </span>
                </div>
                <p>{svc.detail}</p>
              </div>
            );
          })}
        </div>
      </main>

      <PublicFooter onNavigate={onNavigate} />
    </div>
  );
}
