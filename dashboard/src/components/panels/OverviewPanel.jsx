import React from 'react';
import {
  ArrowRight,
  Coins,
  FileText,
  Gavel,
  LayoutGrid,
  MessageSquare,
  UserCheck,
} from 'lucide-react';

export default function OverviewPanel({ user, bundle, setTab }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const modCases = bundle?.modCases || { total: 0 };
  const warnings = bundle?.warnings || [];
  const transcripts = bundle?.transcripts || [];
  const ticketStats = bundle?.ticketStats || { openCount: 0, closedCount: 0 };
  const channelLocks = bundle?.channelLocks || {};
  const templates = guildConfig.templates || {};

  const username = user?.global_name || user?.username || 'Admin';

  const mappedChannelsCount = [
    channelLocks.welcomeChannelId,
    channelLocks.rulesChannelId,
    channelLocks.economyChannelId,
    channelLocks.crimeChannelId,
    channelLocks.casinoChannelId,
    channelLocks.ticketChannelId,
    channelLocks.musicChannelId,
    channelLocks.modLogsChannelId,
  ].filter(Boolean).length;

  const tierCount = Object.values(channelLocks.levelTierRoles || {}).filter(Boolean).length;
  const achCount = Object.values(channelLocks.achievementRoles || {}).filter(Boolean).length;

  const cards = [
    {
      key: 'messages',
      title: 'Custom messages & panels',
      description: 'Create and edit your Server Rules, Ticket panel, Info guides, and custom embeds.',
      meta: `${(templates.rulesEmbeds?.length || 0) + (templates.infoGuides?.length || 0) + (templates.customEmbeds?.length || 0)} templates saved`,
      buttonLabel: 'Edit templates',
      icon: MessageSquare,
      accent: 'blue',
      targetTab: 'messages',
    },
    {
      key: 'moderation',
      title: 'Moderation cases',
      description: 'View and manage active warnings, auto-mod timeouts, criminal records, and bans.',
      meta: `${modCases.total ?? 0} cases · ${warnings.length} active warnings`,
      buttonLabel: 'View cases',
      icon: Gavel,
      accent: 'gold',
      targetTab: 'moderation',
    },
    {
      key: 'layout',
      title: '1-Click Server Setup & Sync',
      description: 'Toggle categories, channels, voice lounges, and sync updates cleanly.',
      meta: `${mappedChannelsCount} locked channels · ${meta.channels?.length || 0} total`,
      buttonLabel: 'Configure layout',
      icon: LayoutGrid,
      accent: 'blue',
      targetTab: 'layout',
    },
    {
      key: 'roles',
      title: 'Role greetings & progression',
      description: 'Manage auto-join roles, 6 level-tier roles, and economy habit badges.',
      meta: `${tierCount}/6 tiers · ${achCount}/5 habit badges`,
      buttonLabel: 'Manage roles',
      icon: UserCheck,
      accent: 'gold',
      targetTab: 'roles',
    },
    {
      key: 'economy',
      title: 'Economy, Crime & Casino',
      description: 'Customize starting balances, bail multipliers, and casino game settings.',
      meta: `${guildConfig.economySettings?.currencySymbol || '$'}${guildConfig.economySettings?.dailyAmount ?? 100} daily · ${guildConfig.economySettings?.bailMultiplier ?? 0.75}x bail`,
      buttonLabel: 'Configure economy',
      icon: Coins,
      accent: 'gold',
      targetTab: 'economy',
    },
    {
      key: 'tickets',
      title: 'Ticket transcripts',
      description: 'Browse human-readable support ticket logs and configure Support Staff roles.',
      meta: `${ticketStats.openCount ?? 0} open · ${transcripts.length} transcripts`,
      buttonLabel: 'View transcripts',
      icon: FileText,
      accent: 'blue',
      targetTab: 'tickets',
    },
  ];

  return (
    <div>
      <header className="sapphire-welcome-header">
        <h1>
          Welcome <span className="sapphire-gold-username">{username}</span>,
        </h1>
        <p>find commonly used dashboard pages below.</p>
      </header>

      <div className="sapphire-bento-grid">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <article key={card.key} className="sapphire-bento-card">
              <div className="sapphire-bento-top">
                <div className={`sapphire-bento-icon ${card.accent === 'gold' ? 'gold' : ''}`}>
                  <Icon size={19} />
                </div>
                <div>
                  <h3>{card.title}</h3>
                  <p>{card.description}</p>
                </div>
              </div>

              <div className="sapphire-bento-footer">
                <span className="sapphire-bento-meta">{card.meta}</span>
                <button
                  type="button"
                  className="sapphire-blue-btn"
                  onClick={() => setTab(card.targetTab)}
                >
                  <span>{card.buttonLabel}</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
