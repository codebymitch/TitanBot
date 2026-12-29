import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  GuildSystemChannelFlags,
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
import {
  clearGuildChannelLocks,
  getGuildChannelLocks,
  saveGuildChannelLocks,
} from './channelLockService.js';

export const CURRENT_SETUP_VERSION = 5;

export const CATEGORY_LAYOUT_ORDER = [
  'status',
  'info',
  'events',
  'lounge',
  'activity',
  'economy',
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

export const SETUP_MODULES = {
  roles: {
    key: 'roles',
    label: 'Roles & Permissions',
    emoji: '🛡️',
    categoryName: 'Role Hierarchy',
    aliases: ['rolehierarchy'],
    summary: 'Admin, Moderator, Support Staff, Bots, Member + 5 Ping Roles (non-conflicting)',
    isRoleModule: true,
    channels: [],
  },
  status: {
    key: 'status',
    label: 'Live Server Status (Top)',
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
    label: 'Information Hub',
    emoji: '🌎',
    categoryName: '🌎 | Information',
    aliases: ['information', 'informationhub'],
    summary: 'Read-only: welcome, rules, announcements, boosts, level & self-roles',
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
    summary: '📜・info (Activity Guide), 🕹️・mini-games & 🎲・party-trivia',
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

function hasManageChannelsPermission(guild) {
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
    const overwrites = [
      {
        id: everyoneId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.UseVAD,
        ],
      },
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

export async function ensurePingRoles(guild) {
  const botMember = guild.members.me;
  if (!botMember?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return { ok: false, pingRoleIds: {}, createdRoleIds: [], results: [] };
  }

  await guild.roles.fetch().catch(() => {});
  const pingRoleIds = {};
  const createdRoleIds = [];
  const results = [];

  for (const def of PING_ROLE_DEFINITIONS) {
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

async function setupServerRoles(guild, client, { hardenEveryone = true } = {}) {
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
  const results = [];
  const createdRoleIds = [];
  const resolvedMap = {};
  const newlyCreatedRoles = [];

  for (const def of ROLE_SUITE_DEFINITIONS) {
    const existing = guild.roles.cache.find(
      (r) => r.name.toLowerCase() === def.name.toLowerCase(),
    );

    if (existing) {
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

  const pingResult = await ensurePingRoles(guild);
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

  let everyoneHardened = false;
  if (hardenEveryone) {
    try {
      const currentPerms = new PermissionsBitField(guild.roles.everyone.permissions);
      currentPerms.remove([
        PermissionFlagsBits.MentionEveryone,
        PermissionFlagsBits.CreatePublicThreads,
        PermissionFlagsBits.CreatePrivateThreads,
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
    title: '🚨 Follow Discord Terms of Service & Community Guidelines',
    description: "All members are required to follow Discord's Terms of Service and Community Guidelines.",
    color: 0xEF4444,
  });

  const embed2 = createGameEmbed({
    title: '💬 Chat Rules',
    color: 0x8B5CF6,
    description: [
      '1. **🤝 Be Respectful** — Treat everyone with respect. Harassment, bullying, hate speech, or personal attacks are never welcome.',
      '2. **🔒 Protect Privacy** — Never share personal details, addresses, phone numbers, private DMs, or sensitive information.',
      '3. **📣 No Unapproved Ads** — Do not promote servers, social media, products, or services without permission.',
      '4. **⚖️ Zero Discrimination** — Racism, sexism, slurs, and targeted hate will result in immediate moderation action.',
      '5. **🚫 Keep It SFW** — Sexual, graphic, or explicit content is strictly prohibited across all channels.',
      '6. **📢 No Spam or Floods** — Avoid message spam, emoji walls, mass pings, or flooding channels.',
      '7. **🛡️ No Scams or Phishing** — Fake giveaways, phishing links, account selling, or stealing accounts leads to an instant ban.',
    ].join('\n\n'),
  });

  const embed3 = createGameEmbed({
    title: '📂 Channel & Community Conduct',
    color: 0x06B6D4,
    description: [
      '• **Use the Right Channels** — Keep discussions, games, economy, and casino commands in their dedicated spaces.',
      '• **🎭 No Impersonation** — Never impersonate staff, developers, creators, or fellow members.',
      '• **🔨 Respect Staff Decisions** — Follow staff guidance. Disagree with a decision? Open a support ticket instead of arguing in public.',
      '• **⚠️ No Drama or Baiting** — Friendly banter is great; toxicity and intentionally provoking arguments are not.',
      '• **🎮 Enjoy Your Stay** — Make friends, join events, and help keep the community welcoming.',
    ].join('\n\n'),
  });

  const embed4 = createGameEmbed({
    title: '⚖️ Moderation & Escalation',
    color: 0xF59E0B,
    description: [
      '**Standard Escalation Path**',
      '`1st Offense` ▸ Formal Warning',
      '`2nd Offense` ▸ Mute / Timeout',
      '`3rd Offense` ▸ Temporary Ban',
      '`4th Offense` ▸ Permanent Ban',
      '━━━━━━━━━━━━━━━━━━━━',
      '',
      '**📌 Please Note:** Staff may escalate immediately for severe violations (scams, NSFW, raids, or slurs). Need a review? Open a ticket in our support hub.',
      '',
      '**🤝 Thank You:** Thanks for keeping this space awesome for everyone!',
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

async function replaceAndPinAutoPanelMessage({
  channel,
  client,
  perms,
  locks,
  autoKey,
  legacyMsgId = null,
  titleHints = [],
  force = false,
  sendPayload,
  onBeforeReplace = null,
  pin = true,
}) {
  const autoMap = locks?.autoPanelMessages && typeof locks.autoPanelMessages === 'object'
    ? { ...locks.autoPanelMessages }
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

  if (!force && existingAutoMsg) {
    autoMap[autoKey] = existingAutoMsg.id;
    return { status: 'exists', messageId: existingAutoMsg.id, autoPanelMessages: autoMap, sent: existingAutoMsg };
  }

  if (existingAutoMsg) {
    if (typeof onBeforeReplace === 'function') {
      await onBeforeReplace(existingAutoMsg.id).catch(() => null);
    }
    await existingAutoMsg.delete().catch(() => null);
  }
  for (const oldLegacy of extraLegacyMsgs) {
    if (typeof onBeforeReplace === 'function') {
      await onBeforeReplace(oldLegacy.id).catch(() => null);
    }
    await oldLegacy.delete().catch(() => null);
  }

  const payload = typeof sendPayload === 'function' ? await sendPayload() : sendPayload;
  const sent = await channel.send(payload);

  if (pin && perms?.has?.(PermissionFlagsBits.ManageMessages)) {
    await sent.pin().catch(() => null);
    await cleanupRecentPinSystemNotice(channel, client);
  }

  autoMap[autoKey] = sent.id;
  return { status: 'posted', messageId: sent.id, autoPanelMessages: autoMap, sent };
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

  return await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'rules_auto_msg_id',
    legacyMsgId: locks?.rulesMessageId,
    titleHints: ['follow discord terms of service', 'roblox & discord terms of service', 'server rules'],
    force,
    pin: true,
    sendPayload: async () => {
      const embeds = buildDefaultRulesEmbeds(guildConfig);
      if (embeds.length > 0) {
        const last = embeds[embeds.length - 1];
        const prevFooter = last.data?.footer?.text;
        last.setFooter({ text: prevFooter ? `${prevFooter} • Auto-Panel` : 'Fallen Angel Rules • Auto-Panel' });
      }
      const files = [];
      if (perms.has(PermissionFlagsBits.AttachFiles)) {
        const banner = await renderSectionBanner({
          title: 'SERVER RULES & GUIDELINES',
          subtitle: `${guild.name} • Read carefully before chatting`,
          badge: 'OFFICIAL RULES',
          accentColor: '#EF4444',
          secondaryColor: '#F59E0B',
        }).catch(() => null);
        if (banner) {
          files.push(new AttachmentBuilder(banner, { name: 'server-rules-banner.png' }));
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

  const res = await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'selfroles_auto_msg_id',
    legacyMsgId: locks?.selfrolesMessageId,
    titleHints: ['notification ping roles', 'reaction roles'],
    force,
    pin: true,
    onBeforeReplace: async (oldMsgId) => {
      if (pgDb.isAvailable()) {
        await pgDb.deleteReactionRolesForMessage(guild.id, oldMsgId).catch(() => {});
      }
    },
    sendPayload: () => {
      const lines = entries.map((entry) => `${entry.emoji}  ▸  <@&${entry.roleId}>`);
      const rolesEmbed = createGameEmbed({
        title: '✨ Notification Ping Roles',
        description: [
          'React below to pick which community updates you want to be pinged for:',
          '',
          ...lines,
          '',
          '━━━━━━━━━━━━━━━━━━━━',
          '*Unreact anytime to remove a role. Only use the emojis listed above!*',
        ].join('\n'),
        color: 0x8B5CF6,
        footer: 'Fallen Angel • Protected Reaction Roles • Auto-Panel',
      });
      return {
        content: '**🎭 Reaction Roles**',
        embeds: [rolesEmbed],
      };
    },
  });

  if (res.status === 'posted' && res.sent && perms.has(PermissionFlagsBits.AddReactions)) {
    for (const entry of entries) {
      await res.sent.react(entry.emoji).catch(() => {});
    }
  }

  await persistReactionMappings(client, guild.id, channel.id, res.messageId, entries);
  return {
    status: res.status,
    messageId: res.messageId,
    autoPanelMessages: res.autoPanelMessages,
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
  const res = await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'ticket_auto_msg_id',
    legacyMsgId: locks?.ticketPanelMessageId,
    titleHints: ['need support? open a ticket'],
    force,
    pin: true,
    sendPayload: () => {
      const panelEmbed = createGameEmbed({
        title: tpl.title || '🎟️ Need Support? Open a Ticket',
        description: tpl.description || [
          'Have a question, need help with roles, want to report an issue, or claim a giveaway prize?',
          '',
          'Click **Submit a ticket** below and share a quick description — a private channel with our **Support Staff** will open right away.',
        ].join('\n'),
        color: 0x10B981,
        footer: tpl.footer ? `${tpl.footer} • Auto-Panel` : 'Fallen Angel • Fast Private Support • Auto-Panel',
      });

      const buttonRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('ticket_open_modal')
          .setLabel(tpl.buttonLabel || '🎟️ Submit a ticket')
          .setStyle(ButtonStyle.Success),
      );

      return {
        embeds: [panelEmbed],
        components: [buttonRow],
      };
    },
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
  const partyRef = locks?.partyChannelId ? `<#${locks.partyChannelId}>` : '#🎲・party-trivia';

  return await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'activity_info_auto_msg_id',
    legacyMsgId: locks?.activityInfoMessageId,
    titleHints: ['activity & games — player guide', 'activity hub — mini-games'],
    force,
    pin: true,
    sendPayload: async () => {
      const infoEmbed = createGameEmbed({
        title: '🎯 Activity Hub — Mini-Games & Party Guide',
        description: 'Jump into solo puzzles or challenge friends directly in the Activity Hub channels below!',
        color: 0x06B6D4,
        fields: [
          {
            name: `🕹️ Interactive Mini-Games (${gamesRef})`,
            value: [
              '• `/tictactoe opponent:@user` — Classic 3x3 grid duel',
              '• `/connect4 opponent:@user` — 7x6 strategy drop board',
              '• `/rps [opponent:@user]` — Duel a friend or Fallen Angel',
              '• `/wordle` — 5-letter daily-style word puzzle (6 guesses)',
              '• `/memory` — 4x4 emoji pair-matching rush',
              '• `/guessnumber [max]` — Higher / Lower number hunt',
            ].join('\n'),
            inline: false,
          },
          {
            name: `🎲 Party & Trivia (${partyRef})`,
            value: [
              '• `/trivia` — Multi-category quiz streaks',
              '• `/fight opponent:@user` — Turn-based arena duel',
              '• `/roll notation:2d20` — Custom tabletop dice roller',
            ].join('\n'),
            inline: false,
          },
          {
            name: '🤝 Challenging Friends',
            value: 'Mention an opponent in `/tictactoe`, `/connect4`, `/rps`, or `/fight` — they get an instant prompt to accept or decline, and buttons time out cleanly after inactivity so channels stay tidy.',
            inline: false,
          },
        ],
        footer: 'Fallen Angel • Activity Hub • Auto-Panel',
      });

      const files = [];
      if (perms.has(PermissionFlagsBits.AttachFiles)) {
        const banner = await renderSectionBanner({
          title: 'ACTIVITY HUB GUIDE',
          subtitle: 'Solo puzzles, 1v1 friend duels & party trivia',
          badge: 'ARCADE GUIDE',
          accentColor: '#06B6D4',
          secondaryColor: '#8B5CF6',
        }).catch(() => null);
        if (banner) {
          files.push(new AttachmentBuilder(banner, { name: 'activity-info-banner.png' }));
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
        return `⛓️ <@${c.userId}> — Releases <t:${unix}:R> • Bail: **$${bail}** • Record: **${c.criminalRecord}/15**`;
      }).join('\n')
    : '*All cells are currently empty. Streets are quiet... for now.*';

  const recordLines = topOffenders.length > 0
    ? topOffenders.map((c, idx) => {
        const status = Number(c.jailedUntil) > now ? '🔒 Jailed' : '⚠️ Free';
        return `**${idx + 1}.** <@${c.userId}> — **${c.criminalRecord} / 15** felonies (${status})`;
      }).join('\n')
    : '*No criminal convictions recorded yet.*';

  const crimeHint = crimeChannelId ? `Use /bail user:@criminal in <#${crimeChannelId}> to free an inmate early` : 'Use /bail user:@criminal in #🦹・crime to free an inmate early';

  return createGameEmbed({
    title: '🚨 Most Wanted & Active Jail Board',
    description: `Live PostgreSQL criminal ledger for **${guildName}**. Reach **15 busted felonies** and you face automatic server exile!`,
    color: 0xEF4444,
    fields: [
      {
        name: `⛓️ Currently Locked Up (${jailed.length})`,
        value: jailedLines.slice(0, 1024),
        inline: false,
      },
      {
        name: '📁 Top Repeat Offenders',
        value: recordLines.slice(0, 1024),
        inline: false,
      },
    ],
    footer: `${crimeHint} • Auto-Panel`,
  });
}

export async function refreshMostWantedBoard(guild, client, locks = null) {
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
      await existing.edit({ embeds: [wantedEmbed] }).catch(() => null);
      return existing.id;
    }
  }

  const sent = await channel.send({ embeds: [wantedEmbed] }).catch(() => null);
  if (sent?.id && resolvedLocks) {
    await saveGuildChannelLocks(client, guild.id, {
      ...resolvedLocks,
      wantedBoardMessageId: sent.id,
    }).catch(() => null);
  }
  return sent?.id || null;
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

  const res = await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'economy_info_auto_msg_id',
    legacyMsgId: locks?.economyInfoMessageId,
    titleHints: ['economy, stealth crime & casino handbook', 'economy, crime & casino'],
    force,
    pin: true,
    sendPayload: async () => {
      const guideEmbed = createGameEmbed({
        title: '💸 Economy, Crime & Casino Guide',
        description: 'Grow your balance legally, risk stealth heists, bail out friends, or try your luck on the casino floor.',
        color: 0xF59E0B,
        fields: [
          {
            name: `🏦 Banking & Jobs (${bankRef})`,
            value: '• `/work`, `/daily`, `/fish`, `/mine`, `/beg` — Earn steady coins.\n• `/bank`, `/balance`, `/deposit`, `/withdraw` — Protect your cash from robbers.\n• `/shop`, `/buy`, `/pay` — Unlock gear, upgrades, and send coins to friends.',
            inline: false,
          },
          {
            name: `🦹 Stealth Crime, Timeout Jail & Bail (${crimeRef})`,
            value: [
              '• **Stealth Execution:** `/crime` and `/rob` run privately (`ephemeral`) — clean getaways stay completely secret!',
              '• **Busted Consequences:** Catching a bust posts a public arrest alert, grants the **@Criminal** role, applies a **real Discord Timeout** for your sentence, and adds a **Felony Strike**.',
              '• **Dynamic Bail (`/bail @user`):** Other players can pay your scaled bail cost to lift your Discord timeout immediately!',
              '• **Exile Threshold:** Reaching **15 busted felonies** triggers an automatic server exile kick (Admins/Owner exempt).',
            ].join('\n'),
            inline: false,
          },
          {
            name: `🎰 Casino Floor (${casinoRef})`,
            value: '• Play `/roulette`, `/slots`, `/mines`, `/blackjack`, `/coinflip`, and `/gamble` privately (`ephemeral`) — only **Winner Showcases** are broadcast publicly in the casino!',
            inline: false,
          },
        ],
        footer: 'Fallen Angel • Economy, Crime & Casino • Auto-Panel',
      });

      const files = [];
      if (perms.has(PermissionFlagsBits.AttachFiles)) {
        const banner = await renderSectionBanner({
          title: 'ECONOMY, CRIME & CASINO',
          subtitle: 'Banking, stealth heists, real timeout jail & high-roller casino',
          badge: 'PLAYER HANDBOOK',
          accentColor: '#F59E0B',
          secondaryColor: '#EF4444',
        }).catch(() => null);
        if (banner) {
          files.push(new AttachmentBuilder(banner, { name: 'economy-info-banner.png' }));
        }
      }

      return { embeds: [guideEmbed], files };
    },
  });

  const wantedId = await refreshMostWantedBoard(guild, client, {
    ...locks,
    autoPanelMessages: res.autoPanelMessages,
    wantedBoardMessageId: force ? null : locks?.wantedBoardMessageId,
  });

  return {
    status: res.status,
    messageId: res.messageId,
    autoPanelMessages: res.autoPanelMessages,
    wantedBoardMessageId: wantedId || locks?.wantedBoardMessageId || null,
  };
}

export async function ensureCrimeAndCasinoPinnedRules(guild, client, locks, { force = false } = {}) {
  const result = {
    crimeRulesMessageId: locks?.crimeRulesMessageId || null,
    casinoRulesMessageId: locks?.casinoRulesMessageId || null,
    autoPanelMessages: { ...(locks?.autoPanelMessages || {}) },
    postedCount: 0,
  };
  const botMember = guild.members.me;
  const infoRef = locks?.economyInfoChannelId ? `<#${locks.economyInfoChannelId}>` : '#📜・info';

  if (locks?.crimeChannelId) {
    const ch = await resolveExistingChannel(guild, locks.crimeChannelId);
    const perms = ch?.isTextBased?.() && botMember ? ch.permissionsFor(botMember) : null;
    if (perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      const crimeRes = await replaceAndPinAutoPanelMessage({
        channel: ch,
        client,
        perms,
        locks: { ...locks, autoPanelMessages: result.autoPanelMessages },
        autoKey: 'crime_pin_auto_msg_id',
        legacyMsgId: result.crimeRulesMessageId,
        titleHints: ['crime & bail house rules'],
        force,
        pin: true,
        sendPayload: () => ({
          embeds: [
            createGameEmbed({
              title: '🦹 Crime & Bail House Rules',
              description: [
                '• `/crime` & `/rob` execute **privately** — clean getaways stay completely secret!',
                '• **If Busted:** Public arrest alert + `@Criminal` role + **real Discord Timeout** + fine + scaled bail.',
                '• **Bailed Out:** Anyone can run `/bail user:@criminal` here to pay the bail fee and release them immediately.',
                '• **Exile Limit:** **15 busted felonies** results in automatic server exile.',
              ].join('\n'),
              color: 0xEF4444,
              footer: `Check #📜・info for the live Most Wanted Board • Auto-Panel`,
            }),
          ],
        }),
      });
      result.crimeRulesMessageId = crimeRes.messageId;
      result.autoPanelMessages = crimeRes.autoPanelMessages;
      if (crimeRes.status === 'posted') result.postedCount += 1;
    }
  }

  if (locks?.casinoChannelId) {
    const ch = await resolveExistingChannel(guild, locks.casinoChannelId);
    const perms = ch?.isTextBased?.() && botMember ? ch.permissionsFor(botMember) : null;
    if (perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      const casinoRes = await replaceAndPinAutoPanelMessage({
        channel: ch,
        client,
        perms,
        locks: { ...locks, autoPanelMessages: result.autoPanelMessages },
        autoKey: 'casino_pin_auto_msg_id',
        legacyMsgId: result.casinoRulesMessageId,
        titleHints: ['casino floor rules'],
        force,
        pin: true,
        sendPayload: () => ({
          embeds: [
            createGameEmbed({
              title: '🎰 Casino Floor Rules',
              description: [
                '• **Games:** `/roulette`, `/slots`, `/mines`, `/blackjack`, `/coinflip`, and `/gamble`.',
                '• **Zero Chat Spam:** Every active game runs **ephemerally** (only you see your spins, cards, and losses).',
                `• **Winner Showcase:** Whenever a player cashes out or hits a win, a sleek public **Winner Showcase** is broadcast right here! See ${infoRef} for full Economy rules.`,
              ].join('\n'),
              color: 0x10B981,
              footer: 'Play responsibly • Winnings paid straight to your wallet • Auto-Panel',
            }),
          ],
        }),
      });
      result.casinoRulesMessageId = casinoRes.messageId;
      result.autoPanelMessages = casinoRes.autoPanelMessages;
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
    : '**🎶・Music Lounge**';
  const activityVoiceRef = createdChannels.activityVoiceChannelId
    ? `<#${createdChannels.activityVoiceChannelId}>`
    : '**🎮・Activity & Games**';
  const jtcRef = locks?.jtcChannelId || createdChannels.jtcChannelId
    ? `<#${locks?.jtcChannelId || createdChannels.jtcChannelId}>`
    : '**➕・Join to Create**';

  return await replaceAndPinAutoPanelMessage({
    channel,
    client,
    perms,
    locks,
    autoKey: 'music_info_auto_msg_id',
    legacyMsgId: locks?.musicGuideMessageId,
    titleHints: ['lounge — music', 'music, voice & activities guide', 'voice & activity — music'],
    force,
    pin: true,
    sendPayload: async () => {
      const musicGuideEmbed = createGameEmbed({
        title: '🐚 Lounge — Music, Voice & Activities Guide',
        description: `1. Join ${musicVoiceRef} voice channel → 2. Type \`/play <song or YouTube/Spotify link>\` right here to stream music together!`,
        color: 0x06B6D4,
        fields: [
          {
            name: '🎵 Music Commands (Run Here)',
            value: [
              `1. Join ${musicVoiceRef} voice channel → 2. Type \`/play <song or YouTube/Spotify link>\` right here to stream music together!`,
              '• `/music` — Pause, resume, skip, shuffle, loop, seek, volume, or 24/7 mode',
              '• `/queue` — View the upcoming queue',
              '• `/nowplaying` — Current track & progress bar',
            ].join('\n'),
            inline: false,
          },
          {
            name: '🎮 Voice Activities & Games',
            value: [
              `Hop into ${activityVoiceRef} — **Streaming** and **Voice Activities** are enabled for everyone!`,
              '• Click the **Rocket / Activities** button inside the voice channel to launch Discord Activities or Fallen Angel web mini-games.',
            ].join('\n'),
            inline: false,
          },
          {
            name: '➕ Personal Join-to-Create Rooms',
            value: [
              `Join ${jtcRef} to automatically create **` + "🕺・YourName's Room" + `**!`,
              '• You are moved in automatically, and the room deletes cleanly when everyone leaves.',
            ].join('\n'),
            inline: false,
          },
        ],
        footer: 'Fallen Angel • 🐚 Lounge • Auto-Panel',
      });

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
          files.push(new AttachmentBuilder(banner, { name: 'lounge-music-banner.png' }));
        }
      }

      return { embeds: [musicGuideEmbed], files };
    },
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

function getDefaultChannelTypeForGuild(guild, chDef) {
  const preferred = chDef.type ?? ChannelType.GuildText;
  if (preferred === ChannelType.GuildStageVoice && !guild?.features?.includes('COMMUNITY')) {
    return chDef.fallbackType ?? ChannelType.GuildVoice;
  }
  return preferred;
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
  const validKeys = [
    ...(orderedSet.has('roles') ? ['roles'] : []),
    ...CATEGORY_LAYOUT_ORDER.filter((k) => orderedSet.has(k)),
  ];
  if (validKeys.length === 0) {
    return {
      success: false,
      reason: 'empty_selection',
      message: 'Please select at least one setup module before building.',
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
      hardenEveryone: syncMode ? false : hardenEveryone,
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
    pingRoleIds: { ...(existingLocks.pingRoleIds || {}), ...(roleSetupResult?.pingRoleIds || {}) },
    autoPanelMessages: { ...(existingLocks.autoPanelMessages || {}) },
    createdIds,
    createdChannelIds: [...trackedChannels],
    createdCategoryIds: [...trackedCategories],
    createdRoleIds: [...trackedRoles],
    lastSyncedVersion: CURRENT_SETUP_VERSION,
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
  const forcePanel = (panelKey) => Boolean(forcePanels || panelSelections?.has(panelKey));

  for (const key of validKeys) {
    const mod = SETUP_MODULES[key];
    if (mod.isRoleModule) continue;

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
      const expectedType = getDefaultChannelTypeForGuild(guild, chDef);
      const acceptTypes = chDef.acceptTypes || [expectedType];

      if (chDef.type === ChannelType.GuildStageVoice && expectedType !== ChannelType.GuildStageVoice) {
        stageFallbackNote = '🫧・Event uses a Voice channel because Discord Community is not enabled on this server yet (enable Community in Server Settings to use Stage Channels).';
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

    builtModules.push({ key, label: mod.label, categoryId: category.id, channelIds: moduleChannels });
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

  // Post missing / selected panels
  const panelReport = {
    rules: null,
    reactionRoles: null,
    ticketPanel: null,
    activityInfo: null,
    economyInfo: null,
    musicGuide: null,
    crimeCasinoPins: 0,
  };
  const shouldPost = (panelKey, defaultActive) => {
    if (!panelSelections) return defaultActive;
    return panelSelections.has(panelKey);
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
      panelReport.rules = rulesRes?.status || null;
    }

    if (shouldPost('reactionRoles', true)) {
      const rrRes = await ensureReactionRolesPanel(guild, client, nextLocks, { force: forcePanel('reactionRoles') }).catch(() => null);
      if (rrRes?.messageId) nextLocks.selfrolesMessageId = rrRes.messageId;
      if (rrRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...rrRes.autoPanelMessages };
      if (rrRes?.pingRoleIds) nextLocks.pingRoleIds = { ...nextLocks.pingRoleIds, ...rrRes.pingRoleIds };
      panelReport.reactionRoles = rrRes?.status || null;
    }
  }

  if (validKeys.includes('tickets') && shouldPost('ticketPanel', true)) {
    const ticketRes = await ensureTicketPanel(guild, client, nextLocks, guildConfig, { force: forcePanel('ticketPanel') }).catch(() => null);
    if (ticketRes?.messageId) nextLocks.ticketPanelMessageId = ticketRes.messageId;
    if (ticketRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...ticketRes.autoPanelMessages };
    panelReport.ticketPanel = ticketRes?.status || null;
  }

  if (validKeys.includes('activity') && shouldPost('infoGuides', true)) {
    const actRes = await ensureActivityInfoPanel(guild, client, nextLocks, { force: forcePanel('infoGuides') }).catch(() => null);
    if (actRes?.messageId) nextLocks.activityInfoMessageId = actRes.messageId;
    if (actRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...actRes.autoPanelMessages };
    panelReport.activityInfo = actRes?.status || null;
  }

  if (validKeys.includes('economy') && shouldPost('infoGuides', true)) {
    const ecoRes = await ensureEconomyInfoPanel(guild, client, nextLocks, { force: forcePanel('infoGuides') }).catch(() => null);
    if (ecoRes?.messageId) nextLocks.economyInfoMessageId = ecoRes.messageId;
    if (ecoRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...ecoRes.autoPanelMessages };
    if (ecoRes?.wantedBoardMessageId) nextLocks.wantedBoardMessageId = ecoRes.wantedBoardMessageId;
    panelReport.economyInfo = ecoRes?.status || null;

    const pinRes = await ensureCrimeAndCasinoPinnedRules(guild, client, nextLocks, { force: forcePanel('infoGuides') }).catch(() => null);
    if (pinRes?.crimeRulesMessageId) nextLocks.crimeRulesMessageId = pinRes.crimeRulesMessageId;
    if (pinRes?.casinoRulesMessageId) nextLocks.casinoRulesMessageId = pinRes.casinoRulesMessageId;
    if (pinRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...pinRes.autoPanelMessages };
    panelReport.crimeCasinoPins = pinRes?.postedCount || 0;
  }

  if (validKeys.includes('lounge') && shouldPost('musicGuide', true)) {
    const musicRes = await ensureMusicGuidePanel(guild, client, nextLocks, { force: forcePanel('musicGuide') }).catch(() => null);
    if (musicRes?.messageId) nextLocks.musicGuideMessageId = musicRes.messageId;
    if (musicRes?.autoPanelMessages) nextLocks.autoPanelMessages = { ...nextLocks.autoPanelMessages, ...musicRes.autoPanelMessages };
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
    pingRoleIds: { ...(existingLocks.pingRoleIds || {}) },
    autoPanelMessages: { ...(existingLocks.autoPanelMessages || {}) },
    createdIds,
    createdChannelIds: [...(existingLocks.createdChannelIds || [])],
    createdCategoryIds: [...(existingLocks.createdCategoryIds || [])],
    createdRoleIds: [...(existingLocks.createdRoleIds || [])],
    lastSyncedVersion: existingLocks.lastSyncedVersion || 0,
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
  if (missingRoles.length > 0) {
    missingItems.push({
      key: 'roles',
      label: `Roles & Ping Roles (${missingRoles.length} missing)`,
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
      description: 'Post or refresh #📖・server-rules (auto-pinned)',
      posted: await checkMsgExists(locks.rulesChannelId, locks.rulesMessageId, 'rules_auto_msg_id'),
    },
    {
      key: 'reactionRoles',
      label: 'Reaction Roles Panel',
      description: 'Post or refresh #🪸・self-roles (auto-pinned)',
      posted: await checkMsgExists(locks.selfrolesChannelId, locks.selfrolesMessageId, 'selfroles_auto_msg_id'),
    },
    {
      key: 'ticketPanel',
      label: 'Support Ticket Modal Panel',
      description: 'Post or refresh #🎟️・support_ticket (auto-pinned)',
      posted: await checkMsgExists(locks.ticketChannelId, locks.ticketPanelMessageId, 'ticket_auto_msg_id'),
    },
    {
      key: 'infoGuides',
      label: 'Activity, Economy, Crime & Casino Info Guides',
      description: 'Post/pin separated #📜・info guides, Most Wanted & pins',
      posted: Boolean(
        (await checkMsgExists(locks.activityInfoChannelId, locks.activityInfoMessageId, 'activity_info_auto_msg_id')) &&
        (await checkMsgExists(locks.economyInfoChannelId, locks.economyInfoMessageId, 'economy_info_auto_msg_id'))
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
    .map((p) => `${selectedPanelSet.has(p.key) ? '✅' : '⬜'} **${p.label}** *(${p.posted ? 'currently posted — will refresh' : 'missing'})*`)
    .join('\n');

  return createGameEmbed({
    title: `🔄 Interactive Sync Control Panel — ${guild.name}`,
    description: [
      `Fallen Angel checked **${guild.name}** (Setup **v${CURRENT_SETUP_VERSION}**).`,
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
    footer: `Owner/Admin Only • Setup v${CURRENT_SETUP_VERSION}`,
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
  if (selectedPanelKeys.has('rules') || selectedPanelKeys.has('reactionRoles')) {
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

export async function syncGuildSetup(guild, client, { forcePanels = false } = {}) {
  const result = await buildSelectedModules(guild, client, ALL_MODULE_KEYS, {
    hardenEveryone: false,
    syncMode: true,
  });
  if (!result.success) return result;

  if (forcePanels) {
    const guildConfig = await getGuildConfig(client, guild.id);
    const updatedLocks = {
      ...(result.locks || {}),
      autoPanelMessages: { ...(result.locks?.autoPanelMessages || {}) },
    };
    const rulesRes = await ensureServerRulesPanel(guild, client, updatedLocks, guildConfig, { force: true }).catch(() => null);
    if (rulesRes?.messageId) updatedLocks.rulesMessageId = rulesRes.messageId;
    if (rulesRes?.autoPanelMessages) updatedLocks.autoPanelMessages = { ...updatedLocks.autoPanelMessages, ...rulesRes.autoPanelMessages };

    const rrRes = await ensureReactionRolesPanel(guild, client, updatedLocks, { force: true }).catch(() => null);
    if (rrRes?.messageId) updatedLocks.selfrolesMessageId = rrRes.messageId;
    if (rrRes?.autoPanelMessages) updatedLocks.autoPanelMessages = { ...updatedLocks.autoPanelMessages, ...rrRes.autoPanelMessages };
    if (rrRes?.pingRoleIds) updatedLocks.pingRoleIds = rrRes.pingRoleIds;

    const ticketRes = await ensureTicketPanel(guild, client, updatedLocks, guildConfig, { force: true }).catch(() => null);
    if (ticketRes?.messageId) updatedLocks.ticketPanelMessageId = ticketRes.messageId;
    if (ticketRes?.autoPanelMessages) updatedLocks.autoPanelMessages = { ...updatedLocks.autoPanelMessages, ...ticketRes.autoPanelMessages };

    const actRes = await ensureActivityInfoPanel(guild, client, updatedLocks, { force: true }).catch(() => null);
    if (actRes?.messageId) updatedLocks.activityInfoMessageId = actRes.messageId;
    if (actRes?.autoPanelMessages) updatedLocks.autoPanelMessages = { ...updatedLocks.autoPanelMessages, ...actRes.autoPanelMessages };

    const ecoRes = await ensureEconomyInfoPanel(guild, client, updatedLocks, { force: true }).catch(() => null);
    if (ecoRes?.messageId) updatedLocks.economyInfoMessageId = ecoRes.messageId;
    if (ecoRes?.autoPanelMessages) updatedLocks.autoPanelMessages = { ...updatedLocks.autoPanelMessages, ...ecoRes.autoPanelMessages };
    if (ecoRes?.wantedBoardMessageId) updatedLocks.wantedBoardMessageId = ecoRes.wantedBoardMessageId;

    const pinRes = await ensureCrimeAndCasinoPinnedRules(guild, client, updatedLocks, { force: true }).catch(() => null);
    if (pinRes?.crimeRulesMessageId) updatedLocks.crimeRulesMessageId = pinRes.crimeRulesMessageId;
    if (pinRes?.casinoRulesMessageId) updatedLocks.casinoRulesMessageId = pinRes.casinoRulesMessageId;
    if (pinRes?.autoPanelMessages) updatedLocks.autoPanelMessages = { ...updatedLocks.autoPanelMessages, ...pinRes.autoPanelMessages };

    const musicRes = await ensureMusicGuidePanel(guild, client, updatedLocks, { force: true }).catch(() => null);
    if (musicRes?.messageId) updatedLocks.musicGuideMessageId = musicRes.messageId;
    if (musicRes?.autoPanelMessages) updatedLocks.autoPanelMessages = { ...updatedLocks.autoPanelMessages, ...musicRes.autoPanelMessages };

    result.locks = await saveGuildChannelLocks(client, guild.id, updatedLocks);
  }

  await enforceGuildSetupLayout(guild, result.locks);
  return result;
}

function hasDetectedSetupChannels(guild) {
  if (!guild?.channels?.cache) return false;
  const markers = new Set(['serverrules', 'supportticket', 'minigames', 'bank', 'bankandwork', 'crime', 'crimeandrob', 'casino', 'musicrequests']);
  let hits = 0;
  for (const ch of guild.channels.cache.values()) {
    if (markers.has(normalizeSetupName(ch.name))) {
      hits += 1;
      if (hits >= 2) return true;
    }
  }
  return false;
}

export async function reconcileConfiguredGuildsOnStartup(client) {
  const summary = { scanned: 0, synced: 0, panelsPosted: 0, dmsSent: 0, errors: 0 };
  if (!client?.guilds?.cache) return summary;

  const guilds = [...client.guilds.cache.values()];

  for (let idx = 0; idx < guilds.length; idx++) {
    const guild = guilds[idx];
    summary.scanned += 1;

    if (idx > 0) {
      await sleep(450); // Staggered delay to respect Discord API rate limits on multi-guild startup
    }

    try {
      await getGuildConfig(client, guild.id).catch(() => null);
      const existing = await getGuildChannelLocks(client, guild.id);
      const detectedExisting = !existing && hasDetectedSetupChannels(guild);

      if (!existing && !detectedExisting) {
        continue;
      }

      // Silently suppress Discord default system welcome/boost spam & link existing channels without dumping new ones
      await suppressDefaultSystemMessages(guild);
      const diff = await inspectGuildSyncDiff(guild, client);
      const linkedLocks = diff.locks || existing;
      const prevVersion = Number(linkedLocks?.lastSyncedVersion) || 0;

      // Keep member counter channel accurate, deduplicated, and top-pinned layout preserved
      await scheduleSetupMemberCountUpdate(client, guild).catch(() => null);
      await enforceGuildSetupLayout(guild, linkedLocks).catch(() => null);

      const hasMissing = diff.missingItems.length > 0;
      const hasUnpostedPanels = diff.panelItems.some((p) => !p.posted);
      const needsPrompt = prevVersion < CURRENT_SETUP_VERSION && (hasMissing || hasUnpostedPanels);

      summary.synced += 1;

      if (!needsPrompt) {
        if (prevVersion < CURRENT_SETUP_VERSION) {
          await saveGuildChannelLocks(client, guild.id, {
            ...linkedLocks,
            lastSyncedVersion: CURRENT_SETUP_VERSION,
          }).catch(() => null);
        }
        continue;
      }

      // Send Owner an Interactive Sync Approval DM instead of creating/posting blindly
      const owner = await guild.fetchOwner().catch(() => null);
      const dmChannel = owner ? await owner.createDM().catch(() => null) : null;
      if (dmChannel) {
        const sent = await sendInteractiveSyncPrompt({
          guild,
          client,
          messageTarget: dmChannel,
          isOwnerDm: true,
        });
        if (sent) {
          summary.dmsSent += 1;
        }
      }
    } catch (error) {
      summary.errors += 1;
      logger.warn(`Startup setup sync check failed for guild ${guild.id}:`, error?.message || error);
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

  fields.push({
    name: '🔧 Full Control',
    value: [
      roleSetupResult.everyoneHardened
        ? '• Hardened `@everyone` safe defaults (disabled `@everyone` pings & thread spam).'
        : '• `@everyone` permissions were left unchanged.',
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
    if (locks.eventsChannelId) lines.push(`<#${locks.eventsChannelId}> — \`/poll\`, \`/countdown\``);
    if (locks.giveawaysChannelId) lines.push(`<#${locks.giveawaysChannelId}> — \`/giveaway create\`, \`/giveaway end\`, \`/giveaway reroll\``);
    if (createdChannels.eventVoiceChannelId) lines.push(`<#${createdChannels.eventVoiceChannelId}> — Event Stage / Voice room.`);
    fields.push({ name: '👑 Events & Giveaways', value: lines.join('\n'), inline: false });
  }

  if (locks.activityInfoChannelId || locks.gamesChannelId || locks.partyChannelId) {
    const lines = [];
    if (locks.activityInfoChannelId) lines.push(`<#${locks.activityInfoChannelId}> — Read-only Activity Hub mini-game guide.`);
    if (locks.gamesChannelId) {
      lines.push(`<#${locks.gamesChannelId}> — \`/tictactoe\`, \`/connect4\`, \`/wordle\`, \`/memory\`, \`/rps\`, \`/guessnumber\``);
    }
    if (locks.partyChannelId) {
      lines.push(`<#${locks.partyChannelId}> — \`/trivia\`, \`/fight\`, \`/roll\``);
    }
    fields.push({ name: '🎯 Activity Hub', value: lines.join('\n'), inline: false });
  }

  if (locks.economyInfoChannelId || locks.economyChannelId || locks.crimeChannelId || locks.casinoChannelId) {
    const lines = [];
    if (locks.economyInfoChannelId) {
      lines.push(`<#${locks.economyInfoChannelId}> — Economy Handbook & live **Most Wanted** board.`);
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
    if (createdChannels.musicVoiceChannelId) lines.push(`<#${createdChannels.musicVoiceChannelId}> — Dedicated music listening voice room.`);
    if (createdChannels.activityVoiceChannelId) lines.push(`<#${createdChannels.activityVoiceChannelId}> — Voice Activities & Streaming enabled.`);
    const jtcId = locks.jtcChannelId || createdChannels.jtcChannelId;
    if (jtcId) lines.push(`<#${jtcId}> — Join to auto-create \`🕺・Username's Room\`!`);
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
  );

  return createGameEmbed({
    title: '📖 Fallen Angel — Admin Quick-Start Guide',
    description: 'Your server setup is live! Everything created by Fallen Angel is tracked in PostgreSQL and never conflicts with your existing roles or channels.',
    color: 0x06B6D4,
    fields,
  });
}

export async function postSetupAnnouncements(guild, locks, roleSetupResult) {
  if (!guild || !locks) return null;
  const botMember = guild.members?.me;
  if (!botMember) return null;

  const candidates = [
    locks.staffChannelId ? await resolveExistingChannel(guild, locks.staffChannelId) : null,
  ].filter(Boolean);

  const embedsToSend = [buildQuickStartGuideEmbed(locks)];
  if (roleSetupResult) {
    embedsToSend.unshift(buildRoleAnnouncementEmbed(roleSetupResult));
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
        `Thanks for inviting **Fallen Angel** to **${guild.name}**!`,
        '━━━━━━━━━━━━━━━━━━━━',
        'Review each module below. Already have channels or roles? Unselect any module before clicking **Build Selected Setup** — or run `/setup sync` anytime inside your server to link existing channels without duplicating them.',
        '━━━━━━━━━━━━━━━━━━━━',
      ]
    : [
        'Choose which roles, categories, and channels Fallen Angel should set up.',
        '**Already have roles or channels?** Uncheck any module below before clicking **Build Selected Setup**.',
      ];

  return createGameEmbed({
    title: `🛠️ Fallen Angel Setup Wizard — ${guild.name}`,
    description: introLines.join('\n\n'),
    color: 'primary',
    fields,
    footer: 'Owner/Admin Locked • Wizard expires after 5 minutes of inactivity.',
  });
}

function buildWizardComponents(selectedKeys, hardenEveryone, disabled = false) {
  const selectedSet = new Set(selectedKeys);

  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId('setup_wizard_select')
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
      .setCustomId('setup_wizard_build')
      .setLabel(`Build Selected Setup (${selectedKeys.length})`)
      .setEmoji('🚀')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled || selectedKeys.length === 0),
    new ButtonBuilder()
      .setCustomId('setup_wizard_everyone')
      .setLabel(`@everyone Safe: ${hardenEveryone ? 'ON' : 'OFF'}`)
      .setStyle(hardenEveryone ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId('setup_wizard_all')
      .setLabel('Select All')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled || selectedKeys.length === ALL_MODULE_KEYS.length),
    new ButtonBuilder()
      .setCustomId('setup_wizard_cancel')
      .setLabel('Cancel')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
  );

  return [new ActionRowBuilder().addComponents(selectMenu), buttonRow];
}

export async function runInteractiveSetupWizard({
  guild,
  client,
  interaction = null,
  messageTarget = null,
  isOwnerDm = false,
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
    } else if (messageTarget) {
      await messageTarget.send(missingMsg).catch(() => {});
    }
    return;
  }

  const existingLocks = await getGuildChannelLocks(client, guild.id).catch(() => null);

  let selectedKeys = [...ALL_MODULE_KEYS];
  let hardenEveryone = true;
  let finished = false;
  let wizardMessage = null;

  const initialPayload = {
    embeds: [buildWizardEmbed(guild, selectedKeys, hardenEveryone, { isOwnerDm })],
    components: buildWizardComponents(selectedKeys, hardenEveryone, false),
  };

  if (interaction) {
    wizardMessage = await interaction.editReply(initialPayload);
    if (!wizardMessage?.createMessageComponentCollector && typeof interaction.fetchReply === 'function') {
      wizardMessage = await interaction.fetchReply().catch(() => null);
    }
  } else if (messageTarget) {
    await cleanupPreviousSetupMessage(client, existingLocks);
    wizardMessage = await messageTarget.send(initialPayload).catch(() => null);
    if (wizardMessage?.id && wizardMessage?.channelId) {
      await saveGuildChannelLocks(client, guild.id, {
        ...(existingLocks || {}),
        lastSyncedVersion: existingLocks?.lastSyncedVersion || 0,
        lastSetupDmId: wizardMessage.id,
        lastSetupChannelId: wizardMessage.channelId,
        enforceChannels: existingLocks ? existingLocks.enforceChannels : true,
      }).catch(() => null);
    }
  }

  if (!wizardMessage?.createMessageComponentCollector) {
    return;
  }

  const deleteWizardPrompt = async (componentInteraction, fallbackEmbed = null) => {
    let deleted = false;
    if (!interaction && typeof wizardMessage.delete === 'function') {
      deleted = await wizardMessage.delete().then(() => true).catch(() => false);
    }
    if (!deleted && typeof componentInteraction?.deleteReply === 'function') {
      deleted = await componentInteraction.deleteReply().then(() => true).catch(() => false);
    }
    if (!deleted && typeof wizardMessage.delete === 'function') {
      deleted = await wizardMessage.delete().then(() => true).catch(() => false);
    }
    if (!deleted) {
      await componentInteraction?.editReply?.({
        embeds: fallbackEmbed ? [fallbackEmbed] : [],
        components: disableRows(buildWizardComponents(selectedKeys, hardenEveryone, true)),
      }).catch(() => null);
      const timer = setTimeout(() => {
        componentInteraction?.deleteReply?.().catch(() => {
          wizardMessage?.delete?.().catch(() => null);
        });
      }, 5000);
      if (typeof timer.unref === 'function') timer.unref();
    }
  };

  const collector = wizardMessage.createMessageComponentCollector({
    filter: (i) => i.customId.startsWith('setup_wizard_'),
    idle: 300_000,
    time: 600_000,
  });

  collector.on('collect', async (i) => {
    try {
      await i.deferUpdate().catch(() => null);
      if (finished) return;

      const member = await guild.members.fetch(i.user.id).catch(() => null);
      const isAuthorized =
        i.user.id === guild.ownerId ||
        Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));

      if (!isAuthorized) {
        await i.followUp({
          content: '⛔ Only the **Server Owner** or an **Administrator** can use the Fallen Angel setup wizard.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      if (i.customId === 'setup_wizard_select') {
        selectedKeys = ALL_MODULE_KEYS.filter((k) => i.values.includes(k));
        await i.editReply({
          embeds: [buildWizardEmbed(guild, selectedKeys, hardenEveryone, { isOwnerDm })],
          components: buildWizardComponents(selectedKeys, hardenEveryone, false),
        });
        return;
      }

      if (i.customId === 'setup_wizard_everyone') {
        hardenEveryone = !hardenEveryone;
        await i.editReply({
          embeds: [buildWizardEmbed(guild, selectedKeys, hardenEveryone, { isOwnerDm })],
          components: buildWizardComponents(selectedKeys, hardenEveryone, false),
        });
        return;
      }

      if (i.customId === 'setup_wizard_all') {
        selectedKeys = [...ALL_MODULE_KEYS];
        await i.editReply({
          embeds: [buildWizardEmbed(guild, selectedKeys, hardenEveryone, { isOwnerDm })],
          components: buildWizardComponents(selectedKeys, hardenEveryone, false),
        });
        return;
      }

      if (i.customId === 'setup_wizard_cancel') {
        finished = true;
        collector.stop('cancelled');

        const cancelEmbed = createGameEmbed({
          title: 'Setup Wizard Cancelled',
          description: 'No roles, categories, or channels were modified. Run `/setup wizard` or `/setup sync` anytime inside your server.',
          color: 'secondary',
        });

        await deleteWizardPrompt(i, cancelEmbed);
        if (interaction) {
          await i.followUp({ embeds: [cancelEmbed], flags: MessageFlags.Ephemeral }).catch(() => null);
        } else if (messageTarget) {
          const sentCancel = await messageTarget.send({ embeds: [cancelEmbed] }).catch(() => null);
          if (sentCancel) {
            setTimeout(() => sentCancel.delete().catch(() => null), 10_000).unref();
          }
        }
        return;
      }

      if (i.customId === 'setup_wizard_build') {
        finished = true;

        const buildResult = await buildSelectedModules(guild, client, selectedKeys, { hardenEveryone });
        if (!buildResult.success) {
          await i.editReply({
            embeds: [
              createGameEmbed({
                title: '❌ Setup Failed',
                description: buildResult.message || 'Could not complete server setup.',
                color: 'error',
              }),
            ],
            components: disableRows(buildWizardComponents(selectedKeys, hardenEveryone, true)),
          });
          collector.stop('failed');
          return;
        }

        const guideChannelId = await postSetupAnnouncements(guild, buildResult.locks, buildResult.roleSetupResult);
        const summaryFields = buildResult.builtModules.map((mod) => ({
          name: `✅ ${mod.label}`,
          value: mod.channelIds.map((id) => `<#${id}>`).join(' · '),
          inline: false,
        }));

        if (guideChannelId) {
          summaryFields.push({
            name: '📖 Admin Quick-Start Guide & Roles',
            value: `Posted in <#${guideChannelId}>!`,
            inline: false,
          });
        }

        if (buildResult.stageFallbackNote) {
          summaryFields.push({
            name: '🫧 Event Stage Note',
            value: buildResult.stageFallbackNote,
            inline: false,
          });
        }

        const replyEmbeds = [
          createGameEmbed({
            title: '✅ Server Setup Complete',
            description: 'Selected modules were built, pre-populated with Rules / Reaction Roles / Ticket Panel, and persisted to PostgreSQL.',
            color: 'success',
            fields: summaryFields,
          }),
        ];

        if (buildResult.roleSetupResult) {
          replyEmbeds.push(buildRoleAnnouncementEmbed(buildResult.roleSetupResult));
        }

        collector.stop('built');

        const transientEmbed = createGameEmbed({
          title: '✅ Setup Built — Cleaning Up Menu...',
          description: 'Posting your final summary now.',
          color: 'success',
        });
        await deleteWizardPrompt(i, transientEmbed);

        if (messageTarget && !interaction) {
          const summaryMsg = await messageTarget.send({ embeds: replyEmbeds }).catch(() => null);
          await saveGuildChannelLocks(client, guild.id, {
            ...(buildResult.locks || {}),
            lastSyncedVersion: CURRENT_SETUP_VERSION,
            lastSetupDmId: summaryMsg?.id || null,
            lastSetupChannelId: summaryMsg?.channelId || null,
          }).catch(() => null);
        } else {
          await i.followUp({
            embeds: replyEmbeds,
            flags: MessageFlags.Ephemeral,
          }).catch(() => {});

          if (!guideChannelId && !isOwnerDm) {
            await i.followUp({
              embeds: [buildQuickStartGuideEmbed(buildResult.locks)],
              flags: MessageFlags.Ephemeral,
            }).catch(() => {});
          }
        }
      }
    } catch (error) {
      logger.error('Error in setup wizard collector:', error);
    }
  });

  collector.on('end', async () => {
    if (!finished) {
      try {
        await wizardMessage.edit({
          components: disableRows(buildWizardComponents(selectedKeys, hardenEveryone, true)),
        });
      } catch {
        // Ignore if message was deleted or interaction expired
      }
    }
    collector.removeAllListeners();
  });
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

export function buildServerWelcomeSetupCard(guild, { isAlreadyConfigured = false } = {}) {
  const embed = createGameEmbed({
    title: `🪽 Welcome to Fallen Angel — ${guild.name}`,
    description: [
      `Thanks for adding **Fallen Angel** to **${guild.name}**!`,
      '',
      isAlreadyConfigured
        ? 'Your server already has Fallen Angel setup data. Use the controls below to **Re-Sync** channels/panels or customize modules anytime.'
        : 'Get your server organized in seconds with automated Roles, Server Status counters, Activity Hub, Economy/Crime/Casino, **🐚 | Lounge** (Music + Activities + Join-to-Create), Tickets, and Medium-Mode Auto-Moderation.',
      '',
      '**Quick Commands**',
      '• `/setup wizard` — Choose modules & build your server layout',
      '• `/setup sync` — Link/rename existing channels & refresh pinned panels',
      '• `/help` — Explore all bot commands & features',
    ].join('\n'),
    color: 0x8B5CF6,
    thumbnail: guild.iconURL({ extension: 'png', size: 128 }) || undefined,
    footer: 'Setup buttons below are locked to the Server Owner & Administrators.',
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`setup_open_wizard:${guild.id}`)
      .setLabel('Open Setup Wizard')
      .setEmoji('🛠️')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`setup_quick_sync:${guild.id}`)
      .setLabel('Sync Server Now')
      .setEmoji('🔄')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`setup_card_dismiss:${guild.id}`)
      .setLabel('Dismiss')
      .setEmoji('✖️')
      .setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], components: [row] };
}

export async function sendGuildCreateNotifications(guild, client, { isAlreadyConfigured = false } = {}) {
  const results = { dmSent: false, serverChannelId: null };
  if (!guild) return results;

  // 1. Send a clean, well-spaced DM to the Server Owner
  try {
    const owner = await guild.fetchOwner().catch(() => null);
    const dmChannel = owner ? await owner.createDM().catch(() => null) : null;
    if (dmChannel) {
      if (!isAlreadyConfigured) {
        await runInteractiveSetupWizard({
          guild,
          client,
          messageTarget: dmChannel,
          isOwnerDm: true,
        });
        results.dmSent = true;
      } else {
        const ownerCard = buildServerWelcomeSetupCard(guild, { isAlreadyConfigured: true });
        const sentDm = await dmChannel.send(ownerCard).catch(() => null);
        results.dmSent = Boolean(sentDm);
      }
    }
  } catch (err) {
    logger.debug(`Could not send owner DM on guildCreate for ${guild.id}:`, err?.message || err);
  }

  // 2. Send a clean Server Welcome & Setup Card in the server's first writable text channel
  try {
    const firstChannel = await findFirstWritableTextChannel(guild);
    if (firstChannel) {
      const serverCard = buildServerWelcomeSetupCard(guild, { isAlreadyConfigured });
      const sentCard = await firstChannel.send(serverCard).catch(() => null);
      if (sentCard) {
        results.serverChannelId = firstChannel.id;
      }
    }
  } catch (err) {
    logger.debug(`Could not send server welcome card on guildCreate for ${guild.id}:`, err?.message || err);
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
