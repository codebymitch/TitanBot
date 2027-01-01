import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Home,
  Menu,
  Search,
  X,
} from 'lucide-react';
import {
  SolidBookOpenIcon as BookOpen,
  SolidCoinsIcon as Coins,
  SolidGiftIcon as Gift,
  SolidLayoutGridIcon as LayoutGrid,
  SolidMessageSquareIcon as MessageSquare,
  SolidRocketIcon as Rocket,
  SolidShieldIcon as Shield,
  SolidTicketIcon as Ticket,
  SolidUsersIcon as Users,
} from '../components/SolidPublicIcons';
import { GoldCrownIcon } from '../components/UiPrimitives';
import PublicFooter from '../components/PublicFooter';

export const DOCS_SECTIONS = [
  {
    slug: 'getting-started',
    title: 'Getting Started',
    icon: Rocket,
    tagline: 'Launch Fallen Angel in minutes with 1-Click Server Setup, clean role hierarchy, and diff-only syncing.',
    topics: [
      {
        id: 'quick-launch',
        title: 'Quick Launch (/setup)',
        commands: ['/setup', '/help', '/ping'],
        paragraphs: [
          'Run /setup inside any Discord server where you hold Administrator permission to preview and deploy a complete server structure cleanly.',
          'You can toggle categories, chat channels, voice lounges, live stat counters, and dedicated feature rooms before confirming—or customize everything visually from Layout & 1-Click Setup in the web dashboard.',
        ],
        bullets: [
          'Organizes Community, Economy, Underworld, Games, Voice, and Staff categories without overwriting existing chats.',
          'Automatically locks economy, crime, casino, and ticket commands to their designated channels when Enforce Dedicated Channels is turned on.',
          'Never duplicates channels or roles that already exist in your server.',
        ],
      },
      {
        id: 'role-hierarchy',
        title: 'Role Hierarchy & Permissions',
        commands: ['/modrole', '/adminrole'],
        paragraphs: [
          'Discord enforces strict role-position rules: Fallen Angel can only assign, remove, or moderate roles that sit strictly below the Fallen Angel bot role in Server Settings → Roles.',
          'In every Role Picker across the dashboard, roles sitting above Fallen Angel or above your own highest role are flagged automatically so you never run into silent permission failures.',
        ],
        bullets: [
          'Move the Fallen Angel role above Cosmetic, Auto-Join, Level Tier, and Muted roles.',
          'Keep Administrator / Dangerous staff roles out of self-assignable Reaction Role panels.',
        ],
      },
      {
        id: 'smart-sync',
        title: 'Smart Diff-Only Sync',
        commands: ['/sync'],
        paragraphs: [
          'Every toggle, pill selection, and template edit on the dashboard updates your server configuration immediately using minimal leaf-level diffs—so changing one setting never clobbers another.',
          'Use the circular Refresh button at the top of the dashboard sidebar anytime to re-fetch freshly created Discord channels, roles, and server emojis.',
        ],
      },
    ],
  },
  {
    slug: 'server-architect',
    title: 'Server Architect',
    icon: LayoutGrid,
    tagline: 'Design your server layout with live voice counters, public vs. private lounges, and Join-to-Create rooms.',
    topics: [
      {
        id: 'live-counters',
        title: 'Live Status Voice Counters',
        commands: ['/counter create', '/counter refresh'],
        paragraphs: [
          'Display live member, human-only, or bot counts directly in your Discord channel sidebar using locked read-only voice channels or text headers.',
          'Create or delete counters anytime inside Layout & 1-Click Setup, and choose an optional parent category so stats stay neatly pinned at the top of your server.',
        ],
      },
      {
        id: 'public-vs-private',
        title: 'Public Stage vs. Private Lounges',
        commands: ['/setup'],
        paragraphs: [
          'Keep community hangouts open for drop-in voice games while protecting staff channels, moderation logs, and private ticket archives behind role-restricted permissions.',
          'You can create brand-new text channels, voice channels, or categories directly from the dashboard, or map any pre-existing user-created channel in your server.',
        ],
      },
      {
        id: 'join-to-create',
        title: 'Join-to-Create Rooms',
        commands: ['/jtc setup', '/voice lock', '/voice limit'],
        paragraphs: [
          'Pick one or more Trigger Voice Channels. Whenever a member joins a trigger channel, Fallen Angel automatically creates a private temporary voice room named with your custom template (such as {user}\'s Channel) and moves them in.',
          'When everyone leaves the temporary lounge, Fallen Angel cleans up the empty channel automatically.',
        ],
        bullets: [
          'Customize default user limit (0 = unlimited) and audio bitrate (up to 384 kbps for boosted servers).',
          'Temporary room owners get instant privacy, rename, and member-limit controls inside Discord.',
        ],
      },
    ],
  },
  {
    slug: 'shield-moderation',
    title: 'Shield & Moderation',
    icon: Shield,
    tagline: 'Automated protection ladders, clean mod cases, audit logging, and immune channel/role overrides.',
    topics: [
      {
        id: 'automod-ladder',
        title: 'Balanced Auto-Mod Ladder',
        commands: ['/automod', '/antiraid'],
        paragraphs: [
          'Enable independent filters for Anti-Spam & Flood, Mass Mentions, External Links, Discord Invite Blocker, Bad Words, and Anti-Raid Join Velocity.',
          'Choose Auto Escalation (Warn → 5m Timeout → 30m Timeout → Kick) or lock violations to delete-only, warn, or direct timeout.',
        ],
      },
      {
        id: 'mod-cases',
        title: 'Moderation Cases & Actions',
        commands: ['/warn', '/timeout', '/kick', '/ban', '/cases'],
        paragraphs: [
          'Every warning, timeout, kick, and ban—whether issued via Discord slash commands or from the dashboard Mod Action tab—generates a numbered Mod Case with moderator attribution and reason.',
          'Filter cases by action type or User ID, and resolve or appeal warnings and strikes with a single click.',
        ],
      },
      {
        id: 'immune-roles',
        title: 'Punishments, Logs & Immune Roles',
        commands: ['/logs'],
        paragraphs: [
          'Exempt staff channels or trusted roles from Auto-Mod using the inline pill pickers—no messy scrolling lists.',
          'Route message edits, deletions, joins, leaves, role changes, and voice events into dedicated Audit, Reports, and Applications log channels under Logging.',
        ],
      },
    ],
  },
  {
    slug: 'messages-tags',
    title: 'Messages & Custom Tags',
    icon: MessageSquare,
    tagline: 'Craft rich Discord embeds, live Server Rules panels, custom tags, and timezone-aware timestamps.',
    topics: [
      {
        id: 'embed-architect',
        title: 'Embed Architect',
        commands: ['/embed'],
        paragraphs: [
          'Build custom Discord embeds with live visual previews, custom hex accent colors via the swatch picker, banner images, corner thumbnails, footers, and up to 5 clickable Link Buttons.',
          'Target any existing server channel or create a new text channel inline, and paste an existing Message ID to edit already-published embeds in place.',
        ],
      },
      {
        id: 'auto-panels',
        title: 'Auto-Panels (Rules & Info Guides)',
        commands: ['/rules', '/guide'],
        paragraphs: [
          'Switch between Server Rules, Ticket Panel, Info Guide, and Custom Embed tabs inside Messages to keep your onboarding channels synchronized and polished.',
        ],
      },
      {
        id: 'custom-commands',
        title: 'Custom Commands & Dynamic Timezones',
        commands: ['/customcmd', '!trigger'],
        paragraphs: [
          'Register custom text triggers (e.g. !rules or /customcmd info) with optional embed cards, per-command cooldowns, role restrictions, and auto-delete trigger options.',
          'Use Discord dynamic timestamps like <t:UNIX:F> or <t:UNIX:R> inside embeds and announcements so every member automatically sees dates and countdowns in their own local timezone.',
        ],
      },
    ],
  },
  {
    slug: 'roles-progression',
    title: 'Roles & Progression',
    icon: Users,
    tagline: 'Automate member greetings, guard reaction-role menus, and reward chat activity with XP tiers & habit badges.',
    topics: [
      {
        id: 'auto-join',
        title: 'Auto-Join Roles & Greetings',
        commands: ['/welcome test', '/goodbye test'],
        paragraphs: [
          'Grant safe member or bot roles automatically upon join (with an optional 0–300 second verification buffer delay), paired with customized Welcome, Goodbye, and Server Boost embeds.',
        ],
      },
      {
        id: 'reaction-role-guard',
        title: 'Reaction Role Guard',
        commands: ['/reactionroles'],
        paragraphs: [
          'Publish interactive self-assignable role dropdowns in any channel and bind custom server emojis or Unicode emojis to each role option.',
          'Built-in hierarchy guards prevent dangerous administrative roles from accidentally being offered to regular members.',
        ],
      },
      {
        id: 'tiers-and-badges',
        title: '6 XP Grind Tiers & 5 Lifestyle Badges',
        commands: ['/rank', '/leaderboard'],
        paragraphs: [
          'Reward active community members with 6 automatic Level-Tier roles (Levels 2, 5, 10, 15, 25, and 40) plus 5 economy achievement badges (Gambler, Investor, Miner, Puzzle Master, and Dedicated).',
          'Map any existing roles in your server, create custom colored roles inline, or click Auto-Create Missing to generate them automatically.',
        ],
      },
    ],
  },
  {
    slug: 'underworld-economy',
    title: 'Underworld & Economy',
    icon: Coins,
    tagline: 'Run an engaging server economy with banking streaks, stealth crime, real timeout jail, bail, and casino games.',
    topics: [
      {
        id: 'banking-streaks',
        title: 'Banking & Daily Streaks',
        commands: ['/balance', '/daily', '/work', '/deposit', '/withdraw'],
        paragraphs: [
          'Customize your server currency name, symbol, starting balance, daily reward, work payout range, and XP message cooldowns inside Economy & Casino.',
          'Members track their Wallet, Bank, Rank, and XP progress live from the Member Portal (/portal).',
        ],
      },
      {
        id: 'stealth-crime-jail',
        title: 'Stealth Crime & Real Timeout Jail',
        commands: ['/crime', '/rob', '/heist'],
        paragraphs: [
          'Failed heists and crimes carry real stakes: caught members are placed into a temporary Discord timeout jail sentence unless they or an ally post bail.',
        ],
      },
      {
        id: 'bail-casino',
        title: '/bail & Casino Broadcasts',
        commands: ['/bail', '/blackjack', '/roulette', '/slots', '/mines', '/coinflip'],
        paragraphs: [
          'Tune bail multipliers and minimum/default casino bets to match your server\'s inflation pace, and lock Casino or Crime commands to dedicated channels for clean chat flow.',
        ],
      },
    ],
  },
  {
    slug: 'events-community',
    title: 'Events & Community',
    icon: Gift,
    tagline: 'Host interactive giveaways, celebrate member birthdays, unlock 135+ emojis, and launch Voice Arcade games.',
    topics: [
      {
        id: 'giveaways',
        title: 'Interactive Giveaways (Auto-Payout vs. Staff Claim)',
        commands: ['/giveaway start', '/giveaway end', '/giveaway reroll'],
        paragraphs: [
          'Launch multi-winner Discord giveaways straight from the dashboard with live entry buttons and automatic countdown timestamps.',
          'End or reroll giveaways with a single click—whether running automated coin payouts or staff-claimed Nitro/prize tickets.',
        ],
      },
      {
        id: 'birthdays',
        title: 'Birthday Registry',
        commands: ['/birthday set', '/birthday list'],
        paragraphs: [
          'Members register their birthday month and day (zero birth year stored for privacy) so Fallen Angel celebrates them automatically in your Birthdays channel.',
        ],
      },
      {
        id: 'emojis-and-arcade',
        title: '135+ App Emojis & Voice Arcade Activities',
        commands: ['/emojis', '/activity'],
        paragraphs: [
          'Access 135+ built-in animated and static Fallen Angel app emojis across embeds and reaction-role menus, and launch multiplayer Voice Channel Activities directly inside Discord.',
        ],
      },
    ],
  },
  {
    slug: 'support-desk',
    title: 'Support Desk',
    icon: Ticket,
    tagline: 'Deploy modal ticket panels, manage @Support Staff permissions, and browse readable transcripts.',
    topics: [
      {
        id: 'ticket-panels',
        title: 'Modal Ticket Panels',
        commands: ['/ticket panel', '/ticket setup'],
        paragraphs: [
          'Post or update an interactive Create Ticket embed in any support channel, configure per-user open ticket limits, and optionally toggle priority buttons and closure DM summaries.',
        ],
      },
      {
        id: 'staff-access',
        title: '@Support Staff Access & Categories',
        commands: ['/ticket claim', '/ticket close'],
        paragraphs: [
          'Assign Open Tickets and Closed Tickets categories plus your dedicated @Support Staff role so moderators immediately see and claim new tickets without cluttering public channels.',
        ],
      },
      {
        id: 'transcripts',
        title: 'Human-Readable Transcripts',
        commands: ['/transcript'],
        paragraphs: [
          'Every closed ticket automatically archives a clean HTML and plain-text transcript stored safely for staff review and available to the ticket opener inside the Member Portal.',
        ],
      },
    ],
  },
  {
    slug: 'pro-billing',
    title: 'Pro & Quest Unlocks',
    icon: GoldCrownIcon,
    tagline: 'Unlock Fallen Angel Pro per server using free community quests, pause-and-resume Instagram rewards, Top.gg reviews, Drop Codes, or paid plans.',
    topics: [
      {
        id: 'instagram-pause-resume',
        title: 'Instagram Follow Quest & Pause/Resume (+7 Days)',
        commands: ['/app-admin pause-insta'],
        paragraphs: [
          'Follow Fallen Angel on Instagram and enter your @instagram_username on your server\'s Unlock Pro page to activate +7 Days of Fallen Angel Pro.',
          'Each Instagram handle can link to one server at a time. If you unfollow later, your server\'s Pro status pauses immediately while preserving your exact unused milliseconds in PostgreSQL—re-following and clicking Resume restores every remaining day.',
        ],
        bullets: [
          'Unfollowing pauses Pro immediately without wiping your remaining days.',
          'Following back and re-verifying restores expires_at = now + remaining_ms.',
        ],
      },
      {
        id: 'topgg-milestone-quests',
        title: 'Top.gg 4–5★ Reviews & 50+ Member Milestones',
        paragraphs: [
          'Vote for Fallen Angel on Top.gg and leave a 4–5 star review to claim +7 Days Pro cleanly (extending any active Pro period automatically).',
          'When your server crosses 50+ members with Fallen Angel active, the Server Owner receives a celebratory DM with a link to the dashboard plus a 1-click button to claim +14 Days Free Pro.',
        ],
      },
      {
        id: 'secret-drop-codes',
        title: 'Instagram Secret Drop Codes (/redeem)',
        commands: ['/redeem', '/app-admin create-code'],
        paragraphs: [
          'Watch Fallen Angel\'s Instagram Stories and Reels for limited-use Drop Codes like ANGEL50. Redeem inside Discord using /redeem <code> or enter it directly on the Unlock Pro page.',
        ],
      },
      {
        id: 'per-server-pro-gating',
        title: 'Per-Server Pro Customization & Billing',
        paragraphs: [
          'Every Pro unlock is scoped strictly per Discord server. Active Pro reveals the 👑 PRO CUSTOMIZATION tab exclusively for that server—unlocking white-label bot nickname/avatar/bio, custom Welcome & Rank card art, permanent transcripts, and 2× XP/Coins.',
        ],
      },
    ],
  },
];

export default function DocsPage({
  activeSlug = 'getting-started',
  onSelectSlug,
  onBackDashboard,
  onBackHome,
  lastGuildId,
}) {
  const [query, setQuery] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const mainRef = useRef(null);

  const normalizedSlug = DOCS_SECTIONS.some((s) => s.slug === activeSlug)
    ? activeSlug
    : 'getting-started';

  const currentSection =
    DOCS_SECTIONS.find((s) => s.slug === normalizedSlug) || DOCS_SECTIONS[0];
  const currentIdx = DOCS_SECTIONS.findIndex((s) => s.slug === currentSection.slug);
  const prevSection = currentIdx > 0 ? DOCS_SECTIONS[currentIdx - 1] : null;
  const nextSection = currentIdx < DOCS_SECTIONS.length - 1 ? DOCS_SECTIONS[currentIdx + 1] : null;

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DOCS_SECTIONS;
    return DOCS_SECTIONS.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.tagline.toLowerCase().includes(q) ||
        s.topics.some(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.paragraphs.some((p) => p.toLowerCase().includes(q)) ||
            (t.commands || []).some((c) => c.toLowerCase().includes(q))
        )
    );
  }, [query]);

  const selectSection = (slug) => {
    onSelectSlug?.(slug);
    setMobileOpen(false);
    if (mainRef.current) mainRef.current.scrollTop = 0;
  };

  const Icon = currentSection.icon;

  return (
    <div className="sapphire-dash-shell sapphire-docs-page">
      {/* Top Bar */}
      <header className="sapphire-topbar">
        <div className="sapphire-topbar-left">
          <button
            type="button"
            className="sapphire-mobile-menu-btn"
            aria-label="Toggle docs navigation"
            onClick={() => setMobileOpen((o) => !o)}
          >
            <Menu size={17} strokeWidth={2} />
          </button>

          <button
            type="button"
            className="sapphire-top-logo"
            onClick={onBackHome}
            title="Back to Home"
            aria-label="Back to Home"
          >
            <span className="sapphire-top-logo-icon">
              <img src="/assets/fallenangel-wings.webp" alt="Fallen Angel" />
            </span>
          </button>

          <span className="sapphire-docs-brand-pill">
            <BookOpen size={14} strokeWidth={2} style={{ color: '#F5C418' }} />
            <span>Documentation</span>
          </span>
        </div>

        {/* Instant Docs Search */}
        <div className="sapphire-topbar-center">
          <div className="sapphire-search-box">
            <Search size={14} strokeWidth={2} style={{ color: '#9CA3AF', flexShrink: 0 }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search guides & commands..."
            />
            {query && (
              <button
                type="button"
                className="sapphire-search-clear"
                aria-label="Clear docs search"
                onClick={() => setQuery('')}
              >
                <X size={12} strokeWidth={2} />
              </button>
            )}
          </div>
        </div>

        <div className="sapphire-topbar-right" style={{ gap: 10 }}>
          {lastGuildId ? (
            <button
              type="button"
              className="sapphire-blue-btn sapphire-3d-btn"
              onClick={() => onBackDashboard?.(lastGuildId)}
            >
              <ArrowLeft size={15} strokeWidth={2} />
              <span>Back to Server Dashboard</span>
            </button>
          ) : (
            <button type="button" className="sapphire-ghost-btn" onClick={onBackHome}>
              <Home size={15} strokeWidth={2} />
              <span>Back to Home</span>
            </button>
          )}
        </div>
      </header>

      <div className="sapphire-body">
        {mobileOpen && (
          <div className="sapphire-sidebar-backdrop" onClick={() => setMobileOpen(false)} />
        )}

        {/* Left Docs Sidebar */}
        <aside className={`sapphire-sidebar sapphire-scroll ${mobileOpen ? 'open' : ''}`} data-lenis-prevent>
          <div className="sapphire-nav-section-label" style={{ paddingTop: 4 }}>
            FALLEN ANGEL DOCS
          </div>

          {filteredSections.map((sec) => {
            const SecIcon = sec.icon;
            return (
              <button
                key={sec.slug}
                type="button"
                className={`sapphire-nav-link ${sec.slug === currentSection.slug ? 'active' : ''}`}
                onClick={() => selectSection(sec.slug)}
              >
                <SecIcon size={16} strokeWidth={2} />
                <span>{sec.title}</span>
              </button>
            );
          })}

          {filteredSections.length === 0 && (
            <div style={{ padding: '16px 12px', fontSize: 13, color: '#9CA3AF' }}>
              No matching documentation sections.
            </div>
          )}

          <div className="sapphire-sidebar-footer">
            <button type="button" className="sapphire-nav-link" onClick={onBackHome}>
              <Home size={16} strokeWidth={2} />
              <span>Landing Page</span>
            </button>
          </div>
        </aside>

        {/* Main Docs Content */}
        <main ref={mainRef} className="sapphire-main sapphire-scroll" data-lenis-prevent>
          <div className="sapphire-main-inner">
            <div className="sapphire-breadcrumb-bar">
              <button
                type="button"
                className="sapphire-back-overview-btn"
                onClick={() => (lastGuildId ? onBackDashboard?.(lastGuildId) : onBackHome?.())}
              >
                <ArrowLeft size={14} strokeWidth={2} />
                <span>{lastGuildId ? 'Back to Server Dashboard' : 'Back to Home'}</span>
              </button>
              <div className="sapphire-breadcrumb-trail">
                <span className="sapphire-breadcrumb-server">Docs</span>
                <span className="sapphire-breadcrumb-sep">/</span>
                <span className="sapphire-breadcrumb-module">{currentSection.title}</span>
              </div>
            </div>

            <div key={currentSection.slug} className="sapphire-page-stage">
              <header className="sapphire-page-header">
                <div className="sapphire-page-header-top">
                  <div className="sapphire-page-title-wrap">
                    <span className="sapphire-page-icon" aria-hidden="true">
                      <Icon size={28} strokeWidth={2} />
                    </span>
                    <h1>{currentSection.title}</h1>
                  </div>
                </div>
                <p className="sapphire-page-desc">{currentSection.tagline}</p>
              </header>

              {/* On-this-page quick anchor chips */}
              <div className="sapphire-docs-toc-row">
                {currentSection.topics.map((t) => (
                  <a key={t.id} href={`#${t.id}`} className="sapphire-docs-toc-chip">
                    {t.title}
                  </a>
                ))}
              </div>

              <div className="fa-stack">
                {currentSection.topics.map((topic) => (
                  <section
                    key={topic.id}
                    id={topic.id}
                    className="sapphire-stacked-card sapphire-docs-card"
                  >
                    <div className="sapphire-docs-card-head">
                      <h2>{topic.title}</h2>
                      {topic.commands?.length > 0 && (
                        <div className="sapphire-docs-cmd-row">
                          {topic.commands.map((cmd) => (
                            <code key={cmd} className="sapphire-docs-cmd-pill">
                              {cmd}
                            </code>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="sapphire-docs-card-body">
                      {topic.paragraphs.map((p, idx) => (
                        <p key={idx}>{p}</p>
                      ))}

                      {topic.bullets && (
                        <ul>
                          {topic.bullets.map((b, idx) => (
                            <li key={idx}>{b}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </section>
                ))}
              </div>

              {/* Previous / Next Section Nav */}
              <div className="sapphire-docs-pager">
                {prevSection ? (
                  <button
                    type="button"
                    className="sapphire-docs-pager-card"
                    onClick={() => selectSection(prevSection.slug)}
                  >
                    <small>← Previous</small>
                    <strong>{prevSection.title}</strong>
                  </button>
                ) : (
                  <div />
                )}

                {nextSection && (
                  <button
                    type="button"
                    className="sapphire-docs-pager-card is-next"
                    onClick={() => selectSection(nextSection.slug)}
                  >
                    <small>Next →</small>
                    <strong>{nextSection.title}</strong>
                  </button>
                )}
              </div>
            </div>
          </div>
          <PublicFooter onNavigate={(path) => (onBackHome ? onBackHome(path) : null)} />
        </main>
      </div>
    </div>
  );
}
