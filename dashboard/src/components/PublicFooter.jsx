import React from 'react';

export default function PublicFooter({ onNavigate }) {
  const go = (e, path) => {
    if (onNavigate) {
      e.preventDefault();
      onNavigate(path);
    }
  };

  return (
    <footer className="fa-footer-3col">
      <div className="fa-footer-3col-inner">
        <div className="fa-footer-col">
          <div className="fa-footer-brand">
            <img src="/assets/fallenangel-wings.webp" alt="Fallen Angel" width={24} height={24} />
            <span>FALLEN ANGEL</span>
          </div>
          <p className="fa-footer-tagline">
            All-in-one Discord server architect, balanced Auto-Mod, 3D Voice Arcade, Economy, and Per-Server Pro studio.
          </p>
          <span className="fa-status">
            <span className="fa-status-dot" aria-hidden="true" />
            SYSTEM ONLINE
          </span>
        </div>

        <div className="fa-footer-col">
          <h4>Product</h4>
          <ul>
            <li><a href="/" onClick={(e) => go(e, '/')}>Home</a></li>
            <li><a href="/about" onClick={(e) => go(e, '/about')}>About</a></li>
            <li><a href="/status" onClick={(e) => go(e, '/status')}>Live Status</a></li>
            <li><a href="/pricing" onClick={(e) => go(e, '/pricing')}>Pricing &amp; Quests</a></li>
          </ul>
        </div>

        <div className="fa-footer-col">
          <h4>Documentation &amp; Legal</h4>
          <ul>
            <li><a href="/docs" onClick={(e) => go(e, '/docs')}>Documentation</a></li>
            <li><a href="/docs/pro-billing" onClick={(e) => go(e, '/docs/pro-billing')}>Pro Quests &amp; Billing Guide</a></li>
            <li><a href="/terms" onClick={(e) => go(e, '/terms')}>Terms of Service</a></li>
            <li><a href="/privacy" onClick={(e) => go(e, '/privacy')}>Privacy Policy</a></li>
            <li><a href="/commands.json" target="_blank" rel="noreferrer">commands.json</a></li>
          </ul>
        </div>
      </div>

      <div className="fa-footer-bottom">
        <span>© 2026 FALLEN ANGEL · BUILT FOR DISCORD COMMUNITIES</span>
      </div>
    </footer>
  );
}
