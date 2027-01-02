import crypto from 'node:crypto';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  GuildExplicitContentFilter,
  GuildSystemChannelFlags,
  GuildVerificationLevel,
  MessageFlags,
  MessageType,
  PermissionFlagsBits,
  PermissionsBitField,
  StringSelectMenuBuilder,
} from 'discord.js';
import { createGameEmbed, disableRows } from '../commands/Fun/modules/gameUtils.js';
import { logger } from '../utils/logger.js';
import { getGuildConfig, updateGuildConfig } from './config/guildConfig.js';
import {
  getJoinToCreateConfig,
  getWelcomeConfig,
  removeJoinToCreateTrigger,
  saveJoinToCreateConfig,
  updateWelcomeConfig,
} from '../utils/database.js';
import { getReactionRoleKey } from '../utils/database/keys.js';
import { pgDb } from '../utils/postgresDatabase.js';
import { renderSectionBanner } from '../utils/canvasCards.js';
import { CRIMINAL_ROLE_NAME, ensureCriminalRole } from './crimeConsequenceService.js';
import {
  clearGuildChannelLocks,
  getGuildChannelLocks,
  saveGuildChannelLocks,
} from './channelLockService.js';
import {
  ACHIEVEMENT_ROLES,
  buildAchievementRoleGuideLines,
  buildLevelTierGuideLines,
  ensureProgressionAndAchievementRoles,
  LEVEL_TIER_ROLES,
} from './progressionRoleService.js';
import { BIRTHDAY_GIFT_COINS } from './birthdayService.js';

export const CURRENT_SETUP_VERSION = 8;

export const CATEGORY_LAYOUT_ORDER = [
  'status',
  'info',
  'events',
  'activity',
  'economy',
  'lounge',
  'tickets',
  'logs',
];

const MEMBER_COUNTER_COOLDOWN_MS = 6 * 60 * 1000; // 6 minutes (Discord voice rename rate-limit guard)
const memberCounterState = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function suppressDefaultSystemMessages(guild) {
  if (!guild?.id) return false;
  const botMember = guild.members?.me;
  if (!botMember?.permissions?.has(PermissionFlagsBits.ManageGuild)) {
    return false;
  }
  try {
    await guild.setSystemChannelFlags([
      GuildSystemChannelFlags.SuppressJoinNotifications,
      GuildSystemChannelFlags.SuppressPremiumSubscriptions,
      GuildSystemChannelFlags.SuppressGuildReminderNotifications,
      GuildSystemChannelFlags.SuppressJoinNotificationReplies,
    ]);
    return true;
  } catch (error) {
    logger.debug(`Could not update systemChannelFlags for guild ${guild.id}:`, error?.message || error);
    return false;
  }
}

export async function deleteSetupMessageByRef(client, channelId, messageId) {
  if (!client || !channelId || !messageId) return false;
  try {
    const channel =
      client.channels?.cache?.get(channelId) ||
      (await client.channels?.fetch?.(channelId).catch(() => null));
    if (!channel?.messages?.fetch) return false;
    const msg = await channel.messages.fetch(messageId).catch(() => null);
    if (!msg || typeof msg.delete !== 'function') return false;
    await msg.delete().catch(() => null);
    return true;
  } catch {
    return false;
  }
}

export async function cleanupPreviousSetupMessage(client, locks) {
  if (!locks?.lastSetupDmId || !locks?.lastSetupChannelId) return false;
  return await deleteSetupMessageByRef(client, locks.lastSetupChannelId, locks.lastSetupDmId);
}

export const ROLE_SUITE_DEFINITIONS = [
  {
    key: 'admin',
    name: 'Admin',
    color: '#EF4444',
    hoist: true,
    permissions: [PermissionFlagsBits.Administrator],
    summary: 'Administrator (full server control)',
  },
  {
    key: 'moderator',
    name: 'Moderator',
    color: '#8B5CF6',
    hoist: true,
    permissions: [
      PermissionFlagsBits.ViewAuditLog,
      PermissionFlagsBits.ManageNicknames,
      PermissionFlagsBits.ModerateMembers,
      PermissionFlagsBits.KickMembers,
      PermissionFlagsBits.BanMembers,
      PermissionFlagsBits.ManageMessages,
      PermissionFlagsBits.MuteMembers,
      PermissionFlagsBits.DeafenMembers,
      PermissionFlagsBits.MoveMembers,
    ],
    summary: 'Audit Log, Nicknames, Timeout, Kick, Ban, Manage Messages, Voice Mod',
  },
  {
    key: 'support',
    name: 'Support Staff',
    color: '#10B981',
    hoist: true,
    permissions: [
      PermissionFlagsBits.ViewAuditLog,
      PermissionFlagsBits.ManageMessages,
      PermissionFlagsBits.ReadMessageHistory,
    ],
    summary: 'Audit Log, Manage Messages, Read History + Ticket & Server Log access',
  },
  {
    key: 'bots',
    name: 'Bots',
    color: '#06B6D4',
    hoist: true,
    permissions: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.AttachFiles,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.UseExternalEmojis,
      PermissionFlagsBits.AddReactions,
    ],
    summary: 'Standard bot permissions (auto-assigned to joining bots)',
  },
  {
    key: 'member',
    name: 'Member',
    color: '#2ECC71',
    hoist: true,
    permissions: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.AddReactions,
      PermissionFlagsBits.UseExternalEmojis,
      PermissionFlagsBits.AttachFiles,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.Connect,
      PermissionFlagsBits.Speak,
      PermissionFlagsBits.UseVAD,
    ],
    summary: 'Clean default chat & voice permissions (auto-assigned to new members)',
  },
];

export const PING_ROLE_DEFINITIONS = [
  { key: 'codes', name: 'Codes Ping', emoji: '📝', color: '#8B5CF6' },
  { key: 'giveaway', name: 'Giveaway Ping', emoji: '🎉', color: '#EC4899' },
  { key: 'polls', name: 'Polls Ping', emoji: '💈', color: '#F59E0B' },
  { key: 'event', name: 'Event Ping', emoji: '🥂', color: '#10B981' },
  { key: 'content', name: 'Content Ping', emoji: '📹', color: '#06B6D4' },
];

export const CUSTOMIZER_ROLE_OPTIONS = [
  { key: 'admin', label: 'Admin', emoji: '👑', description: 'Server management & administrator permissions' },
  { key: 'moderator', label: 'Moderator', emoji: '🛡️', description: 'Moderation & timeout permissions' },
  { key: 'support', label: 'Support Staff', emoji: '🎧', description: 'Ticket staff & channel support permissions' },
  { key: 'bots', label: 'Bots', emoji: '🤖', description: 'Auto-assigned role for bots' },
  { key: 'member', label: 'Member', emoji: '🌿', description: 'Auto-assigned default role for members' },
  { key: 'criminal', label: 'Criminal', emoji: '⛓️', description: 'Assigned when busted committing crimes' },
  { key: 'level_tiers', label: 'Level Tiers (6)', emoji: '🏅', description: 'Shy (Lv2) up to Server Legend (Lv40)' },
  { key: 'achievements', label: 'Achievement Roles (5)', emoji: '🏆', description: 'Gambler, Investor, Miner, Puzzle Master, Dedicated' },
  { key: 'ping_codes', label: 'Codes Ping', emoji: '📝', description: 'Mentionable Codes ping role' },
  { key: 'ping_giveaway', label: 'Giveaway Ping', emoji: '🎉', description: 'Mentionable Giveaway ping role' },
  { key: 'ping_polls', label: 'Polls Ping', emoji: '💈', description: 'Mentionable Polls ping role' },
  { key: 'ping_event', label: 'Event Ping', emoji: '🥂', description: 'Mentionable Event ping role' },
  { key: 'ping_content', label: 'Content Ping', emoji: '📹', description: 'Mentionable Content ping role' },
];

export const ALL_CUSTOMIZER_ROLE_KEYS = CUSTOMIZER_ROLE_OPTIONS.map((r) => r.key);

export const SETUP_MODULES = {
  roles: {
    key: 'roles',
    label: 'Roles & Permissions',
    emoji: '🛡️',
    categoryName: 'Role Hierarchy',
    aliases: ['rolehierarchy'],
    summary: 'Admin, Moderator, Support Staff, Member, Level Tiers, Achievement & Ping Roles',
    isRoleModule: true,
    channels: [],
  },
  status: {
    key: 'status',
    label: 'Server Status',
    emoji: '⛩️',
    categoryName: '⛩️ Server Status',
    aliases: ['serverstatus'],
    summary: 'Pinned at top (pos 0): Members counter & Active Status voice channels',
    pinnedTop: true,
    accessMode: 'status_locked',
    channels: [
      {
        field: 'membersCounterChannelId',
        name: '🗺️・Members : 0',
        aliases: ['members', 'memberscounter'],
        type: ChannelType.GuildVoice,
        dynamicMemberName: true,
      },
      {
        field: 'statusChannelId',
        name: '📊・Status: Active ✅',
        aliases: ['status', 'statusactive'],
        type: ChannelType.GuildVoice,
      },
    ],
  },
  info: {
    key: 'info',
    label: 'Information',
    emoji: '🌎',
    categoryName: '🌎 | Information',
    aliases: ['information', 'informationhub'],
    summary: 'Read-only: welcome, rules, announcements, boosts, level, self-roles & birthdays',
    accessMode: 'read_only',
    channels: [
      {
        field: 'welcomeChannelId',
        name: '👋・welcome',
        aliases: ['welcome'],
        type: ChannelType.GuildText,
        topic: 'Welcome cards for new members',
      },
      {
        field: 'rulesChannelId',
        name: '📖・server-rules',
        aliases: ['serverrules', 'rules'],
        type: ChannelType.GuildText,
        topic: 'Server rules and guidelines',
      },
      {
        field: 'announcementsChannelId',
        name: '📣・announcement',
        aliases: ['announcement', 'announcements'],
        type: ChannelType.GuildText,
        topic: 'Important server announcements',
      },
      {
        field: 'boostsChannelId',
        name: '🚀・boosts',
        aliases: ['boosts', 'boost'],
        type: ChannelType.GuildText,
        topic: 'Server boost perks and shoutouts',
      },
      {
        field: 'levelChannelId',
        name: '🔥・level',
        aliases: ['level', 'levels'],
        type: ChannelType.GuildText,
        topic: 'Leveling announcements, /rank & /leaderboard milestones',
      },
      {
        field: 'selfrolesChannelId',
        name: '🪸・self-roles',
        aliases: ['selfroles', 'reactionroles'],
        type: ChannelType.GuildText,
        topic: 'Pick your community ping roles here',
      },
      {
        field: 'birthdaysChannelId',
        name: '🎂・birthdays',
        aliases: ['birthdays', 'birthday'],
        type: ChannelType.GuildText,
        topic: 'Register your birthday and celebrate daily server birthdays!',
      },
    ],
  },
  events: {
    key: 'events',
    label: 'Events & Giveaways',
    emoji: '👑',
    categoryName: '👑 | Events',
    aliases: ['events'],
    summary: '🥂・event, 🎀・giveaway & 🫧・Event (Stage)',
    accessMode: 'public',
    channels: [
      {
        field: 'eventsChannelId',
        name: '🥂・event',
        aliases: ['event', 'events'],
        type: ChannelType.GuildText,
        topic: 'Events, polls & countdowns (/poll, /countdown)',
      },
      {
        field: 'giveawaysChannelId',
        name: '🎀・giveaway',
        aliases: ['giveaway', 'giveaways'],
        type: ChannelType.GuildText,
        topic: 'Community giveaways (/giveaway create, end, reroll)',
        channelMode: 'giveaway_public',
      },
      {
        field: 'eventVoiceChannelId',
        name: '🫧・Event',
        aliases: ['event', 'eventvoice'],
        type: ChannelType.GuildStageVoice,
        fallbackType: ChannelType.GuildVoice,
        acceptTypes: [ChannelType.GuildStageVoice, ChannelType.GuildVoice],
        channelMode: 'lounge_music_voice',
      },
    ],
  },
  lounge: {
    key: 'lounge',
    label: 'Lounge',
    emoji: '🐚',
    categoryName: '🐚 | Lounge',
    aliases: ['lounge', 'voiceactivity', 'voiceandactivity', 'voicemusicactivity', 'musiclounge'],
    summary: '🎵・music-requests, 🎶・Music Lounge, 🎮・Activity & Games, ➕・Join to Create',
    accessMode: 'public',
    channels: [
      {
        field: 'musicChannelId',
        name: '🎵・music-requests',
        aliases: ['musicrequests', 'music', 'musiccommands'],
        type: ChannelType.GuildText,
        topic: 'Music requests (/play, /music, /queue, /nowplaying) & Voice Activities guide',
      },
      {
        field: 'musicVoiceChannelId',
        name: '🎶・Music Lounge',
        aliases: ['musiclounge', 'musicvoice'],
        type: ChannelType.GuildVoice,
        channelMode: 'lounge_music_voice',
      },
      {
        field: 'activityVoiceChannelId',
        name: '🎮・Activity & Games',
        aliases: ['activitygames', 'activityvoice', 'voicegames'],
        type: ChannelType.GuildVoice,
        channelMode: 'lounge_activity_voice',
      },
      {
        field: 'jtcChannelId',
        name: '➕・Join to Create',
        aliases: ['jointocreate', 'jtc'],
        type: ChannelType.GuildVoice,
        channelMode: 'lounge_music_voice',
      },
    ],
  },
  activity: {
    key: 'activity',
    label: 'Activity Hub',
    emoji: '🎯',
    categoryName: '🎯 | Activity Hub',
    aliases: ['activityhub', 'activitygames', 'activityandgames'],
    summary: '📜・info (Activity Guide), 🕹️・mini-games, 🧩・puzzle & 🎲・party-trivia',
    accessMode: 'public',
    channels: [
      {
        field: 'activityInfoChannelId',
        name: '📜・info',
        aliases: ['info', 'activityinfo', 'gamesinfo'],
        type: ChannelType.GuildText,
        topic: 'Read-only guide to all mini-games, rules, and friend challenges',
        channelMode: 'read_only',
        requireSameParent: true,
      },
      {
        field: 'gamesChannelId',
        name: '🕹️・mini-games',
        aliases: ['minigames', 'games'],
        type: ChannelType.GuildText,
        topic: 'Interactive mini-games: /tictactoe, /connect4, /wordle, /memory, /rps, /guessnumber',
      },
      {
        field: 'puzzleChannelId',
        name: '🧩・puzzle',
        aliases: ['puzzle', 'puzzles'],
        type: ChannelType.GuildText,
        topic: 'Solo brain-teasers & 1v1 puzzle duels: /puzzle',
      },
      {
        field: 'partyChannelId',
        name: '🎲・party-trivia',
        aliases: ['partytrivia', 'party'],
        type: ChannelType.GuildText,
        topic: 'Party & trivia fun: /trivia, /fight, /roll',
      },
    ],
  },
  economy: {
    key: 'economy',
    label: 'Economy, Crime & Casino',
    emoji: '💸',
    categoryName: '💸 | Economy',
    aliases: ['economy', 'economycrime', 'economyandcrime'],
    summary: '📜・info (Most Wanted), 🏦・bank, 🦹・crime & 🎰・casino',
    accessMode: 'public',
    channels: [
      {
        field: 'economyInfoChannelId',
        name: '📜・info',
        aliases: ['info', 'economyinfo', 'crimeinfo'],
        type: ChannelType.GuildText,
        topic: 'Read-only Economy, Crime, Bail, Casino Guide & Live Most Wanted Board',
        channelMode: 'read_only',
        requireSameParent: true,
      },
      {
        field: 'economyChannelId',
        name: '🏦・bank',
        aliases: ['bank', 'bankandwork'],
        type: ChannelType.GuildText,
        topic: 'Economy & Banking: /balance, /work, /daily, /deposit, /withdraw, /shop, /buy, /pay, /fish, /mine, /beg',
      },
      {
        field: 'crimeChannelId',
        name: '🦹・crime',
        aliases: ['crime', 'crimeandrob'],
        type: ChannelType.GuildText,
        topic: 'Stealth Crime, Jail & Bail: /crime, /rob, /bail, /bet',
      },
      {
        field: 'casinoChannelId',
        name: '🎰・casino',
        aliases: ['casino', 'gambling'],
        type: ChannelType.GuildText,
        topic: 'Casino Floor: /roulette, /slots, /mines, /blackjack, /coinflip, /gamble',
      },
    ],
  },
  tickets: {
    key: 'tickets',
    label: 'Ticket Support',
    emoji: '🎫',
    categoryName: '🎫 | Ticket',
    aliases: ['ticket', 'tickets'],
    summary: '🎟️・support_ticket (modal panel) & 📮・transcripts (staff-only)',
    accessMode: 'ticket_category',
    channels: [
      {
        field: 'ticketChannelId',
        name: '🎟️・support_ticket',
        aliases: ['supportticket', 'ticket'],
        type: ChannelType.GuildText,
        topic: 'Need help? Click Submit a ticket below to open a private support ticket.',
        channelMode: 'ticket_public',
      },
      {
        field: 'transcriptsChannelId',
        name: '📮・transcripts',
        aliases: ['transcripts', 'transcript'],
        type: ChannelType.GuildText,
        topic: 'Private ticket transcripts archive (Support Staff & Admins only).',
        channelMode: 'staff_private',
      },
    ],
  },
  logs: {
    key: 'logs',
    label: 'Logs and Info (Private)',
    emoji: '📜',
    categoryName: '📜 | Logs and Info',
    aliases: ['logsandinfo', 'serverlogs'],
    summary: '📫・server-info & 📬・server-logs (Support Staff & Admins only)',
    accessMode: 'staff_private',
    channels: [
      {
        field: 'staffChannelId',
        name: '📫・server-info',
        aliases: ['serverinfo', 'commands'],
        type: ChannelType.GuildText,
        topic: 'Private staff info, setup summary, and Fallen Angel Quick-Start Guide',
        channelMode: 'staff_private',
      },
      {
        field: 'modLogsChannelId',
        name: '📬・server-logs',
        aliases: ['serverlogs', 'modlogs'],
        type: ChannelType.GuildText,
        topic: 'Private moderation, audit, and member join/leave logs',
        channelMode: 'staff_private',
      },
    ],
  },
};

export const ALL_MODULE_KEYS = Object.keys(SETUP_MODULES);

export function normalizeSetupName(value = '') {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function hasManageChannelsPermission(guild) {
  const botMember = guild?.members?.me;
  return Boolean(botMember?.permissions?.has(PermissionFlagsBits.ManageChannels));
}

function resolveStaffAndAdminRoleIds(guild, guildConfig, resolvedRolesMap = {}) {
  const staffIds = new Set();
  const adminIds = new Set();

  if (resolvedRolesMap.admin?.id) adminIds.add(resolvedRolesMap.admin.id);
  if (guildConfig?.adminRole && guild.roles.cache.has(guildConfig.adminRole)) {
    adminIds.add(guildConfig.adminRole);
  }
  if (resolvedRolesMap.moderator?.id) staffIds.add(resolvedRolesMap.moderator.id);
  if (resolvedRolesMap.support?.id) staffIds.add(resolvedRolesMap.support.id);
  if (guildConfig?.modRole && guild.roles.cache.has(guildConfig.modRole)) {
    staffIds.add(guildConfig.modRole);
  }
  if (guildConfig?.ticketStaffRoleId && guild.roles.cache.has(guildConfig.ticketStaffRoleId)) {
    staffIds.add(guildConfig.ticketStaffRoleId);
  }

  for (const role of guild.roles.cache.values()) {
    if (role.id === guild.roles.everyone.id) continue;
    const lower = role.name.toLowerCase();
    if (role.permissions.has(PermissionFlagsBits.Administrator) || lower === 'admin') {
      adminIds.add(role.id);
    } else if (
      role.permissions.has(PermissionFlagsBits.ManageGuild) ||
      lower === 'moderator' ||
      lower === 'support staff'
    ) {
      staffIds.add(role.id);
    }
  }

  return {
    adminIds: [...adminIds].filter((id) => guild.roles.cache.has(id)),
    staffIds: [...new Set([...adminIds, ...staffIds])].filter((id) => guild.roles.cache.has(id)),
  };
}

function resolveMemberRoleIds(guild, resolvedRolesMap = {}) {
  const ids = new Set();
  if (resolvedRolesMap?.member?.id) ids.add(resolvedRolesMap.member.id);
  for (const role of guild?.roles?.cache?.values?.() || []) {
    if (role.id === guild.roles.everyone.id) continue;
    const lower = role.name.toLowerCase();
    if (lower === 'member' || lower === 'members') {
      ids.add(role.id);
    }
  }
  return [...ids].filter((id) => guild.roles.cache.has(id));
}

function buildOverwritesForMode(mode, guild, guildConfig, clientId, resolvedRolesMap = {}) {
  const everyoneId = guild.roles.everyone.id;
  const botId = clientId || guild.members.me?.id;
  const { staffIds } = resolveStaffAndAdminRoleIds(guild, guildConfig, resolvedRolesMap);

  if (mode === 'status_locked') {
    const overwrites = [
      {
        id: everyoneId,
        allow: [PermissionFlagsBits.ViewChannel],
        deny: [PermissionFlagsBits.Connect, PermissionFlagsBits.Speak],
      },
    ];
    if (botId) {
      overwrites.push({
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.ManageChannels,
        ],
      });
    }
    return overwrites;
  }

  if (mode === 'read_only') {
    const overwrites = [
      {
        id: everyoneId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AddReactions,
          PermissionFlagsBits.UseApplicationCommands,
        ],
        deny: [
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.CreatePublicThreads,
          PermissionFlagsBits.CreatePrivateThreads,
        ],
      },
    ];
    if (botId) {
      overwrites.push({
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.AddReactions,
          PermissionFlagsBits.ManageMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      });
    }
    for (const roleId of staffIds) {
      overwrites.push({
        id: roleId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      });
    }
    return overwrites;
  }

  if (mode === 'giveaway_public') {
    const overwrites = [
      {
        id: everyoneId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AddReactions,
          PermissionFlagsBits.UseApplicationCommands,
        ],
        deny: [PermissionFlagsBits.SendMessages],
      },
    ];
    if (botId) {
      overwrites.push({
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.AddReactions,
          PermissionFlagsBits.ManageMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      });
    }
    for (const roleId of staffIds) {
      overwrites.push({
        id: roleId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ManageMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      });
    }
    const creatorRoles = Array.isArray(guildConfig?.giveawayCreatorRoles)
      ? guildConfig.giveawayCreatorRoles
      : [];
    for (const roleId of creatorRoles) {
      if (guild.roles.cache.has(roleId) && !staffIds.includes(roleId)) {
        overwrites.push({
          id: roleId,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.EmbedLinks,
            PermissionFlagsBits.ReadMessageHistory,
          ],
        });
      }
    }
    return overwrites;
  }

  if (mode === 'ticket_public') {
    const overwrites = [
      {
        id: everyoneId,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
        deny: [PermissionFlagsBits.SendMessages],
      },
    ];
    if (botId) {
      overwrites.push({
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ManageMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      });
    }
    for (const roleId of staffIds) {
      overwrites.push({
        id: roleId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ManageMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      });
    }
    return overwrites;
  }

  if (mode === 'staff_private') {
    const overwrites = [
      {
        id: everyoneId,
        deny: [PermissionFlagsBits.ViewChannel],
      },
    ];
    if (botId) {
      overwrites.push({
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.ManageMessages,
          PermissionFlagsBits.ManageChannels,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      });
    }
    for (const roleId of staffIds) {
      overwrites.push({
        id: roleId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      });
    }
    return overwrites;
  }

  if (mode === 'lounge_music_voice') {
    const memberRoleIds = resolveMemberRoleIds(guild, resolvedRolesMap);
    const overwrites = [
      {
        id: everyoneId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.UseVAD,
        ],
        deny: [
          PermissionFlagsBits.UseEmbeddedActivities,
        ],
      },
      ...memberRoleIds.map((roleId) => ({
        id: roleId,
        deny: [PermissionFlagsBits.UseEmbeddedActivities],
      })),
    ];
    if (botId) {
      overwrites.push({
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.MoveMembers,
          PermissionFlagsBits.ManageChannels,
          PermissionFlagsBits.PrioritySpeaker,
        ],
      });
    }
    return overwrites;
  }

  if (mode === 'lounge_activity_voice') {
    const memberRoleIds = resolveMemberRoleIds(guild, resolvedRolesMap);
    const overwrites = [
      {
        id: everyoneId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.Stream,
          PermissionFlagsBits.UseEmbeddedActivities,
          PermissionFlagsBits.UseVAD,
        ],
      },
      ...memberRoleIds.map((roleId) => ({
        id: roleId,
        allow: [PermissionFlagsBits.UseEmbeddedActivities],
      })),
    ];
    if (botId) {
      overwrites.push({
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.Stream,
          PermissionFlagsBits.UseEmbeddedActivities,
          PermissionFlagsBits.MoveMembers,
          PermissionFlagsBits.ManageChannels,
        ],
      });
    }
    return overwrites;
  }

  return undefined;
}

async function resolveExistingChannel(guild, channelId) {
  if (!channelId || !guild) return null;
  const cached = guild.channels.cache.get(channelId);
  if (cached) return cached;
  try {
    return await guild.channels.fetch(channelId);
  } catch (error) {
    if (error?.code === 10003) {
      return null;
    }
    return null;
  }
}

function isMemberCounterChannel(ch) {
  if (!ch || ch.type !== ChannelType.GuildVoice) return false;
  const raw = String(ch.name || '');
  const norm = normalizeSetupName(raw);
  return raw.startsWith('🗺️・Members') || /^members\d*$/.test(norm) || norm === 'memberscounter';
}

function findMatchingChannelByName(
  guild,
  def,
  expectedTypes,
  preferredParentId = null,
  { requireSameParent = false } = {},
) {
  const allowedTypes = new Set(Array.isArray(expectedTypes) ? expectedTypes : [expectedTypes]);
  const candidates = new Set([
    normalizeSetupName(def.name),
    ...(Array.isArray(def.aliases) ? def.aliases.map((a) => normalizeSetupName(a)) : []),
  ]);
  const matches = [];
  for (const ch of guild.channels.cache.values()) {
    if (!allowedTypes.has(ch.type)) continue;
    if (requireSameParent && preferredParentId && ch.parentId !== preferredParentId) continue;
    if (def.dynamicMemberName && isMemberCounterChannel(ch)) {
      matches.push(ch);
      continue;
    }
    if (candidates.has(normalizeSetupName(ch.name))) {
      matches.push(ch);
    }
  }
  if (matches.length === 0) return null;
  if (preferredParentId) {
    const inCategory = matches.find((ch) => ch.parentId === preferredParentId);
    if (inCategory) return inCategory;
    if (requireSameParent) return null;
  }
  return matches[0];
}

export async function findAndDeduplicateMemberCounterChannel(guild, locks = null) {
  if (!guild?.channels) return { channel: null, deletedIds: [] };

  const statusCatId = locks?.createdIds?.categories?.status || null;
  const storedId = locks?.membersCounterChannelId || locks?.createdIds?.channels?.membersCounterChannelId || null;

  const candidates = [];
  for (const ch of guild.channels.cache.values()) {
    if (locks?.statusChannelId && ch.id === locks.statusChannelId) continue;
    if (ch.id === storedId || isMemberCounterChannel(ch)) {
      candidates.push(ch);
    }
  }

  if (candidates.length === 0) {
    return { channel: null, deletedIds: [] };
  }

  let primary = (storedId && candidates.find((c) => c.id === storedId))
    || (statusCatId && candidates.find((c) => c.parentId === statusCatId))
    || candidates[0];

  const deletedIds = [];
  if (candidates.length > 1 && hasManageChannelsPermission(guild)) {
    for (const ch of candidates) {
      if (ch.id === primary.id) continue;
      if (isMemberCounterChannel(ch)) {
        const ok = await safeDeleteChannel(ch, 'FallenAngel — Remove duplicate member counter channel');
        if (ok) deletedIds.push(ch.id);
      }
    }
  }

  return { channel: primary, deletedIds };
}

async function safeDeleteChannel(channel, reason) {
  if (!channel || typeof channel.delete !== 'function') return false;
  try {
    await channel.delete(reason);
    return true;
  } catch (error) {
    if (error?.code === 10003) {
      return false;
    }
    logger.debug(`Could not delete channel ${channel.id}: ${error?.message || error}`);
    return false;
  }
}

async function safeDeleteRole(role, reason) {
  if (!role || typeof role.delete !== 'function') return false;
  try {
    await role.delete(reason);
    return true;
  } catch (error) {
    if (error?.code === 10011) {
      return false;
    }
    logger.debug(`Could not delete role ${role.id}: ${error?.message || error}`);
    return false;
  }
}

export async function ensurePingRoles(guild, selectedPingKeys = null) {
  const botMember = guild.members.me;
  if (!botMember?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return { ok: false, pingRoleIds: {}, createdRoleIds: [], results: [] };
  }

  const allowedPingKeys =
    selectedPingKeys === null
      ? null
      : new Set(
          [...selectedPingKeys].map((k) => String(k).replace(/^ping_/, '')),
        );

  await guild.roles.fetch().catch(() => {});
  const pingRoleIds = {};
  const createdRoleIds = [];
  const results = [];

  for (const def of PING_ROLE_DEFINITIONS) {
    if (allowedPingKeys && !allowedPingKeys.has(def.key)) {
      continue;
    }
    const existing = guild.roles.cache.find(
      (r) => r.name.toLowerCase() === def.name.toLowerCase(),
    );
    if (existing) {
      if (!existing.mentionable) {
        await existing.setMentionable(true, 'Ensure Ping Role is mentionable').catch(() => {});
      }
      pingRoleIds[def.key] = existing.id;
      results.push({ key: def.key, name: existing.name, id: existing.id, emoji: def.emoji, status: 'existing' });
      continue;
    }

    try {
      const created = await guild.roles.create({
        name: def.name,
        colors: { primaryColor: def.color },
        mentionable: true,
        permissions: [],
        reason: 'FallenAngel Setup — Ping Roles for Self-Roles & Giveaways',
      });
      pingRoleIds[def.key] = created.id;
      createdRoleIds.push(created.id);
      results.push({ key: def.key, name: created.name, id: created.id, emoji: def.emoji, status: 'created' });
    } catch (error) {
      logger.warn(`Could not create ping role ${def.name} in guild ${guild.id}:`, error?.message || error);
    }
  }

  return { ok: true, pingRoleIds, createdRoleIds, results };
}

async function setupServerRoles(guild, client, { hardenEveryone = true, selectedRoleKeys = null } = {}) {
  const botMember = guild.members.me;
  if (!botMember?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return {
      ok: false,
      reason: 'missing_manage_roles',
      roles: [],
      createdRoleIds: [],
      resolvedMap: {},
      pingRoleIds: {},
      everyoneHardened: false,
    };
  }

  await guild.roles.fetch().catch(() => {});
  const botPerms = botMember.permissions;
  const roleFilter = selectedRoleKeys === null ? null : new Set(selectedRoleKeys);
  const results = [];
  const createdRoleIds = [];
  const resolvedMap = {};
  const newlyCreatedRoles = [];

  for (const def of ROLE_SUITE_DEFINITIONS) {
    if (roleFilter && !roleFilter.has(def.key)) {
      continue;
    }

    const existing = guild.roles.cache.find(
      (r) => r.name.toLowerCase() === def.name.toLowerCase(),
    );

    if (existing) {
      // Ensure @Member and @Bots do not hold server-wide UseEmbeddedActivities that overrides non-activity VC denies
      if (
        (def.key === 'member' || def.key === 'bots') &&
        existing.permissions.has(PermissionFlagsBits.UseEmbeddedActivities) &&
        existing.position < botMember.roles.highest.position
      ) {
        const cleanedPerms = new PermissionsBitField(existing.permissions);
        cleanedPerms.remove(PermissionFlagsBits.UseEmbeddedActivities);
        await existing.setPermissions(
          cleanedPerms,
          'FallenAngel Setup — Scope Voice Activities strictly to 🎮・Activity & Games',
        ).catch(() => {});
      }
      resolvedMap[def.key] = existing;
      results.push({
        key: def.key,
        name: existing.name,
        id: existing.id,
        status: 'existing',
        summary: def.summary,
      });
      continue;
    }

    const safePerms = botPerms.has(PermissionFlagsBits.Administrator)
      ? def.permissions
      : def.permissions.filter((perm) => botPerms.has(perm));

    try {
      const created = await guild.roles.create({
        name: def.name,
        colors: { primaryColor: def.color },
        hoist: def.hoist,
        permissions: safePerms,
        reason: 'FallenAngel Modular Setup — Default Role Suite',
      });
      createdRoleIds.push(created.id);
      newlyCreatedRoles.push(created);
      resolvedMap[def.key] = created;
      results.push({
        key: def.key,
        name: created.name,
        id: created.id,
        status: 'created',
        summary: def.summary,
      });
    } catch (error) {
      logger.warn(`Could not create role ${def.name} in guild ${guild.id}:`, error?.message || error);
    }
  }

  if (newlyCreatedRoles.length > 0) {
    try {
      const maxPos = Math.max(1, botMember.roles.highest.position - 1);
      const positions = newlyCreatedRoles.map((role, index) => ({
        role: role.id,
        position: Math.max(1, maxPos - index),
      }));
      await guild.roles.setPositions(positions);
    } catch (error) {
      logger.debug(`Could not reorder created roles in guild ${guild.id}:`, error?.message || error);
    }
  }

  // Criminal role for Crime & Bail consequences
  if (!roleFilter || roleFilter.has('criminal')) {
    const existingCriminal = guild.roles.cache.find(
      (r) => r.name.toLowerCase() === CRIMINAL_ROLE_NAME.toLowerCase(),
    );
    const criminalRole = existingCriminal || (await ensureCriminalRole(guild).catch(() => null));
    if (criminalRole) {
      resolvedMap.criminal = criminalRole;
      if (!existingCriminal) {
        createdRoleIds.push(criminalRole.id);
      }
      results.push({
        key: 'criminal',
        name: criminalRole.name,
        id: criminalRole.id,
        status: existingCriminal ? 'existing' : 'created',
        summary: 'Crime & Bail role assigned on busts',
      });
    }
  }

  const selectedPingKeys = roleFilter
    ? [...roleFilter].filter((k) => k.startsWith('ping_'))
    : null;
  const pingResult = await ensurePingRoles(guild, selectedPingKeys);
  for (const id of pingResult.createdRoleIds) {
    createdRoleIds.push(id);
  }
  for (const r of pingResult.results) {
    results.push({
      key: `ping_${r.key}`,
      name: r.name,
      id: r.id,
      status: r.status,
      summary: `Mentionable ping role (${r.emoji})`,
    });
  }

  // Level Progression Tiers (6) & Lifestyle Achievement Roles (5)
  const includeLevelTiers = !roleFilter || roleFilter.has('level_tiers');
  const includeAchievements = !roleFilter || roleFilter.has('achievements');
  const progResult = await ensureProgressionAndAchievementRoles(guild, {
    includeLevelTiers,
    includeAchievements,
  });
  for (const id of progResult.createdRoleIds) {
    createdRoleIds.push(id);
  }
  for (const r of progResult.results) {
    results.push(r);
  }

  let everyoneHardened = false;
  if (hardenEveryone) {
    try {
      const currentPerms = new PermissionsBitField(guild.roles.everyone.permissions);
      currentPerms.remove([
        PermissionFlagsBits.MentionEveryone,
        PermissionFlagsBits.CreatePublicThreads,
        PermissionFlagsBits.CreatePrivateThreads,
        PermissionFlagsBits.UseEmbeddedActivities,
      ]);
      await guild.roles.everyone.setPermissions(
        currentPerms,
        'FallenAngel Setup — Harden @everyone safe defaults',
      );
      everyoneHardened = true;
    } catch (error) {
      logger.debug(`Could not harden @everyone defaults in guild ${guild.id}:`, error?.message || error);
    }
  }

  const guildConfig = await getGuildConfig(client, guild.id);
  const configUpdates = {};
  if (!guildConfig.adminRole && resolvedMap.admin?.id) {
    configUpdates.adminRole = resolvedMap.admin.id;
  }
  if (!guildConfig.modRole && resolvedMap.moderator?.id) {
    configUpdates.modRole = resolvedMap.moderator.id;
  }
  if (!guildConfig.ticketStaffRoleId && resolvedMap.support?.id) {
    configUpdates.ticketStaffRoleId = resolvedMap.support.id;
  }
  if (Object.keys(configUpdates).length > 0) {
    await updateGuildConfig(client, guild.id, configUpdates).catch(() => {});
  }

  const welcomeConfig = await getWelcomeConfig(client, guild.id);
  const welcomeUpdates = {};
  if ((!Array.isArray(welcomeConfig.roleIds) || welcomeConfig.roleIds.length === 0) && resolvedMap.member?.id) {
    welcomeUpdates.roleIds = [resolvedMap.member.id];
  }
  if ((!Array.isArray(welcomeConfig.botRoleIds) || welcomeConfig.botRoleIds.length === 0) && resolvedMap.bots?.id) {
    welcomeUpdates.botRoleIds = [resolvedMap.bots.id];
  }
  if (Object.keys(welcomeUpdates).length > 0) {
    await updateWelcomeConfig(client, guild.id, welcomeUpdates).catch(() => {});
  }

  return {
    ok: true,
    roles: results,
    createdRoleIds,
    resolvedMap,
    pingRoleIds: pingResult.pingRoleIds,
    levelTierRoles: progResult.levelTierRoles,
    achievementRoles: progResult.achievementRoles,
    everyoneHardened,
  };
}

export function buildDefaultRulesEmbeds(guildConfig = null) {
  if (Array.isArray(guildConfig?.templates?.rulesEmbeds) && guildConfig.templates.rulesEmbeds.length > 0) {
    return guildConfig.templates.rulesEmbeds.map((item) =>
      createGameEmbed({
        title: item.title || '',
        description: item.description || '',
        color: item.color && item.color !== 0x2B2D31 ? item.color : 0x8B5CF6,
        fields: item.fields || [],
        footer: item.footer || null,
      })
    );
  }

  const embed1 = createGameEmbed({
    title: '⚖️ Discord Terms & Community Guidelines',
    description: "All members are required to follow Discord's Terms of Service and Community Guidelines.",
    color: 0xEF4444,
  });

  const embed2 = createGameEmbed({
    title: '💬 Chat Rules',
    color: 0x8B5CF6,
    description: [
      '**1. Be Respectful** — Treat everyone with kindness. Harassment, bullying, or personal attacks are not tolerated.',
      '**2. Protect Privacy** — Never share personal details, addresses, phone numbers, or private DMs.',
      '**3. No Unapproved Ads** — Do not promote servers, social media, products, or services without permission.',
      '**4. Zero Discrimination** — Racism, sexism, slurs, and targeted hate result in immediate action.',
      '**5. Keep It SFW** — Sexual, graphic, or explicit content is strictly prohibited across all channels.',
      '**6. No Spam or Floods** — Avoid repeated messages, walls of text, or mass pings.',
      '**7. No Scams or Phishing** — Fake giveaways, malicious links, or account theft lead to an instant ban.',
    ].join('\n\n'),
  });

  const embed3 = createGameEmbed({
    title: '📂 Channel Conduct',
    color: 0x06B6D4,
    description: [
      '• **Use Dedicated Channels** — Keep discussions, mini-games, economy, and casino commands in their proper channels.',
      '• **No Impersonation** — Never impersonate staff, creators, or fellow members.',
      '• **Respect Staff Decisions** — Follow staff guidance. Open a support ticket if you need a decision reviewed.',
      '• **Keep It Constructive** — Friendly banter is welcome; toxicity and drama-baiting are not.',
    ].join('\n\n'),
  });

  const embed4 = createGameEmbed({
    title: '🛡️ Moderation & Escalation',
    color: 0xF59E0B,
    description: [
      '`1st Offense` ▸ Formal Warning',
      '`2nd Offense` ▸ Mute / Timeout',
      '`3rd Offense` ▸ Temporary Ban',
      '`4th Offense` ▸ Permanent Ban',
      '───────────────',
      'Staff may escalate immediately for severe violations (scams, NSFW, raids, or slurs). Open a support ticket anytime for help or appeals.',
    ].join('\n'),
  });

  return [embed1, embed2, embed3, embed4];
}

function isKnownAutoPanelMessage(msg, client, titleHints = []) {
  if (!msg || !client?.user?.id || msg.author?.id !== client.user.id) return false;
  const embeds = Array.isArray(msg.embeds) ? msg.embeds : [];
  if (embeds.length === 0) return false;
  const footerText = embeds.map((e) => e?.footer?.text || '').join(' ');
  if (footerText.includes('Auto-Panel') || footerText.includes('Auto-Synced')) return true;
  const titles = embeds.map((e) => (e?.title || '').toLowerCase());
  return titleHints.some((hint) => titles.some((t) => t.includes(hint.toLowerCase())));
}

async function cleanupRecentPinSystemNotice(channel, client) {
  if (!channel?.messages?.fetch || !client?.user?.id) return;
  try {
    const recent = await channel.messages.fetch({ limit: 6 }).catch(() => null);
    if (!recent) return;
    const now = Date.now();
    for (const m of recent.values()) {
      if (
        m.type === MessageType.ChannelPinnedMessage &&
        m.author?.id === client.user.id &&
        now - m.createdTimestamp < 15_000
      ) {
        await m.delete().catch(() => null);
      }
    }
  } catch {
    // Non-critical cleanup
  }
}

function computePanelContentHash(value) {
  const serialized = JSON.stringify(value, (_key, v) =>
    typeof v === 'bigint' ? v.toString() : v,
  );
  return crypto.createHash('sha256').update(serialized || '').digest('hex');
}

async function replaceAndPinAutoPanelMessage({
  channel,
  client,
  perms,
  locks,
  autoKey,
  panelHashKey = null,
  hashSource = null,
  legacyMsgId = null,
  titleHints = [],
  force = false,
  sendPayload,
  onBeforeReplace = null,
  pin = true,
  preserveMessageIds = [],
  cleanupRecentBotMessages = true,
}) {
  const autoMap = locks?.autoPanelMessages && typeof locks.autoPanelMessages === 'object'
    ? { ...locks.autoPanelMessages }
    : {};
  const panelHashes = locks?.panelHashes && typeof locks.panelHashes === 'object'
    ? { ...locks.panelHashes }
    : {};

  const trackedAutoId = autoMap[autoKey] || null;
  let existingAutoMsg = null;
  const extraLegacyMsgs = [];

  if (trackedAutoId) {
    const fetched = await channel.messages.fetch(trackedAutoId).catch(() => null);
    if (fetched && fetched.author?.id === client?.user?.id) {
      existingAutoMsg = fetched;
    }
  }
  if (legacyMsgId && legacyMsgId !== trackedAutoId) {
    const fetchedLegacy = await channel.messages.fetch(legacyMsgId).catch(() => null);
    if (isKnownAutoPanelMessage(fetchedLegacy, client, titleHints)) {
      if (!existingAutoMsg) {
        existingAutoMsg = fetchedLegacy;
      } else {
        extraLegacyMsgs.push(fetchedLegacy);
      }
    }
  }

  let currentHash = null;
  if (hashSource !== null && hashSource !== undefined) {
    const resolvedSource = typeof hashSource === 'function' ? await hashSource() : hashSource;
    currentHash = computePanelContentHash(resolvedSource);
  }

  if (existingAutoMsg) {
    if (panelHashKey && currentHash && panelHashes[panelHashKey] === currentHash) {
      if (pin && !existingAutoMsg.pinned && perms?.has?.(PermissionFlagsBits.ManageMessages)) {
        await existingAutoMsg.pin().catch(() => null);
        await cleanupRecentPinSystemNotice(channel, client);
      }
      autoMap[autoKey] = existingAutoMsg.id;
      return {
        status: 'unchanged',
        messageId: existingAutoMsg.id,
        autoPanelMessages: autoMap,
        panelHashes,
        sent: existingAutoMsg,
      };
    }
    if (!force && (!panelHashKey || !currentHash)) {
      autoMap[autoKey] = existingAutoMsg.id;
      return {
        status: 'exists',
        messageId: existingAutoMsg.id,
        autoPanelMessages: autoMap,
        panelHashes,
        sent: existingAutoMsg,
      };
    }
  }

  const preserveSet = new Set((preserveMessageIds || []).filter(Boolean));
  const msgsToDelete = new Map();

  if (existingAutoMsg && !preserveSet.has(existingAutoMsg.id)) {
    msgsToDelete.set(existingAutoMsg.id, existingAutoMsg);
  }
  for (const oldLegacy of extraLegacyMsgs) {
    if (!preserveSet.has(oldLegacy.id)) {
      msgsToDelete.set(oldLegacy.id, oldLegacy);
    }
  }

  const recent = await channel.messages.fetch({ limit: 25 }).catch(() => null);
  if (recent) {
    for (const msg of recent.values()) {
      if (msg.author?.id !== client?.user?.id) continue;
      if (preserveSet.has(msg.id)) continue;
      if (!cleanupRecentBotMessages && !isKnownAutoPanelMessage(msg, client, titleHints)) {
        continue;
      }
      const isLiveGiveaway =
        channel.id === locks?.giveawaysChannelId ||
        msg.components?.some((row) =>
          row.components?.some((c) => String(c.customId || '').startsWith('giveaway_')),
        );
      if (isLiveGiveaway) continue;
      msgsToDelete.set(msg.id, msg);
    }
  }

  for (const oldMsg of msgsToDelete.values()) {
    if (typeof onBeforeReplace === 'function') {
      await onBeforeReplace(oldMsg.id).catch(() => null);
    }
    await oldMsg.delete().catch(() => null);
  }

  const payload = typeof sendPayload === 'function' ? await sendPayload() : sendPayload;
  const sent = await channel.send(payload);

  if (!currentHash && panelHashKey && payload) {
    currentHash = computePanelContentHash({
      embeds: Array.isArray(payload.embeds) ? payload.embeds.map((e) => e?.toJSON?.() ?? e) : [],
      components: Array.isArray(payload.components) ? payload.components.map((c) => c?.toJSON?.() ?? c) : [],
    });
  }
  if (panelHashKey && currentHash) {
    panelHashes[panelHashKey] = currentHash;
  }

  if (pin && perms?.has?.(PermissionFlagsBits.ManageMessages)) {
    await sent.pin().catch(() => null);
    await cleanupRecentPinSystemNotice(channel, client);
  }

  autoMap[autoKey] = sent.id;
  return {
    status: 'posted',
    messageId: sent.id,
    autoPanelMessages: autoMap,
    panelHashes,
    sent,
  };
}

function buildRulesPanelEmbeds(guildConfig) {
  const embeds = buildDefaultRulesEmbeds(guildConfig);
  if (embeds.length > 0) {
    const last = embeds[embeds.length - 1];
    const prevFooter = last.data?.footer?.text;
    last.setFooter({ text: prevFooter ? `${prevFooter} • Auto-Panel` : 'Fallen Angel Rules • Auto-Panel' });
  }
  return embeds;
}

export async function ensureServerRulesPanel(guild, client, locks, guildConfig, { force = false } = {}) {
  const rulesChannelId = locks?.rulesChannelId || locks?.createdIds?.channels?.rulesChannelId;
  if (!rulesChannelId) return { status: 'no_channel', messageId: null };

  const channel = await resolveExistingChannel(guild, rulesChannelId);
  if (!channel?.isTextBased?.()) return { status: 'channel_missing', messageId: null };

  const botMember = guild.members.me;
  const perms = botMember ? channel.permissionsFor(botMember) : null;
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return { status: 'missing_permissions', messageId: locks?.rulesMessageId || null };
  }

  const baseEmbeds = buildRulesPanelEmbeds(guildConfig);
  const hashSource = { embeds: baseEmbeds.map((e) => e.toJSON()) };

  return await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'rules_auto_msg_id',
    panelHashKey: 'rules',
    hashSource,
    legacyMsgId: locks?.rulesMessageId,
    titleHints: ['discord terms & community guidelines', 'follow discord terms of service', 'roblox & discord terms of service', 'server rules'],
    force,
    pin: true,
    sendPayload: async () => {
      const embeds = buildRulesPanelEmbeds(guildConfig);
      const files = [];
      if (perms.has(PermissionFlagsBits.AttachFiles) && embeds.length > 0) {
        const banner = await renderSectionBanner({
          title: 'SERVER RULES',
          subtitle: `${guild.name} • Community guidelines & expectations`,
          badge: 'OFFICIAL RULES',
          accentColor: '#EF4444',
          secondaryColor: '#F59E0B',
        }).catch(() => null);
        if (banner) {
          files.push(new AttachmentBuilder(banner, { name: 'banner.png' }));
          embeds[0].setImage('attachment://banner.png');
        }
      }
      return { embeds, files };
    },
  });
}

async function persistReactionMappings(client, guildId, channelId, messageId, entries) {
  if (pgDb.isAvailable()) {
    for (const entry of entries) {
      await pgDb.upsertReactionRole({
        guildId,
        channelId,
        messageId,
        emoji: entry.emoji,
        roleId: entry.roleId,
      });
    }
  }

  if (client?.db?.set) {
    const rolesMap = {};
    for (const entry of entries) {
      rolesMap[entry.emoji] = entry.roleId;
    }
    await client.db.set(getReactionRoleKey(guildId, messageId), {
      guildId,
      channelId,
      messageId,
      roles: rolesMap,
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  }
}

export async function ensureReactionRolesPanel(guild, client, locks, { force = false } = {}) {
  const selfRolesChannelId = locks?.selfrolesChannelId || locks?.createdIds?.channels?.selfRolesChannelId;
  if (!selfRolesChannelId) return { status: 'no_channel', messageId: null, pingRoleIds: locks?.pingRoleIds || {} };

  const channel = await resolveExistingChannel(guild, selfRolesChannelId);
  if (!channel?.isTextBased?.()) {
    return { status: 'channel_missing', messageId: null, pingRoleIds: locks?.pingRoleIds || {} };
  }

  const pingResult = await ensurePingRoles(guild);
  const pingRoleIds = { ...(locks?.pingRoleIds || {}), ...(pingResult.pingRoleIds || {}) };

  const entries = PING_ROLE_DEFINITIONS
    .map((def) => ({ emoji: def.emoji, roleId: pingRoleIds[def.key], name: def.name }))
    .filter((entry) => Boolean(entry.roleId));

  if (entries.length === 0) {
    return { status: 'no_roles', messageId: locks?.selfrolesMessageId || null, pingRoleIds };
  }

  const botMember = guild.members.me;
  const perms = botMember ? channel.permissionsFor(botMember) : null;
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return { status: 'missing_permissions', messageId: locks?.selfrolesMessageId || null, pingRoleIds };
  }

  const buildRolesEmbed = () => {
    const lines = entries.map((entry) => `${entry.emoji} ▸ <@&${entry.roleId}>`);
    return createGameEmbed({
      title: '✨ Notification Ping Roles',
      description: [
        'React below to opt into community ping notifications:',
        '',
        ...lines,
        '',
        '───────────────',
        '*Remove your reaction anytime to opt out.*',
      ].join('\n'),
      color: 0x8B5CF6,
      footer: 'Fallen Angel • Reaction Roles • Auto-Panel',
    });
  };

  const baseEmbed = buildRolesEmbed();
  const res = await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'selfroles_auto_msg_id',
    panelHashKey: 'selfroles',
    hashSource: { embeds: [baseEmbed.toJSON()], reactions: entries.map((e) => e.emoji) },
    legacyMsgId: locks?.selfrolesMessageId,
    titleHints: ['notification ping roles', 'reaction roles'],
    force,
    pin: true,
    onBeforeReplace: async (oldMsgId) => {
      if (pgDb.isAvailable()) {
        await pgDb.deleteReactionRolesForMessage(guild.id, oldMsgId).catch(() => {});
      }
    },
    sendPayload: () => ({
      embeds: [buildRolesEmbed()],
    }),
  });

  if (res.status === 'posted' && res.sent && perms.has(PermissionFlagsBits.AddReactions)) {
    for (const entry of entries) {
      await res.sent.react(entry.emoji).catch(() => {});
    }
  }

  if (res.status === 'posted') {
    await persistReactionMappings(client, guild.id, channel.id, res.messageId, entries);
  }
  return {
    status: res.status,
    messageId: res.messageId,
    autoPanelMessages: res.autoPanelMessages,
    panelHashes: res.panelHashes,
    pingRoleIds,
  };
}

export async function ensureTicketPanel(guild, client, locks, guildConfig, { force = false } = {}) {
  const ticketChannelId = locks?.ticketChannelId || locks?.createdIds?.channels?.ticketChannelId;
  if (!ticketChannelId) return { status: 'no_channel', messageId: null };

  const channel = await resolveExistingChannel(guild, ticketChannelId);
  if (!channel?.isTextBased?.()) return { status: 'channel_missing', messageId: null };

  const botMember = guild.members.me;
  const perms = botMember ? channel.permissionsFor(botMember) : null;
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return { status: 'missing_permissions', messageId: locks?.ticketPanelMessageId || null };
  }

  const tpl = guildConfig?.templates?.ticketPanel || {};
  const buildTicketPayload = () => {
    const panelEmbed = createGameEmbed({
      title: tpl.title || '🎟️ Support Tickets',
      description: tpl.description || [
        'Need assistance with roles, moderation reviews, bug reports, or giveaway claims?',
        '',
        'Click **Submit a ticket** below to open a private channel with **Support Staff**.',
      ].join('\n'),
      color: 0x10B981,
      footer: tpl.footer ? `${tpl.footer} • Auto-Panel` : 'Fallen Angel Support • Auto-Panel',
    });

    const buttonRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('ticket_open_modal')
        .setLabel(tpl.buttonLabel || 'Submit a ticket')
        .setEmoji('🎟️')
        .setStyle(ButtonStyle.Success),
    );

    return {
      embeds: [panelEmbed],
      components: [buttonRow],
    };
  };

  const basePayload = buildTicketPayload();
  const res = await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'ticket_auto_msg_id',
    panelHashKey: 'ticket',
    hashSource: {
      embeds: basePayload.embeds.map((e) => e.toJSON()),
      components: basePayload.components.map((c) => c.toJSON()),
    },
    legacyMsgId: locks?.ticketPanelMessageId,
    titleHints: ['need support? open a ticket', 'support tickets'],
    force,
    pin: true,
    sendPayload: () => buildTicketPayload(),
  });

  if (res.status === 'posted') {
    await updateGuildConfig(client, guild.id, {
      ticketPanelChannelId: channel.id,
      ticketPanelMessageId: res.messageId,
      ticketTranscriptChannelId: locks?.transcriptsChannelId || guildConfig?.ticketTranscriptChannelId || null,
      ticketCategoryId: locks?.createdIds?.categories?.tickets || channel.parentId || guildConfig?.ticketCategoryId || null,
    }).catch(() => {});
  }

  return {
    status: res.status,
    messageId: res.messageId,
    autoPanelMessages: res.autoPanelMessages,
    panelHashes: res.panelHashes,
  };
}

export async function ensureActivityInfoPanel(guild, client, locks, { force = false } = {}) {
  const chId = locks?.activityInfoChannelId || locks?.createdIds?.channels?.activityInfoChannelId;
  if (!chId) return { status: 'no_channel', messageId: null };

  const channel = await resolveExistingChannel(guild, chId);
  if (!channel?.isTextBased?.()) return { status: 'channel_missing', messageId: null };

  const botMember = guild.members.me;
  const perms = botMember ? channel.permissionsFor(botMember) : null;
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return { status: 'missing_permissions', messageId: locks?.activityInfoMessageId || null };
  }

  const gamesRef = locks?.gamesChannelId ? `<#${locks.gamesChannelId}>` : '#🕹️・mini-games';
  const puzzleRef = locks?.puzzleChannelId ? `<#${locks.puzzleChannelId}>` : '#🧩・puzzle';
  const partyRef = locks?.partyChannelId ? `<#${locks.partyChannelId}>` : '#🎲・party-trivia';
  const levelTierLines = buildLevelTierGuideLines(locks?.levelTierRoles || {}, guild);

  const buildActivityEmbed = () => createGameEmbed({
    title: '🎯 Activity Hub',
    description: [
      'Solo puzzles, 1v1 duels, party trivia, and level progression tiers.',
      '───────────────',
    ].join('\n'),
    color: 0x06B6D4,
    fields: [
      {
        name: '🕹️ Mini-Games',
        value: [
          `Play in ${gamesRef}:`,
          '• `/tictactoe` · `/connect4` · `/rps` — 1v1 or vs bot',
          '• `/wordle` · `/memory` · `/guessnumber` — Solo puzzles',
        ].join('\n'),
        inline: false,
      },
      {
        name: '🧩 Puzzle Arena',
        value: [
          `Play in ${puzzleRef}:`,
          '• `/puzzle mode:Solo` — Win **150–400 Coins** (5m cooldown)',
          '• `/puzzle mode:1v1` — Challenge friends in a live brain-teaser duel',
        ].join('\n'),
        inline: false,
      },
      {
        name: '🎲 Party & Trivia',
        value: [
          `Play in ${partyRef}:`,
          '• `/trivia` — 5-round live party lobbies & solo practice',
          '• `/fight` — Turn-based duel',
          '• `/roll` — Custom dice (`2d20`)',
        ].join('\n'),
        inline: false,
      },
      {
        name: '🔥 Level Progression Tiers (Auto-Unlocked)',
        value: Array.isArray(levelTierLines) ? levelTierLines.join('\n') : String(levelTierLines),
        inline: false,
      },
    ],
    footer: 'Fallen Angel • Activity Hub • Auto-Panel',
  });

  const baseEmbed = buildActivityEmbed();

  return await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'activity_info_auto_msg_id',
    panelHashKey: 'activity_info',
    hashSource: { embeds: [baseEmbed.toJSON()] },
    legacyMsgId: locks?.activityInfoMessageId,
    titleHints: ['activity hub', 'activity & games — player guide', 'activity hub — mini-games'],
    force,
    pin: true,
    sendPayload: async () => {
      const infoEmbed = buildActivityEmbed();
      const files = [];
      if (perms.has(PermissionFlagsBits.AttachFiles)) {
        const banner = await renderSectionBanner({
          title: 'ACTIVITY HUB',
          subtitle: 'Solo puzzles, friendly duels & party trivia',
          badge: 'ARCADE GUIDE',
          accentColor: '#06B6D4',
          secondaryColor: '#8B5CF6',
        }).catch(() => null);
        if (banner) {
          files.push(new AttachmentBuilder(banner, { name: 'banner.png' }));
          infoEmbed.setImage('attachment://banner.png');
        }
      }

      return { embeds: [infoEmbed], files };
    },
  });
}

export function buildMostWantedEmbed(criminals = [], guildName = 'Server', crimeChannelId = null) {
  const now = Date.now();
  const jailed = criminals.filter((c) => Number(c.jailedUntil) > now);
  const topOffenders = criminals
    .filter((c) => Number(c.criminalRecord) > 0)
    .sort((a, b) => b.criminalRecord - a.criminalRecord)
    .slice(0, 8);

  const jailedLines = jailed.length > 0
    ? jailed.slice(0, 8).map((c) => {
        const unix = Math.floor(Number(c.jailedUntil) / 1000);
        const bail = Number(c.bailAmount || 0).toLocaleString();
        return `• <@${c.userId}> — Releases <t:${unix}:R> · Bail: **$${bail}** · Strikes: **${c.criminalRecord}/15**`;
      }).join('\n')
    : '*No inmates currently in custody.*';

  const recordLines = topOffenders.length > 0
    ? topOffenders.map((c, idx) => {
        const status = Number(c.jailedUntil) > now ? 'Jailed' : 'Free';
        return `**${idx + 1}.** <@${c.userId}> — **${c.criminalRecord}/15** strikes (${status})`;
      }).join('\n')
    : '*No convictions recorded yet.*';

  const crimeHint = crimeChannelId ? `Use /bail in <#${crimeChannelId}> to release an inmate` : 'Use /bail in #🦹・crime to release an inmate';

  return createGameEmbed({
    title: '🚨 Most Wanted Board',
    description: `Live criminal ledger for **${guildName}**. Reaching **15 felony strikes** triggers automatic exile.`,
    color: 0xEF4444,
    fields: [
      {
        name: `🔒 In Custody (${jailed.length})`,
        value: jailedLines.slice(0, 1024),
        inline: false,
      },
      {
        name: '📋 Top Offenders',
        value: recordLines.slice(0, 1024),
        inline: false,
      },
    ],
    footer: `${crimeHint} • Auto-Panel`,
  });
}

export async function refreshMostWantedBoard(guild, client, locks = null, { force = false, preserveMessageIds = [] } = {}) {
  if (!guild?.id || !client) return null;
  const resolvedLocks = locks || (await getGuildChannelLocks(client, guild.id).catch(() => null));
  const chId = resolvedLocks?.economyInfoChannelId || resolvedLocks?.createdIds?.channels?.economyInfoChannelId;
  if (!chId) return null;

  const channel = await resolveExistingChannel(guild, chId);
  if (!channel?.isTextBased?.()) return null;

  const botMember = guild.members.me;
  const perms = botMember ? channel.permissionsFor(botMember) : null;
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return null;
  }

  const criminals = pgDb.isAvailable()
    ? await pgDb.getGuildCriminals(guild.id, 25)
    : [];
  const wantedEmbed = buildMostWantedEmbed(criminals, guild.name, resolvedLocks?.crimeChannelId);

  if (resolvedLocks?.wantedBoardMessageId) {
    const existing = await channel.messages.fetch(resolvedLocks.wantedBoardMessageId).catch(() => null);
    if (existing?.editable) {
      const existingJson = existing.embeds?.[0]?.toJSON?.() || {};
      const nextJson = wantedEmbed.toJSON();
      if (computePanelContentHash(existingJson.fields || []) !== computePanelContentHash(nextJson.fields || [])) {
        await existing.edit({ embeds: [wantedEmbed] }).catch(() => null);
      }
      return existing.id;
    }
  }

  const res = await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks: resolvedLocks,
    autoKey: 'wanted_board_auto_msg_id',
    panelHashKey: 'wanted_board',
    hashSource: { embeds: [wantedEmbed.toJSON()] },
    legacyMsgId: resolvedLocks?.wantedBoardMessageId,
    titleHints: ['most wanted'],
    force,
    pin: false,
    cleanupRecentBotMessages: false,
    preserveMessageIds: [
      ...(preserveMessageIds || []),
      resolvedLocks?.economyInfoMessageId,
      resolvedLocks?.autoPanelMessages?.economy_info_auto_msg_id,
    ],
    sendPayload: { embeds: [wantedEmbed] },
  });

  if (res?.messageId && resolvedLocks) {
    await saveGuildChannelLocks(client, guild.id, {
      ...resolvedLocks,
      wantedBoardMessageId: res.messageId,
      autoPanelMessages: res.autoPanelMessages,
      panelHashes: { ...(resolvedLocks.panelHashes || {}), ...(res.panelHashes || {}) },
    }).catch(() => null);
  }
  return res?.messageId || null;
}

export async function ensureEconomyInfoPanel(guild, client, locks, { force = false } = {}) {
  const chId = locks?.economyInfoChannelId || locks?.createdIds?.channels?.economyInfoChannelId;
  if (!chId) return { status: 'no_channel', messageId: null, wantedBoardMessageId: locks?.wantedBoardMessageId || null };

  const channel = await resolveExistingChannel(guild, chId);
  if (!channel?.isTextBased?.()) return { status: 'channel_missing', messageId: null, wantedBoardMessageId: locks?.wantedBoardMessageId || null };

  const botMember = guild.members.me;
  const perms = botMember ? channel.permissionsFor(botMember) : null;
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return { status: 'missing_permissions', messageId: locks?.economyInfoMessageId || null, wantedBoardMessageId: locks?.wantedBoardMessageId || null };
  }

  const bankRef = locks?.economyChannelId ? `<#${locks.economyChannelId}>` : '#🏦・bank';
  const crimeRef = locks?.crimeChannelId ? `<#${locks.crimeChannelId}>` : '#🦹・crime';
  const casinoRef = locks?.casinoChannelId ? `<#${locks.casinoChannelId}>` : '#🎰・casino';
  const achievementLines = buildAchievementRoleGuideLines(locks?.achievementRoles || {}, guild);

  const buildEconomyGuideEmbed = () => createGameEmbed({
    title: '💸 Economy, Crime & Casino',
    description: [
      'Earn coins, secure your bank, risk heists, and unlock achievement roles.',
      '───────────────',
    ].join('\n'),
    color: 0xF59E0B,
    fields: [
      {
        name: '🏦 Banking & Jobs',
        value: [
          `Use ${bankRef}:`,
          '• `/work` · `/daily` · `/fish` · `/mine` · `/beg` — Steady income & streak bonuses (up to `2.0x`)',
          '• `/balance` · `/deposit` · `/withdraw` · `/shop` · `/pay` — Banking & daily interest perks',
        ].join('\n'),
        inline: false,
      },
      {
        name: '🦹 Stealth Crime & Bail',
        value: [
          `Use ${crimeRef}:`,
          '• `/crime` & `/rob` run privately — clean getaways stay secret.',
          '• Getting busted applies the **@Criminal** role, a Discord timeout, and a felony strike.',
          '• Players can run `/bail @user` to pay bail early. **15 strikes** triggers exile.',
        ].join('\n'),
        inline: false,
      },
      {
        name: '🎰 Casino Floor',
        value: [
          `Play in ${casinoRef}:`,
          '• `/blackjack` · `/slots` · `/roulette` · `/mines` · `/coinflip` · `/gamble`',
          '• Games run privately; wins showcase in the casino feed.',
        ].join('\n'),
        inline: false,
      },
      {
        name: '🏆 Lifestyle & Grind Roles (Auto-Unlocked)',
        value: Array.isArray(achievementLines) ? achievementLines.join('\n') : String(achievementLines),
        inline: false,
      },
    ],
    footer: 'Fallen Angel • Economy & Casino • Auto-Panel',
  });

  const baseGuideEmbed = buildEconomyGuideEmbed();

  const res = await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'economy_info_auto_msg_id',
    panelHashKey: 'economy_info',
    hashSource: { embeds: [baseGuideEmbed.toJSON()] },
    legacyMsgId: locks?.economyInfoMessageId,
    titleHints: ['economy, crime & casino', 'economy, stealth crime & casino handbook'],
    force,
    pin: true,
    preserveMessageIds: locks?.wantedBoardMessageId ? [locks.wantedBoardMessageId] : [],
    sendPayload: async () => {
      const guideEmbed = buildEconomyGuideEmbed();
      const files = [];
      if (perms.has(PermissionFlagsBits.AttachFiles)) {
        const banner = await renderSectionBanner({
          title: 'ECONOMY & CASINO',
          subtitle: 'Banking, stealth heists, timeout jail & casino floor',
          badge: 'PLAYER GUIDE',
          accentColor: '#F59E0B',
          secondaryColor: '#EF4444',
        }).catch(() => null);
        if (banner) {
          files.push(new AttachmentBuilder(banner, { name: 'banner.png' }));
          guideEmbed.setImage('attachment://banner.png');
        }
      }

      return { embeds: [guideEmbed], files };
    },
  });

  const wantedId = await refreshMostWantedBoard(guild, client, {
    ...locks,
    economyInfoMessageId: res.messageId,
    autoPanelMessages: res.autoPanelMessages,
    panelHashes: { ...(locks?.panelHashes || {}), ...(res.panelHashes || {}) },
  }, {
    force,
    preserveMessageIds: res.messageId ? [res.messageId] : [],
  });

  const latestLocks = await getGuildChannelLocks(client, guild.id).catch(() => null);

  return {
    status: res.status,
    messageId: res.messageId,
    autoPanelMessages: latestLocks?.autoPanelMessages || res.autoPanelMessages,
    panelHashes: { ...(latestLocks?.panelHashes || {}), ...(res.panelHashes || {}) },
    wantedBoardMessageId: wantedId || locks?.wantedBoardMessageId || null,
  };
}

export async function ensureCrimeAndCasinoPinnedRules(guild, client, locks, { force = false } = {}) {
  const result = {
    crimeRulesMessageId: locks?.crimeRulesMessageId || null,
    casinoRulesMessageId: locks?.casinoRulesMessageId || null,
    autoPanelMessages: { ...(locks?.autoPanelMessages || {}) },
    panelHashes: { ...(locks?.panelHashes || {}) },
    postedCount: 0,
  };
  const botMember = guild.members.me;
  const infoRef = locks?.economyInfoChannelId ? `<#${locks.economyInfoChannelId}>` : '#📜・info';

  if (locks?.crimeChannelId) {
    const ch = await resolveExistingChannel(guild, locks.crimeChannelId);
    const perms = ch?.isTextBased?.() && botMember ? ch.permissionsFor(botMember) : null;
    if (perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      const crimeEmbed = createGameEmbed({
        title: '🦹 Crime & Bail',
        description: [
          '• `/crime` & `/rob` execute privately — clean escapes stay hidden.',
          '• Getting busted applies the `@Criminal` role, Discord timeout, fine, and felony strike.',
          '• Anyone can run `/bail @user` here to release a jailed member early.',
          `• View the live Most Wanted board in ${infoRef} (15 strikes = exile).`,
        ].join('\n'),
        color: 0xEF4444,
        footer: 'Fallen Angel Crime • Auto-Panel',
      });
      const crimeRes = await replaceAndPinAutoPanelMessage({
        channel: ch,
        client,
        perms,
        locks: { ...locks, autoPanelMessages: result.autoPanelMessages, panelHashes: result.panelHashes },
        autoKey: 'crime_pin_auto_msg_id',
        panelHashKey: 'crime_pin',
        hashSource: { embeds: [crimeEmbed.toJSON()] },
        legacyMsgId: result.crimeRulesMessageId,
        titleHints: ['crime & bail house rules', 'crime & bail'],
        force,
        pin: true,
        cleanupRecentBotMessages: false,
        sendPayload: () => ({ embeds: [crimeEmbed] }),
      });
      result.crimeRulesMessageId = crimeRes.messageId;
      result.autoPanelMessages = crimeRes.autoPanelMessages;
      result.panelHashes = { ...result.panelHashes, ...(crimeRes.panelHashes || {}) };
      if (crimeRes.status === 'posted') result.postedCount += 1;
    }
  }

  if (locks?.casinoChannelId) {
    const ch = await resolveExistingChannel(guild, locks.casinoChannelId);
    const perms = ch?.isTextBased?.() && botMember ? ch.permissionsFor(botMember) : null;
    if (perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      const casinoEmbed = createGameEmbed({
        title: '🎰 Casino Floor',
        description: [
          '• **Games:** `/blackjack`, `/slots`, `/roulette`, `/mines`, `/coinflip`, `/gamble`',
          '• **Private Play:** Spins, hands, and losses stay ephemeral so chat stays clean.',
          `• **Winner Showcase:** Winning hands broadcast publicly here. Full guide in ${infoRef}.`,
        ].join('\n'),
        color: 0x10B981,
        footer: 'Fallen Angel Casino • Auto-Panel',
      });
      const casinoRes = await replaceAndPinAutoPanelMessage({
        channel: ch,
        client,
        perms,
        locks: { ...locks, autoPanelMessages: result.autoPanelMessages, panelHashes: result.panelHashes },
        autoKey: 'casino_pin_auto_msg_id',
        panelHashKey: 'casino_pin',
        hashSource: { embeds: [casinoEmbed.toJSON()] },
        legacyMsgId: result.casinoRulesMessageId,
        titleHints: ['casino floor', 'casino floor rules'],
        force,
        pin: true,
        cleanupRecentBotMessages: false,
        sendPayload: () => ({ embeds: [casinoEmbed] }),
      });
      result.casinoRulesMessageId = casinoRes.messageId;
      result.autoPanelMessages = casinoRes.autoPanelMessages;
      result.panelHashes = { ...result.panelHashes, ...(casinoRes.panelHashes || {}) };
      if (casinoRes.status === 'posted') result.postedCount += 1;
    }
  }

  return result;
}

export async function ensureMusicGuidePanel(guild, client, locks, { force = false } = {}) {
  const chId = locks?.musicChannelId || locks?.createdIds?.channels?.musicChannelId;
  if (!chId) return { status: 'no_channel', messageId: null };

  const channel = await resolveExistingChannel(guild, chId);
  if (!channel?.isTextBased?.()) return { status: 'channel_missing', messageId: null };

  const botMember = guild.members.me;
  const perms = botMember ? channel.permissionsFor(botMember) : null;
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return { status: 'missing_permissions', messageId: locks?.musicGuideMessageId || null };
  }

  const createdChannels = locks?.createdIds?.channels || {};
  const musicVoiceRef = createdChannels.musicVoiceChannelId
    ? `<#${createdChannels.musicVoiceChannelId}>`
    : '🎶・Music Lounge';
  const activityVoiceRef = createdChannels.activityVoiceChannelId
    ? `<#${createdChannels.activityVoiceChannelId}>`
    : '🎮・Activity & Games';
  const jtcRef = locks?.jtcChannelId || createdChannels.jtcChannelId
    ? `<#${locks?.jtcChannelId || createdChannels.jtcChannelId}>`
    : '➕・Join to Create';

  const buildMusicEmbed = () => createGameEmbed({
    title: '🐚 Lounge & Music',
    description: [
      `1. Join ${musicVoiceRef}`,
      '2. Run `/play <song or link>` right here to stream music together.',
      '───────────────',
    ].join('\n'),
    color: 0x06B6D4,
    fields: [
      {
        name: '🎵 Music Commands',
        value: [
          '• `/play` — Play a track or YouTube/Spotify playlist',
          '• `/music` — Pause, skip, loop, seek, volume, or 24/7 mode',
          '• `/queue` · `/nowplaying` — View queue and live progress',
        ].join('\n'),
        inline: false,
      },
      {
        name: '🎮 Voice Activities',
        value: `Join ${activityVoiceRef} and launch Discord **Activities** or stream with friends.`,
        inline: false,
      },
      {
        name: '➕ Join to Create',
        value: `Join ${jtcRef} to create a private voice room that deletes automatically when empty.`,
        inline: false,
      },
    ],
    footer: 'Fallen Angel • Lounge • Auto-Panel',
  });

  const baseMusicEmbed = buildMusicEmbed();

  return await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'music_info_auto_msg_id',
    panelHashKey: 'music_info',
    hashSource: { embeds: [baseMusicEmbed.toJSON()] },
    legacyMsgId: locks?.musicGuideMessageId,
    titleHints: ['lounge & music', 'lounge — music', 'music, voice & activities guide', 'voice & activity — music'],
    force,
    pin: true,
    sendPayload: async () => {
      const musicGuideEmbed = buildMusicEmbed();
      const files = [];
      if (perms.has(PermissionFlagsBits.AttachFiles)) {
        const banner = await renderSectionBanner({
          title: 'SHELL LOUNGE & MUSIC',
          subtitle: 'Music requests, voice Activities & Join-to-Create rooms',
          badge: 'LOUNGE GUIDE',
          accentColor: '#06B6D4',
          secondaryColor: '#8B5CF6',
        }).catch(() => null);
        if (banner) {
          files.push(new AttachmentBuilder(banner, { name: 'banner.png' }));
          musicGuideEmbed.setImage('attachment://banner.png');
        }
      }

      return { embeds: [musicGuideEmbed], files };
    },
  });
}

export async function ensureBirthdayPanel(guild, client, locks, { force = false } = {}) {
  const chId = locks?.birthdaysChannelId || locks?.createdIds?.channels?.birthdaysChannelId;
  if (!chId) return { status: 'no_channel', messageId: null };

  const channel = await resolveExistingChannel(guild, chId);
  if (!channel?.isTextBased?.()) return { status: 'channel_missing', messageId: null };

  const botMember = guild.members.me;
  const perms = botMember ? channel.permissionsFor(botMember) : null;
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return { status: 'missing_permissions', messageId: locks?.birthdayPanelMessageId || null };
  }

  const buildBirthdayPayload = () => {
    const embed = createGameEmbed({
      title: '🎂 Birthday Registry',
      description: [
        'Register your birthday so **Fallen Angel** celebrates you automatically on your special day!',
        '',
        `• **24-Hour Perks:** Automatic celebration ping, temporary **🎂・Birthday** role, and **${BIRTHDAY_GIFT_COINS.toLocaleString()} coins**!`,
        '• **Private & Safe:** Only Month & Day are stored — click below to set or check upcoming dates.',
      ].join('\n'),
      color: 0xEC4899,
      footer: 'Fallen Angel Birthdays • Auto-Panel',
    });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('birthday_open_modal')
        .setLabel('Set My Birthday')
        .setEmoji('🎂')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId('birthday_upcoming')
        .setLabel('Upcoming Birthdays')
        .setEmoji('📅')
        .setStyle(ButtonStyle.Secondary),
    );

    return { embeds: [embed], components: [row] };
  };

  const basePayload = buildBirthdayPayload();
  return await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'birthday_panel_auto_msg_id',
    panelHashKey: 'birthday_panel',
    hashSource: {
      embeds: basePayload.embeds.map((e) => e.toJSON()),
      components: basePayload.components.map((c) => c.toJSON()),
    },
    legacyMsgId: locks?.birthdayPanelMessageId,
    titleHints: ['birthday registry', 'birthdays'],
    force,
    pin: true,
    cleanupRecentBotMessages: false,
    sendPayload: () => buildBirthdayPayload(),
  });
}

export async function ensureLevelGuidePanel(guild, client, locks, { force = false } = {}) {
  const chId = locks?.levelChannelId || locks?.createdIds?.channels?.levelChannelId;
  if (!chId) return { status: 'no_channel', messageId: null };

  const channel = await resolveExistingChannel(guild, chId);
  if (!channel?.isTextBased?.()) return { status: 'channel_missing', messageId: null };

  const botMember = guild.members.me;
  const perms = botMember ? channel.permissionsFor(botMember) : null;
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return { status: 'missing_permissions', messageId: locks?.autoPanelMessages?.level_guide_auto_msg_id || null };
  }

  const tierLines = buildLevelTierGuideLines(locks?.levelTierRoles || {}, guild);
  const formattedTierLines = Array.isArray(tierLines) ? tierLines.join('\n') : String(tierLines);
  const buildLevelEmbed = () => createGameEmbed({
    title: '🔥 Level Progression Tiers',
    description: [
      'Chat actively to earn XP and unlock exclusive **Level Tier Roles** automatically!',
      'Each milestone upgrades your role cleanly and replaces lower tier badges.',
      '',
      formattedTierLines,
    ].join('\n'),
    color: 0xF59E0B,
    footer: 'Fallen Angel Leveling • Auto-Panel',
  });

  const baseEmbed = buildLevelEmbed();
  return await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'level_guide_auto_msg_id',
    panelHashKey: 'level_guide',
    hashSource: { templateVersion: 2, embeds: [baseEmbed.toJSON()] },
    legacyMsgId: locks?.autoPanelMessages?.level_guide_auto_msg_id || null,
    titleHints: ['level progression tiers', 'level tiers'],
    force,
    pin: true,
    cleanupRecentBotMessages: false,
    sendPayload: () => ({ embeds: [buildLevelEmbed()] }),
  });
}

export async function ensureLoungeJoinToCreate(guild, client, jtcChannelId, categoryId = null) {
  if (!guild?.id || !client?.db || !jtcChannelId) return false;
  try {
    const config = await getJoinToCreateConfig(client, guild.id);
    const triggers = new Set(Array.isArray(config.triggerChannels) ? config.triggerChannels : []);
    triggers.add(jtcChannelId);

    const channelOptions = { ...(config.channelOptions || {}) };
    const prevOpts = channelOptions[jtcChannelId] || {};
    channelOptions[jtcChannelId] = {
      nameTemplate: prevOpts.nameTemplate || "🕺・{username}'s Room",
      userLimit: prevOpts.userLimit !== undefined ? prevOpts.userLimit : (config.userLimit ?? 0),
      bitrate: prevOpts.bitrate || config.bitrate || 64000,
      categoryId: categoryId || prevOpts.categoryId || null,
      createdAt: prevOpts.createdAt || Date.now(),
    };

    await saveJoinToCreateConfig(client, guild.id, {
      ...config,
      enabled: true,
      triggerChannels: [...triggers],
      channelOptions,
    });
    return true;
  } catch (error) {
    logger.warn(`Could not register Lounge Join-to-Create channel ${jtcChannelId} in guild ${guild.id}:`, error?.message || error);
    return false;
  }
}

function getDefaultChannelTypeForGuild(guild, chDef, { serverMode = null } = {}) {
  const preferred = chDef.type ?? ChannelType.GuildText;
  if (preferred === ChannelType.GuildStageVoice) {
    if (serverMode === 'private' || !guild?.features?.includes('COMMUNITY')) {
      return chDef.fallbackType ?? ChannelType.GuildVoice;
    }
  }
  return preferred;
}

export async function enableGuildCommunityMode(guild, rulesChannelId, announcementsChannelId) {
  if (!guild?.id) return { enabled: false, reason: 'no_guild' };
  if (guild.features?.includes('COMMUNITY')) {
    return { enabled: true, alreadyCommunity: true };
  }
  const botMember = guild.members?.me;
  if (!botMember?.permissions?.has(PermissionFlagsBits.ManageGuild)) {
    return { enabled: false, reason: 'missing_manage_guild' };
  }

  let resolvedRulesId = rulesChannelId;
  let resolvedUpdatesId = announcementsChannelId;

  if (!resolvedRulesId) {
    const existingRules = guild.channels.cache.find(
      (c) => c.type === ChannelType.GuildText && ['serverrules', 'rules'].includes(normalizeSetupName(c.name)),
    );
    if (existingRules) {
      resolvedRulesId = existingRules.id;
    } else if (hasManageChannelsPermission(guild)) {
      const createdRules = await guild.channels.create({
        name: '📖・server-rules',
        type: ChannelType.GuildText,
        reason: 'FallenAngel Community Setup — Rules Channel',
      }).catch(() => null);
      if (createdRules) resolvedRulesId = createdRules.id;
    }
  }

  if (!resolvedUpdatesId) {
    const existingAnn = guild.channels.cache.find(
      (c) => c.type === ChannelType.GuildText && ['announcement', 'announcements'].includes(normalizeSetupName(c.name)),
    );
    if (existingAnn) {
      resolvedUpdatesId = existingAnn.id;
    } else if (hasManageChannelsPermission(guild)) {
      const createdAnn = await guild.channels.create({
        name: '📣・announcement',
        type: ChannelType.GuildText,
        reason: 'FallenAngel Community Setup — Community Updates Channel',
      }).catch(() => null);
      if (createdAnn) resolvedUpdatesId = createdAnn.id;
    }
  }

  if (!resolvedRulesId || !resolvedUpdatesId) {
    return { enabled: false, reason: 'missing_required_channels' };
  }

  try {
    const nextFeatures = [...new Set([...(guild.features || []), 'COMMUNITY'])];
    await guild.edit({
      features: nextFeatures,
      rulesChannel: resolvedRulesId,
      publicUpdatesChannel: resolvedUpdatesId,
      verificationLevel: Math.max(Number(guild.verificationLevel || 0), GuildVerificationLevel.Low),
      explicitContentFilter: GuildExplicitContentFilter.AllMembers,
      reason: 'FallenAngel Setup — Make Public Community Server',
    });
    return {
      enabled: true,
      alreadyCommunity: false,
      rulesChannelId: resolvedRulesId,
      announcementsChannelId: resolvedUpdatesId,
    };
  } catch (error) {
    logger.warn(`Could not enable COMMUNITY feature for guild ${guild.id}:`, error?.message || error);
    return {
      enabled: false,
      reason: 'discord_rejected',
      message: error?.message || 'Discord rejected enabling Community features.',
      rulesChannelId: resolvedRulesId,
      announcementsChannelId: resolvedUpdatesId,
    };
  }
}

export async function enforceGuildSetupLayout(guild, locks = null) {
  if (!guild?.id || !hasManageChannelsPermission(guild)) return false;

  try {
    await guild.channels.fetch().catch(() => {});
    const resolvedLocks = locks || {};
    const catMap = resolvedLocks?.createdIds?.categories || {};
    const chMap = resolvedLocks?.createdIds?.channels || {};

    const managedCategories = [];
    const managedCategoryIds = new Set();

    for (const key of CATEGORY_LAYOUT_ORDER) {
      const mod = SETUP_MODULES[key];
      if (!mod || mod.isRoleModule) continue;
      let cat = catMap[key] ? guild.channels.cache.get(catMap[key]) : null;
      if (!cat || cat.type !== ChannelType.GuildCategory) {
        cat = findMatchingChannelByName(
          guild,
          { name: mod.categoryName, aliases: mod.aliases || [] },
          ChannelType.GuildCategory,
        );
      }
      if (cat && cat.type === ChannelType.GuildCategory && !managedCategoryIds.has(cat.id)) {
        managedCategoryIds.add(cat.id);
        managedCategories.push({ key, mod, channel: cat });
      }
    }

    if (managedCategories.length > 0) {
      const customCategories = [...guild.channels.cache.values()]
        .filter((c) => c.type === ChannelType.GuildCategory && !managedCategoryIds.has(c.id))
        .sort((a, b) => a.rawPosition - b.rawPosition);

      const statusEntry = managedCategories.find((m) => m.key === 'status') || null;
      const middleManaged = managedCategories.filter((m) =>
        ['info', 'events', 'activity', 'economy', 'lounge'].includes(m.key),
      );
      const bottomManaged = managedCategories.filter((m) =>
        ['tickets', 'logs'].includes(m.key),
      );

      const orderedCategories = [
        ...(statusEntry ? [statusEntry.channel] : []),
        ...middleManaged.map((m) => m.channel),
        ...customCategories,
        ...bottomManaged.map((m) => m.channel),
      ];

      const catUpdates = [];
      orderedCategories.forEach((cat, idx) => {
        if (cat.rawPosition !== idx) {
          catUpdates.push({ channel: cat.id, position: idx });
        }
      });

      if (catUpdates.length > 0) {
        await guild.channels.setPositions(catUpdates).catch((err) => {
          logger.debug(`Category setPositions partial/skipped in guild ${guild.id}: ${err?.message || err}`);
        });
      }
    }

    const childUpdates = [];
    for (const { mod, channel: category } of managedCategories) {
      let textPos = 0;
      let voicePos = 0;
      const seenChildIds = new Set();

      for (const chDef of mod.channels) {
        const storedId = resolvedLocks[chDef.field] || chMap[chDef.field];
        let ch = storedId ? guild.channels.cache.get(storedId) : null;
        if (chDef.requireSameParent && ch && ch.parentId !== category.id) {
          ch = null;
        }
        if (!ch) {
          const acceptTypes = chDef.acceptTypes || [getDefaultChannelTypeForGuild(guild, chDef)];
          ch = findMatchingChannelByName(guild, chDef, acceptTypes, category.id, {
            requireSameParent: Boolean(chDef.requireSameParent),
          });
        }
        if (!ch || ch.parentId !== category.id || seenChildIds.has(ch.id)) continue;
        seenChildIds.add(ch.id);

        const isVoiceGroup =
          ch.type === ChannelType.GuildVoice || ch.type === ChannelType.GuildStageVoice;
        const targetPos = isVoiceGroup ? voicePos++ : textPos++;
        if (ch.rawPosition !== targetPos) {
          childUpdates.push({ channel: ch.id, position: targetPos });
        }
      }
    }

    if (childUpdates.length > 0) {
      await guild.channels.setPositions(childUpdates).catch((err) => {
        logger.debug(`Child channel setPositions partial/skipped in guild ${guild.id}: ${err?.message || err}`);
      });
    }

    return true;
  } catch (error) {
    logger.warn(`Could not enforce setup layout in guild ${guild.id}:`, error?.message || error);
    return false;
  }
}

export async function buildSelectedModules(
  guild,
  client,
  selectedKeys = ALL_MODULE_KEYS,
  {
    hardenEveryone = true,
    syncMode = false,
    allowedFields = null,
    panelSelections = null,
    forcePanels = false,
    selectedRoleKeys = null,
    serverMode = null,
    autoPanels = true,
  } = {},
) {
  if (!guild) {
    return { success: false, reason: 'no_guild', message: 'This command must be run inside a server.' };
  }

  const channelModulesSelected = selectedKeys.some((k) => SETUP_MODULES[k] && !SETUP_MODULES[k].isRoleModule);
  if (channelModulesSelected && !hasManageChannelsPermission(guild)) {
    return {
      success: false,
      reason: 'missing_permissions',
      message: 'I need the **Manage Channels** permission to create categories and channels.',
    };
  }

  const orderedSet = new Set(selectedKeys.filter((k) => Boolean(SETUP_MODULES[k])));
  const hasExplicitRoleSelection = Array.isArray(selectedRoleKeys) ? selectedRoleKeys.length > 0 : (selectedRoleKeys instanceof Set ? selectedRoleKeys.size > 0 : false);
  const validKeys = [
    ...(orderedSet.has('roles') || hasExplicitRoleSelection ? ['roles'] : []),
    ...CATEGORY_LAYOUT_ORDER.filter((k) => orderedSet.has(k)),
  ];
  if (validKeys.length === 0) {
    return {
      success: false,
      reason: 'empty_selection',
      message: 'Please select at least one category or role before building.',
    };
  }

  await guild.channels.fetch().catch(() => {});
  await suppressDefaultSystemMessages(guild);

  const existingLocks = (await getGuildChannelLocks(client, guild.id)) || {};

  const trackedChannels = new Set(existingLocks.createdChannelIds || []);
  const trackedCategories = new Set(existingLocks.createdCategoryIds || []);
  const trackedRoles = new Set(existingLocks.createdRoleIds || []);

  for (const rId of [...trackedRoles]) {
    if (!guild.roles.cache.has(rId)) trackedRoles.delete(rId);
  }
  for (const cId of [...trackedChannels]) {
    if (!guild.channels.cache.has(cId)) trackedChannels.delete(cId);
  }
  for (const catId of [...trackedCategories]) {
    if (!guild.channels.cache.has(catId)) trackedCategories.delete(catId);
  }

  let roleSetupResult = null;
  if (validKeys.includes('roles')) {
    roleSetupResult = await setupServerRoles(guild, client, {
      hardenEveryone: syncMode && selectedRoleKeys === null ? false : hardenEveryone,
      selectedRoleKeys,
    });
    for (const rId of roleSetupResult.createdRoleIds) {
      trackedRoles.add(rId);
    }
  }

  const guildConfig = await getGuildConfig(client, guild.id);
  const resolvedRolesMap = roleSetupResult?.resolvedMap || {};
  const createdIds = {
    categories: { ...(existingLocks.createdIds?.categories || {}) },
    channels: { ...(existingLocks.createdIds?.channels || {}) },
  };

  const nextLocks = {
    categoryId: existingLocks.categoryId || null,
    economyChannelId: existingLocks.economyChannelId || null,
    crimeChannelId: existingLocks.crimeChannelId || null,
    gamesChannelId: existingLocks.gamesChannelId || null,
    puzzleChannelId: existingLocks.puzzleChannelId || createdIds.channels.puzzleChannelId || null,
    partyChannelId: existingLocks.partyChannelId || null,
    eventsChannelId: existingLocks.eventsChannelId || null,
    giveawaysChannelId: existingLocks.giveawaysChannelId || null,
    ticketChannelId: existingLocks.ticketChannelId || null,
    transcriptsChannelId: existingLocks.transcriptsChannelId || null,
    staffChannelId: existingLocks.staffChannelId || null,
    modLogsChannelId: existingLocks.modLogsChannelId || null,
    memberLogsChannelId: existingLocks.memberLogsChannelId || null,
    membersCounterChannelId: existingLocks.membersCounterChannelId || null,
    statusChannelId: existingLocks.statusChannelId || null,
    welcomeChannelId: existingLocks.welcomeChannelId || createdIds.channels.welcomeChannelId || null,
    rulesChannelId: existingLocks.rulesChannelId || createdIds.channels.rulesChannelId || null,
    boostsChannelId: existingLocks.boostsChannelId || createdIds.channels.boostsChannelId || null,
    levelChannelId: existingLocks.levelChannelId || createdIds.channels.levelChannelId || null,
    birthdaysChannelId: existingLocks.birthdaysChannelId || createdIds.channels.birthdaysChannelId || null,
    selfrolesChannelId: existingLocks.selfrolesChannelId || createdIds.channels.selfRolesChannelId || null,
    activityInfoChannelId: existingLocks.activityInfoChannelId || createdIds.channels.activityInfoChannelId || null,
    economyInfoChannelId: existingLocks.economyInfoChannelId || createdIds.channels.economyInfoChannelId || null,
    casinoChannelId: existingLocks.casinoChannelId || createdIds.channels.casinoChannelId || null,
    musicChannelId: existingLocks.musicChannelId || createdIds.channels.musicChannelId || null,
    jtcChannelId: existingLocks.jtcChannelId || createdIds.channels.jtcChannelId || null,
    rulesMessageId: existingLocks.rulesMessageId || null,
    selfrolesMessageId: existingLocks.selfrolesMessageId || null,
    ticketPanelMessageId: existingLocks.ticketPanelMessageId || null,
    wantedBoardMessageId: existingLocks.wantedBoardMessageId || null,
    crimeRulesMessageId: existingLocks.crimeRulesMessageId || null,
    casinoRulesMessageId: existingLocks.casinoRulesMessageId || null,
    activityInfoMessageId: existingLocks.activityInfoMessageId || null,
    economyInfoMessageId: existingLocks.economyInfoMessageId || null,
    musicGuideMessageId: existingLocks.musicGuideMessageId || null,
    birthdayPanelMessageId: existingLocks.birthdayPanelMessageId || null,
    pingRoleIds: { ...(existingLocks.pingRoleIds || {}), ...(roleSetupResult?.pingRoleIds || {}) },
    levelTierRoles: { ...(existingLocks.levelTierRoles || {}), ...(roleSetupResult?.levelTierRoles || {}) },
    achievementRoles: { ...(existingLocks.achievementRoles || {}), ...(roleSetupResult?.achievementRoles || {}) },
    autoPanelMessages: { ...(existingLocks.autoPanelMessages || {}) },
    panelHashes: { ...(existingLocks.panelHashes || {}) },
    createdIds,
    createdChannelIds: [...trackedChannels],
    createdCategoryIds: [...trackedCategories],
    createdRoleIds: [...trackedRoles],
    lastSyncedVersion: CURRENT_SETUP_VERSION,
    lastPromptedVersion: Math.max(Number(existingLocks.lastPromptedVersion) || 0, CURRENT_SETUP_VERSION),
    lastNotifiedSetupHash: CURRENT_SETUP_HASH,
    lastSetupDmId: existingLocks.lastSetupDmId || null,
    lastSetupChannelId: existingLocks.lastSetupChannelId || null,
    enforceChannels: existingLocks.enforceChannels ?? true,
  };

  // Deduplicate existing member counter channel before scanning modules
  const dedup = await findAndDeduplicateMemberCounterChannel(guild, nextLocks);
  for (const dId of dedup.deletedIds) {
    trackedChannels.delete(dId);
  }
  if (dedup.channel) {
    nextLocks.membersCounterChannelId = dedup.channel.id;
    createdIds.channels.membersCounterChannelId = dedup.channel.id;
  }

  const builtModules = [];
  const createdItems = [];
  const renamedItems = [];
  let stageFallbackNote = null;
  let communityResult = null;
  let attemptedCommunityEnable = false;

  const effectivePanelSelections = autoPanels === false ? new Set() : panelSelections;
  const forcePanel = (panelKey) => Boolean(autoPanels !== false && (forcePanels || effectivePanelSelections?.has(panelKey)));

  for (const key of validKeys) {
    const mod = SETUP_MODULES[key];
    if (mod.isRoleModule) continue;

    // If enabling Public Community mode and info wasn't built yet before events, enable Community first
    if (key === 'events' && serverMode === 'public' && !attemptedCommunityEnable && !guild.features?.includes('COMMUNITY')) {
      attemptedCommunityEnable = true;
      communityResult = await enableGuildCommunityMode(
        guild,
        nextLocks.rulesChannelId || createdIds.channels.rulesChannelId,
        createdIds.channels.announcementsChannelId,
      );
      if (communityResult?.rulesChannelId && !nextLocks.rulesChannelId) {
        nextLocks.rulesChannelId = communityResult.rulesChannelId;
        createdIds.channels.rulesChannelId = communityResult.rulesChannelId;
      }
      if (communityResult?.announcementsChannelId && !createdIds.channels.announcementsChannelId) {
        createdIds.channels.announcementsChannelId = communityResult.announcementsChannelId;
      }
    }

    // Check if any channel in this module is allowed when allowedFields is specified
    const wantsAnyChannel = !allowedFields || mod.channels.some((c) => allowedFields.has(c.field));

    let category = await resolveExistingChannel(guild, createdIds.categories[key]);
    const catOverwrites =
      mod.accessMode === 'status_locked' ||
      mod.accessMode === 'read_only' ||
      mod.accessMode === 'staff_private'
        ? buildOverwritesForMode(mod.accessMode, guild, guildConfig, client?.user?.id, resolvedRolesMap)
        : undefined;

    if (!category || category.type !== ChannelType.GuildCategory) {
      const existingByName = findMatchingChannelByName(
        guild,
        { name: mod.categoryName, aliases: mod.aliases || [] },
        ChannelType.GuildCategory,
      );
      if (existingByName) {
        category = existingByName;
      } else if (wantsAnyChannel) {
        category = await guild.channels.create({
          name: mod.categoryName,
          type: ChannelType.GuildCategory,
          position: mod.pinnedTop ? 0 : undefined,
          permissionOverwrites: catOverwrites,
          reason: `FallenAngel Modular Setup (${mod.label})`,
        });
        trackedCategories.add(category.id);
        createdItems.push(`Category **${category.name}**`);
      }
    }

    if (!category) continue;

    if (category.name !== mod.categoryName && hasManageChannelsPermission(guild)) {
      const oldCatName = category.name;
      const renamedCat = await category.setName(mod.categoryName, 'FallenAngel Setup Sync — Standardize category name').catch(() => null);
      if (renamedCat) {
        renamedItems.push(`Category **${oldCatName}** → **${mod.categoryName}**`);
      }
    }

    if (mod.pinnedTop && category.position !== 0) {
      await category.setPosition(0).catch(() => {});
    }

    createdIds.categories[key] = category.id;
    if (key === 'activity') {
      nextLocks.categoryId = category.id;
    }

    const moduleChannels = [];

    for (const chDef of mod.channels) {
      const existingId = nextLocks[chDef.field] || createdIds.channels[chDef.field];
      let channel = await resolveExistingChannel(guild, existingId);
      if (chDef.requireSameParent && channel && channel.parentId !== category.id) {
        channel = null;
      }

      const channelName = chDef.dynamicMemberName
        ? `🗺️・Members : ${guild.memberCount}`
        : chDef.name;
      const expectedType = getDefaultChannelTypeForGuild(guild, chDef, { serverMode });
      const acceptTypes = chDef.acceptTypes || [expectedType];

      if (chDef.type === ChannelType.GuildStageVoice && expectedType !== ChannelType.GuildStageVoice) {
        stageFallbackNote = serverMode === 'private'
          ? '🫧・Event was created as a standard Voice channel (Private Server mode).'
          : '🫧・Event uses a Voice channel because Discord Community is not enabled on this server yet (enable Community in Server Settings to use Stage Channels).';
      }

      if (!channel) {
        channel = findMatchingChannelByName(guild, chDef, acceptTypes, category.id, {
          requireSameParent: Boolean(chDef.requireSameParent),
        });
      }

      if (!channel) {
        if (allowedFields && !allowedFields.has(chDef.field)) {
          continue;
        }
        const mode = chDef.channelMode || mod.accessMode;
        const chOverwrites =
          mode && mode !== 'public' && mode !== 'ticket_category'
            ? buildOverwritesForMode(mode, guild, guildConfig, client?.user?.id, resolvedRolesMap)
            : undefined;

        channel = await guild.channels.create({
          name: channelName,
          type: expectedType,
          parent: category.id,
          topic: expectedType === ChannelType.GuildText ? chDef.topic : undefined,
          permissionOverwrites: chOverwrites,
          reason: `FallenAngel Modular Setup (${mod.label})`,
        });
        trackedChannels.add(channel.id);
        createdItems.push(`<#${channel.id}>`);
      } else {
        if (channel.name !== channelName && hasManageChannelsPermission(guild)) {
          const oldName = channel.name;
          const reason = chDef.dynamicMemberName
            ? 'Sync member count channel'
            : 'FallenAngel Setup Sync — Standardize channel name';
          const renamedCh = await channel.setName(channelName, reason).catch(() => null);
          if (renamedCh && !chDef.dynamicMemberName) {
            renamedItems.push(`\`#${oldName}\` → <#${channel.id}>`);
          }
        }
        if (!chDef.requireSameParent && channel.parentId !== category.id && hasManageChannelsPermission(guild)) {
          await channel.setParent(category.id, { lockPermissions: false }).catch(() => {});
        }
        if (hasManageChannelsPermission(guild) && channel.permissionOverwrites) {
          if (chDef.channelMode === 'lounge_music_voice' || chDef.channelMode === 'lounge_activity_voice') {
            const allowActivity = chDef.channelMode === 'lounge_activity_voice';
            const memberRoleIds = resolveMemberRoleIds(guild, resolvedRolesMap);
            const targetRoleIds = [...new Set([guild.roles.everyone.id, ...memberRoleIds].filter(Boolean))];
            for (const targetId of targetRoleIds) {
              const existingOw = channel.permissionOverwrites.cache.get(targetId);
              const alreadyCorrect = allowActivity
                ? existingOw?.allow?.has(PermissionFlagsBits.UseEmbeddedActivities)
                : existingOw?.deny?.has(PermissionFlagsBits.UseEmbeddedActivities);
              if (!alreadyCorrect) {
                await channel.permissionOverwrites
                  .edit(
                    targetId,
                    { UseEmbeddedActivities: allowActivity },
                    {
                      reason: allowActivity
                        ? 'FallenAngel Setup — Allow Voice Activities in Activity & Games'
                        : 'FallenAngel Setup — Restrict Voice Activities to Activity & Games',
                    },
                  )
                  .catch(() => {});
              }
            }
          }
        }
      }

      if (chDef.field in nextLocks) {
        nextLocks[chDef.field] = channel.id;
      }
      if (chDef.field === 'selfRolesChannelId') {
        nextLocks.selfrolesChannelId = channel.id;
      }
      createdIds.channels[chDef.field] = channel.id;
      moduleChannels.push(channel.id);
    }

    // If we just finished building 'info' and user requested Public Community mode, enable Community now!
    if (key === 'info' && serverMode === 'public' && !attemptedCommunityEnable && !guild.features?.includes('COMMUNITY')) {
      attemptedCommunityEnable = true;
      communityResult = await enableGuildCommunityMode(
        guild,
        nextLocks.rulesChannelId || createdIds.channels.rulesChannelId,
        createdIds.channels.announcementsChannelId,
      );
    }

    builtModules.push({ key, label: mod.label, categoryId: category.id, channelIds: moduleChannels });
  }

  // Fallback: if 'events' and 'info' were both unchecked yet serverMode === 'public'
  if (serverMode === 'public' && !attemptedCommunityEnable && !guild.features?.includes('COMMUNITY')) {
    attemptedCommunityEnable = true;
    communityResult = await enableGuildCommunityMode(
      guild,
      nextLocks.rulesChannelId || createdIds.channels.rulesChannelId,
      createdIds.channels.announcementsChannelId,
    );
  }

  // Auto-wire Welcome channel if Info module built 👋・welcome
  const welcomeChId = nextLocks.welcomeChannelId || createdIds.channels.welcomeChannelId;
  if (validKeys.includes('info') && welcomeChId) {
    try {
      const currentWelcome = await getWelcomeConfig(client, guild.id);
      if (!currentWelcome?.channelId || !currentWelcome?.enabled) {
        await updateWelcomeConfig(client, guild.id, {
          enabled: true,
          channelId: currentWelcome?.channelId || welcomeChId,
        });
      }
    } catch (error) {
      logger.debug(`Could not wire welcome channel in guild ${guild.id}:`, error?.message || error);
    }
  }

  // Auto-wire Leveling channel if Info module built 🔥・level
  const levelChId = nextLocks.levelChannelId || createdIds.channels.levelChannelId;
  if (validKeys.includes('info') && levelChId) {
    try {
      const currentLeveling = guildConfig?.leveling || {};
      if (!currentLeveling.levelUpChannel || currentLeveling.enabled === undefined) {
        await updateGuildConfig(client, guild.id, {
          leveling: {
            ...currentLeveling,
            enabled: currentLeveling.enabled ?? true,
            announceLevelUp: currentLeveling.announceLevelUp ?? true,
            levelUpChannel: currentLeveling.levelUpChannel || levelChId,
          },
        });
      }
    } catch (error) {
      logger.debug(`Could not wire leveling channel in guild ${guild.id}:`, error?.message || error);
    }
  }

  // Auto-wire Logs if Logs module built 📬・server-logs
  if (validKeys.includes('logs') && nextLocks.modLogsChannelId) {
    try {
      await updateGuildConfig(client, guild.id, {
        logging: {
          ...(guildConfig?.logging || {}),
          enabled: true,
          channels: {
            ...(guildConfig?.logging?.channels || {}),
            audit: nextLocks.modLogsChannelId,
          },
        },
      });
      await updateWelcomeConfig(client, guild.id, {
        joinLogs: { enabled: true, channelId: nextLocks.modLogsChannelId },
        leaveLogs: { enabled: true, channelId: nextLocks.modLogsChannelId },
      });
    } catch (error) {
      logger.warn(`Failed to wire audit/member logs in guild ${guild.id}:`, error?.message || error);
    }
  }

  // Auto-wire Birthdays channel if Info module built 🎂・birthdays
  const birthdaysChId = nextLocks.birthdaysChannelId || createdIds.channels.birthdaysChannelId;
  if (validKeys.includes('info') && birthdaysChId) {
    try {
      if (!guildConfig?.birthdayChannelId) {
        await updateGuildConfig(client, guild.id, {
          birthdayChannelId: birthdaysChId,
        });
      }
    } catch (error) {
      logger.debug(`Could not wire birthday channel in guild ${guild.id}:`, error?.message || error);
    }
  }

  // Post missing / selected panels (Smart Diff-Only: unchanged panels with matching SHA-256 hash are never touched)
  const panelReport = {
    rules: null,
    reactionRoles: null,
    ticketPanel: null,
    activityInfo: null,
    economyInfo: null,
    musicGuide: null,
    birthdayPanel: null,
    levelGuide: null,
    crimeCasinoPins: 0,
  };
  const shouldPost = (panelKey, defaultActive) => {
    if (autoPanels === false) return false;
    if (!effectivePanelSelections) return defaultActive;
    return effectivePanelSelections.has(panelKey);
  };

  // Auto-wire ➕・Join to Create inside 🐚 | Lounge
  if (validKeys.includes('lounge') && nextLocks.jtcChannelId) {
    await ensureLoungeJoinToCreate(
      guild,
      client,
      nextLocks.jtcChannelId,
      createdIds.categories.lounge || null,
    );
  }

  if (validKeys.includes('info')) {
    if (shouldPost('rules', true)) {
      const rulesRes = await ensureServerRulesPanel(guild, client, nextLocks, guildConfig, { force: forcePanel('rules') }).catch(() => null);
      if (rulesRes?.messageId) nextLocks.rulesMessageId = rulesRes.messageId;
      if (rulesRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...rulesRes.autoPanelMessages };
      if (rulesRes?.panelHashes) nextLocks.panelHashes = { ...nextLocks.panelHashes, ...rulesRes.panelHashes };
      panelReport.rules = rulesRes?.status || null;
    }

    if (shouldPost('reactionRoles', true)) {
      const rrRes = await ensureReactionRolesPanel(guild, client, nextLocks, { force: forcePanel('reactionRoles') }).catch(() => null);
      if (rrRes?.messageId) nextLocks.selfrolesMessageId = rrRes.messageId;
      if (rrRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...rrRes.autoPanelMessages };
      if (rrRes?.panelHashes) nextLocks.panelHashes = { ...nextLocks.panelHashes, ...rrRes.panelHashes };
      if (rrRes?.pingRoleIds) nextLocks.pingRoleIds = { ...nextLocks.pingRoleIds, ...rrRes.pingRoleIds };
      panelReport.reactionRoles = rrRes?.status || null;
    }

    if (shouldPost('birthdayPanel', true)) {
      const bdayRes = await ensureBirthdayPanel(guild, client, nextLocks, { force: forcePanel('birthdayPanel') }).catch(() => null);
      if (bdayRes?.messageId) nextLocks.birthdayPanelMessageId = bdayRes.messageId;
      if (bdayRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...bdayRes.autoPanelMessages };
      if (bdayRes?.panelHashes) nextLocks.panelHashes = { ...nextLocks.panelHashes, ...bdayRes.panelHashes };
      panelReport.birthdayPanel = bdayRes?.status || null;
    }

    if (shouldPost('infoGuides', true)) {
      const levelRes = await ensureLevelGuidePanel(guild, client, nextLocks, { force: forcePanel('infoGuides') }).catch(() => null);
      if (levelRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...levelRes.autoPanelMessages };
      if (levelRes?.panelHashes) nextLocks.panelHashes = { ...nextLocks.panelHashes, ...levelRes.panelHashes };
      panelReport.levelGuide = levelRes?.status || null;
    }
  }

  if (validKeys.includes('tickets') && shouldPost('ticketPanel', true)) {
    const ticketRes = await ensureTicketPanel(guild, client, nextLocks, guildConfig, { force: forcePanel('ticketPanel') }).catch(() => null);
    if (ticketRes?.messageId) nextLocks.ticketPanelMessageId = ticketRes.messageId;
    if (ticketRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...ticketRes.autoPanelMessages };
    if (ticketRes?.panelHashes) nextLocks.panelHashes = { ...nextLocks.panelHashes, ...ticketRes.panelHashes };
    panelReport.ticketPanel = ticketRes?.status || null;
  }

  if (validKeys.includes('activity') && shouldPost('infoGuides', true)) {
    const actRes = await ensureActivityInfoPanel(guild, client, nextLocks, { force: forcePanel('infoGuides') }).catch(() => null);
    if (actRes?.messageId) nextLocks.activityInfoMessageId = actRes.messageId;
    if (actRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...actRes.autoPanelMessages };
    if (actRes?.panelHashes) nextLocks.panelHashes = { ...nextLocks.panelHashes, ...actRes.panelHashes };
    panelReport.activityInfo = actRes?.status || null;
  }

  if (validKeys.includes('economy') && shouldPost('infoGuides', true)) {
    const ecoRes = await ensureEconomyInfoPanel(guild, client, nextLocks, { force: forcePanel('infoGuides') }).catch(() => null);
    if (ecoRes?.messageId) nextLocks.economyInfoMessageId = ecoRes.messageId;
    if (ecoRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...ecoRes.autoPanelMessages };
    if (ecoRes?.panelHashes) nextLocks.panelHashes = { ...nextLocks.panelHashes, ...ecoRes.panelHashes };
    if (ecoRes?.wantedBoardMessageId) nextLocks.wantedBoardMessageId = ecoRes.wantedBoardMessageId;
    panelReport.economyInfo = ecoRes?.status || null;

    const pinRes = await ensureCrimeAndCasinoPinnedRules(guild, client, nextLocks, { force: forcePanel('infoGuides') }).catch(() => null);
    if (pinRes?.crimeRulesMessageId) nextLocks.crimeRulesMessageId = pinRes.crimeRulesMessageId;
    if (pinRes?.casinoRulesMessageId) nextLocks.casinoRulesMessageId = pinRes.casinoRulesMessageId;
    if (pinRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...pinRes.autoPanelMessages };
    if (pinRes?.panelHashes) nextLocks.panelHashes = { ...nextLocks.panelHashes, ...pinRes.panelHashes };
    panelReport.crimeCasinoPins = pinRes?.postedCount || 0;
  }

  if (validKeys.includes('lounge') && shouldPost('musicGuide', true)) {
    const musicRes = await ensureMusicGuidePanel(guild, client, nextLocks, { force: forcePanel('musicGuide') }).catch(() => null);
    if (musicRes?.messageId) nextLocks.musicGuideMessageId = musicRes.messageId;
    if (musicRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...musicRes.autoPanelMessages };
    if (musicRes?.panelHashes) nextLocks.panelHashes = { ...nextLocks.panelHashes, ...musicRes.panelHashes };
    panelReport.musicGuide = musicRes?.status || null;
  }

  nextLocks.createdChannelIds = [...trackedChannels];
  nextLocks.createdCategoryIds = [...trackedCategories];
  nextLocks.createdRoleIds = [...trackedRoles];

  const savedLocks = await saveGuildChannelLocks(client, guild.id, nextLocks);
  await enforceGuildSetupLayout(guild, savedLocks);

  return {
    success: true,
    locks: savedLocks,
    builtModules,
    roleSetupResult,
    panelReport,
    createdItems,
    renamedItems,
    stageFallbackNote,
    communityResult,
  };
}

/**
 * Link existing categories, channels, and roles by ID/name WITHOUT creating or posting anything.
 */
export async function linkExistingGuildChannelsWithoutCreating(guild, client) {
  if (!guild?.id) return null;

  await guild.channels.fetch().catch(() => {});
  await guild.roles.fetch().catch(() => {});

  const existingLocks = (await getGuildChannelLocks(client, guild.id)) || {};
  const createdIds = {
    categories: { ...(existingLocks.createdIds?.categories || {}) },
    channels: { ...(existingLocks.createdIds?.channels || {}) },
  };
  const nextLocks = {
    categoryId: existingLocks.categoryId || null,
    economyChannelId: existingLocks.economyChannelId || null,
    crimeChannelId: existingLocks.crimeChannelId || null,
    gamesChannelId: existingLocks.gamesChannelId || null,
    puzzleChannelId: existingLocks.puzzleChannelId || createdIds.channels.puzzleChannelId || null,
    partyChannelId: existingLocks.partyChannelId || null,
    eventsChannelId: existingLocks.eventsChannelId || null,
    giveawaysChannelId: existingLocks.giveawaysChannelId || null,
    ticketChannelId: existingLocks.ticketChannelId || null,
    transcriptsChannelId: existingLocks.transcriptsChannelId || null,
    staffChannelId: existingLocks.staffChannelId || null,
    modLogsChannelId: existingLocks.modLogsChannelId || null,
    memberLogsChannelId: existingLocks.memberLogsChannelId || null,
    membersCounterChannelId: existingLocks.membersCounterChannelId || null,
    statusChannelId: existingLocks.statusChannelId || null,
    welcomeChannelId: existingLocks.welcomeChannelId || createdIds.channels.welcomeChannelId || null,
    rulesChannelId: existingLocks.rulesChannelId || createdIds.channels.rulesChannelId || null,
    boostsChannelId: existingLocks.boostsChannelId || createdIds.channels.boostsChannelId || null,
    levelChannelId: existingLocks.levelChannelId || createdIds.channels.levelChannelId || null,
    birthdaysChannelId: existingLocks.birthdaysChannelId || createdIds.channels.birthdaysChannelId || null,
    selfrolesChannelId: existingLocks.selfrolesChannelId || createdIds.channels.selfRolesChannelId || null,
    activityInfoChannelId: existingLocks.activityInfoChannelId || createdIds.channels.activityInfoChannelId || null,
    economyInfoChannelId: existingLocks.economyInfoChannelId || createdIds.channels.economyInfoChannelId || null,
    casinoChannelId: existingLocks.casinoChannelId || createdIds.channels.casinoChannelId || null,
    musicChannelId: existingLocks.musicChannelId || createdIds.channels.musicChannelId || null,
    jtcChannelId: existingLocks.jtcChannelId || createdIds.channels.jtcChannelId || null,
    rulesMessageId: existingLocks.rulesMessageId || null,
    selfrolesMessageId: existingLocks.selfrolesMessageId || null,
    ticketPanelMessageId: existingLocks.ticketPanelMessageId || null,
    wantedBoardMessageId: existingLocks.wantedBoardMessageId || null,
    crimeRulesMessageId: existingLocks.crimeRulesMessageId || null,
    casinoRulesMessageId: existingLocks.casinoRulesMessageId || null,
    activityInfoMessageId: existingLocks.activityInfoMessageId || null,
    economyInfoMessageId: existingLocks.economyInfoMessageId || null,
    musicGuideMessageId: existingLocks.musicGuideMessageId || null,
    birthdayPanelMessageId: existingLocks.birthdayPanelMessageId || null,
    pingRoleIds: { ...(existingLocks.pingRoleIds || {}) },
    levelTierRoles: { ...(existingLocks.levelTierRoles || {}) },
    achievementRoles: { ...(existingLocks.achievementRoles || {}) },
    autoPanelMessages: { ...(existingLocks.autoPanelMessages || {}) },
    panelHashes: { ...(existingLocks.panelHashes || {}) },
    createdIds,
    createdChannelIds: [...(existingLocks.createdChannelIds || [])],
    createdCategoryIds: [...(existingLocks.createdCategoryIds || [])],
    createdRoleIds: [...(existingLocks.createdRoleIds || [])],
    lastSyncedVersion: existingLocks.lastSyncedVersion || 0,
    lastPromptedVersion: existingLocks.lastPromptedVersion || 0,
    lastNotifiedSetupHash: existingLocks.lastNotifiedSetupHash || null,
    lastSetupDmId: existingLocks.lastSetupDmId || null,
    lastSetupChannelId: existingLocks.lastSetupChannelId || null,
    enforceChannels: existingLocks.enforceChannels ?? true,
  };

  // Deduplicate existing member counter channel without creating a new one
  const dedup = await findAndDeduplicateMemberCounterChannel(guild, nextLocks);
  if (dedup.deletedIds.length > 0) {
    nextLocks.createdChannelIds = nextLocks.createdChannelIds.filter((id) => !dedup.deletedIds.includes(id));
  }
  if (dedup.channel) {
    nextLocks.membersCounterChannelId = dedup.channel.id;
    createdIds.channels.membersCounterChannelId = dedup.channel.id;
  }

  for (const mod of Object.values(SETUP_MODULES)) {
    if (mod.isRoleModule) continue;
    let category = await resolveExistingChannel(guild, createdIds.categories[mod.key]);
    if (!category || category.type !== ChannelType.GuildCategory) {
      category = findMatchingChannelByName(
        guild,
        { name: mod.categoryName, aliases: mod.aliases || [] },
        ChannelType.GuildCategory,
      );
    }
    if (category) {
      createdIds.categories[mod.key] = category.id;
      if (mod.key === 'activity') nextLocks.categoryId = category.id;
    }

    for (const chDef of mod.channels) {
      const storedId = nextLocks[chDef.field] || createdIds.channels[chDef.field];
      let ch = await resolveExistingChannel(guild, storedId);
      if (chDef.requireSameParent && ch && category && ch.parentId !== category.id) {
        ch = null;
      }
      const acceptTypes = chDef.acceptTypes || [chDef.type ?? ChannelType.GuildText];
      if (!ch) {
        ch = findMatchingChannelByName(guild, chDef, acceptTypes, category?.id || null, {
          requireSameParent: Boolean(chDef.requireSameParent),
        });
      }
      if (ch) {
        if (chDef.field in nextLocks) nextLocks[chDef.field] = ch.id;
        if (chDef.field === 'selfRolesChannelId') nextLocks.selfrolesChannelId = ch.id;
        createdIds.channels[chDef.field] = ch.id;
      }
    }
  }

  for (const def of PING_ROLE_DEFINITIONS) {
    const role = guild.roles.cache.find((r) => r.name.toLowerCase() === def.name.toLowerCase());
    if (role) nextLocks.pingRoleIds[def.key] = role.id;
  }

  return await saveGuildChannelLocks(client, guild.id, nextLocks);
}

export async function inspectGuildSyncDiff(guild, client) {
  const locks = (await linkExistingGuildChannelsWithoutCreating(guild, client)) || {};
  const missingItems = [];

  // Check missing roles
  await guild.roles.fetch().catch(() => {});
  const missingRoles = [];
  for (const def of ROLE_SUITE_DEFINITIONS) {
    if (!guild.roles.cache.some((r) => r.name.toLowerCase() === def.name.toLowerCase())) {
      missingRoles.push(def.name);
    }
  }
  for (const def of PING_ROLE_DEFINITIONS) {
    if (!guild.roles.cache.some((r) => r.name.toLowerCase() === def.name.toLowerCase())) {
      missingRoles.push(def.name);
    }
  }
  for (const def of LEVEL_TIER_ROLES) {
    if (!guild.roles.cache.some((r) => r.name.toLowerCase() === def.name.toLowerCase())) {
      missingRoles.push(def.name);
    }
  }
  for (const def of ACHIEVEMENT_ROLES) {
    if (!guild.roles.cache.some((r) => r.name.toLowerCase() === def.name.toLowerCase())) {
      missingRoles.push(def.name);
    }
  }
  if (missingRoles.length > 0) {
    missingItems.push({
      key: 'roles',
      label: `Roles, Tiers & Achievements (${missingRoles.length} missing)`,
      description: missingRoles.slice(0, 5).join(', ').slice(0, 100),
      moduleKey: 'roles',
      field: 'roles',
    });
  }

  let renameCount = 0;
  for (const mod of Object.values(SETUP_MODULES)) {
    if (mod.isRoleModule) continue;
    const catId = locks.createdIds?.categories?.[mod.key];
    const cat = catId ? guild.channels.cache.get(catId) : null;
    if (cat && cat.name !== mod.categoryName) {
      renameCount += 1;
    }

    for (const chDef of mod.channels) {
      const existingId = locks[chDef.field] || locks.createdIds?.channels?.[chDef.field];
      const existingCh = existingId ? guild.channels.cache.get(existingId) : null;
      if (!existingCh) {
        missingItems.push({
          key: `ch:${chDef.field}`,
          label: `${chDef.name} (${mod.label})`.slice(0, 100),
          description: `Create under ${mod.categoryName}`.slice(0, 100),
          moduleKey: mod.key,
          field: chDef.field,
        });
      } else if (!chDef.dynamicMemberName && existingCh.name !== chDef.name) {
        renameCount += 1;
      }
    }
  }

  if (renameCount > 0) {
    missingItems.unshift({
      key: 'layout_rename',
      label: `Standardize Names & Layout Order (${renameCount} rename${renameCount === 1 ? '' : 's'})`,
      description: 'Rename legacy channels (e.g. party--trivia, bank-and-work) & sort categories',
      moduleKey: 'layout_rename',
      field: 'layout_rename',
    });
  }

  const checkMsgExists = async (channelId, messageId, autoKey = null) => {
    const targetId = (autoKey && locks.autoPanelMessages?.[autoKey]) || messageId;
    if (!channelId || !targetId) return false;
    const ch = guild.channels.cache.get(channelId);
    if (!ch?.messages?.fetch) return false;
    return Boolean(await ch.messages.fetch(targetId).catch(() => null));
  };

  const panelItems = [
    {
      key: 'rules',
      label: 'Server Rules (4-Embed Stack + Banner)',
      description: 'Post or smart-diff #📖・server-rules (auto-pinned)',
      posted: await checkMsgExists(locks.rulesChannelId, locks.rulesMessageId, 'rules_auto_msg_id'),
    },
    {
      key: 'reactionRoles',
      label: 'Reaction Roles Panel',
      description: 'Post or smart-diff #🪸・self-roles (auto-pinned)',
      posted: await checkMsgExists(locks.selfrolesChannelId, locks.selfrolesMessageId, 'selfroles_auto_msg_id'),
    },
    {
      key: 'birthdayPanel',
      label: 'Birthday Registry Panel',
      description: 'Post or smart-diff #🎂・birthdays interactive modal panel',
      posted: await checkMsgExists(locks.birthdaysChannelId, locks.birthdayPanelMessageId, 'birthday_panel_auto_msg_id'),
    },
    {
      key: 'ticketPanel',
      label: 'Support Ticket Modal Panel',
      description: 'Post or smart-diff #🎟️・support_ticket (auto-pinned)',
      posted: await checkMsgExists(locks.ticketChannelId, locks.ticketPanelMessageId, 'ticket_auto_msg_id'),
    },
    {
      key: 'infoGuides',
      label: 'Activity, Economy, Level Tiers & Casino Guides',
      description: 'Post/pin #📜・info guides, #🔥・level tiers, Most Wanted & pins',
      posted: Boolean(
        (await checkMsgExists(locks.activityInfoChannelId, locks.activityInfoMessageId, 'activity_info_auto_msg_id')) &&
        (await checkMsgExists(locks.economyInfoChannelId, locks.economyInfoMessageId, 'economy_info_auto_msg_id')) &&
        (await checkMsgExists(locks.levelChannelId, null, 'level_guide_auto_msg_id'))
      ),
    },
    {
      key: 'musicGuide',
      label: 'Voice & Activity Music Guide',
      description: 'Post & pin #🎵・music-requests lounge guide',
      posted: await checkMsgExists(locks.musicChannelId, locks.musicGuideMessageId, 'music_info_auto_msg_id'),
    },
  ];

  return { locks, missingItems, panelItems };
}

export function getPendingSyncPlan(client, guildId) {
  if (!client.pendingSyncPlans) {
    client.pendingSyncPlans = new Map();
  }
  return client.pendingSyncPlans.get(guildId) || null;
}

export async function setPendingSyncPlan(client, guildId, plan) {
  if (!client.pendingSyncPlans) {
    client.pendingSyncPlans = new Map();
  }
  client.pendingSyncPlans.set(guildId, plan);
  if (client?.db?.set) {
    await client.db.set(`setup_sync_plan:${guildId}`, plan, 3600).catch(() => {});
  }
  return plan;
}

export async function loadPendingSyncPlan(client, guildId) {
  const mem = getPendingSyncPlan(client, guildId);
  if (mem) return mem;
  if (client?.db?.get) {
    const stored = await client.db.get(`setup_sync_plan:${guildId}`, null).catch(() => null);
    if (stored) {
      if (!client.pendingSyncPlans) client.pendingSyncPlans = new Map();
      client.pendingSyncPlans.set(guildId, stored);
      return stored;
    }
  }
  return null;
}

export function buildSyncApprovalEmbed(guild, diff, plan) {
  const selectedChannelSet = new Set(plan.selectedChannelKeys || []);
  const selectedPanelSet = new Set(plan.selectedPanelKeys || []);

  const missingLines = diff.missingItems.length > 0
    ? diff.missingItems.map((item) => `${selectedChannelSet.has(item.key) ? '✅' : '⬜'} **${item.label}**`).join('\n')
    : '✨ All setup channels & roles already exist and are linked!';

  const panelLines = diff.panelItems
    .map((p) => `${selectedPanelSet.has(p.key) ? '✅' : '⬜'} **${p.label}** *(${p.posted ? 'currently posted — updates only if changed' : 'missing'})*`)
    .join('\n');

  return createGameEmbed({
    title: `🔄 Interactive Sync Control Panel — ${guild.name}`,
    description: [
      `Fallen Angel checked **${guild.name}** and found new features or channels ready to sync.`,
      'Nothing will be created or posted without your approval below. Uncheck anything you want to skip!',
    ].join('\n\n'),
    color: 0x06B6D4,
    fields: [
      {
        name: `📂 Missing Channels & Roles (${diff.missingItems.length})`,
        value: missingLines.slice(0, 1024),
        inline: false,
      },
      {
        name: '📌 Panels & Pinned Info Guides',
        value: panelLines.slice(0, 1024),
        inline: false,
      },
    ],
    footer: 'Owner & Admin Only · Nothing changes until you confirm',
  });
}

export function buildSyncApprovalComponents(guildId, diff, plan, disabled = false) {
  const rows = [];
  const selectedChannelSet = new Set(plan.selectedChannelKeys || []);
  const selectedPanelSet = new Set(plan.selectedPanelKeys || []);

  if (diff.missingItems.length > 0) {
    const channelMenu = new StringSelectMenuBuilder()
      .setCustomId(`sync_channels_select:${guildId}`)
      .setPlaceholder('Select missing channels/roles to create (unselected = skip)')
      .setMinValues(0)
      .setMaxValues(Math.min(25, diff.missingItems.length))
      .setDisabled(disabled)
      .addOptions(
        diff.missingItems.slice(0, 25).map((item) => ({
          label: item.label.slice(0, 100),
          description: item.description.slice(0, 100),
          value: item.key,
          default: selectedChannelSet.has(item.key),
        })),
      );
    rows.push(new ActionRowBuilder().addComponents(channelMenu));
  }

  const panelMenu = new StringSelectMenuBuilder()
    .setCustomId(`sync_panels_select:${guildId}`)
    .setPlaceholder('Select panels/guides to post or refresh (unselected = skip)')
    .setMinValues(0)
    .setMaxValues(diff.panelItems.length)
    .setDisabled(disabled)
    .addOptions(
      diff.panelItems.map((p) => ({
        label: p.label.slice(0, 100),
        description: `${p.posted ? 'Refresh existing' : 'Post missing'} — ${p.description}`.slice(0, 100),
        value: p.key,
        default: selectedPanelSet.has(p.key),
      })),
    );
  rows.push(new ActionRowBuilder().addComponents(panelMenu));

  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`sync_apply:${guildId}`)
        .setLabel('Apply Selected Sync')
        .setEmoji('✅')
        .setStyle(ButtonStyle.Success)
        .setDisabled(disabled),
      new ButtonBuilder()
        .setCustomId(`sync_skip:${guildId}`)
        .setLabel('Skip & Mark Synced')
        .setEmoji('⏭️')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(disabled),
      new ButtonBuilder()
        .setCustomId(`sync_cancel:${guildId}`)
        .setLabel('Dismiss')
        .setEmoji('✖️')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(disabled),
    ),
  );

  return rows;
}

export async function applySelectedSyncPlan(guild, client, plan) {
  const diff = await inspectGuildSyncDiff(guild, client);
  const selectedChannelKeys = new Set(plan?.selectedChannelKeys || []);
  const selectedPanelKeys = new Set(plan?.selectedPanelKeys || []);

  const selectedModules = new Set();
  const allowedFields = new Set();

  for (const item of diff.missingItems) {
    if (!selectedChannelKeys.has(item.key)) continue;
    if (item.key === 'layout_rename') {
      for (const k of CATEGORY_LAYOUT_ORDER) {
        if (diff.locks?.createdIds?.categories?.[k]) {
          selectedModules.add(k);
        }
      }
      continue;
    }
    selectedModules.add(item.moduleKey);
    if (item.field && item.field !== 'roles') {
      allowedFields.add(item.field);
    }
  }

  // Ensure modules containing already-linked channels are included if panels need posting
  if (
    selectedPanelKeys.has('rules') ||
    selectedPanelKeys.has('reactionRoles') ||
    selectedPanelKeys.has('birthdayPanel') ||
    selectedPanelKeys.has('infoGuides')
  ) {
    selectedModules.add('info');
  }
  if (selectedPanelKeys.has('ticketPanel')) {
    selectedModules.add('tickets');
  }
  if (selectedPanelKeys.has('infoGuides')) {
    selectedModules.add('activity');
    selectedModules.add('economy');
  }
  if (selectedPanelKeys.has('musicGuide')) {
    selectedModules.add('lounge');
  }

  if (selectedModules.size === 0) {
    const saved = await saveGuildChannelLocks(client, guild.id, {
      ...(diff.locks || {}),
      lastSyncedVersion: CURRENT_SETUP_VERSION,
      lastPromptedVersion: Math.max(Number(diff.locks?.lastPromptedVersion) || 0, CURRENT_SETUP_VERSION),
      lastNotifiedSetupHash: CURRENT_SETUP_HASH,
    });
    await enforceGuildSetupLayout(guild, saved);
    return {
      success: true,
      locks: saved,
      createdItems: [],
      roleSetupResult: null,
      panelReport: {},
    };
  }

  return await buildSelectedModules(guild, client, [...selectedModules], {
    hardenEveryone: false,
    syncMode: true,
    allowedFields,
    panelSelections: selectedPanelKeys,
  });
}

export async function sendInteractiveSyncPrompt({
  guild,
  client,
  interaction = null,
  messageTarget = null,
  isOwnerDm = false,
}) {
  const diff = await inspectGuildSyncDiff(guild, client);
  const defaultPlan = {
    guildId: guild.id,
    selectedChannelKeys: diff.missingItems.map((i) => i.key),
    selectedPanelKeys: diff.panelItems.filter((p) => !p.posted).map((p) => p.key),
  };
  await setPendingSyncPlan(client, guild.id, defaultPlan);

  const embed = buildSyncApprovalEmbed(guild, diff, defaultPlan);
  const components = buildSyncApprovalComponents(guild.id, diff, defaultPlan, false);

  if (interaction) {
    return await interaction.editReply({ embeds: [embed], components });
  }

  if (messageTarget) {
    await cleanupPreviousSetupMessage(client, diff.locks);
    const sent = await messageTarget.send({ embeds: [embed], components }).catch(() => null);
    if (sent?.id && sent?.channelId) {
      await saveGuildChannelLocks(client, guild.id, {
        ...(diff.locks || {}),
        lastSetupDmId: sent.id,
        lastSetupChannelId: sent.channelId,
      }).catch(() => null);
    }
    return sent;
  }

  return null;
}

export const activeSetupLocks = new Set();

export function hasConfiguredGuildLocks(locks) {
  if (!locks) return false;
  return Boolean(
    Number(locks.lastSyncedVersion) > 0 ||
    locks.economyChannelId ||
    locks.gamesChannelId ||
    locks.rulesChannelId ||
    locks.ticketChannelId ||
    (Array.isArray(locks.createdChannelIds) && locks.createdChannelIds.length > 0),
  );
}

export async function syncGuildSetup(guild, client, { forcePanels = false } = {}) {
  const result = await buildSelectedModules(guild, client, ALL_MODULE_KEYS, {
    hardenEveryone: false,
    syncMode: true,
    forcePanels,
  });
  if (!result.success) return result;

  await enforceGuildSetupLayout(guild, result.locks);
  return result;
}

export function hasDetectedSetupChannels(guild) {
  if (!guild?.channels?.cache) return false;
  const channelMarkers = new Set([
    'serverrules',
    'supportticket',
    'minigames',
    'bank',
    'bankandwork',
    'crime',
    'crimeandrob',
    'casino',
    'musicrequests',
    'partytrivia',
    'serverlogs',
    'serverinfo',
  ]);
  const categoryMarkers = new Set([
    'serverstatus',
    'information',
    'events',
    'activityhub',
    'economy',
    'shelllounge',
    'lounge',
    'voiceactivity',
    'logsandinfo',
  ]);

  let hits = 0;
  for (const ch of guild.channels.cache.values()) {
    const norm = normalizeSetupName(ch.name);
    if (ch.type === ChannelType.GuildCategory ? categoryMarkers.has(norm) : channelMarkers.has(norm)) {
      hits += 1;
      if (hits >= 2) return true;
    }
  }
  return false;
}

export async function buildSetupBannerAttachment({
  title = 'FALLEN ANGEL SETUP',
  subtitle = 'Clean, modular server configuration',
  badge = 'SERVER SETUP',
  accentColor = '#8B5CF6',
  secondaryColor = '#06B6D4',
} = {}) {
  const buffer = await renderSectionBanner({
    title,
    subtitle,
    badge,
    accentColor,
    secondaryColor,
  }).catch(() => null);
  if (!buffer) return null;
  return new AttachmentBuilder(buffer, { name: 'setup-banner.png' });
}

export async function buildUpdateAvailableDmPayload(guild, { isConfigured = false } = {}) {
  const dashboardBase = (process.env.FRONTEND_URL || 'https://fallen-angel-ruby.vercel.app').replace(/\/$/, '');
  const dashboardUrl = `${dashboardBase}/dashboard/${guild.id}`;

  const lines = [
    `A new update is ready for **${guild.name}**—want to sync the new features to your server?`,
    '',
    'Nothing has been changed automatically. Customize everything visually on the website dashboard, or apply directly here inside Discord:',
    '',
    '• **🌐 Open Website Dashboard** — Configure channels, roles & modules visually in your browser',
    isConfigured
      ? '• **⚡ Customize & Apply Here** — Pick exactly which new modules & panels to sync inside Discord'
      : '• **⚡ Customize & Apply Here** — Build & customize your server setup right inside Discord',
  ];

  const embed = createGameEmbed({
    title: `✨ New Features Ready — ${guild.name}`,
    description: lines.join('\n'),
    color: 0x2563EB,
    thumbnail: guild.iconURL({ extension: 'png', size: 128 }) || undefined,
    footer: 'Nothing changes without your confirmation',
  });

  const bannerFile = await buildSetupBannerAttachment({
    title: 'FALLEN ANGEL UPDATE',
    subtitle: `${guild.name} • New Features Ready`,
    badge: 'WEBSITE & DISCORD',
    accentColor: '#2563EB',
    secondaryColor: '#F5C418',
  });
  if (bannerFile) {
    embed.setImage('attachment://setup-banner.png');
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Open Website Dashboard')
      .setEmoji('🌐')
      .setStyle(ButtonStyle.Link)
      .setURL(dashboardUrl),
    new ButtonBuilder()
      .setCustomId(`setup_customize:${guild.id}`)
      .setLabel('Customize & Apply Here')
      .setEmoji('⚡')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`setup_sync_approve:${guild.id}`)
      .setLabel('Quick Sync')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`setup_dismiss:${guild.id}`)
      .setLabel('Not Now')
      .setStyle(ButtonStyle.Secondary),
  );

  return {
    embeds: [embed],
    components: [row],
    files: bannerFile ? [bannerFile] : [],
  };
}

async function cleanupPreviousGuildDms(owner, client, guild, existingLocks = null) {
  await cleanupPreviousSetupMessage(client, existingLocks);
  try {
    const dmChannel = owner.dmChannel || (await owner.createDM().catch(() => null));
    if (!dmChannel?.messages?.fetch) return;
    const recent = await dmChannel.messages.fetch({ limit: 50 }).catch(() => null);
    if (!recent) return;

    const guildToken = `:${guild.id}`;
    const promptTitlePrefixes = [
      '🔄 Update Available',
      '🔄 Sync Update Available',
      '🔄 Interactive Sync',
      '🛠️',
      '🪽',
      '🔄 Server Synced',
    ];
    for (const msg of recent.values()) {
      if (msg.author?.id !== client?.user?.id) continue;
      if (existingLocks?.lastSetupDmId && msg.id === existingLocks.lastSetupDmId) {
        await msg.delete().catch(() => null);
        continue;
      }
      const hasMatchingComponent = msg.components?.some((row) =>
        row.components?.some((c) => {
          const id = String(c.customId || '');
          return id.endsWith(guildToken) || id.includes(`${guildToken}:`);
        }),
      );
      const embedTitle = String(msg.embeds?.[0]?.title || '');
      const hasMatchingTitle = Boolean(
        guild.name &&
        embedTitle.endsWith(`— ${guild.name}`) &&
        promptTitlePrefixes.some((prefix) => embedTitle.startsWith(prefix)),
      );
      if (hasMatchingComponent || hasMatchingTitle) {
        await msg.delete().catch(() => null);
      }
    }
  } catch (err) {
    logger.debug(`Could not clean previous setup DMs for guild ${guild?.id}:`, err?.message || err);
  }
}

export async function reconcileConfiguredGuildsOnStartup(client) {
  const summary = {
    scanned: 0,
    prompted: 0,
    skippedAlreadyPrompted: 0,
    synced: 0,
    panelsPosted: 0,
    dmsSent: 0,
    dmsClosed: 0,
    errors: 0,
    setupHash: CURRENT_SETUP_HASH,
  };
  if (!client?.guilds?.cache) return summary;

  if (!pgDb.isAvailable()) {
    logger.warn('[UPDATE DM] PostgreSQL is unavailable; skipping startup update prompts to avoid duplicate DMs.');
    return summary;
  }

  await pgDb.ensureGuildChannelLocksTable().catch(() => null);

  const guilds = [...client.guilds.cache.values()];

  for (let idx = 0; idx < guilds.length; idx++) {
    const guild = guilds[idx];
    summary.scanned += 1;

    try {
      const existing = await getGuildChannelLocks(client, guild.id);
      const lastNotifiedHash = existing?.lastNotifiedSetupHash || null;

      if (lastNotifiedHash === CURRENT_SETUP_HASH) {
        summary.skippedAlreadyPrompted += 1;
        continue;
      }

      // 1. Save last_notified_setup_hash = CURRENT_SETUP_HASH in PostgreSQL immediately
      // so restarting without code changes never sends duplicate DMs.
      const savedLocks = await saveGuildChannelLocks(client, guild.id, {
        ...(existing || {}),
        lastNotifiedSetupHash: CURRENT_SETUP_HASH,
        lastPromptedVersion: Math.max(Number(existing?.lastPromptedVersion) || 0, CURRENT_SETUP_VERSION),
      });

      if (!savedLocks || savedLocks.lastNotifiedSetupHash !== CURRENT_SETUP_HASH) {
        summary.errors += 1;
        logger.warn(`[UPDATE DM] Failed to persist last_notified_setup_hash for ${guild.name} (${guild.id}); skipping DM.`);
        continue;
      }

      if (summary.prompted > 0) {
        await sleep(350);
      }

      const isConfigured = Boolean(hasConfiguredGuildLocks(existing) || hasDetectedSetupChannels(guild));
      let owner = null;
      try {
        owner = await guild.fetchOwner();
      } catch (fetchErr) {
        logger.warn(`[UPDATE DM] Could not fetch owner of ${guild.name} (${guild.id}):`, fetchErr?.message || fetchErr);
      }

      if (!owner) {
        summary.errors += 1;
        continue;
      }

      // 2. Delete any previous sync prompt DM for this guild.id in the owner's DM channel.
      await cleanupPreviousGuildDms(owner, client, guild, existing);

      // 3. Send ONE clean Update Available DM for this server.
      let sent = null;
      let dmDisabled = false;
      try {
        const payload = await buildUpdateAvailableDmPayload(guild, { isConfigured });
        sent = await owner.send(payload);
        summary.prompted += 1;
        summary.dmsSent += 1;
        logger.info(
          `[UPDATE DM] Sent Update Available DM (${CURRENT_SETUP_HASH.slice(0, 12)}) to owner of ${guild.name} (${guild.id})`,
        );
      } catch (dmErr) {
        if (dmErr?.code === 50007) {
          dmDisabled = true;
          summary.dmsClosed += 1;
          logger.warn(`[UPDATE DM] Could not DM owner of ${guild.name} (${guild.id}): Discord DMs disabled (50007)`);
        } else {
          summary.errors += 1;
          logger.warn(`[UPDATE DM] Failed for owner of ${guild.name} (${guild.id}):`, dmErr?.message || dmErr);
          continue;
        }
      }

      await saveGuildChannelLocks(client, guild.id, {
        ...savedLocks,
        lastNotifiedSetupHash: CURRENT_SETUP_HASH,
        lastSetupDmId: sent?.id || (dmDisabled ? null : savedLocks.lastSetupDmId || null),
        lastSetupChannelId: sent?.channelId || (dmDisabled ? null : savedLocks.lastSetupChannelId || null),
      }).catch(() => null);
    } catch (error) {
      summary.errors += 1;
      logger.warn(`Startup update prompt check failed for guild "${guild.name}" (${guild.id}):`, error?.message || error);
    }
  }

  return summary;
}

/**
 * Safely delete ONLY channels, categories, and (optionally) roles recorded in
 * PostgreSQL's createdChannelIds / createdCategoryIds / createdRoleIds.
 * Silently ignores Unknown Channel (10003) and Unknown Role (10011).
 */
export async function removeGuildSetup(
  guild,
  client,
  { deleteChannels = false, deleteRoles = false } = {},
) {
  const existing = await getGuildChannelLocks(client, guild.id);
  let deletedChannelsCount = 0;
  let deletedRolesCount = 0;

  if (deleteChannels && existing) {
    if (!hasManageChannelsPermission(guild)) {
      return {
        success: false,
        reason: 'missing_permissions',
        message: 'I need the **Manage Channels** permission to delete generated channels.',
      };
    }

    const reason = 'FallenAngel /setup remove cleanup (bot-created IDs only)';
    const trackedChannelIds = new Set(
      Array.isArray(existing.createdChannelIds) ? existing.createdChannelIds : [],
    );

    if (existing.jtcChannelId && trackedChannelIds.has(existing.jtcChannelId)) {
      await removeJoinToCreateTrigger(client, guild.id, existing.jtcChannelId).catch(() => {});
    }

    for (const channelId of trackedChannelIds) {
      const ch = await resolveExistingChannel(guild, channelId);
      if (ch && (await safeDeleteChannel(ch, reason))) {
        deletedChannelsCount += 1;
      }
    }

    const trackedCategoryIds = new Set(
      Array.isArray(existing.createdCategoryIds) ? existing.createdCategoryIds : [],
    );

    for (const categoryId of trackedCategoryIds) {
      const cat = await resolveExistingChannel(guild, categoryId);
      if (cat && cat.type === ChannelType.GuildCategory) {
        const remaining = guild.channels.cache.filter((ch) => ch.parentId === cat.id);
        if (remaining.size === 0 && (await safeDeleteChannel(cat, reason))) {
          deletedChannelsCount += 1;
        }
      }
    }
  }

  if (deleteRoles && existing) {
    const botMember = guild.members.me;
    if (botMember?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
      const trackedRoleIds = new Set(
        Array.isArray(existing.createdRoleIds) ? existing.createdRoleIds : [],
      );
      await guild.roles.fetch().catch(() => {});

      for (const roleId of trackedRoleIds) {
        const role = guild.roles.cache.get(roleId);
        if (!role) continue;
        if (role.position < botMember.roles.highest.position) {
          if (await safeDeleteRole(role, 'FallenAngel /setup remove cleanup (bot-created role)')) {
            deletedRolesCount += 1;
          }
        }
      }
    }
  }

  const state = memberCounterState.get(guild.id);
  if (state?.timer) {
    clearTimeout(state.timer);
  }
  memberCounterState.delete(guild.id);

  await clearGuildChannelLocks(client, guild.id);

  return {
    success: true,
    hadConfig: Boolean(existing),
    deletedCount: deletedChannelsCount,
    deletedRolesCount,
    deletedChannels: deleteChannels,
    deletedRoles: deleteRoles,
  };
}

/**
 * Update `🗺️・Members : <count>` on guildMemberAdd / guildMemberRemove with a
 * 6-minute per-guild debounce/rate-limit guard and duplicate cleanup.
 */
export async function scheduleSetupMemberCountUpdate(client, guild) {
  if (!guild?.id) return;

  const locks = await getGuildChannelLocks(client, guild.id);
  if (!locks) return;

  const performRename = async () => {
    const state = memberCounterState.get(guild.id) || { lastUpdatedAt: 0, timer: null };
    state.timer = null;
    memberCounterState.set(guild.id, state);

    const latestLocks = await getGuildChannelLocks(client, guild.id);
    if (!latestLocks) return;

    await guild.channels.fetch().catch(() => {});
    const dedup = await findAndDeduplicateMemberCounterChannel(guild, latestLocks);
    const channel = dedup.channel;

    if (!channel) {
      if (latestLocks.membersCounterChannelId) {
        await saveGuildChannelLocks(client, guild.id, {
          ...latestLocks,
          membersCounterChannelId: null,
          createdChannelIds: (latestLocks.createdChannelIds || []).filter((id) => id !== latestLocks.membersCounterChannelId),
        }).catch(() => {});
      }
      return;
    }

    if (dedup.deletedIds.length > 0 || latestLocks.membersCounterChannelId !== channel.id) {
      const createdIds = {
        categories: { ...(latestLocks.createdIds?.categories || {}) },
        channels: { ...(latestLocks.createdIds?.channels || {}), membersCounterChannelId: channel.id },
      };
      await saveGuildChannelLocks(client, guild.id, {
        ...latestLocks,
        membersCounterChannelId: channel.id,
        createdIds,
        createdChannelIds: (latestLocks.createdChannelIds || []).filter((id) => !dedup.deletedIds.includes(id)),
      }).catch(() => {});
    }

    const desiredName = `🗺️・Members : ${guild.memberCount}`;
    if (channel.name === desiredName) return;

    try {
      await channel.setName(desiredName, 'Live server member count update');
      state.lastUpdatedAt = Date.now();
      memberCounterState.set(guild.id, state);
    } catch (err) {
      if (err?.code === 10003) {
        await saveGuildChannelLocks(client, guild.id, {
          ...latestLocks,
          membersCounterChannelId: null,
          createdChannelIds: (latestLocks.createdChannelIds || []).filter((id) => id !== channel.id),
        }).catch(() => {});
        return;
      }
      logger.debug(`Member counter rename skipped for guild ${guild.id}:`, err?.message || err);
    }
  };

  const now = Date.now();
  const state = memberCounterState.get(guild.id) || { lastUpdatedAt: 0, timer: null };
  const elapsed = now - state.lastUpdatedAt;

  if (elapsed >= MEMBER_COUNTER_COOLDOWN_MS) {
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    memberCounterState.set(guild.id, state);
    await performRename();
    return;
  }

  if (!state.timer) {
    const waitMs = MEMBER_COUNTER_COOLDOWN_MS - elapsed;
    state.timer = setTimeout(() => {
      performRename().catch(() => {});
    }, waitMs);
    if (typeof state.timer.unref === 'function') {
      state.timer.unref();
    }
    memberCounterState.set(guild.id, state);
  }
}

export function buildRoleAnnouncementEmbed(roleSetupResult) {
  if (!roleSetupResult || !roleSetupResult.ok) {
    return createGameEmbed({
      title: '⚠️ Roles Setup Skipped',
      description: 'I need the **Manage Roles** permission to create the default server role hierarchy.',
      color: 0xF59E0B,
    });
  }

  const created = roleSetupResult.roles.filter((r) => r.status === 'created');
  const existing = roleSetupResult.roles.filter((r) => r.status === 'existing');

  const fields = [];

  if (created.length > 0) {
    fields.push({
      name: `✨ Created Roles (${created.length})`,
      value: created.map((r) => `<@&${r.id}> — ${r.summary}`).join('\n').slice(0, 1024),
      inline: false,
    });
  }

  if (existing.length > 0) {
    fields.push({
      name: `📌 Existing Roles Kept Intact (${existing.length})`,
      value: existing.map((r) => `<@&${r.id}> — Already existed (left untouched)`).join('\n').slice(0, 1024),
      inline: false,
    });
  }

  const levelTierEntries = Object.values(roleSetupResult.levelTierRoles || {}).filter(Boolean);
  if (levelTierEntries.length > 0) {
    fields.push({
      name: `🔥 Level Progression Tiers (${levelTierEntries.length})`,
      value: levelTierEntries.map((id) => `<@&${id}>`).join(' · '),
      inline: true,
    });
  }

  const achievementEntries = Object.values(roleSetupResult.achievementRoles || {}).filter(Boolean);
  if (achievementEntries.length > 0) {
    fields.push({
      name: `🏆 Lifestyle & Grind Roles (${achievementEntries.length})`,
      value: achievementEntries.map((id) => `<@&${id}>`).join(' · '),
      inline: true,
    });
  }

  fields.push({
    name: '🔧 Full Control',
    value: [
      roleSetupResult.everyoneHardened
        ? '• Hardened `@everyone` safe defaults & stripped server-wide Voice Activity overrides from `@Member`.'
        : '• `@everyone` permissions were left unchanged; `@Member` Voice Activity permissions are scoped cleanly per VC.',
      '• Assign any role anytime with `/role give`, update permissions with `/role permissions`, or delete any role/channel you do not need.',
    ].join('\n'),
    inline: false,
  });

  return createGameEmbed({
    title: '🛡️ Server Role Suite Summary',
    description: 'Here are the roles configured for your server hierarchy (non-conflicting with existing roles):',
    color: 0x8B5CF6,
    fields,
  });
}

export function buildQuickStartGuideEmbed(locks) {
  const fields = [];
  const createdChannels = locks?.createdIds?.channels || {};

  if (locks.membersCounterChannelId || locks.statusChannelId) {
    const lines = [];
    if (locks.membersCounterChannelId) lines.push(`<#${locks.membersCounterChannelId}> — Auto-updates member count (edits existing channel with 6m guard).`);
    if (locks.statusChannelId) lines.push(`<#${locks.statusChannelId}> — Live server status indicator.`);
    fields.push({ name: '⛩️ Server Status (Pinned Top)', value: lines.join('\n'), inline: false });
  }

  const infoMentions = [
    locks.welcomeChannelId || createdChannels.welcomeChannelId,
    locks.rulesChannelId || createdChannels.rulesChannelId,
    createdChannels.announcementsChannelId,
    locks.boostsChannelId || createdChannels.boostsChannelId,
    locks.levelChannelId || createdChannels.levelChannelId,
    locks.birthdaysChannelId || createdChannels.birthdaysChannelId,
    locks.selfrolesChannelId || createdChannels.selfRolesChannelId,
  ]
    .filter(Boolean)
    .map((id) => `<#${id}>`)
    .join(' · ');

  if (infoMentions) {
    fields.push({ name: '🌎 Information (Read-Only)', value: infoMentions, inline: false });
  }

  if (locks.eventsChannelId || locks.giveawaysChannelId || createdChannels.eventVoiceChannelId) {
    const lines = [];
    if (locks.eventsChannelId) lines.push(`<#${locks.eventsChannelId}> — \`/poll\`, \`/countdown\` (auto-localized \`<t:UNIX:F>\` dates!)`);
    if (locks.giveawaysChannelId) lines.push(`<#${locks.giveawaysChannelId}> — \`/giveaway create\`, \`/giveaway end\`, \`/giveaway reroll\``);
    if (createdChannels.eventVoiceChannelId) lines.push(`<#${createdChannels.eventVoiceChannelId}> — Event Stage / Voice room.`);
    fields.push({ name: '👑 Events & Giveaways', value: lines.join('\n'), inline: false });
  }

  if (locks.activityInfoChannelId || locks.gamesChannelId || locks.puzzleChannelId || locks.partyChannelId) {
    const lines = [];
    if (locks.activityInfoChannelId) lines.push(`<#${locks.activityInfoChannelId}> — Read-only Activity Hub mini-game & level tier guide.`);
    if (locks.gamesChannelId) {
      lines.push(`<#${locks.gamesChannelId}> — \`/tictactoe\`, \`/connect4\`, \`/wordle\`, \`/memory\`, \`/rps\`, \`/guessnumber\``);
    }
    if (locks.puzzleChannelId) {
      lines.push(`<#${locks.puzzleChannelId}> — \`/puzzle\` (Solo timed puzzles & 1v1 coin duels)`);
    }
    if (locks.partyChannelId) {
      lines.push(`<#${locks.partyChannelId}> — \`/trivia\`, \`/fight\`, \`/roll\``);
    }
    fields.push({ name: '🎯 Activity Hub', value: lines.join('\n'), inline: false });
  }

  if (locks.economyInfoChannelId || locks.economyChannelId || locks.crimeChannelId || locks.casinoChannelId) {
    const lines = [];
    if (locks.economyInfoChannelId) {
      lines.push(`<#${locks.economyInfoChannelId}> — Economy Handbook, Achievement Roles & live **Most Wanted** board.`);
    }
    if (locks.economyChannelId) {
      lines.push(`<#${locks.economyChannelId}> — \`/balance\`, \`/work\`, \`/daily\`, \`/deposit\`, \`/withdraw\`, \`/shop\`, \`/buy\`, \`/pay\`, \`/fish\`, \`/mine\`, \`/beg\``);
    }
    if (locks.crimeChannelId) {
      lines.push(`<#${locks.crimeChannelId}> — \`/crime\`, \`/rob\`, \`/bail\`, \`/bet\` (stealth attempts, real timeouts & bail)`);
    }
    if (locks.casinoChannelId) {
      lines.push(`<#${locks.casinoChannelId}> — \`/roulette\`, \`/slots\`, \`/mines\`, \`/blackjack\`, \`/coinflip\`, \`/gamble\` (ephemeral play, public wins)`);
    }
    fields.push({ name: '💸 Economy, Crime & Casino', value: lines.join('\n'), inline: false });
  }

  if (
    locks.musicChannelId ||
    createdChannels.musicVoiceChannelId ||
    createdChannels.activityVoiceChannelId ||
    locks.jtcChannelId ||
    createdChannels.jtcChannelId
  ) {
    const lines = [];
    if (locks.musicChannelId) lines.push(`<#${locks.musicChannelId}> — \`/play\`, \`/music\`, \`/queue\`, \`/nowplaying\` (pinned guide).`);
    if (createdChannels.musicVoiceChannelId) lines.push(`<#${createdChannels.musicVoiceChannelId}> — Dedicated music listening voice room (Activities blocked).`);
    const actVoiceRef = createdChannels.activityVoiceChannelId ? `<#${createdChannels.activityVoiceChannelId}>` : '`🎮・Activity & Games`';
    if (createdChannels.activityVoiceChannelId) lines.push(`${actVoiceRef} — Voice Activities & Streaming enabled.`);
    const jtcId = locks.jtcChannelId || createdChannels.jtcChannelId;
    if (jtcId) lines.push(`<#${jtcId}> — Join to auto-create \`🕺・Username's Room\`!`);
    lines.push(`> *Note: Regular members are strictly restricted to ${actVoiceRef} for Voice Activities. Discord \`Administrator\`s / Server Owners always bypass permission denies by Discord design.*`);
    fields.push({ name: '🐚 Lounge', value: lines.join('\n'), inline: false });
  }

  if (locks.ticketChannelId || locks.transcriptsChannelId || locks.staffChannelId || locks.modLogsChannelId) {
    const lines = [];
    if (locks.ticketChannelId) lines.push(`<#${locks.ticketChannelId}> — Modal ticket panel auto-posted here.`);
    if (locks.transcriptsChannelId) lines.push(`<#${locks.transcriptsChannelId}> — Private readable transcripts & staff alerts.`);
    if (locks.staffChannelId) lines.push(`<#${locks.staffChannelId}> — Private staff info & giveaway fulfillment alerts.`);
    if (locks.modLogsChannelId) lines.push(`<#${locks.modLogsChannelId}> — Private audit & member join/leave logs.`);
    fields.push({ name: '🎫 Tickets & 📜 Logs', value: lines.join('\n'), inline: false });
  }

  fields.push(
    {
      name: '🔥 Level Tiers & Lifestyle Roles',
      value: [
        '• **6 Level Tiers:** `🌱・Shy` (Lv 2) → `💬・Chatter` (Lv 5) → `✨・Engager` (Lv 10) → `🔥・Regular` (Lv 15) → `⚡・Yapper` (Lv 25) → `👑・Server Legend` (Lv 40)',
        '• **5 Achievements:** `🎰・Gambler` · `📈・Investor` · `⛏️・Miner` · `🧩・Puzzle Master` · `🔥・Dedicated`',
      ].join('\n'),
      inline: false,
    },
    {
      name: '🔒 Channel Locks & Interactive Sync',
      value: [
        '• Wrong-channel notices are strictly ephemeral so chat stays clean.',
        '• Toggle locks anytime: `/setup locks enabled:false` or `true`.',
        '• Open the Interactive Sync Control Panel anytime: `/setup sync`.',
        '• Clean up only bot-created channels/roles: `/setup remove delete_channels:true delete_roles:true`.',
      ].join('\n'),
      inline: false,
    },
    {
      name: '🎭 Roles & Auto-Role',
      value: 'Use `/role create`, `/role permissions`, `/role give`, `/role remove`, and `/role autorole` anytime.',
      inline: false,
    },
    {
      name: '✨ Emojis & Custom Commands',
      value: [
        '• `/emojis browse` — Browse 135+ Fallen Angel emojis & install them to your server in 1 click',
        '• `/emojis send` — Post any static or animated bot emoji in chat (no Nitro needed!)',
        '• `/customcmd` — Create & trigger reusable server tags/responses anytime',
      ].join('\n'),
      inline: false,
    },
  );

  return createGameEmbed({
    title: '📖 Fallen Angel — Admin Quick-Start Guide',
    description: 'Your server setup is live! Everything created by Fallen Angel is tracked in PostgreSQL and never conflicts with your existing roles or channels.',
    color: 0x06B6D4,
    fields,
  });
}

export function buildMinimalistOwnerCompletionEmbed(guild, locks = {}) {
  const staffChannelId = locks?.staffChannelId || locks?.createdIds?.channels?.staffChannelId;
  const serverInfoLink = staffChannelId ? `<#${staffChannelId}>` : '**#📫・server-info**';

  return createGameEmbed({
    title: `✅ Setup & Sync Complete — ${guild.name}`,
    description: [
      `View everything built and linked in ${serverInfoLink}.`,
      '',
      '**🚀 3-Step Quick-Start Guide**',
      '',
      '**1. Role Hierarchy:** Drag `@Fallen Angel` above `@Admin` and `@Moderator` in *Server Settings → Roles*.',
      '',
      '**2. Assign Staff:** Use `/role give` to assign `@Admin`, `@Moderator`, and `@Support Staff`.',
      '',
      '**3. Ready to Go:** Everything else is automated — try `/emojis browse` to install Fallen Angel\'s emoji pack or `/emojis send` anytime!',
    ].join('\n'),
    color: 0x10B981,
    thumbnail: guild.iconURL({ extension: 'png', size: 128 }) || undefined,
    footer: 'Fallen Angel · Ready whenever you need it',
  });
}

export function buildCommunityOnboardingChecklistEmbed(guild, locks = {}, communityResult = null) {
  const rulesText = locks?.rulesChannelId ? `<#${locks.rulesChannelId}>` : '`#📖・server-rules`';
  const updatesText = locks?.announcementsChannelId ? `<#${locks.announcementsChannelId}>` : '`#📣・announcement`';
  const selfRolesText = locks?.selfrolesChannelId ? `<#${locks.selfrolesChannelId}>` : '`#🪸・self-roles`';

  const statusLine = communityResult?.enabled
    ? '✅ **Discord Community Features Enabled** (`COMMUNITY` active)'
    : guild?.features?.includes('COMMUNITY')
      ? '✅ **Discord Community Features Active**'
      : `⚠️ **Finish Enabling Community:** ${communityResult?.reason || 'Set Official Rules & Updates channels in Server Settings → Enable Community'}`;

  const fields = [
    {
      name: '1️⃣ Core Community Channels',
      value: [
        statusLine,
        `• **Rules & Guidelines:** ${rulesText}`,
        `• **Community Updates:** ${updatesText}`,
        '• **Live Events Stage:** `🫧・Event` (Stage Channel)',
      ].join('\n'),
      inline: false,
    },
    {
      name: '2️⃣ Member Onboarding & Self-Roles',
      value: [
        `• **Self-Role Ping Panel:** ${selfRolesText} (Codes, Giveaway, Polls, Event, Content)`,
        '• **Server Settings → Onboarding:** Connect default channels & welcome prompts so new members land cleanly',
        '• **Server Description & Banner:** Add a clear 1-line summary in Server Settings → Overview',
      ].join('\n'),
      inline: false,
    },
    {
      name: '3️⃣ Discovery & Safety Checklist',
      value: [
        '• **2FA Requirement for Moderation:** Enable under Server Settings → Safety Setup (required for Discovery)',
        '• **Explicit Media Filter & Verification:** Configured automatically for Community safety',
        '• **Custom Invite & Vanity Readiness:** Keep server rules visible and chat active',
      ].join('\n'),
      inline: false,
    },
  ];

  return createGameEmbed({
    title: `🌐 Public Community Onboarding & Discovery Checklist — ${guild.name}`,
    description: 'Your server is configured for **Public Community** mode. Review the final Discord checklist items below:',
    color: 0x10B981,
    fields,
    footer: 'Fallen Angel Community Setup · Admin Reference',
  });
}

export function computeCurrentSetupHash() {
  const payload = {
    version: CURRENT_SETUP_VERSION,
    categoryOrder: CATEGORY_LAYOUT_ORDER,
    roles: ROLE_SUITE_DEFINITIONS,
    pingRoles: PING_ROLE_DEFINITIONS,
    levelTierRoles: LEVEL_TIER_ROLES,
    achievementRoles: ACHIEVEMENT_ROLES,
    customizerRoles: CUSTOMIZER_ROLE_OPTIONS,
    modules: SETUP_MODULES,
    rulesEmbeds: buildDefaultRulesEmbeds(null).map((e) => e.toJSON()),
    panelTemplates: [
      buildDefaultRulesEmbeds.toString(),
      ensureServerRulesPanel.toString(),
      ensureReactionRolesPanel.toString(),
      ensureBirthdayPanel.toString(),
      ensureLevelGuidePanel.toString(),
      ensureTicketPanel.toString(),
      ensureActivityInfoPanel.toString(),
      ensureEconomyInfoPanel.toString(),
      ensureCrimeAndCasinoPinnedRules.toString(),
      ensureMusicGuidePanel.toString(),
      buildMostWantedEmbed.toString(),
      buildQuickStartGuideEmbed.toString(),
      buildMinimalistOwnerCompletionEmbed.toString(),
      buildCommunityOnboardingChecklistEmbed.toString(),
    ],
  };
  const serialized = JSON.stringify(payload, (_key, value) =>
    typeof value === 'bigint' ? value.toString() : value,
  );
  return crypto.createHash('sha256').update(serialized).digest('hex');
}

export const CURRENT_SETUP_HASH = computeCurrentSetupHash();

export async function postSetupAnnouncements(guild, locks, roleSetupResult, { communityResult = null, serverMode = null } = {}) {
  if (!guild || !locks) return null;
  const botMember = guild.members?.me;
  if (!botMember) return null;

  const isPublicCommunity = Boolean(
    serverMode === 'public' || communityResult?.enabled || communityResult?.attempted,
  );

  const candidates = [
    locks.staffChannelId ? await resolveExistingChannel(guild, locks.staffChannelId) : null,
  ].filter(Boolean);

  if (isPublicCommunity && candidates.length === 0) {
    const fallbackAdmin = await findFirstWritableTextChannel(guild).catch(() => null);
    if (fallbackAdmin) candidates.push(fallbackAdmin);
  }

  const embedsToSend = [buildQuickStartGuideEmbed(locks)];
  if (roleSetupResult) {
    embedsToSend.unshift(buildRoleAnnouncementEmbed(roleSetupResult));
  }
  if (isPublicCommunity) {
    embedsToSend.push(buildCommunityOnboardingChecklistEmbed(guild, locks, communityResult));
  }

  for (const ch of candidates) {
    if (!ch.isTextBased?.()) continue;
    const perms = ch.permissionsFor(botMember);
    if (perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      try {
        await ch.send({ embeds: embedsToSend });
        return ch.id;
      } catch (error) {
        logger.debug(`Could not post setup announcement in ${ch.id}:`, error?.message || error);
      }
    }
  }
  return null;
}

function buildWizardEmbed(guild, selectedKeys, hardenEveryone, { isOwnerDm = false } = {}) {
  const selectedSet = new Set(selectedKeys);
  const fields = ALL_MODULE_KEYS.map((key) => {
    const mod = SETUP_MODULES[key];
    const active = selectedSet.has(key);
    return {
      name: `${active ? '✅' : '⬜'} ${mod.emoji} ${mod.label}`,
      value: `${mod.isRoleModule ? 'Creates' : `Category: **${mod.categoryName}**`}\n${mod.summary}\n\u200B`,
      inline: false,
    };
  });

  fields.push({
    name: `${hardenEveryone ? '🔒' : '🔓'} @everyone Safe Defaults`,
    value: hardenEveryone
      ? 'Enabled — disables `@everyone` mention pings and thread spam on `@everyone`.'
      : 'Disabled — leaves `@everyone` permissions untouched.',
    inline: false,
  });

  const introLines = isOwnerDm
    ? [
        `Thanks for adding **Fallen Angel** to **${guild.name}**.`,
        '───────────────',
        'Toggle any module below before building, or run `/setup sync` inside your server anytime to link existing channels without duplicating them.',
      ]
    : [
        `Choose which roles, categories, and channels to configure for **${guild.name}**.`,
        '───────────────',
        'Unselect any module you already manage manually before clicking **Build Selected Setup**.',
      ];

  return createGameEmbed({
    title: `🛠️ Setup Wizard — ${guild.name}`,
    description: introLines.join('\n'),
    color: 'primary',
    fields,
    footer: 'Owner & Admin Locked · Controls stay active indefinitely',
  });
}

export { buildWizardEmbed };

export function buildWizardComponents(guildId, selectedKeys, hardenEveryone, disabled = false) {
  const selectedSet = new Set(selectedKeys);
  const hardenFlag = hardenEveryone ? '1' : '0';

  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId(`setup_wiz_select:${guildId}:${hardenFlag}`)
    .setPlaceholder('Toggle modules to include in your server setup...')
    .setMinValues(1)
    .setMaxValues(ALL_MODULE_KEYS.length)
    .setDisabled(disabled)
    .addOptions(
      ALL_MODULE_KEYS.map((key) => {
        const mod = SETUP_MODULES[key];
        return {
          label: mod.label,
          description: mod.summary.slice(0, 100),
          value: key,
          emoji: mod.emoji,
          default: selectedSet.has(key),
        };
      }),
    );

  const buttonRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`setup_wiz_build:${guildId}:${hardenFlag}`)
      .setLabel(`Build Selected Setup (${selectedKeys.length})`)
      .setEmoji('🚀')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled || selectedKeys.length === 0),
    new ButtonBuilder()
      .setCustomId(`setup_wiz_everyone:${guildId}:${hardenFlag}`)
      .setLabel(`@everyone Safe: ${hardenEveryone ? 'ON' : 'OFF'}`)
      .setStyle(hardenEveryone ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`setup_wiz_all:${guildId}:${hardenFlag}`)
      .setLabel('Select All')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled || selectedKeys.length === ALL_MODULE_KEYS.length),
    new ButtonBuilder()
      .setCustomId(`setup_wiz_cancel:${guildId}`)
      .setLabel('Cancel')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
  );

  return [new ActionRowBuilder().addComponents(selectMenu), buttonRow];
}

export function parseWizardStateFromMessage(message, explicitHardenFlag = null) {
  const selectComponent = message?.components?.[0]?.components?.[0];
  const options = Array.isArray(selectComponent?.options) ? selectComponent.options : [];
  const selectedKeys = options
    .filter((opt) => opt?.default)
    .map((opt) => opt.value)
    .filter((val) => Boolean(SETUP_MODULES[val]));

  let hardenFlag = explicitHardenFlag;
  if (hardenFlag !== '0' && hardenFlag !== '1') {
    const buildBtn = message?.components?.[1]?.components?.find((c) => {
      const id = String(c?.customId || '');
      return id.startsWith('setup_wiz_build') || id.startsWith('setup_wizard_build');
    });
    hardenFlag = String(buildBtn?.customId || '').split(':')[2];
  }

  return {
    selectedKeys: selectedKeys.length > 0 ? selectedKeys : [...ALL_MODULE_KEYS],
    hardenEveryone: hardenFlag !== '0',
  };
}

export async function resolveGuildFromWizardInteraction(interaction, client, explicitGuildId = null) {
  const guildId = explicitGuildId || interaction?.guildId;
  if (guildId) {
    const resolved = client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null));
    if (resolved) return resolved;
  }

  if (interaction?.guild) return interaction.guild;

  const title = String(interaction?.message?.embeds?.[0]?.title || '');
  const parts = title.split('—');
  const guildNameGuess = parts.length > 1 ? parts.slice(1).join('—').trim() : '';
  if (guildNameGuess && client?.guilds?.cache) {
    const match = [...client.guilds.cache.values()].find((g) => g.name === guildNameGuess);
    if (match) return match;
  }
  return null;
}

export const ALL_CATEGORY_MODULE_KEYS = Object.keys(SETUP_MODULES).filter((k) => k !== 'roles');

export function getDefaultSetupCustomizerState(guild, overrides = {}) {
  const isCommunity = Boolean(guild?.features?.includes('COMMUNITY'));
  return {
    serverMode: overrides.serverMode === 'public' || overrides.serverMode === 'private'
      ? overrides.serverMode
      : (isCommunity ? 'public' : 'private'),
    selectedCategoryKeys: Array.isArray(overrides.selectedCategoryKeys)
      ? overrides.selectedCategoryKeys.filter((k) => ALL_CATEGORY_MODULE_KEYS.includes(k))
      : [...ALL_CATEGORY_MODULE_KEYS],
    selectedRoleKeys: Array.isArray(overrides.selectedRoleKeys)
      ? overrides.selectedRoleKeys.filter((k) => ALL_CUSTOMIZER_ROLE_KEYS.includes(k))
      : [...ALL_CUSTOMIZER_ROLE_KEYS],
    autoPanels: overrides.autoPanels !== undefined ? Boolean(overrides.autoPanels) : true,
    hardenEveryone: overrides.hardenEveryone !== undefined ? Boolean(overrides.hardenEveryone) : true,
  };
}

export async function getSetupCustomizerState(client, guild) {
  if (!guild?.id) return getDefaultSetupCustomizerState(guild);
  const memMap = client?.setupCustomizerStates;
  if (memMap instanceof Map && memMap.has(guild.id)) {
    return getDefaultSetupCustomizerState(guild, memMap.get(guild.id));
  }
  const stored = await client?.db?.get?.(`setup_customizer:${guild.id}`).catch(() => null);
  if (stored && typeof stored === 'object') {
    const normalized = getDefaultSetupCustomizerState(guild, stored);
    if (client) {
      if (!(client.setupCustomizerStates instanceof Map)) {
        client.setupCustomizerStates = new Map();
      }
      client.setupCustomizerStates.set(guild.id, normalized);
    }
    return normalized;
  }
  return getDefaultSetupCustomizerState(guild);
}

export async function setSetupCustomizerState(client, guildId, state) {
  if (!client || !guildId) return state;
  if (!(client.setupCustomizerStates instanceof Map)) {
    client.setupCustomizerStates = new Map();
  }
  client.setupCustomizerStates.set(guildId, state);
  await client?.db?.set?.(`setup_customizer:${guildId}`, state, 86400).catch(() => null);
  return state;
}

export function hydrateCustomizerStateFromMessage(message, guild, fallbackState = null) {
  const base = getDefaultSetupCustomizerState(guild, fallbackState || {});
  if (!message) return base;

  const rows = message.components || [];
  let selectedCategoryKeys = base.selectedCategoryKeys;
  let selectedRoleKeys = base.selectedRoleKeys;
  let autoPanels = base.autoPanels;
  let hardenEveryone = base.hardenEveryone;
  let serverMode = base.serverMode;

  for (const row of rows) {
    for (const comp of row.components || []) {
      const id = String(comp.customId || '');
      if (id.startsWith('setup_customizer_cats') && Array.isArray(comp.options)) {
        selectedCategoryKeys = comp.options.filter((opt) => opt.default).map((opt) => opt.value);
      } else if (id.startsWith('setup_customizer_roles') && Array.isArray(comp.options)) {
        selectedRoleKeys = comp.options.filter((opt) => opt.default).map((opt) => opt.value);
      } else if (id.startsWith('setup_customizer_panels') && comp.label) {
        autoPanels = !comp.label.includes('OFF');
      } else if (id.startsWith('setup_customizer_everyone') && comp.label) {
        hardenEveryone = !comp.label.includes('OFF');
      }
    }
  }

  const footerText = String(message.embeds?.[0]?.footer?.text || '');
  if (footerText.includes('Public Community')) {
    serverMode = 'public';
  } else if (footerText.includes('Private Server')) {
    serverMode = 'private';
  }

  return getDefaultSetupCustomizerState(guild, {
    serverMode,
    selectedCategoryKeys,
    selectedRoleKeys,
    autoPanels,
    hardenEveryone,
  });
}

export async function buildSetupStep1ModeDmPayload(guild, { isSyncUpdate = false } = {}) {
  const bannerFile = await buildSetupBannerAttachment({
    title: 'FALLEN ANGEL SETUP',
    subtitle: `${guild.name} • Step 1: Server Privacy Mode`,
    badge: 'STEP 1 OF 2',
    accentColor: '#8B5CF6',
    secondaryColor: '#06B6D4',
  });

  const description = [
    `Welcome to **${guild.name}** setup.`,
    '',
    'This server does not have Discord **Community Features** enabled yet.',
    'Choose how **Fallen Angel** should configure your server before selecting modules:',
    '',
    '🌐 **Make Public Community Server**',
    '• Enables Discord Community features (`📖・server-rules` & `📣・announcement`)',
    '• Creates `🫧・Event` as a **Stage Channel** (`GuildStageVoice`)',
    '• Posts a clean **Onboarding & Discovery Checklist** in the admin channel',
    '',
    '🔒 **Keep Server Private**',
    '• Leaves your server privacy & Community settings untouched',
    '• Creates `🫧・Event` as a standard **Voice Channel** (`GuildVoice`)',
  ].join('\n');

  const embed = createGameEmbed({
    title: `🪽 ${isSyncUpdate ? 'Sync Setup' : 'Server Setup'} — ${guild.name}`,
    description,
    color: 0x8B5CF6,
    thumbnail: guild.iconURL({ extension: 'png', size: 128 }) || undefined,
    footer: 'Step 1 of 2 · Public vs. Private Check · Nothing changes until you confirm',
  });

  if (bannerFile) {
    embed.setImage('attachment://setup-banner.png');
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`setup_mode_public:${guild.id}`)
      .setLabel('Make Public Community Server')
      .setEmoji('🌐')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`setup_mode_private:${guild.id}`)
      .setLabel('Keep Server Private')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`setup_dismiss:${guild.id}`)
      .setLabel('Dismiss')
      .setEmoji('✖️')
      .setStyle(ButtonStyle.Secondary),
  );

  return {
    embeds: [embed],
    components: [row],
    files: bannerFile ? [bannerFile] : [],
  };
}

export async function buildSetupCustomizerPayload(
  guild,
  rawState = null,
  { isOwnerDm = true, isSyncMode = false, includeBanner = true } = {},
) {
  const state = getDefaultSetupCustomizerState(guild, rawState || {});
  const catSet = new Set(state.selectedCategoryKeys);
  const roleSet = new Set(state.selectedRoleKeys);

  const modeBadge = state.serverMode === 'public' ? 'PUBLIC COMMUNITY' : 'PRIVATE SERVER';
  const modeSummary =
    state.serverMode === 'public'
      ? '🌐 **Public Community** — `COMMUNITY` enabled · `🫧・Event` Stage Channel · Discovery Checklist'
      : '🔒 **Private Server** — Privacy untouched · `🫧・Event` Voice Channel';

  const catLines = ALL_CATEGORY_MODULE_KEYS.map((key) => {
    const mod = SETUP_MODULES[key];
    return `${catSet.has(key) ? '✅' : '▫️'} ${mod.emoji} **${mod.label}**`;
  });

  const coreRoleLabels = CUSTOMIZER_ROLE_OPTIONS.slice(0, 6).map(
    (r) => `${roleSet.has(r.key) ? '✅' : '▫️'} ${r.label}`,
  );
  const pingRoleLabels = CUSTOMIZER_ROLE_OPTIONS.slice(6, 11).map(
    (r) => `${roleSet.has(r.key) ? '✅' : '▫️'} ${r.label.replace(' Ping', '')}`,
  );
  const extraRoleLabels = CUSTOMIZER_ROLE_OPTIONS.slice(11).map(
    (r) => `${roleSet.has(r.key) ? '✅' : '▫️'} ${r.label}`,
  );

  const description = [
    `Customize every module, role tier, and automated panel for **${guild.name}**.`,
    modeSummary,
  ].join('\n\n');

  const roleColumnLines = [
    '**Core & Staff**',
    coreRoleLabels.join(' · '),
    '',
    '**Ping Roles**',
    pingRoleLabels.join(' · '),
  ];
  if (extraRoleLabels.length > 0) {
    roleColumnLines.push('', '**Progression & Grind**', extraRoleLabels.join(' · '));
  }

  const embed = createGameEmbed({
    title: `🛠️ ${isSyncMode ? 'Sync & Layout Customizer' : 'Server Setup Customizer'} — ${guild.name}`,
    description,
    color: state.serverMode === 'public' ? 0x10B981 : 0x8B5CF6,
    thumbnail: guild.iconURL({ extension: 'png', size: 128 }) || undefined,
    fields: [
      {
        name: `📂 Categories (${state.selectedCategoryKeys.length}/${ALL_CATEGORY_MODULE_KEYS.length})`,
        value: catLines.join('\n'),
        inline: true,
      },
      {
        name: `🎭 Roles & Tiers (${state.selectedRoleKeys.length}/${ALL_CUSTOMIZER_ROLE_KEYS.length})`,
        value: roleColumnLines.join('\n'),
        inline: true,
      },
      {
        name: '📌 Automated Panels',
        value: state.autoPanels
          ? '✅ **ON** — Rules, Self-Roles, Birthdays, Tickets & Guides'
          : '⬜ **OFF** — Channels & Roles only',
        inline: false,
      },
    ],
    footer: `Mode: ${state.serverMode === 'public' ? 'Public Community' : 'Private Server'} · ${isOwnerDm ? 'Owner DM Customizer' : 'Admin Customizer'}`,
  });

  let bannerFile = null;
  if (includeBanner) {
    bannerFile = await buildSetupBannerAttachment({
      title: isSyncMode ? 'SYNC & LAYOUT CUSTOMIZER' : 'SERVER LAYOUT CUSTOMIZER',
      subtitle: `${guild.name} • Step 2: Modules, Roles & Auto-Panels`,
      badge: modeBadge,
      accentColor: state.serverMode === 'public' ? '#10B981' : '#8B5CF6',
      secondaryColor: '#06B6D4',
    });
    if (bannerFile) {
      embed.setImage('attachment://setup-banner.png');
    }
  }

  const catSelect = new StringSelectMenuBuilder()
    .setCustomId(`setup_customizer_cats:${guild.id}`)
    .setPlaceholder(`Categories & Channels (${state.selectedCategoryKeys.length}/${ALL_CATEGORY_MODULE_KEYS.length} selected)`)
    .setMinValues(0)
    .setMaxValues(ALL_CATEGORY_MODULE_KEYS.length)
    .addOptions(
      ALL_CATEGORY_MODULE_KEYS.map((key) => {
        const mod = SETUP_MODULES[key];
        return {
          label: mod.label.slice(0, 100),
          description: mod.summary.slice(0, 100),
          value: key,
          emoji: mod.emoji,
          default: catSet.has(key),
        };
      }),
    );

  const roleSelect = new StringSelectMenuBuilder()
    .setCustomId(`setup_customizer_roles:${guild.id}`)
    .setPlaceholder(`Roles & Ping Roles (${state.selectedRoleKeys.length}/${ALL_CUSTOMIZER_ROLE_KEYS.length} selected)`)
    .setMinValues(0)
    .setMaxValues(ALL_CUSTOMIZER_ROLE_KEYS.length)
    .addOptions(
      CUSTOMIZER_ROLE_OPTIONS.map((r) => ({
        label: r.label,
        description: r.description,
        value: r.key,
        emoji: r.emoji,
        default: roleSet.has(r.key),
      })),
    );

  const buttonRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`setup_customizer_apply:${guild.id}`)
      .setLabel('Build / Sync Selected')
      .setEmoji('🚀')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`setup_customizer_panels:${guild.id}`)
      .setLabel(`Auto-Panels: ${state.autoPanels ? 'ON' : 'OFF'}`)
      .setEmoji('📌')
      .setStyle(state.autoPanels ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`setup_customizer_all:${guild.id}`)
      .setLabel('Select All')
      .setEmoji('☑️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(
        state.selectedCategoryKeys.length === ALL_CATEGORY_MODULE_KEYS.length &&
        state.selectedRoleKeys.length === ALL_CUSTOMIZER_ROLE_KEYS.length,
      ),
    new ButtonBuilder()
      .setCustomId(`setup_dismiss:${guild.id}`)
      .setLabel('Dismiss')
      .setEmoji('✖️')
      .setStyle(ButtonStyle.Danger),
  );

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder().addComponents(catSelect),
      new ActionRowBuilder().addComponents(roleSelect),
      buttonRow,
    ],
    ...(bannerFile ? { files: [bannerFile] } : {}),
  };
}

export async function runInteractiveSetupWizard({
  guild,
  client,
  interaction = null,
  messageTarget = null,
  owner = null,
  isOwnerDm = false,
  forceCustomizer = false,
}) {
  if (!hasManageChannelsPermission(guild)) {
    const missingMsg = {
      embeds: [
        createGameEmbed({
          title: '⚠️ Missing Permissions',
          description: 'I need the **Manage Channels** permission to create categories and channels.',
          color: 'warning',
        }),
      ],
    };
    if (interaction) {
      await interaction.editReply(missingMsg);
    } else if (owner) {
      await owner.send(missingMsg).catch(() => {});
    } else if (messageTarget) {
      await messageTarget.send(missingMsg).catch(() => {});
    }
    return null;
  }

  const existingLocks = await getGuildChannelLocks(client, guild.id).catch(() => null);
  const isConfigured = Boolean(hasConfiguredGuildLocks(existingLocks) || hasDetectedSetupChannels(guild));
  const isCommunity = Boolean(guild.features?.includes('COMMUNITY'));

  let initialPayload;
  if (!forceCustomizer && !isConfigured && !isCommunity) {
    initialPayload = await buildSetupStep1ModeDmPayload(guild, { isSyncUpdate: false });
  } else {
    const state = await getSetupCustomizerState(client, guild);
    initialPayload = await buildSetupCustomizerPayload(guild, state, {
      isOwnerDm,
      isSyncMode: isConfigured,
    });
  }

  if (interaction) {
    return await interaction.editReply(initialPayload);
  }

  await cleanupPreviousSetupMessage(client, existingLocks);
  let sentMsg = null;
  if (owner) {
    sentMsg = await owner.send(initialPayload);
  } else if (messageTarget) {
    sentMsg = await messageTarget.send(initialPayload).catch(() => null);
  }

  if (sentMsg?.id && sentMsg?.channelId) {
    await saveGuildChannelLocks(client, guild.id, {
      ...(existingLocks || {}),
      lastSyncedVersion: existingLocks?.lastSyncedVersion || 0,
      lastPromptedVersion: existingLocks?.lastPromptedVersion || 0,
      lastSetupDmId: sentMsg.id,
      lastSetupChannelId: sentMsg.channelId,
      enforceChannels: existingLocks ? existingLocks.enforceChannels : true,
    }).catch(() => null);
  }
  return sentMsg;
}

export async function findFirstWritableTextChannel(guild) {
  if (!guild) return null;
  await guild.channels.fetch().catch(() => {});
  const botMember = guild.members?.me;
  if (!botMember) return null;

  const isWritable = (ch) => {
    if (!ch || (ch.type !== ChannelType.GuildText && ch.type !== ChannelType.GuildAnnouncement)) {
      return false;
    }
    const perms = ch.permissionsFor(botMember);
    return Boolean(
      perms?.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
      ]),
    );
  };

  if (guild.systemChannel && isWritable(guild.systemChannel)) {
    return guild.systemChannel;
  }

  const textChannels = [...guild.channels.cache.values()]
    .filter(isWritable)
    .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0));

  return textChannels[0] || null;
}

export async function buildGuildCreateOwnerDmPayload(guild, { isAlreadyConfigured = false } = {}) {
  const dashboardBase = (process.env.FRONTEND_URL || 'https://fallen-angel-ruby.vercel.app').replace(/\/$/, '');
  const dashboardUrl = `${dashboardBase}/dashboard/${guild.id}`;

  const description = isAlreadyConfigured
    ? [
        `Fallen Angel is connected to **${guild.name}** and ready whenever you are.`,
        '',
        'Nothing has been changed automatically. Customize everything visually on the website dashboard, or set things up directly inside Discord:',
        '',
        '• **🌐 Open Website Dashboard** — Visual layout, roles, Auto-Mod & Pro unlocks',
        '• **⚡ Customize & Apply Here** — Choose modules & panels right inside Discord',
      ].join('\n')
    : [
        `Thanks for inviting Fallen Angel to **${guild.name}**!`,
        '',
        'Your server layout, moderation tools, economy, mini-games, and leveling are ready to configure—nothing changes until you choose:',
        '',
        '• **🌐 Open Website Dashboard** — Recommended visual builder for channels, roles & settings',
        '• **⚡ Customize & Apply Here** — Prefer staying in Discord? Open the interactive module customizer right here',
      ].join('\n');

  const embed = createGameEmbed({
    title: isAlreadyConfigured
      ? `🪽 Welcome Back — ${guild.name}`
      : `🪽 Thanks for Adding Fallen Angel — ${guild.name}`,
    description,
    color: 0x2563EB,
    thumbnail: guild.iconURL({ extension: 'png', size: 128 }) || undefined,
    footer: 'Nothing changes until you apply · Always reversible',
  });

  const bannerFile = await buildSetupBannerAttachment({
    title: 'FALLEN ANGEL',
    subtitle: `${guild.name} • Ready to Customize`,
    badge: isAlreadyConfigured ? 'WELCOME BACK' : 'WEBSITE-FIRST SETUP',
    accentColor: '#2563EB',
    secondaryColor: '#F5C418',
  });
  if (bannerFile) {
    embed.setImage('attachment://setup-banner.png');
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Open Website Dashboard')
      .setEmoji('🌐')
      .setStyle(ButtonStyle.Link)
      .setURL(dashboardUrl),
    new ButtonBuilder()
      .setCustomId(`setup_customize:${guild.id}`)
      .setLabel('Customize & Apply Here')
      .setEmoji('⚡')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`setup_build:${guild.id}`)
      .setLabel('Quick Setup')
      .setEmoji('🚀')
      .setStyle(ButtonStyle.Secondary),
  );

  return {
    embeds: [embed],
    components: [row],
    files: bannerFile ? [bannerFile] : [],
  };
}

export async function buildServerWelcomeSetupCard(guild, { isAlreadyConfigured = false } = {}) {
  const dashboardBase = (process.env.FRONTEND_URL || 'https://fallen-angel-ruby.vercel.app').replace(/\/$/, '');
  const dashboardUrl = `${dashboardBase}/dashboard/${guild.id}`;
  const isCommunity = Boolean(guild?.features?.includes('COMMUNITY'));
  const embed = createGameEmbed({
    title: `🪽 Fallen Angel Setup — ${guild.name}`,
    description: [
      isAlreadyConfigured
        ? `Fallen Angel is connected to **${guild.name}**. Customize modules visually on the web or right inside Discord.`
        : `Set up **${guild.name}** with automated Roles, Server Stats, Games, Economy, Tickets, and Logs.`,
      '',
      '• **🌐 Open Website Dashboard** — Configure visually in your browser',
      '• **⚡ Customize & Apply Here** — Run the interactive customizer in Discord',
    ].join('\n'),
    color: 0x2563EB,
    thumbnail: guild.iconURL({ extension: 'png', size: 128 }) || undefined,
    footer: 'Locked to Server Owner & Administrators',
  });

  const bannerFile = await buildSetupBannerAttachment({
    title: 'FALLEN ANGEL SETUP',
    subtitle: `${guild.name} • Owner & Admin Setup`,
    badge: isCommunity ? 'COMMUNITY SERVER' : 'READY TO BUILD',
    accentColor: '#2563EB',
    secondaryColor: '#F5C418',
  });
  if (bannerFile) {
    embed.setImage('attachment://setup-banner.png');
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Open Website Dashboard')
      .setEmoji('🌐')
      .setStyle(ButtonStyle.Link)
      .setURL(dashboardUrl),
    new ButtonBuilder()
      .setCustomId(`setup_customize:${guild.id}`)
      .setLabel('Customize & Apply Here')
      .setEmoji('⚡')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`setup_dismiss:${guild.id}`)
      .setLabel('Dismiss')
      .setStyle(ButtonStyle.Secondary),
  );

  return {
    embeds: [embed],
    components: [row],
    files: bannerFile ? [bannerFile] : [],
  };
}

export async function sendGuildCreateNotifications(guild, client, { isAlreadyConfigured = false } = {}) {
  const results = { dmSent: false, dmDisabled: false, serverChannelId: null };
  if (!guild) return results;

  const existingLocks = await getGuildChannelLocks(client, guild.id).catch(() => null);
  let owner = null;
  try {
    owner = await guild.fetchOwner();
  } catch (err) {
    logger.warn(`Could not fetch owner on guildCreate for "${guild.name}" (${guild.id}):`, err?.message || err);
  }

  // 1. Always send 1-to-1 ask-first Setup DM directly to the Server Owner
  if (owner) {
    try {
      await cleanupPreviousGuildDms(owner, client, guild, existingLocks);
      const dmPayload = await buildGuildCreateOwnerDmPayload(guild, { isAlreadyConfigured, client });
      const sentDm = await owner.send(dmPayload);
      if (sentDm) {
        results.dmSent = true;
        await saveGuildChannelLocks(client, guild.id, {
          ...(existingLocks || {}),
          lastPromptedVersion: Math.max(Number(existingLocks?.lastPromptedVersion) || 0, CURRENT_SETUP_VERSION),
          lastNotifiedSetupHash: existingLocks?.lastNotifiedSetupHash || CURRENT_SETUP_HASH,
          lastSetupDmId: sentDm.id,
          lastSetupChannelId: sentDm.channelId,
        }).catch(() => null);
        return results;
      }
    } catch (dmError) {
      if (dmError?.code === 50007) {
        results.dmDisabled = true;
        logger.warn(`Owner DMs are closed (50007) for guild "${guild.name}" (${guild.id}); falling back to owner-locked server setup card.`);
      } else {
        logger.warn(`Failed to DM server owner on guildCreate for "${guild.name}" (${guild.id}):`, dmError?.message || dmError);
      }
    }
  }

  // 2. Fallback to posting an owner-locked setup card in a server channel ONLY if owner DMs failed / are closed (50007)
  if (results.dmDisabled || !owner) {
    try {
      const firstChannel = await findFirstWritableTextChannel(guild);
      if (firstChannel) {
        const serverCard = await buildServerWelcomeSetupCard(guild, { isAlreadyConfigured });
        const sentCard = await firstChannel.send(serverCard).catch(() => null);
        if (sentCard) {
          results.serverChannelId = firstChannel.id;
          await saveGuildChannelLocks(client, guild.id, {
            ...(existingLocks || {}),
            lastPromptedVersion: Math.max(Number(existingLocks?.lastPromptedVersion) || 0, CURRENT_SETUP_VERSION),
            lastNotifiedSetupHash: existingLocks?.lastNotifiedSetupHash || CURRENT_SETUP_HASH,
          }).catch(() => null);
        }
      }
    } catch (err) {
      logger.debug(`Could not send fallback server welcome card on guildCreate for ${guild.id}:`, err?.message || err);
    }
  }

  if (!results.dmSent && !results.serverChannelId && existingLocks) {
    logger.warn(`Could not deliver guildCreate setup prompt via DM or server channel for "${guild.name}" (${guild.id}).`);
  }

  return results;
}

export async function findGuildWizardDestination(guild) {
  if (!guild) return null;

  // 1. Always DM the server owner first so public channels like #general never get cluttered
  try {
    const owner = await guild.fetchOwner();
    if (owner) {
      const dmChannel = await owner.createDM().catch(() => null);
      if (dmChannel) {
        return { target: dmChannel, isDm: true };
      }
    }
  } catch {
    // Owner DM unavailable; fall through to private admin-only channel lookup
  }

  // 2. Fallback ONLY to a private admin/staff channel where @everyone cannot view
  const botMember = guild.members?.me;
  if (botMember) {
    const everyoneId = guild.roles.everyone.id;
    const privateAdminChannels = guild.channels.cache.filter((ch) => {
      if (ch.type !== ChannelType.GuildText) return false;
      const everyonePerms = ch.permissionsFor(everyoneId);
      if (everyonePerms?.has(PermissionFlagsBits.ViewChannel)) return false;
      const botPerms = ch.permissionsFor(botMember);
      return Boolean(
        botPerms?.has([
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
        ]),
      );
    });

    const preferred =
      privateAdminChannels.find((ch) =>
        ['serverinfo', 'commands', 'staff', 'admin'].includes(normalizeSetupName(ch.name)),
      ) || privateAdminChannels.first();

    if (preferred) {
      return { target: preferred, isDm: false };
    }
  }

  return null;
}
