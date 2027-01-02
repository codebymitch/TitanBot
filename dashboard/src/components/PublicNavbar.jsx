import React, { useState } from 'react';
import { ArrowUpRight, Menu, X } from 'lucide-react';
import WeatherQuickSwitch from './WeatherQuickSwitch';

const NAV_ITEMS = [
  { key: 'home', label: 'Home', path: '/' },
  { key: 'about', label: 'About', path: '/about' },
  { key: 'status', label: 'Status', path: '/status' },
  { key: 'pricing', label: 'Pricing', path: '/pricing' },
  { key: 'docs', label: 'Docs', path: '/docs' },
];

export default function PublicNavbar({
  active = 'home',
  onNavigate,
  onDashboard,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLinkClick = (e, path) => {
    setMobileOpen(false);
    if (onNavigate) {
      e.preventDefault();
      onNavigate(path);
    }
  };

  return (
    <>
      <header className="fa-nav fa-nav-visible fa-nav-top fa-public-sticky-nav">
        <div className="fa-nav-inner">
          <a
            className="fa-brand"
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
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
            {NAV_ITEMS.map((item) => (
              <a
                key={item.key}
                href={item.path}
                className={`fa-nav-link ${active === item.key ? 'is-active' : ''}`}
                onClick={(e) => handleLinkClick(e, item.path)}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="fa-nav-actions">
            <WeatherQuickSwitch variant="icon" className="fa-nav-weather-desktop" />
            <button
              type="button"
              className="fa-nav-cta btn-3d"
              onClick={() => {
                setMobileOpen(false);
                onDashboard?.();
              }}
            >
              <span>Open Dashboard</span>
              <ArrowUpRight size={14} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="fa-mobile-menu-btn"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </header>

      {mobileOpen && (
        <>
          <div className="fa-mobile-drawer-backdrop" onClick={() => setMobileOpen(false)} />
          <nav className="fa-mobile-drawer" aria-label="Mobile navigation">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.key}
                href={item.path}
                className={`fa-mobile-drawer-link ${active === item.key ? 'is-active' : ''}`}
                onClick={(e) => handleLinkClick(e, item.path)}
              >
                <span>{item.label}</span>
                <ArrowUpRight size={14} />
              </a>
            ))}
            <div className="fa-mobile-drawer-weather">
              <WeatherQuickSwitch variant="pill" />
            </div>
          </nav>
        </>
      )}
    </>
  );
}
