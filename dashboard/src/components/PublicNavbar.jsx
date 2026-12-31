import React from 'react';
import { ArrowUpRight } from 'lucide-react';

export default function PublicNavbar({
  active = 'home',
  onNavigate,
  onDashboard,
}) {
  const link = (key, label, path) => (
    <a
      href={path}
      className={`fa-nav-link ${active === key ? 'is-active' : ''}`}
      onClick={(e) => {
        if (onNavigate) {
          e.preventDefault();
          onNavigate(path);
        }
      }}
    >
      {label}
    </a>
  );

  return (
    <header className="fa-nav fa-nav-visible fa-nav-top fa-public-sticky-nav">
      <div className="fa-nav-inner">
        <a
          className="fa-brand"
          href="/"
          onClick={(e) => {
            if (onNavigate) {
              e.preventDefault();
              onNavigate('/');
            }
          }}
          aria-label="Fallen Angel home"
        >
          <span className="fa-brand-badge">
            <img
              src="/assets/fallenangel-wings.webp"
              alt="Fallen Angel emblem"
              width={24}
              height={24}
              className="fa-brand-icon"
            />
          </span>
          <span className="fa-brand-wordmark">Fallen Angel</span>
        </a>

        <nav className="fa-nav-links" aria-label="Primary navigation">
          {link('home', 'Home', '/')}
          {link('about', 'About', '/about')}
          {link('status', 'Status', '/status')}
          {link('pricing', 'Pricing', '/pricing')}
          {link('docs', 'Docs', '/docs')}
        </nav>

        <div className="fa-nav-actions">
          <button
            type="button"
            className="fa-nav-cta btn-3d"
            onClick={onDashboard}
          >
            <span>Open Dashboard</span>
            <ArrowUpRight size={15} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
