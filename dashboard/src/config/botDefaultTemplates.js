// Canonical Fallen Angel 1-Click Bot Setup Templates
// Shared across Vercel backend (dashboard/lib/*) and React Dashboard panels (dashboard/src/*)

export const BOT_DEFAULT_TEMPLATES = {
  tickets: {
    channelName: '#🎟️・support_ticket',
    transcriptChannelName: '#📮・transcripts',
    title: '🎟️ Support Tickets',
    color: '#2ECC71',
    description:
      'Need assistance with roles, moderation reviews, bug reports, or giveaway claims?\n\nClick **Submit a ticket** below to open a private channel with **Support Staff**.',
    footer: 'Fallen Angel Support • Auto-Panel',
    buttonLabel: 'Submit a ticket',
    buttonStyle: 'Success',
    modalTitle: 'Please fill this out',
    modalFieldLabel: 'Why are you creating this ticket?',
    modalFieldPlaceholder: 'Describe your question, report, or request...',
  },
  welcome: {
    channelName: '#👋・welcome',
    boostChannelName: '#🚀・boosts',
    welcomeContent: 'Welcome {user} to **{server}**!',
    welcomeTitle: 'Welcome {username}',
    welcomeSubtitle: 'to {server} • Member #{memberCount}',
    welcomeAccent: '#FF2E93',
    welcomeSecondaryAccent: '#38BDF8',
    welcomeFooter: 'Fallen Angel • Welcome',
    leaveMessage: '{user.tag} has left **{server}**.',
    leaveTitle: '👋 Goodbye',
    leaveColor: '#ED4245',
    leaveFooter: 'Goodbye from {server}!',
    boostMessage:
      '🚀 {user} just boosted **{server}**! Thank you for supporting the community!',
  },
  rules: {
    channelName: '#📖・server-rules',
    embeds: [
      {
        title: '⚖️ Discord Terms & Community Guidelines',
        color: '#EF4444',
        description:
          "All members are required to follow Discord's Terms of Service and Community Guidelines.",
        footer: '',
      },
      {
        title: '💬 Chat Rules',
        color: '#8B5CF6',
        description: [
          '**1. Be Respectful** — Treat everyone with kindness. Harassment, bullying, or personal attacks are not tolerated.',
          '**2. Protect Privacy** — Never share personal details, addresses, phone numbers, or private DMs.',
          '**3. No Unapproved Ads** — Do not promote servers, social media, products, or services without permission.',
          '**4. Zero Discrimination** — Racism, sexism, slurs, and targeted hate result in immediate action.',
          '**5. Keep It SFW** — Sexual, graphic, or explicit content is strictly prohibited across all channels.',
          '**6. No Spam or Floods** — Avoid repeated messages, walls of text, or mass pings.',
          '**7. No Scams or Phishing** — Fake giveaways, malicious links, or account theft lead to an instant ban.',
        ].join('\n\n'),
        footer: '',
      },
      {
        title: '📂 Channel Rules',
        color: '#06B6D4',
        description: [
          '• **Use Dedicated Channels** — Keep discussions, mini-games, economy, and casino commands in their proper channels.',
          '• **No Impersonation** — Never impersonate staff, creators, or fellow members.',
          '• **Respect Staff Decisions** — Follow staff guidance. Open a support ticket if you need a decision reviewed.',
          '• **Keep It Constructive** — Friendly banter is welcome; toxicity and drama-baiting are not.',
        ].join('\n\n'),
        footer: '',
      },
      {
        title: '🛡️ Punishment Escalation',
        color: '#F59E0B',
        description: [
          '`1st Offense` ▸ Formal Warning',
          '`2nd Offense` ▸ Mute / Timeout',
          '`3rd Offense` ▸ Temporary Ban',
          '`4th Offense` ▸ Permanent Ban',
          '───────────────',
          'Staff may escalate immediately for severe violations (scams, NSFW, raids, or slurs). Open a support ticket anytime for help or appeals.',
        ].join('\n'),
        footer: 'Fallen Angel • Official Rules',
      },
    ],
  },
  reactionRoles: {
    channelName: '#🪸・self-roles',
    title: '✨ Notification Ping Roles',
    color: '#8B5CF6',
    description: [
      'React below to opt into community ping notifications:',
      '',
      '📝 **Codes Ping** · 🎉 **Giveaway Ping** · 💈 **Polls Ping** · 🥂 **Event Ping** · 📹 **Content Ping**',
      '',
      '───────────────',
      '*Remove your reaction anytime to opt out.*',
    ].join('\n'),
    roles: [
      { key: 'codes', name: 'Codes Ping', emoji: '📝', color: '#8B5CF6' },
      { key: 'giveaway', name: 'Giveaway Ping', emoji: '🎉', color: '#EC4899' },
      { key: 'polls', name: 'Polls Ping', emoji: '💈', color: '#F59E0B' },
      { key: 'event', name: 'Event Ping', emoji: '🥂', color: '#10B981' },
      { key: 'content', name: 'Content Ping', emoji: '📹', color: '#06B6D4' },
    ],
  },
};

export const LEGACY_STUB_STRINGS = {
  ticketTitle: new Set(['Support Tickets', '']),
  ticketDescription: new Set([
    'Click the button below to create a support ticket.',
    'Need help from staff? Click the button below to open a private support ticket.',
    '',
  ]),
  ticketButton: new Set(['Create Ticket', '']),
  ticketFooter: new Set(['Fallen Angel Support', '']),
  welcomeMessage: new Set([
    'Welcome {user} to {server}!',
    'Welcome to **{server}**, {user}.',
    '',
  ]),
  welcomeTitle: new Set(['🎉 Welcome!', '👋 Welcome, {username}', '']),
  welcomeColor: new Set(['#57F287', '']),
  welcomeFooter: new Set(['Welcome to {server}!', '']),
  boostMessage: new Set(['💎 Thank you {user} for boosting **{server}**!', '']),
  rulesTitle: new Set(['📜 Server Rules & Guidelines', '']),
  rrTitle: new Set(['Choose Your Roles', '']),
  rrDescription: new Set(['Select the roles you want from the menu below.', '']),
};

export function coalesceBotField(value, legacySet, fallback) {
  if (value === null || value === undefined) return fallback;
  const trimmed = String(value).trim();
  if (!trimmed) return fallback;
  if (legacySet && (legacySet.has(trimmed) || legacySet.has(String(value)))) {
    return fallback;
  }
  return value;
}

export const DEFAULT_TICKET_PANEL = {
  title: BOT_DEFAULT_TEMPLATES.tickets.title,
  color: BOT_DEFAULT_TEMPLATES.tickets.color,
  description: BOT_DEFAULT_TEMPLATES.tickets.description,
  footer: BOT_DEFAULT_TEMPLATES.tickets.footer,
  buttonLabel: BOT_DEFAULT_TEMPLATES.tickets.buttonLabel,
};

export const DEFAULT_RULES_EMBEDS = BOT_DEFAULT_TEMPLATES.rules.embeds;

export const DEFAULT_INFO_GUIDE = {
  title: '🎯 Activity Hub',
  color: '#06B6D4',
  description: [
    'Solo puzzles, 1v1 duels, party trivia, and level progression tiers.',
    '───────────────',
    '• **Mini-Games**: `/tictactoe` · `/connect4` · `/rps` · `/wordle` · `/memory`',
    '• **Puzzle Arena**: `/puzzle mode:Solo` (150–400 Coins) · `/puzzle mode:1v1`',
    '• **Party & Trivia**: `/trivia` · `/fight` · `/roll`',
  ].join('\n\n'),
  footer: 'Fallen Angel • Activity Hub • Auto-Panel',
};

export const DEFAULT_REACTION_ROLE = {
  title: BOT_DEFAULT_TEMPLATES.reactionRoles.title,
  color: BOT_DEFAULT_TEMPLATES.reactionRoles.color,
  description: BOT_DEFAULT_TEMPLATES.reactionRoles.description,
  roles: BOT_DEFAULT_TEMPLATES.reactionRoles.roles,
};

export const DEFAULT_WELCOME_TEMPLATE = {
  welcomeMessage: BOT_DEFAULT_TEMPLATES.welcome.welcomeContent,
  welcomeEmbed: {
    title: BOT_DEFAULT_TEMPLATES.welcome.welcomeTitle,
    subtitle: BOT_DEFAULT_TEMPLATES.welcome.welcomeSubtitle,
    color: BOT_DEFAULT_TEMPLATES.welcome.welcomeAccent,
    secondaryColor: BOT_DEFAULT_TEMPLATES.welcome.welcomeSecondaryAccent,
    footer: BOT_DEFAULT_TEMPLATES.welcome.welcomeFooter,
    thumbnail: true,
  },
  leaveMessage: BOT_DEFAULT_TEMPLATES.welcome.leaveMessage,
  leaveEmbed: {
    title: BOT_DEFAULT_TEMPLATES.welcome.leaveTitle,
    color: BOT_DEFAULT_TEMPLATES.welcome.leaveColor,
    footer: BOT_DEFAULT_TEMPLATES.welcome.leaveFooter,
    thumbnail: true,
  },
  boostMessage: BOT_DEFAULT_TEMPLATES.welcome.boostMessage,
};

export const DEFAULT_AUTOMOD_PRESET = {
  enabled: true,
  mode: 'medium',
  spamEnabled: true,
  spamThreshold: 6,
  mentionsEnabled: false,
  maxMentions: 5,
  linksEnabled: false,
  invitesBlocked: false,
  badWordsEnabled: true,
  capsEnabled: false,
  timeoutMinutes: 5,
};

export const DEFAULT_LEVELING_PRESET = {
  enabled: true,
  announceLevelUp: true,
  levelUpMessage: '{user} has leveled up to level {level}!',
  xpCooldown: 20,
  xpMultiplier: 1,
  xpPerMessage: { min: 15, max: 25 },
};
