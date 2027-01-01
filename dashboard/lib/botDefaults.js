// Canonical Fallen Angel 1-Click Bot Setup Defaults (synced with src/services/channelSetupService.js)

export const DEFAULT_TICKET_PANEL = {
  title: '🎟️ Support Tickets',
  color: '#2ECC71',
  description:
    'Need assistance with roles, moderation reviews, bug reports, or giveaway claims?\n\nClick **Submit a ticket** below to open a private channel with **Support Staff**.',
  footer: 'Fallen Angel Support • Auto-Panel',
  buttonLabel: 'Submit a ticket',
};

export const DEFAULT_RULES_EMBEDS = [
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
    title: '📂 Channel Conduct',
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
    title: '🛡️ Moderation & Escalation',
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
];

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
  title: '✨ Notification Ping Roles',
  color: '#8B5CF6',
  description: [
    'React below to opt into community ping notifications:',
    '',
    '📢 **Announcements** · 🎉 **Giveaways** · 🕹️ **Events** · 🔔 **Polls**',
    '',
    '───────────────',
    '*Remove your reaction anytime to opt out.*',
  ].join('\n'),
};

export const DEFAULT_WELCOME_TEMPLATE = {
  welcomeMessage: 'Welcome to **{server}**, {user}.',
  welcomeEmbed: {
    title: '👋 Welcome, {username}',
    color: '#FF2E93',
    footer: 'Fallen Angel • Welcome',
    thumbnail: true,
  },
  leaveMessage: '{user.tag} has left **{server}**.',
  leaveEmbed: {
    title: '👋 Goodbye',
    color: '#ED4245',
    footer: 'Goodbye from {server}!',
    thumbnail: true,
  },
  boostMessage: '💎 Thank you {user} for boosting **{server}**!',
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
