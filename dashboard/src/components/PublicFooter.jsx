import React from 'react';
import { Instagram } from 'lucide-react';
import WeatherQuickSwitch from './WeatherQuickSwitch';

const SUPPORT_SERVER_URL = 'https://discord.gg/QnWNz2dKCE';
const INSTAGRAM_URL = 'https://www.instagram.com/fallenangel.bot/';
const INVITE_BOT_URL = '/auth/install?return_to=home';

function DiscordGlyph({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
    </svg>
  );
}

export default function PublicFooter({ onNavigate }) {
  const go = (e, path) => {
    if (onNavigate) {
      e.preventDefault();
      onNavigate(path);
    }
  };

  return (
    <footer className="fa-footer-horizon" aria-label="Footer">
      {/* Layered Translucent SVG Wave Silhouettes (particles at z-index: 2 drift right over these waves!) */}
      <div className="fa-footer-waves" aria-hidden="true">
        <svg
          className="fa-footer-wave-svg"
          viewBox="0 0 1440 220"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="faWaveGradBack" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#94A3B8" stopOpacity="0.14" />
              <stop offset="55%" stopColor="#475569" stopOpacity="0.06" />
              <stop offset="100%" stopColor="#07080B" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="faWaveGradFront" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#E2E8F0" stopOpacity="0.22" />
              <stop offset="50%" stopColor="#64748B" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#07080B" stopOpacity="0.96" />
            </linearGradient>
            <linearGradient id="faWaveEdgeGlow" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#60A5FA" stopOpacity="0" />
              <stop offset="30%" stopColor="#E2E8F0" stopOpacity="0.28" />
              <stop offset="70%" stopColor="#F5C418" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#60A5FA" stopOpacity="0" />
            </linearGradient>
          </defs>

          <path
            d="M0,126 C260,34 520,174 780,96 C1030,22 1245,146 1440,68 L1440,220 L0,220 Z"
            fill="url(#faWaveGradBack)"
          />
          <path
            d="M0,148 C290,74 560,188 860,118 C1110,58 1290,152 1440,104 L1440,220 L0,220 Z"
            fill="url(#faWaveGradFront)"
          />
          <path
            d="M0,148 C290,74 560,188 860,118 C1110,58 1290,152 1440,104"
            fill="none"
            stroke="url(#faWaveEdgeGlow)"
            strokeWidth="1.4"
          />
        </svg>
      </div>

      {/* Foreground Content (sits cleanly above particles for legibility & clicking) */}
      <div className="fa-footer-foreground">
        <div className="fa-footer-hero-tagline">
          <h2>
            A Discord Bot —{' '}
            <span className="fa-footer-done-right">Done Right</span>
          </h2>
        </div>

        <div className="fa-footer-horizon-row">
          {/* Left: Brand */}
          <div className="fa-footer-brand-col">
            <a href="/" className="fa-footer-brand-link" onClick={(e) => go(e, '/')}>
              <span className="fa-brand-badge">
                <img
                  src="/assets/fallenangel-wings.webp"
                  alt="Fallen Angel"
                  width={24}
                  height={24}
                  className="fa-brand-icon"
                />
              </span>
              <div className="fa-footer-brand-text">
                <strong>Fallen Angel</strong>
                <span>Built by Mentalist</span>
              </div>
            </a>
            <div style={{ marginTop: 14 }}>
              <WeatherQuickSwitch variant="pill" />
            </div>
          </div>

          {/* Center: Balanced 3 Columns */}
          <div className="fa-footer-3cols">
            <div className="fa-footer-col">
              <h4>Navigation</h4>
              <ul>
                <li><a href="/" onClick={(e) => go(e, '/')}>Home</a></li>
                <li><a href="/about" onClick={(e) => go(e, '/about')}>About</a></li>
                <li><a href="/status" onClick={(e) => go(e, '/status')}>Status</a></li>
                <li><a href="/pricing" onClick={(e) => go(e, '/pricing')}>Pricing</a></li>
                <li><a href="/docs" onClick={(e) => go(e, '/docs')}>Docs</a></li>
                <li><a href="/servers" onClick={(e) => go(e, '/servers')}>Dashboard</a></li>
              </ul>
            </div>

            <div className="fa-footer-col">
              <h4>Community</h4>
              <ul>
                <li><a href={INVITE_BOT_URL}>Invite Bot</a></li>
                <li><a href={SUPPORT_SERVER_URL} target="_blank" rel="noreferrer">Support Server</a></li>
                <li><a href="/activity">Voice Arcade</a></li>
                <li><a href={INSTAGRAM_URL} target="_blank" rel="noreferrer">Instagram</a></li>
              </ul>
            </div>

            <div className="fa-footer-col">
              <h4>Legal</h4>
              <ul>
                <li><a href="/terms" onClick={(e) => go(e, '/terms')}>Terms of Service</a></li>
                <li><a href="/privacy" onClick={(e) => go(e, '/privacy')}>Privacy Policy</a></li>
                <li><a href="/cookies" onClick={(e) => go(e, '/cookies')}>Cookie Notice</a></li>
              </ul>
            </div>
          </div>

          {/* Right: Social Buttons */}
          <div className="fa-footer-socials">
            <a
              href={SUPPORT_SERVER_URL}
              target="_blank"
              rel="noreferrer"
              className="fa-footer-social-btn"
              aria-label="Join Fallen Angel Discord Support Server"
              title="Discord Support Server"
            >
              <DiscordGlyph size={18} />
            </a>
            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noreferrer"
              className="fa-footer-social-btn"
              aria-label="Follow Fallen Angel on Instagram"
              title="Instagram (@fallenangel.bot)"
            >
              <Instagram size={18} strokeWidth={2.1} />
            </a>
          </div>
        </div>

        <div className="fa-footer-horizon-bottom">
          <span className="fa-footer-copy">© 2027 Fallen Angel. Crafted by Mentalist.</span>
          <a href="/status" onClick={(e) => go(e, '/status')} className="fa-footer-status">
            <span className="fa-footer-status-dot" aria-hidden="true" />
            <span>All Systems Operational</span>
          </a>
        </div>
      </div>
    </footer>
  );
}
