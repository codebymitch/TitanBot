import React from 'react';
import { Gamepad2, Rocket, Shield, Sparkles, Users } from 'lucide-react';
import { GoldCrownIcon } from '../components/UiPrimitives';
import PublicNavbar from '../components/PublicNavbar';
import PublicFooter from '../components/PublicFooter';

const PILLARS = [
  {
    icon: Shield,
    title: 'Never-Stingy Free Forever Core',
    desc: 'Every server gets 100% Free /setup, balanced Auto-Mod, Moderation cases, Economy/Crime/Casino, 12+ Chat Mini-Games, Leveling, Birthdays, 25 Custom Commands, 5 Reaction Panels & 30-Day Transcripts.',
  },
  {
    icon: GoldCrownIcon,
    title: 'Per-Server Pro & Community Quests',
    desc: 'Unlock Pro per guild via UPI, Apple Pay, PayPal, Cards—or earn free Pro days through Instagram Follow (with pause & exact remaining-days resume), Top.gg 4–5★ Reviews, 50+ Member Milestones, and Story Drop Codes.',
  },
  {
    icon: Gamepad2,
    title: '3D Voice Arcade (/activity)',
    desc: 'Drop straight into Discord Voice with Fallen Ascension 3D WebGL Parkour & Wing-Glide, Astray 3D, Hextris, Chess, and 2048 inside a zero-chrome Steam-style console.',
  },
  {
    icon: Rocket,
    title: 'Website-First Control, Discord Fallback',
    desc: 'Configure visually on fallen-angel-ruby.vercel.app or click Customize & Apply Here right inside Owner DMs—nothing ever mutates your server layout without confirmation.',
  },
];

export default function AboutPage({ onNavigate, onDashboard }) {
  return (
    <div className="fa-public-pricing-shell">
      <PublicNavbar active="about" onNavigate={onNavigate} onDashboard={onDashboard} />

      <main className="fa-public-pricing-main fa-public-page-content">
        <div className="fa-public-pricing-hero">
          <span className="fa-pro-crown-badge">
            <Sparkles size={13} /> About Fallen Angel
          </span>
          <h1>Built to run entire Discord communities cleanly</h1>
          <p>
            Fallen Angel unifies server architecture, transparent moderation, thriving virtual economies, and multiplayer 3D voice games—without nickel-and-diming basic moderation.
          </p>
        </div>

        <section className="fa-about-grid">
          {PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <article key={item.title} className="fa-about-card">
                <div className="fa-about-icon">
                  <Icon size={20} />
                </div>
                <h2>{item.title}</h2>
                <p>{item.desc}</p>
              </article>
            );
          })}
        </section>

        <section className="fa-about-cta-card">
          <div>
            <h3><Users size={18} style={{ color: '#F5C418' }} /> Ready to upgrade or configure your server?</h3>
            <p>Jump into the visual server dashboard or explore free Pro Quest unlocks.</p>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="sapphire-ghost-btn" onClick={() => onNavigate?.('/pricing')}>
              View Pricing &amp; Quests
            </button>
            <button type="button" className="sapphire-blue-btn btn-3d" onClick={onDashboard}>
              Open Dashboard
            </button>
          </div>
        </section>
      </main>

      <PublicFooter onNavigate={onNavigate} />
    </div>
  );
}
