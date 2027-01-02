import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  SolidClockIcon,
  SolidCpuIcon,
  SolidGemIcon,
  SolidHexagonIcon,
  SolidRocketIcon,
  SolidShieldCheckIcon,
  SolidSparklesIcon,
  SolidUsersIcon,
} from '../components/SolidPublicIcons';
import PublicNavbar from '../components/PublicNavbar';
import PublicFooter from '../components/PublicFooter';

const SUPPORT_SERVER_URL = 'https://discord.gg/QnWNz2dKCE';

const FAQ_ITEMS = [
  {
    id: 'who',
    icon: SolidHexagonIcon,
    accent: 'gold',
    question: 'Who is working on Fallen Angel?',
    answer:
      'Fallen Angel is built and maintained solo by Mentalist, a 17-year-old full-stack developer building an all-in-one server management, economy, and voice arcade platform.',
  },
  {
    id: 'when',
    icon: SolidClockIcon,
    accent: 'blue',
    question: 'When was Fallen Angel created?',
    answer:
      'Started in late 2026 and launched into 24/7 production in January 2027 with continuous updates across both the Discord bot and web dashboard.',
  },
  {
    id: 'how-long',
    icon: SolidCpuIcon,
    accent: 'gold',
    question: 'How long did it take to make Fallen Angel?',
    answer:
      'Hundreds of hours of engineering across Discord.js, PostgreSQL, custom Canvas graphics, WebGL 3D voice games, and this custom web dashboard.',
  },
  {
    id: 'updates',
    icon: SolidRocketIcon,
    accent: 'blue',
    question: 'Are there any upcoming updates in the near future?',
    answer:
      'Yes—new multiplayer voice arcade games, deeper dashboard embed builders, automated social feeds, and expanded community quests are actively rolling out.',
  },
  {
    id: 'free-forever',
    icon: SolidShieldCheckIcon,
    accent: 'gold',
    question: "Will Fallen Angel's core features stay free forever?",
    answer:
      'Yes! 1-click server setup, auto-moderation, modal tickets, leveling, giveaways, economy/casino, 135+ emojis, and voice arcade games are free forever—and Pro perks can also be unlocked free through community quests and Instagram drop codes.',
  },
];

export default function AboutPage({ onNavigate, onDashboard }) {
  const [openIds, setOpenIds] = useState(() => new Set(['who']));

  const toggleItem = (id) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="fa-public-pricing-shell">
      <PublicNavbar active="about" onNavigate={onNavigate} onDashboard={onDashboard} />

      <main className="fa-public-pricing-main fa-public-page-content fa-about-page-main">
        {/* Centered Creator Intro Banner */}
        <section className="fa-creator-banner" aria-label="Creator introduction">
          <div className="fa-creator-avatar-wrap">
            <div className="fa-creator-avatar">
              <img src="/assets/fallenangel-wings.webp" alt="Fallen Angel Creator Crest" width={54} height={54} />
            </div>
            <span className="fa-creator-badge">
              <SolidGemIcon size={11} /> Creator &amp; Solo Dev
            </span>
          </div>

          <div className="fa-creator-copy">
            <div className="fa-creator-eyebrow">
              <SolidSparklesIcon size={13} /> About Fallen Angel
            </div>
            <h1>Crafted independently for modern Discord servers</h1>
            <p>
              Hey, I&apos;m <span className="fa-mentalist-gold">Mentalist</span> — the solo developer behind Fallen Angel. Below you can find frequently asked questions about how the bot works, Pro unlocks, and upcoming features. If you still have questions left, feel free to join Fallen Angel&apos;s{' '}
              <a
                href={SUPPORT_SERVER_URL}
                target="_blank"
                rel="noreferrer"
                className="fa-support-blue-link"
              >
                Support Server
              </a>
              .
            </p>
          </div>
        </section>

        {/* Interactive Frequently Asked Questions Accordion */}
        <section className="fa-faq-section" aria-labelledby="fa-faq-heading">
          <div className="fa-faq-header">
            <h2 id="fa-faq-heading">Frequently asked questions</h2>
            <p>Everything you need to know about Fallen Angel, development, and free-forever guarantees.</p>
          </div>

          <div className="fa-faq-list">
            {FAQ_ITEMS.map((item) => {
              const Icon = item.icon;
              const isOpen = openIds.has(item.id);
              return (
                <article
                  key={item.id}
                  className={`fa-faq-item ${isOpen ? 'is-open' : ''}`}
                >
                  <button
                    type="button"
                    className="fa-faq-trigger"
                    aria-expanded={isOpen}
                    aria-controls={`faq-panel-${item.id}`}
                    onClick={() => toggleItem(item.id)}
                  >
                    <span className="fa-faq-trigger-left">
                      <span className={`fa-faq-hex-icon is-${item.accent}`} aria-hidden="true">
                        <Icon size={17} />
                      </span>
                      <span className="fa-faq-question">{item.question}</span>
                    </span>
                    <ChevronDown
                      size={18}
                      strokeWidth={2.2}
                      className={`fa-faq-chevron ${isOpen ? 'is-open' : ''}`}
                      aria-hidden="true"
                    />
                  </button>

                  <div
                    id={`faq-panel-${item.id}`}
                    className={`fa-faq-collapse ${isOpen ? 'is-open' : ''}`}
                  >
                    <div className="fa-faq-collapse-inner">
                      <p>{item.answer}</p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Bottom CTA Card */}
        <section className="fa-about-cta-card">
          <div>
            <h3>
              <SolidUsersIcon size={18} style={{ color: '#F5C418' }} /> Ready to upgrade or configure your server?
            </h3>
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
