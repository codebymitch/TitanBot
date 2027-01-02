import React, { useState } from 'react';
import { RotateCcw, Sparkles, Zap } from 'lucide-react';

const SCOPE_COPY = {
  all: 'Build Fallen Angel’s standard categories, channels, Support Staff role, live member counter, Rules (4 stacked embeds), and Emerald Ticket panel in one click.',
  tickets: 'Deploy Fallen Angel’s signature Emerald green 🎟️ Support Tickets panel or restore default ticket embed formatting.',
  rules: 'Load and deploy Fallen Angel’s official 4-embed Server Rules stack or run the complete 1-click server setup.',
  'reaction-roles': 'Apply Fallen Angel’s default Ping Roles template or run full 1-click server setup with channels & roles.',
  welcome: 'Restore Fallen Angel’s official Welcome, Goodbye, and Boost embed copy or run the full 1-click server setup.',
  automod: 'Apply Fallen Angel’s recommended Auto-Mod safety thresholds or run the complete 1-click server setup.',
};

export default function OneClickSetupBanner({ scope = 'all', runAction, reloadBundle, onApplied }) {
  const [busy, setBusy] = useState(null);

  if (typeof runAction !== 'function') return null;

  async function handleRunSetup() {
    if (busy) return;
    setBusy('setup');
    try {
      const res = await runAction(
        'run-one-click-setup',
        { mode: 'full' },
        '⚡ Fallen Angel 1-Click Server Setup applied to Discord'
      );
      if (res && onApplied) onApplied('setup', res);
      await reloadBundle?.();
    } finally {
      setBusy(null);
    }
  }

  async function handleApplyDefaults() {
    if (busy) return;
    setBusy('defaults');
    try {
      const res = await runAction(
        'apply-fallen-angel-defaults',
        { scope, deployPanels: true },
        'Applied Fallen Angel default templates & panels'
      );
      if (res && onApplied) onApplied('defaults', res);
      await reloadBundle?.();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fa-setup-banner">
      <div className="fa-setup-banner-copy">
        <div className="fa-setup-banner-icon" aria-hidden="true">
          <Zap size={18} strokeWidth={2} />
        </div>
        <div>
          <h3>⚡ 1-Click Bot Setup &amp; Defaults</h3>
          <p>{SCOPE_COPY[scope] || SCOPE_COPY.all}</p>
        </div>
      </div>
      <div className="fa-setup-banner-actions">
        <button
          type="button"
          className="sapphire-blue-btn sapphire-3d-btn"
          disabled={Boolean(busy)}
          onClick={handleRunSetup}
        >
          <Sparkles size={14} strokeWidth={2} />
          <span>{busy === 'setup' ? 'Setting Up Discord...' : 'Run 1-Click Server Setup'}</span>
        </button>
        <button
          type="button"
          className="sapphire-ghost-btn"
          disabled={Boolean(busy)}
          onClick={handleApplyDefaults}
        >
          <RotateCcw size={14} strokeWidth={2} />
          <span>{busy === 'defaults' ? 'Applying...' : 'Apply Fallen Angel Defaults'}</span>
        </button>
      </div>
    </div>
  );
}
