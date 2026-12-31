// dashboard/lib/commandCatalog.js — canonical command registry for Command Access Control

export const PROTECTED_COMMANDS = new Set(['commands', 'configwizard']);

export const COMMAND_CATEGORIES = [
  {
    key: 'birthday',
    folder: 'Birthday',
    displayName: 'Birthday',
    icon: '🎂',
    commands: [
      { name: 'birthday', description: 'Set, view, list, or configure birthday announcements.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'community',
    folder: 'Community',
    displayName: 'Community',
    icon: '👥',
    commands: [
      { name: 'app-admin', description: 'Manage staff & role applications.', protected: false, isSubcommand: false },
      { name: 'apply', description: 'Apply for an open server role.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'core',
    folder: 'Core',
    displayName: 'Core',
    icon: 'ℹ️',
    commands: [
      { name: 'commands', description: 'Enable or disable bot commands and categories for this server.', protected: true, isSubcommand: false },
      { name: 'configwizard', description: 'Open the server configuration dashboard and setup wizard.', protected: true, isSubcommand: false },
      { name: 'help', description: 'Displays the help menu with all available commands.', protected: false, isSubcommand: false },
      { name: 'ping', description: 'Check Fallen Angel latency and API status.', protected: false, isSubcommand: false },
      { name: 'setup', description: 'Interactive modular server setup wizard, sync, channel locks, and cleanup.', protected: false, isSubcommand: false },
      { name: 'stats', description: 'View bot statistics and uptime.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'economy',
    folder: 'Economy',
    displayName: 'Economy',
    icon: '💰',
    commands: [
      { name: 'bail', description: 'Pay heavy bail to free a jailed criminal and lift their Discord timeout.', protected: false, isSubcommand: false },
      { name: 'balance', description: 'Check wallet and bank balance.', protected: false, isSubcommand: false },
      { name: 'beg', description: 'Beg for a small amount of money.', protected: false, isSubcommand: false },
      { name: 'buy', description: 'Buy an item from the shop.', protected: false, isSubcommand: false },
      { name: 'crime', description: 'Attempt a stealth crime — busts trigger real timeout & bail.', protected: false, isSubcommand: false },
      { name: 'daily', description: 'Claim your daily cash reward and build your streak.', protected: false, isSubcommand: false },
      { name: 'deposit', description: 'Deposit money from your wallet into your bank.', protected: false, isSubcommand: false },
      { name: 'economy', description: 'Economy management commands.', protected: false, isSubcommand: false },
      { name: 'eleaderboard', description: 'View the server economy net-worth leaderboard.', protected: false, isSubcommand: false },
      { name: 'fish', description: 'Go fishing to catch fish and earn money.', protected: false, isSubcommand: false },
      { name: 'gamble', description: 'Gamble cash privately for 2x — wins are showcased in Casino.', protected: false, isSubcommand: false },
      { name: 'inventory', description: 'View your economy inventory.', protected: false, isSubcommand: false },
      { name: 'mine', description: 'Go mining to earn money.', protected: false, isSubcommand: false },
      { name: 'mines', description: 'Uncover gems and cash out before hitting a bomb.', protected: false, isSubcommand: false },
      { name: 'pay', description: 'Pay another user some of your cash.', protected: false, isSubcommand: false },
      { name: 'rob', description: 'Stealthily rob another user — real jail & bail if busted.', protected: false, isSubcommand: false },
      { name: 'roulette', description: 'Spin the roulette wheel privately.', protected: false, isSubcommand: false },
      { name: 'shop', description: 'Browse the economy shop.', protected: false, isSubcommand: false },
      { name: 'shop-config', description: 'Configure shop settings.', protected: false, isSubcommand: false },
      { name: 'slots', description: 'Spin the 3-reel slot machine privately.', protected: false, isSubcommand: false },
      { name: 'withdraw', description: 'Withdraw money from your bank to your wallet.', protected: false, isSubcommand: false },
      { name: 'work', description: 'Work to earn some money.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'fun',
    folder: 'Fun',
    displayName: 'Fun',
    icon: '🎮',
    commands: [
      { name: 'blackjack', description: 'Play interactive Blackjack.', protected: false, isSubcommand: false },
      { name: 'coinflip', description: 'Call Heads or Tails privately.', protected: false, isSubcommand: false },
      { name: 'connect4', description: 'Play an interactive game of Connect 4.', protected: false, isSubcommand: false },
      { name: 'count', description: 'Manage the server counting game.', protected: false, isSubcommand: false },
      { name: 'fight', description: 'Starts a simulated 1v1 text-based battle.', protected: false, isSubcommand: false },
      { name: 'guessnumber', description: 'Guess the secret number with Higher/Lower hints.', protected: false, isSubcommand: false },
      { name: 'memory', description: 'Play a solo 4x4 emoji pair-matching memory game.', protected: false, isSubcommand: false },
      { name: 'puzzle', description: 'Solve timed puzzles for Coins or race another member.', protected: false, isSubcommand: false },
      { name: 'roll', description: 'Rolls dice using standard notation (e.g., 2d20).', protected: false, isSubcommand: false },
      { name: 'rps', description: 'Play Rock Paper Scissors solo or vs a friend.', protected: false, isSubcommand: false },
      { name: 'tictactoe', description: 'Play Tic-Tac-Toe solo or against another user.', protected: false, isSubcommand: false },
      { name: 'trivia', description: 'Host a 5-round live Party Trivia lobby or play solo.', protected: false, isSubcommand: false },
      { name: 'wordle', description: 'Play a solo 5-letter Wordle guessing game.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'giveaway',
    folder: 'Giveaway',
    displayName: 'Giveaway',
    icon: '🎉',
    commands: [
      { name: 'giveaway', description: 'Create, manage, preview, reroll, and configure server giveaways.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'jointocreate',
    folder: 'JoinToCreate',
    displayName: 'Join To Create',
    icon: '🔌',
    commands: [
      { name: 'jointocreate', description: 'Manage Join to Create voice channels system.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'leveling',
    folder: 'Leveling',
    displayName: 'Leveling',
    icon: '📊',
    commands: [
      { name: 'leaderboard', description: 'View the server XP leaderboard.', protected: false, isSubcommand: false },
      { name: 'level', description: 'Manage the leveling system.', protected: false, isSubcommand: false },
      { name: 'leveladd', description: 'Add levels to a user.', protected: false, isSubcommand: false },
      { name: 'levelremove', description: 'Remove levels from a user.', protected: false, isSubcommand: false },
      { name: 'levelset', description: 'Set the level for a user.', protected: false, isSubcommand: false },
      { name: 'rank', description: 'Check rank card and XP progress.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'logging',
    folder: 'Logging',
    displayName: 'Logging',
    icon: '📝',
    commands: [
      { name: 'logging', description: 'Manage server logging — channels, filters, and event categories.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'moderation',
    folder: 'Moderation',
    displayName: 'Moderation',
    icon: '🛡️',
    commands: [
      { name: 'ban', description: 'Ban a user from the server.', protected: false, isSubcommand: false },
      { name: 'cases', description: 'View moderation cases and audit logs.', protected: false, isSubcommand: false },
      { name: 'dm', description: 'Send a direct message to a user (Staff only).', protected: false, isSubcommand: false },
      { name: 'kick', description: 'Kick a user from the server.', protected: false, isSubcommand: false },
      { name: 'lock', description: 'Lock a channel to prevent members from sending messages.', protected: false, isSubcommand: false },
      { name: 'massban', description: 'Ban multiple users from the server at once.', protected: false, isSubcommand: false },
      { name: 'masskick', description: 'Kick multiple users from the server at once.', protected: false, isSubcommand: false },
      { name: 'purge', description: 'Delete a specific amount of messages.', protected: false, isSubcommand: false },
      { name: 'role', description: 'Create roles, update permissions, assign roles, and configure auto-roles.', protected: false, isSubcommand: false },
      { name: 'say', description: 'Send a plain message as the bot.', protected: false, isSubcommand: false },
      { name: 'timeout', description: 'Timeout a user for a specific duration.', protected: false, isSubcommand: false },
      { name: 'unban', description: 'Unban a user from the server.', protected: false, isSubcommand: false },
      { name: 'unlock', description: 'Unlock a previously locked channel.', protected: false, isSubcommand: false },
      { name: 'untimeout', description: 'Remove timeout from a user.', protected: false, isSubcommand: false },
      { name: 'usernotes', description: 'Manage user notes for moderation purposes.', protected: false, isSubcommand: false },
      { name: 'warn', description: 'Warn a user.', protected: false, isSubcommand: false },
      { name: 'warnings', description: 'View all warnings for a user.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'music',
    folder: 'Music',
    displayName: 'Music',
    icon: '🎵',
    commands: [
      { name: 'music', description: 'Manage playback, queue, and voice session settings.', protected: false, isSubcommand: false },
      { name: 'nowplaying', description: 'Show the currently playing track.', protected: false, isSubcommand: false },
      { name: 'play', description: 'Play a song or add it to the queue.', protected: false, isSubcommand: false },
      { name: 'queue', description: 'Show the current music queue.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'reaction_roles',
    folder: 'Reaction_roles',
    displayName: 'Reaction Roles',
    icon: '🎭',
    commands: [
      { name: 'reactroles', description: 'Manage reaction role assignments.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'search',
    folder: 'Search',
    displayName: 'Search',
    icon: '🔍',
    commands: [
      { name: 'search', description: 'Search the web and dictionaries.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'serverstats',
    folder: 'ServerStats',
    displayName: 'Server Stats',
    icon: '📈',
    commands: [
      { name: 'serverstats', description: 'Manage server statistics counter channels.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'ticket',
    folder: 'Ticket',
    displayName: 'Ticket',
    icon: '🎫',
    commands: [
      { name: 'claim', description: 'Claims an open ticket, assigning it to you.', protected: false, isSubcommand: false },
      { name: 'close', description: 'Closes the current ticket.', protected: false, isSubcommand: false },
      { name: 'priority', description: 'Sets the priority level for the current support ticket.', protected: false, isSubcommand: false },
      { name: 'ticket', description: 'Configure ticket panel, categories, staff roles, and transcripts.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'tools',
    folder: 'Tools',
    displayName: 'Tools',
    icon: '🛠️',
    commands: [
      { name: 'calculate', description: 'Evaluate a mathematical expression.', protected: false, isSubcommand: false },
      { name: 'countdown', description: 'Start a countdown timer.', protected: false, isSubcommand: false },
      { name: 'customcmd', description: 'Create, run, list, or delete server custom tag commands.', protected: false, isSubcommand: false },
      { name: 'embedbuilder', description: 'Build and post a fully custom embed with live preview.', protected: false, isSubcommand: false },
      { name: 'poll', description: 'Create a simple poll with up to 10 options.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'utility',
    folder: 'Utility',
    displayName: 'Utility',
    icon: '🔧',
    commands: [
      { name: 'avatar', description: 'View a member avatar in high resolution.', protected: false, isSubcommand: false },
      { name: 'emojis', description: 'Browse, send, or install Fallen Angel Application Emojis.', protected: false, isSubcommand: false },
      { name: 'report', description: 'Report a user to server staff or configure report channel.', protected: false, isSubcommand: false },
      { name: 'serverinfo', description: 'Get detailed information about the server.', protected: false, isSubcommand: false },
      { name: 'todo', description: 'Manage your personal to-do list.', protected: false, isSubcommand: false },
      { name: 'userinfo', description: 'Get detailed information about a user.', protected: false, isSubcommand: false },
      { name: 'weather', description: 'Get real-time weather information for a location.', protected: false, isSubcommand: false },
      { name: 'wipedata', description: 'Delete all your personal data from the bot.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'verification',
    folder: 'Verification',
    displayName: 'Verification',
    icon: '✅',
    commands: [
      { name: 'verification', description: 'Manage the server verification system.', protected: false, isSubcommand: false },
      { name: 'verify', description: 'Verify yourself and gain access to the server.', protected: false, isSubcommand: false },
    ],
  },
  {
    key: 'welcome',
    folder: 'Welcome',
    displayName: 'Welcome',
    icon: '👋',
    commands: [
      { name: 'greet', description: 'Manage welcome & goodbye settings.', protected: false, isSubcommand: false },
      { name: 'welcome', description: 'Configure the welcome system.', protected: false, isSubcommand: false },
    ],
  },
];

function normalizeToggleRecord(raw) {
  if (!raw) return {};
  if (Array.isArray(raw)) {
    return Object.fromEntries(raw.map((entry) => [String(entry).toLowerCase(), true]));
  }
  if (typeof raw === 'object') {
    return Object.fromEntries(Object.entries(raw).map(([k, v]) => [String(k).toLowerCase(), Boolean(v)]));
  }
  return {};
}

export function buildCommandAccessSnapshot(guildConfig = {}) {
  const disabledCommands = normalizeToggleRecord(guildConfig?.disabledCommands);
  const disabledCategories = normalizeToggleRecord(guildConfig?.disabledCategories);

  const categories = COMMAND_CATEGORIES.map((category) => {
    const categoryDisabled = Boolean(disabledCategories[category.key]);
    const enabledCommands = [];
    const disabledCommandNames = [];

    for (const cmd of category.commands) {
      const key = cmd.name.toLowerCase();
      const enabled = cmd.protected || (!disabledCommands[key] && !categoryDisabled);
      if (enabled) enabledCommands.push(cmd.name);
      else disabledCommandNames.push(cmd.name);
    }

    return {
      ...category,
      categoryDisabled,
      enabledCount: enabledCommands.length,
      disabledCount: disabledCommandNames.length,
      totalCount: category.commands.length,
      enabledCommands,
      disabledCommandNames,
    };
  });

  const totalCommands = categories.reduce((sum, c) => sum + c.totalCount, 0);
  const enabledTotal = categories.reduce((sum, c) => sum + c.enabledCount, 0);

  return {
    categories,
    disabledCommands,
    disabledCategories,
    totalCommands,
    enabledTotal,
    disabledTotal: totalCommands - enabledTotal,
  };
}
