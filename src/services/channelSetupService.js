import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  GuildSystemChannelFlags,
  MessageFlags,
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

export const CURRENT_SETUP_VERSION = 4;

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
    summary: 'Pinned at top: Members counter & Active Status voice channels',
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
  activity: {
    key: 'activity',
    label: 'Activity & Games',
    emoji: '🎮',
    categoryName: '🎮 | Activity & Games',
    aliases: ['activityhub', 'activitygames'],
    summary: '📜・info (read-only), 🕹️・Mini-games & 🎲・party-&-trivia',
    accessMode: 'public',
    channels: [
      {
        field: 'activityInfoChannelId',
        name: '📜・info',
        aliases: ['info', 'activityinfo', 'gamesinfo'],
        type: ChannelType.GuildText,
        topic: 'Read-only guide to all mini-games, rules, and friend challenges',
        channelMode: 'read_only',
      },
      {
        field: 'gamesChannelId',
        name: '🕹️・Mini-games',
        aliases: ['minigames', 'games'],
        type: ChannelType.GuildText,
        topic: 'Interactive mini-games: /tictactoe, /connect4, /wordle, /memory, /rps, /guessnumber',
      },
      {
        field: 'partyChannelId',
        name: '🎲・party-&-trivia',
        aliases: ['partytrivia', 'party'],
        type: ChannelType.GuildText,
        topic: 'Party & trivia fun: /trivia, /fight, /roll',
      },
    ],
  },
  economy: {
    key: 'economy',
    label: 'Economy, Crime & Casino',
    emoji: '🎃',
    categoryName: '🎃 | Economy & Crime',
    aliases: ['economy', 'economycrime', 'economyandcrime'],
    summary: '📜・info (Most Wanted), 💰・bank-and-work, 🔫・crime-and-rob & 🎰・casino',
    accessMode: 'public',
    channels: [
      {
        field: 'economyInfoChannelId',
        name: '📜・info',
        aliases: ['info', 'economyinfo', 'crimeinfo'],
        type: ChannelType.GuildText,
        topic: 'Read-only Economy, Crime, Bail, Casino Guide & Live Most Wanted Board',
        channelMode: 'read_only',
      },
      {
        field: 'economyChannelId',
        name: '💰・bank-and-work',
        aliases: ['bankandwork', 'bank'],
        type: ChannelType.GuildText,
        topic: 'Economy & Banking: /balance, /work, /daily, /deposit, /withdraw, /shop, /buy, /pay, /fish, /mine, /beg',
      },
      {
        field: 'crimeChannelId',
        name: '🔫・crime-and-rob',
        aliases: ['crimeandrob', 'crime'],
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
  lounge: {
    key: 'lounge',
    label: 'Voice, Music & Activity',
    emoji: '🐚',
    categoryName: '🐚 | Lounge',
    aliases: ['lounge', 'voicemusicactivity', 'musiclounge'],
    summary: '🎵・music, 🎶・Music Lounge, 🎮・Activity & Games, ➕・Join to Create',
    accessMode: 'public',
    channels: [
      {
        field: 'musicChannelId',
        name: '🎵・music',
        aliases: ['music', 'musicrequests', 'musiccommands'],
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

function findMatchingChannelByName(guild, def, expectedTypes, preferredParentId = null) {
  const allowedTypes = new Set(Array.isArray(expectedTypes) ? expectedTypes : [expectedTypes]);
  const candidates = new Set([
    normalizeSetupName(def.name),
    ...(Array.isArray(def.aliases) ? def.aliases.map((a) => normalizeSetupName(a)) : []),
  ]);
  const matches = [];
  for (const ch of guild.channels.cache.values()) {
    if (!allowedTypes.has(ch.type)) continue;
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
    title: '🚨 Roblox & Discord Terms of Service',
    description: 'Every member must follow both the **Roblox** and **Discord Terms of Service** alongside Community Guidelines at all times.',
    color: 0xEF4444,
  });

  const embed2 = createGameEmbed({
    title: '💬 Chat Rules',
    color: 0x8B5CF6,
    description: [
      '1. **🤝 Be Respectful** — Treat everyone with respect. Harassment, bullying, hate speech, or personal attacks are never welcome.',
      '2. **🔒 Protect Privacy** — Never share personal details, addresses, phone numbers, private DMs, or sensitive information.',
      '3. **📣 No Unapproved Ads** — Do not promote servers, socials, products, services, or Roblox games without staff permission.',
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

  if (!force && locks?.rulesMessageId) {
    const existingMsg = await channel.messages.fetch(locks.rulesMessageId).catch(() => null);
    if (existingMsg) {
      return { status: 'exists', messageId: existingMsg.id };
    }
  }

  const embeds = buildDefaultRulesEmbeds(guildConfig);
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

  const sent = await channel.send({ embeds, files });
  return { status: 'posted', messageId: sent.id };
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

  if (!force && locks?.selfrolesMessageId) {
    const existingMsg = await channel.messages.fetch(locks.selfrolesMessageId).catch(() => null);
    if (existingMsg) {
      await persistReactionMappings(client, guild.id, channel.id, existingMsg.id, entries);
      return { status: 'exists', messageId: existingMsg.id, pingRoleIds };
    }
  }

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
    footer: 'Fallen Angel • Protected Reaction Roles',
  });

  const sent = await channel.send({
    content: '**🎭 Reaction Roles**',
    embeds: [rolesEmbed],
  });

  if (perms.has(PermissionFlagsBits.AddReactions)) {
    for (const entry of entries) {
      await sent.react(entry.emoji).catch(() => {});
    }
  }

  await persistReactionMappings(client, guild.id, channel.id, sent.id, entries);
  return { status: 'posted', messageId: sent.id, pingRoleIds };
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

  const existingPanelId = locks?.ticketPanelMessageId || guildConfig?.ticketPanelMessageId;
  if (!force && existingPanelId) {
    const existingMsg = await channel.messages.fetch(existingPanelId).catch(() => null);
    if (existingMsg) {
      return { status: 'exists', messageId: existingMsg.id };
    }
  }

  const tpl = guildConfig?.templates?.ticketPanel || {};
  const panelEmbed = createGameEmbed({
    title: tpl.title || '🎟️ Need Support? Open a Ticket',
    description: tpl.description || [
      'Have a question, need help with roles, want to report an issue, or claim a giveaway prize?',
      '',
      'Click **Submit a ticket** below and share a quick description — a private channel with our **Support Staff** will open right away.',
    ].join('\n'),
    color: 0x10B981,
    footer: tpl.footer || 'Fallen Angel • Fast Private Support',
  });

  const buttonRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('ticket_open_modal')
      .setLabel(tpl.buttonLabel || '🎟️ Submit a ticket')
      .setStyle(ButtonStyle.Success),
  );

  const sent = await channel.send({
    embeds: [panelEmbed],
    components: [buttonRow],
  });

  await updateGuildConfig(client, guild.id, {
    ticketPanelChannelId: channel.id,
    ticketPanelMessageId: sent.id,
    ticketTranscriptChannelId: locks?.transcriptsChannelId || guildConfig?.ticketTranscriptChannelId || null,
    ticketCategoryId: locks?.createdIds?.categories?.tickets || channel.parentId || guildConfig?.ticketCategoryId || null,
  }).catch(() => {});

  return { status: 'posted', messageId: sent.id };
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

  if (!force && locks?.activityInfoMessageId) {
    const existing = await channel.messages.fetch(locks.activityInfoMessageId).catch(() => null);
    if (existing) return { status: 'exists', messageId: existing.id };
  }

  const gamesRef = locks?.gamesChannelId ? `<#${locks.gamesChannelId}>` : '#🕹️・Mini-games';
  const partyRef = locks?.partyChannelId ? `<#${locks.partyChannelId}>` : '#🎲・party-&-trivia';

  const infoEmbed = createGameEmbed({
    title: '🎮 Activity & Games — Player Guide',
    description: 'Jump into solo brain teasers or challenge friends directly in the arcade channels below!',
    color: 0x06B6D4,
    fields: [
      {
        name: '🕹️ Interactive Mini-Games',
        value: [
          `Play in ${gamesRef}:`,
          '• `/tictactoe opponent:@user` — Classic 3x3 grid duel',
          '• `/connect4 opponent:@user` — 7x6 strategy drop board',
          '• `/rps [opponent:@user]` — Duel a friend or Fallen Angel',
          '• `/wordle` — Daily-style 5-letter puzzle (6 guesses)',
          '• `/memory` — 4x4 emoji pair matching rush',
          '• `/guessnumber` — Higher / Lower number hunt',
        ].join('\n'),
        inline: false,
      },
      {
        name: '🎲 Party & Trivia Lounge',
        value: [
          `Play in ${partyRef}:`,
          '• `/trivia` — Multi-category quiz streaks',
          '• `/fight opponent:@user` — Turn-based arena battle',
          '• `/roll notation:2d20` — Custom tabletop dice roller',
        ].join('\n'),
        inline: false,
      },
      {
        name: '💡 Tips',
        value: '• Game buttons time out cleanly after inactivity so channels stay tidy.\n• Looking for casino wagers? Visit `#🎰・casino` under **Economy & Crime**!',
        inline: false,
      },
    ],
    footer: 'Fallen Angel • Activity & Games Hub',
  });

  const files = [];
  if (perms.has(PermissionFlagsBits.AttachFiles)) {
    const banner = await renderSectionBanner({
      title: 'ACTIVITY & GAMES LOUNGE',
      subtitle: 'Solo puzzles, 1v1 duels & community trivia',
      badge: 'ARCADE GUIDE',
      accentColor: '#06B6D4',
      secondaryColor: '#8B5CF6',
    }).catch(() => null);
    if (banner) {
      files.push(new AttachmentBuilder(banner, { name: 'activity-info-banner.png' }));
    }
  }

  const sent = await channel.send({ embeds: [infoEmbed], files });
  if (perms.has(PermissionFlagsBits.ManageMessages)) {
    await sent.pin().catch(() => null);
  }
  return { status: 'posted', messageId: sent.id };
}

export function buildMostWantedEmbed(criminals = [], guildName = 'Server') {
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
    footer: 'Use /bail user:@criminal in #🔫・crime-and-rob to free an inmate early',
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
  const wantedEmbed = buildMostWantedEmbed(criminals, guild.name);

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

  let guideMsgId = locks?.economyInfoMessageId || null;
  let guideStatus = 'exists';

  const existingGuide = (!force && guideMsgId)
    ? await channel.messages.fetch(guideMsgId).catch(() => null)
    : null;

  if (!existingGuide) {
    const bankRef = locks?.economyChannelId ? `<#${locks.economyChannelId}>` : '#💰・bank-and-work';
    const crimeRef = locks?.crimeChannelId ? `<#${locks.crimeChannelId}>` : '#🔫・crime-and-rob';
    const casinoRef = locks?.casinoChannelId ? `<#${locks.casinoChannelId}>` : '#🎰・casino';

    const guideEmbed = createGameEmbed({
      title: '🎃 Economy, Stealth Crime & Casino Handbook',
      description: 'Build your fortune legally, risk everything in underground heists, or test your luck on the casino floor.',
      color: 0xF59E0B,
      fields: [
        {
          name: `💰 Banking & Jobs (${bankRef})`,
          value: '• `/work`, `/daily`, `/fish`, `/mine`, `/beg` — Steady payouts.\n• `/deposit` & `/withdraw` — Keep cash safe in your bank from robbers.\n• `/shop`, `/buy`, `/pay`, `/balance` — Gear up or trade with friends.',
          inline: false,
        },
        {
          name: `🔫 Stealth Crime & Jail (${crimeRef})`,
          value: [
            '• **100% Stealth Attempts:** `/crime` and `/rob` run privately (`ephemeral`). If you pull it off, nobody knows!',
            '• **Busted Consequences:** Getting caught posts a public arrest alert, applies the **@Criminal** role, **times you out** server-wide for your sentence, and adds a **Felony Strike**.',
            '• **Heavy Bail (`/bail @user`):** Friends can pay a scaled bail fee from their wallet/bank to lift your Discord timeout immediately!',
            '• **Exile Threshold:** Reaching **15 busted felonies** triggers an automatic server exile kick (Admins/Owner exempt).',
          ].join('\n'),
          inline: false,
        },
        {
          name: `🎰 Casino Floor (${casinoRef})`,
          value: '• Play `/roulette`, `/slots`, `/mines`, `/blackjack`, `/coinflip`, and `/gamble` privately (`ephemeral`) — only **Big Wins** are showcased publicly in `#🎰・casino`!',
          inline: false,
        },
      ],
      footer: 'Fallen Angel • Economy & Crime System',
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

    const sentGuide = await channel.send({ embeds: [guideEmbed], files });
    if (perms.has(PermissionFlagsBits.ManageMessages)) {
      await sentGuide.pin().catch(() => null);
    }
    guideMsgId = sentGuide.id;
    guideStatus = 'posted';
  }

  const wantedId = await refreshMostWantedBoard(guild, client, {
    ...locks,
    wantedBoardMessageId: force ? null : locks?.wantedBoardMessageId,
  });

  return {
    status: guideStatus,
    messageId: guideMsgId,
    wantedBoardMessageId: wantedId || locks?.wantedBoardMessageId || null,
  };
}

export async function ensureCrimeAndCasinoPinnedRules(guild, client, locks, { force = false } = {}) {
  const result = {
    crimeRulesMessageId: locks?.crimeRulesMessageId || null,
    casinoRulesMessageId: locks?.casinoRulesMessageId || null,
    postedCount: 0,
  };
  const botMember = guild.members.me;

  if (locks?.crimeChannelId) {
    const ch = await resolveExistingChannel(guild, locks.crimeChannelId);
    const perms = ch?.isTextBased?.() && botMember ? ch.permissionsFor(botMember) : null;
    if (perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      const existing = (!force && result.crimeRulesMessageId)
        ? await ch.messages.fetch(result.crimeRulesMessageId).catch(() => null)
        : null;
      if (!existing) {
        const crimePin = createGameEmbed({
          title: '🔫 Crime & Bail House Rules',
          description: [
            '• `/crime` & `/rob` execute **privately** — clean getaways stay completely secret!',
            '• **If Busted:** Public arrest alert + `@Criminal` role + **real Discord Timeout** + fine + scaled bail.',
            '• **Bailed Out:** Anyone can run `/bail user:@criminal` here to pay the bail fee and release them immediately.',
            '• **Exile Limit:** **15 busted felonies** results in automatic server exile.',
          ].join('\n'),
          color: 0xEF4444,
          footer: 'Check #📜・info for the live Most Wanted Board',
        });
        const sent = await ch.send({ embeds: [crimePin] }).catch(() => null);
        if (sent) {
          if (perms.has(PermissionFlagsBits.ManageMessages)) await sent.pin().catch(() => null);
          result.crimeRulesMessageId = sent.id;
          result.postedCount += 1;
        }
      }
    }
  }

  if (locks?.casinoChannelId) {
    const ch = await resolveExistingChannel(guild, locks.casinoChannelId);
    const perms = ch?.isTextBased?.() && botMember ? ch.permissionsFor(botMember) : null;
    if (perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      const existing = (!force && result.casinoRulesMessageId)
        ? await ch.messages.fetch(result.casinoRulesMessageId).catch(() => null)
        : null;
      if (!existing) {
        const casinoPin = createGameEmbed({
          title: '🎰 Casino Floor Rules',
          description: [
            '• **Games:** `/roulette`, `/slots`, `/mines`, `/blackjack`, `/coinflip`, and `/gamble`.',
            '• **Zero Chat Spam:** Every active game runs **ephemerally** (only you see your spins, cards, and losses).',
            '• **Winner Showcase:** Whenever a player cashes out or hits a win, a sleek public **Winner Showcase** is broadcast right here!',
          ].join('\n'),
          color: 0x10B981,
          footer: 'Play responsibly • Winnings paid straight to your wallet',
        });
        const sent = await ch.send({ embeds: [casinoPin] }).catch(() => null);
        if (sent) {
          if (perms.has(PermissionFlagsBits.ManageMessages)) await sent.pin().catch(() => null);
          result.casinoRulesMessageId = sent.id;
          result.postedCount += 1;
        }
      }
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

  if (!force && locks?.musicGuideMessageId) {
    const existing = await channel.messages.fetch(locks.musicGuideMessageId).catch(() => null);
    if (existing) return { status: 'exists', messageId: existing.id };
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

  const musicGuideEmbed = createGameEmbed({
    title: '🐚 Lounge — Music, Voice & Activities Guide',
    description: 'Welcome to the **🐚 | Lounge**! Queue up music, launch voice Activities, or spin up your own private voice room in one click.',
    color: 0x06B6D4,
    fields: [
      {
        name: '🎵 Music Commands (Run Here)',
        value: [
          `Join ${musicVoiceRef} first, then control playback right here:`,
          '• `/play query:<song or URL>` — Play or add tracks to the queue',
          '• `/music` — Pause, resume, skip, shuffle, loop, seek, volume, or 24/7 mode',
          '• `/queue` — View the upcoming track queue',
          '• `/nowplaying` — See the current track & progress bar',
        ].join('\n'),
        inline: false,
      },
      {
        name: '🎮 Voice Activities & Mini-Games',
        value: [
          `Hop into ${activityVoiceRef} — **Streaming** and **Voice Activities** are enabled for everyone!`,
          '• Click the **Rocket / Activities** button inside the voice channel to launch Discord Activities or Fallen Angel web mini-games.',
        ].join('\n'),
        inline: false,
      },
      {
        name: '➕ Personal Join-to-Create Rooms',
        value: [
          `Join ${jtcRef} to automatically create your own **` + "🕺・YourName's Room" + `** voice channel!`,
          '• You are moved in automatically, and the room deletes cleanly the moment everyone leaves.',
        ].join('\n'),
        inline: false,
      },
    ],
    footer: 'Fallen Angel • Music & Voice Lounge',
  });

  const files = [];
  if (perms.has(PermissionFlagsBits.AttachFiles)) {
    const banner = await renderSectionBanner({
      title: 'MUSIC & VOICE LOUNGE',
      subtitle: 'Music requests, voice Activities & Join-to-Create rooms',
      badge: 'LOUNGE GUIDE',
      accentColor: '#06B6D4',
      secondaryColor: '#8B5CF6',
    }).catch(() => null);
    if (banner) {
      files.push(new AttachmentBuilder(banner, { name: 'lounge-music-banner.png' }));
    }
  }

  const sent = await channel.send({ embeds: [musicGuideEmbed], files });
  if (perms.has(PermissionFlagsBits.ManageMessages)) {
    await sent.pin().catch(() => null);
  }
  return { status: 'posted', messageId: sent.id };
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

export async function buildSelectedModules(
  guild,
  client,
  selectedKeys = ALL_MODULE_KEYS,
  {
    hardenEveryone = true,
    syncMode = false,
    allowedFields = null,
    panelSelections = null,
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

  const validKeys = selectedKeys.filter((k) => Boolean(SETUP_MODULES[k]));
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

      const channelName = chDef.dynamicMemberName
        ? `🗺️・Members : ${guild.memberCount}`
        : chDef.name;
      const expectedType = getDefaultChannelTypeForGuild(guild, chDef);
      const acceptTypes = chDef.acceptTypes || [expectedType];

      if (!channel) {
        channel = findMatchingChannelByName(guild, chDef, acceptTypes, category.id);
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
      } else if (chDef.dynamicMemberName && channel.name !== channelName && hasManageChannelsPermission(guild)) {
        await channel.setName(channelName, 'Sync member count channel').catch(() => {});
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
          enabled: true,
          channels: { audit: nextLocks.modLogsChannelId },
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
  };
  const shouldPost = (panelKey, defaultActive) => {
    if (!panelSelections) return defaultActive;
    return panelSelections.has(panelKey);
  };
  const forcePanel = (panelKey) => Boolean(panelSelections?.has(panelKey));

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
      panelReport.rules = rulesRes?.status || null;
    }

    if (shouldPost('reactionRoles', true)) {
      const rrRes = await ensureReactionRolesPanel(guild, client, nextLocks, { force: forcePanel('reactionRoles') }).catch(() => null);
      if (rrRes?.messageId) nextLocks.selfrolesMessageId = rrRes.messageId;
      if (rrRes?.pingRoleIds) nextLocks.pingRoleIds = { ...nextLocks.pingRoleIds, ...rrRes.pingRoleIds };
      panelReport.reactionRoles = rrRes?.status || null;
    }
  }

  if (validKeys.includes('tickets') && shouldPost('ticketPanel', true)) {
    const ticketRes = await ensureTicketPanel(guild, client, nextLocks, guildConfig, { force: forcePanel('ticketPanel') }).catch(() => null);
    if (ticketRes?.messageId) nextLocks.ticketPanelMessageId = ticketRes.messageId;
    panelReport.ticketPanel = ticketRes?.status || null;
  }

  if (validKeys.includes('activity') && shouldPost('infoGuides', true)) {
    const actRes = await ensureActivityInfoPanel(guild, client, nextLocks, { force: forcePanel('infoGuides') }).catch(() => null);
    if (actRes?.messageId) nextLocks.activityInfoMessageId = actRes.messageId;
    panelReport.activityInfo = actRes?.status || null;
  }

  if (validKeys.includes('economy') && shouldPost('infoGuides', true)) {
    const ecoRes = await ensureEconomyInfoPanel(guild, client, nextLocks, { force: forcePanel('infoGuides') }).catch(() => null);
    if (ecoRes?.messageId) nextLocks.economyInfoMessageId = ecoRes.messageId;
    if (ecoRes?.wantedBoardMessageId) nextLocks.wantedBoardMessageId = ecoRes.wantedBoardMessageId;
    panelReport.economyInfo = ecoRes?.status || null;

    const pinRes = await ensureCrimeAndCasinoPinnedRules(guild, client, nextLocks, { force: forcePanel('infoGuides') }).catch(() => null);
    if (pinRes?.crimeRulesMessageId) nextLocks.crimeRulesMessageId = pinRes.crimeRulesMessageId;
    if (pinRes?.casinoRulesMessageId) nextLocks.casinoRulesMessageId = pinRes.casinoRulesMessageId;
  }

  if (validKeys.includes('lounge') && shouldPost('musicGuide', true)) {
    const musicRes = await ensureMusicGuidePanel(guild, client, nextLocks, { force: forcePanel('musicGuide') }).catch(() => null);
    if (musicRes?.messageId) nextLocks.musicGuideMessageId = musicRes.messageId;
    panelReport.musicGuide = musicRes?.status || null;
  }

  nextLocks.createdChannelIds = [...trackedChannels];
  nextLocks.createdCategoryIds = [...trackedCategories];
  nextLocks.createdRoleIds = [...trackedRoles];

  const savedLocks = await saveGuildChannelLocks(client, guild.id, nextLocks);

  return {
    success: true,
    locks: savedLocks,
    builtModules,
    roleSetupResult,
    panelReport,
    createdItems,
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
      const acceptTypes = chDef.acceptTypes || [chDef.type ?? ChannelType.GuildText];
      if (!ch) {
        ch = findMatchingChannelByName(guild, chDef, acceptTypes, category?.id || null);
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

  for (const mod of Object.values(SETUP_MODULES)) {
    if (mod.isRoleModule) continue;
    for (const chDef of mod.channels) {
      const existingId = locks[chDef.field] || locks.createdIds?.channels?.[chDef.field];
      const exists = existingId && guild.channels.cache.has(existingId);
      if (!exists) {
        missingItems.push({
          key: `ch:${chDef.field}`,
          label: `${chDef.name} (${mod.label})`.slice(0, 100),
          description: `Create under ${mod.categoryName}`.slice(0, 100),
          moduleKey: mod.key,
          field: chDef.field,
        });
      }
    }
  }

  const checkMsgExists = async (channelId, messageId) => {
    if (!channelId || !messageId) return false;
    const ch = guild.channels.cache.get(channelId);
    if (!ch?.messages?.fetch) return false;
    return Boolean(await ch.messages.fetch(messageId).catch(() => null));
  };

  const panelItems = [
    {
      key: 'rules',
      label: 'Server Rules (4-Embed Stack + Banner)',
      description: 'Post or refresh #📖・server-rules',
      posted: await checkMsgExists(locks.rulesChannelId, locks.rulesMessageId),
    },
    {
      key: 'reactionRoles',
      label: 'Reaction Roles Panel',
      description: 'Post or refresh #🪸・self-roles',
      posted: await checkMsgExists(locks.selfrolesChannelId, locks.selfrolesMessageId),
    },
    {
      key: 'ticketPanel',
      label: 'Support Ticket Modal Panel',
      description: 'Post or refresh #🎟️・support_ticket',
      posted: await checkMsgExists(locks.ticketChannelId, locks.ticketPanelMessageId),
    },
    {
      key: 'infoGuides',
      label: 'Activity, Economy, Crime & Casino Info Guides',
      description: 'Post/pin #📜・info guides, Most Wanted Board & channel pins',
      posted: Boolean(
        (await checkMsgExists(locks.activityInfoChannelId, locks.activityInfoMessageId)) &&
        (await checkMsgExists(locks.economyInfoChannelId, locks.economyInfoMessageId))
      ),
    },
    {
      key: 'musicGuide',
      label: 'Lounge Music & Voice Activities Guide',
      description: 'Post & pin #🎵・music command and Activities guide',
      posted: await checkMsgExists(locks.musicChannelId, locks.musicGuideMessageId),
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
    const updatedLocks = { ...(result.locks || {}) };
    const rulesRes = await ensureServerRulesPanel(guild, client, updatedLocks, guildConfig, { force: true }).catch(() => null);
    if (rulesRes?.messageId) updatedLocks.rulesMessageId = rulesRes.messageId;

    const rrRes = await ensureReactionRolesPanel(guild, client, updatedLocks, { force: true }).catch(() => null);
    if (rrRes?.messageId) updatedLocks.selfrolesMessageId = rrRes.messageId;
    if (rrRes?.pingRoleIds) updatedLocks.pingRoleIds = rrRes.pingRoleIds;

    const ticketRes = await ensureTicketPanel(guild, client, updatedLocks, guildConfig, { force: true }).catch(() => null);
    if (ticketRes?.messageId) updatedLocks.ticketPanelMessageId = ticketRes.messageId;

    const actRes = await ensureActivityInfoPanel(guild, client, updatedLocks, { force: true }).catch(() => null);
    if (actRes?.messageId) updatedLocks.activityInfoMessageId = actRes.messageId;

    const ecoRes = await ensureEconomyInfoPanel(guild, client, updatedLocks, { force: true }).catch(() => null);
    if (ecoRes?.messageId) updatedLocks.economyInfoMessageId = ecoRes.messageId;
    if (ecoRes?.wantedBoardMessageId) updatedLocks.wantedBoardMessageId = ecoRes.wantedBoardMessageId;

    const pinRes = await ensureCrimeAndCasinoPinnedRules(guild, client, updatedLocks, { force: true }).catch(() => null);
    if (pinRes?.crimeRulesMessageId) updatedLocks.crimeRulesMessageId = pinRes.crimeRulesMessageId;
    if (pinRes?.casinoRulesMessageId) updatedLocks.casinoRulesMessageId = pinRes.casinoRulesMessageId;

    const musicRes = await ensureMusicGuidePanel(guild, client, updatedLocks, { force: true }).catch(() => null);
    if (musicRes?.messageId) updatedLocks.musicGuideMessageId = musicRes.messageId;

    result.locks = await saveGuildChannelLocks(client, guild.id, updatedLocks);
  }

  return result;
}

function hasDetectedSetupChannels(guild) {
  if (!guild?.channels?.cache) return false;
  const markers = new Set(['serverrules', 'supportticket', 'minigames', 'bank', 'bankandwork', 'crime', 'crimeandrob', 'casino']);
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

      // Keep member counter channel accurate & deduplicated
      await scheduleSetupMemberCountUpdate(client, guild).catch(() => null);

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

  if (locks.activityInfoChannelId || locks.gamesChannelId || locks.partyChannelId) {
    const lines = [];
    if (locks.activityInfoChannelId) lines.push(`<#${locks.activityInfoChannelId}> — Read-only arcade & mini-game guide.`);
    if (locks.gamesChannelId) {
      lines.push(`<#${locks.gamesChannelId}> — \`/tictactoe\`, \`/connect4\`, \`/wordle\`, \`/memory\`, \`/rps\`, \`/guessnumber\``);
    }
    if (locks.partyChannelId) {
      lines.push(`<#${locks.partyChannelId}> — \`/trivia\`, \`/fight\`, \`/roll\``);
    }
    fields.push({ name: '🎮 Activity & Games', value: lines.join('\n'), inline: false });
  }

  if (locks.economyInfoChannelId || locks.economyChannelId || locks.crimeChannelId || locks.casinoChannelId) {
    const lines = [];
    if (locks.economyInfoChannelId) {
      lines.push(`<#${locks.economyInfoChannelId}> — Handbook & live **Most Wanted** board.`);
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
    fields.push({ name: '🎃 Economy, Crime & Casino', value: lines.join('\n'), inline: false });
  }

  if (locks.eventsChannelId || locks.giveawaysChannelId || createdChannels.eventVoiceChannelId) {
    const lines = [];
    if (locks.eventsChannelId) lines.push(`<#${locks.eventsChannelId}> — \`/poll\`, \`/countdown\``);
    if (locks.giveawaysChannelId) lines.push(`<#${locks.giveawaysChannelId}> — \`/giveaway create\`, \`/giveaway end\`, \`/giveaway reroll\``);
    if (createdChannels.eventVoiceChannelId) lines.push(`<#${createdChannels.eventVoiceChannelId}> — Event Stage / Voice room.`);
    fields.push({ name: '👑 Events & Giveaways', value: lines.join('\n'), inline: false });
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
    fields.push({ name: '🐚 Lounge (Voice, Music & Activity)', value: lines.join('\n'), inline: false });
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
