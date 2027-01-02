import React from 'react';
import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';
import PublicFooter from '../components/PublicFooter';

const TERMS_SECTIONS = [
  {
    id: 'acceptance',
    title: '1. Acceptance of Terms',
    body: [
      'By inviting Fallen Angel to a Discord server, interacting with its slash or prefix commands, playing Discord Activity games, or accessing the Fallen Angel Web Dashboard (fallen-angel-ruby.vercel.app), you agree to be bound by these Terms of Service.',
      'If you do not agree to these terms, you must discontinue use of the bot and remove Fallen Angel from any Discord servers you administer.',
    ],
  },
  {
    id: 'discord-compliance',
    title: '2. Discord Terms of Service Compliance',
    body: [
      'Fallen Angel operates strictly within Discord’s Terms of Service, Community Guidelines, and Developer Policy. You may not use Fallen Angel to automate spam, harass members, distribute prohibited content, raid servers, or bypass Discord safety controls.',
      'Violations of Discord’s policies discovered via Fallen Angel may result in immediate revocation of access for the offending user or server.',
    ],
  },
  {
    id: 'virtual-economy',
    title: '3. Virtual Economy & Casino Disclaimer',
    body: [
      'All virtual coins, bank balances, inventory items, XP, levels, crime bail amounts, and casino winnings (Blackjack, Roulette, Slots, Mines, Coinflip, Gamble) are purely fictional in-bot entertainment metrics.',
      'Virtual currency holds zero real-world monetary value, cannot be redeemed for fiat currency, cryptocurrency, or physical goods, and may not be bought, sold, or traded for real-world value.',
    ],
  },
  {
    id: 'admin-responsibility',
    title: '4. Server Setup & Moderation Responsibility',
    body: [
      'Server Owners and Administrators holding Administrator or Manage Server permissions are solely responsible for configuring Auto-Mod filters, moderation thresholds, custom embeds, role assignments, channel locks, and 1-Click Server Setup actions.',
      'Fallen Angel executes moderation actions (warnings, timeouts, kicks, bans, role assignments) as configured by authorized staff and is not liable for administrative mistakes or misconfigured role hierarchies.',
    ],
  },
  {
    id: 'availability',
    title: '5. Availability & Warranty Disclaimer',
    body: [
      'Fallen Angel and its Web Dashboard are provided on an "as is" and "as available" basis without warranties of any kind, express or implied. While we strive for high uptime via Neon PostgreSQL and distributed hosting, scheduled maintenance, Discord API outages, or upstream changes may temporarily interrupt service.',
    ],
  },
  {
    id: 'contact',
    title: '6. Contact & Support',
    body: [
      'Questions, abuse reports, or legal inquiries regarding Fallen Angel can be submitted through the official Fallen Angel Discord support server or by opening a support ticket in any server where Fallen Angel is deployed.',
    ],
  },
];

const PRIVACY_SECTIONS = [
  {
    id: 'data-collected',
    title: '1. Data Stored in PostgreSQL',
    body: [
      'To deliver persistent configuration and interactive server features, Fallen Angel stores only operational Discord identifiers and server settings in our Neon PostgreSQL database:',
    ],
    bullets: [
      'Discord Guild IDs, Channel IDs, Role IDs, and Message IDs for server configuration, channel locks, reaction roles, and panel tracking.',
      'Discord User IDs and public usernames/avatars when interacting with leveling, economy, birthdays, or moderation commands.',
      'XP, levels, virtual economy balances, inventory items, and casino/crime statistics scoped per guild.',
      'Voluntary Birthday month and day entries submitted by users or server administrators.',
      'Moderation case logs, active warnings, and auto-mod strike counts.',
      'Closed support ticket transcripts (HTML and plain text archives) generated when a support ticket is closed or deleted.',
    ],
  },
  {
    id: 'no-selling',
    title: '2. Zero Data Selling or Third-Party Sharing',
    body: [
      'We never sell, rent, trade, or monetize user or server data. Data is never shared with advertisers, data brokers, or unrelated third parties.',
      'Database records are accessed exclusively by the Fallen Angel Discord bot and authenticated Fallen Angel Web Dashboard serverless routes over TLS-encrypted connections.',
    ],
  },
  {
    id: 'oauth-cookies',
    title: '3. OAuth2 & Session Cookie Usage',
    body: [
      'When you sign into the Fallen Angel Web Dashboard via Discord OAuth2, we request only the minimum scopes required (identify and guilds) to display your profile and verify which servers you manage.',
      'Sessions are protected using HttpOnly AES-256-GCM sealed cookies (fa_session) and anti-CSRF tokens (fa_csrf). OAuth tokens are never exposed to client-side JavaScript and expire automatically.',
    ],
  },
  {
    id: 'data-deletion',
    title: '4. Your Rights & Data Deletion',
    body: [
      'Any user can permanently delete their personal economy, leveling, birthday, and profile data immediately inside Discord using the /wipedata command.',
      'Server owners may also request full guild data removal by removing Fallen Angel from their Discord server or contacting support via the official Fallen Angel support server.',
    ],
  },
  {
    id: 'updates',
    title: '5. Policy Updates',
    body: [
      'We may update this Privacy Policy periodically as new features are introduced. Material changes will be reflected by the "Last updated" date at the top of this page.',
    ],
  },
];

const COOKIES_SECTIONS = [
  {
    id: 'essential-cookies',
    title: '1. Essential Authentication Cookies',
    body: [
      'Fallen Angel uses strictly necessary HttpOnly, SameSite=Lax cookies (such as fa_session and fa_csrf) to keep you signed in securely via Discord OAuth2 and protect dashboard mutations against CSRF.',
      'These essential security cookies do not track you across unrelated websites and contain zero advertising identifiers.',
    ],
  },
  {
    id: 'local-preferences',
    title: '2. Local Interface Preferences',
    body: [
      'Your browser stores lightweight local preferences (fa_weather_mode, fa_web_settings, and fa_reduced_motion) solely on your device so seasonal atmosphere, layout density, and motion accessibility persist between visits.',
    ],
  },
  {
    id: 'managing-cookies',
    title: '3. Managing or Clearing Cookies',
    body: [
      'Signing out of the dashboard immediately clears your active session cookie across /dashboard/* and /servers routes. You may also clear site storage anytime in your browser settings.',
    ],
  },
];

export default function LegalPage({ type = 'terms', onBackHome, onSwitchType }) {
  const isTerms = type === 'terms';
  const isCookies = type === 'cookies';
  const sections = isCookies ? COOKIES_SECTIONS : isTerms ? TERMS_SECTIONS : PRIVACY_SECTIONS;

  return (
    <div className="sapphire-legal-page">
      <header className="sapphire-legal-header">
        <div className="sapphire-legal-header-inner">
          <button type="button" className="sapphire-legal-back" onClick={onBackHome}>
            <ArrowLeft size={15} />
            <span>Back to Home</span>
          </button>

          <div className="sapphire-legal-tabs">
            <button
              type="button"
              className={isTerms ? 'active' : ''}
              onClick={() => onSwitchType('terms')}
            >
              <FileText size={14} /> Terms of Service
            </button>
            <button
              type="button"
              className={!isTerms && !isCookies ? 'active' : ''}
              onClick={() => onSwitchType('privacy')}
            >
              <ShieldCheck size={14} /> Privacy Policy
            </button>
            <button
              type="button"
              className={isCookies ? 'active' : ''}
              onClick={() => onSwitchType('cookies')}
            >
              <FileText size={14} /> Cookie Notice
            </button>
          </div>
        </div>
      </header>

      <main className="sapphire-legal-container">
        <aside className="sapphire-legal-toc" aria-label="Table of contents">
          <div className="sapphire-legal-toc-label">ON THIS PAGE</div>
          <nav>
            {sections.map((s) => (
              <a key={s.id} href={`#${s.id}`}>
                {s.title}
              </a>
            ))}
          </nav>
        </aside>

        <article className="sapphire-legal-article">
          <div className="sapphire-legal-eyebrow">FALLEN ANGEL · LEGAL</div>
          <h1>{isCookies ? 'Cookie Notice' : isTerms ? 'Terms of Service' : 'Privacy Policy'}</h1>
          <p className="sapphire-legal-meta">
            Effective Date: January 1, 2027 · Applies to Fallen Angel Discord Bot &amp; Web Dashboard
          </p>

          <div className="sapphire-legal-sections">
            {sections.map((section) => (
              <section key={section.id} id={section.id} className="sapphire-legal-section">
                <h2>{section.title}</h2>
                {section.body.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
                {section.bullets && (
                  <ul>
                    {section.bullets.map((b, idx) => (
                      <li key={idx}>{b}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>

        </article>
      </main>
      <PublicFooter onNavigate={(path) => (path === '/terms' || path === '/privacy' || path === '/cookies' ? onSwitchType(path.slice(1)) : onBackHome?.(path))} />
    </div>
  );
}
