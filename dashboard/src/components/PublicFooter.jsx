import React from 'react';

export default function PublicFooter({ onNavigate }) {
  const go = (e, path) => {
    if (onNavigate) {
      e.preventDefault();
      onNavigate(path);
    }
  };

  return (
    <footer className="fa-footer">
      <div className="fa-footer-top">
        <div className="fa-footer-left">
          <div className="fa-footer-brand">
            <span className="fa-brand-badge">
              <img
                src="/assets/fallenangel-wings.webp"
                alt="Fallen Angel"
                width={22}
                height={22}
                className="fa-brand-icon"
              />
            </span>
            <span>Fallen Angel</span>
          </div>
          <p className="fa-footer-tagline">
            All-in-one Discord server architect, balanced Auto-Mod, 3D Voice Arcade, and Per-Server Pro studio.
          </p>
          <span className="fa-footer-status">
            <span className="fa-footer-status-dot" aria-hidden="true" />
            <span>All systems operational</span>
          </span>
        </div>

        <div className="fa-footer-cols">
          <div className="fa-footer-col">
            <h4>Product</h4>
            <ul>
              <li><a href="/" onClick={(e) => go(e, '/')}>Home</a></li>
              <li><a href="/about" onClick={(e) => go(e, '/about')}>About</a></li>
              <li><a href="/status" onClick={(e) => go(e, '/status')}>Status</a></li>
              <li><a href="/pricing" onClick={(e) => go(e, '/pricing')}>Pricing</a></li>
              <li><a href="/docs" onClick={(e) => go(e, '/docs')}>Docs</a></li>
            </ul>
          </div>

          <div className="fa-footer-col">
            <h4>Resources</h4>
            <ul>
              <li><a href="/servers" onClick={(e) => go(e, '/servers')}>Dashboard</a></li>
              <li><a href="https://discord.com" target="_blank" rel="noreferrer">Support Server</a></li>
              <li><a href="/activity">Voice Arcade</a></li>
            </ul>
          </div>
        </div>
      </div>

      <div className="fa-footer-legal">
        <div className="fa-footer-legal-inner">
          <span className="fa-footer-copy">© 2027 Fallen Angel. All rights reserved.</span>
          <div className="fa-footer-legal-links">
            <a href="/terms" onClick={(e) => go(e, '/terms')}>Terms of Service</a>
            <a href="/privacy" onClick={(e) => go(e, '/privacy')}>Privacy Policy</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
