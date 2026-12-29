import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  PermissionsBitField,
  StringSelectMenuBuilder,
} from 'discord.js';
import { createGameEmbed, disableRows } from '../commands/Fun/modules/gameUtils.js';
import { logger } from '../utils/logger.js';
import { getGuildConfig, updateGuildConfig } from './config/guildConfig.js';
import { getWelcomeConfig, updateWelcomeConfig } from '../utils/database.js';
import { getReactionRoleKey } from '../utils/database/keys.js';
import { pgDb } from '../utils/postgresDatabase.js';
import {
  clearGuildChannelLocks,
  getGuildChannelLocks,
  saveGuildChannelLocks,
} from './channelLockService.js';

export const CURRENT_SETUP_VERSION = 2;

const MEMBER_COUNTER_COOLDOWN_MS = 6 * 60 * 1000; // 6 minutes (Discord voice rename rate-limit guard)
const memberCounterState = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
    color: '#E74C3C',
    hoist: true,
    permissions: [PermissionFlagsBits.Administrator],
    summary: 'Administrator (full server control)',
  },
  {
    key: 'moderator',
    name: 'Moderator',
    color: '#9B59B6',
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
    color: '#1ABC9C',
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
    color: '#3498DB',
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
  { key: 'codes', name: 'Codes Ping', emoji: '📝', color: '#5865F2' },
  { key: 'giveaway', name: 'Giveaway Ping', emoji: '🎉', color: '#EB459E' },
  { key: 'polls', name: 'Polls Ping', emoji: '💈', color: '#F1C40F' },
  { key: 'event', name: 'Event Ping', emoji: '🥂', color: '#1ABC9C' },
  { key: 'content', name: 'Content Ping', emoji: '📹', color: '#E67E22' },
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
    summary: '🥂・event, 🎀・giveaway & 🫧・Event (Voice)',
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
        type: ChannelType.GuildVoice,
      },
    ],
  },
  activity: {
    key: 'activity',
    label: 'Activity & Mini-Games',
    emoji: '🎯',
    categoryName: '🎯 | Activity Hub',
    aliases: ['activityhub'],
    summary: '🕹️・Mini-games & 🎲・party-&-trivia',
    accessMode: 'public',
    channels: [
      {
        field: 'gamesChannelId',
        name: '🕹️・Mini-games',
        aliases: ['minigames', 'games'],
        type: ChannelType.GuildText,
        topic: 'Interactive mini-games: /tictactoe, /connect4, /blackjack, /wordle, /memory, /rps, /guessnumber, /coinflip',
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
    label: 'Economy & Crime',
    emoji: '💸',
    categoryName: '💸 | Economy',
    aliases: ['economy'],
    summary: '💰・bank-and-work & 🔫・crime-and-rob',
    accessMode: 'public',
    channels: [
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
        topic: 'Crime & Gambling: /crime, /rob, /gamble, /slots, /bet',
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

function findMatchingChannelByName(guild, def, expectedType, preferredParentId = null) {
  const candidates = new Set([
    normalizeSetupName(def.name),
    ...(Array.isArray(def.aliases) ? def.aliases.map((a) => normalizeSetupName(a)) : []),
  ]);
  const matches = [];
  for (const ch of guild.channels.cache.values()) {
    if (ch.type !== expectedType) continue;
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
        color: def.color,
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
        color: def.color,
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
        color: item.color ?? 0x2B2D31,
        fields: item.fields || [],
        footer: item.footer || null,
      })
    );
  }

  const embed1 = createGameEmbed({
    title: '🚨 Follow Roblox & Discord Terms of Service',
    description: 'All members are required to follow both the Roblox and Discord Terms of Service.',
    color: 0xED4245,
  });

  const embed2 = createGameEmbed({
    title: '💬 Chat Rules',
    color: 0x2B2D31,
    description: [
      '1. **🤝 Be Respectful** — Treat everyone with basic respect. No harassment, bullying, hate speech, or personal attacks.',
      '2. **🔒 Privacy & Personal Information** — Do not share your own or anyone else\'s personal information, including addresses, phone numbers, private conversations, or sensitive data.',
      '3. **📣 Advertising** — Do not promote servers, social media, products, services, or Roblox games without permission.',
      '4. **⚖️ Respect & Conduct** — Harassment, discrimination, racism, sexism, and hateful behavior are not tolerated.',
      '5. **🚫 No NSFW Content** — Keep all content safe for work. Sexual, graphic, or inappropriate content is prohibited.',
      '6. **📢 No Spamming** — Do not spam messages, emojis, GIFs, pings, or channels.',
      '7. **🛡️ No Scamming** — Scams, fake giveaways, phishing links, account selling, and attempts to steal accounts are strictly prohibited.',
    ].join('\n\n'),
  });

  const embed3 = createGameEmbed({
    title: '📂 Channel Rules',
    color: 0x2B2D31,
    description: [
      '• **Use Channels Correctly** — Post content in the correct channels and follow channel topics.',
      '• **🎭 No Impersonation** — Do not impersonate staff, developers, creators, or other members.',
      '• **🔨 Listen to Staff** — Follow reasonable staff instructions. If you disagree with a moderation decision, open a ticket instead of arguing publicly.',
      '• **⚠️ No Excessive Toxicity** — Friendly banter is allowed, but excessive toxicity, drama, and intentionally provoking arguments are not.',
      '• **🎮 Have Fun** — Enjoy the server, make friends, and contribute positively to the community.',
    ].join('\n\n'),
  });

  const embed4 = createGameEmbed({
    title: '⚖️ Punishment & Moderation',
    color: 0xF59E0B,
    description: [
      '**Punishment Escalation:**',
      '`1st Offense: Warning`',
      '`2nd Offense: Mute / Timeout`',
      '`3rd Offense: Temporary Ban`',
      '`4th Offense: Permanent Ban`',
      '`━━━━━━━━━━━━━━━━━━━━`',
      '',
      '**📌 Important:** Punishments may vary depending on the severity of the violation, previous offenses, and the circumstances. Severe violations may result in immediate action without a prior warning. If you believe a moderation decision was unfair, please open a ticket for review.',
      '',
      '**🤝 Thank You for Being Part of Our Community:** Respect others, follow the rules, and help us build a welcoming and enjoyable server for everyone.',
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
  const sent = await channel.send({ embeds });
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

  const lines = entries.map((entry) => `${entry.emoji} = <@&${entry.roleId}>`);
  const rolesEmbed = createGameEmbed({
    title: 'Roles',
    description: lines.join('\n\n'),
    color: 0x2B2D31,
  });

  const sent = await channel.send({
    content: '**Reaction Roles**',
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
    title: tpl.title || 'Support Ticket',
    description: tpl.description || 'Need help with something? For Roles, Problems with the server, or feeling a bit confused —\nOpen a ticket for roles or any issue and our team will be happy to help you out!',
    color: 0x2ECC71,
    footer: tpl.footer || 'Fallen Angel • Ticketing without clutter',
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

export async function buildSelectedModules(
  guild,
  client,
  selectedKeys = ALL_MODULE_KEYS,
  { hardenEveryone = true, syncMode = false } = {},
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
    rulesMessageId: existingLocks.rulesMessageId || null,
    selfrolesMessageId: existingLocks.selfrolesMessageId || null,
    ticketPanelMessageId: existingLocks.ticketPanelMessageId || null,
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

  const builtModules = [];
  const createdItems = [];

  for (const key of validKeys) {
    const mod = SETUP_MODULES[key];
    if (mod.isRoleModule) continue;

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
      } else {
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
      const expectedType = chDef.type ?? ChannelType.GuildText;

      if (!channel) {
        channel = findMatchingChannelByName(guild, chDef, expectedType, category.id);
      }

      if (!channel) {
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

  // Auto-post missing pre-populated panels (Rules, Reaction Roles, Ticket Modal Panel)
  const panelReport = { rules: null, reactionRoles: null, ticketPanel: null };

  if (validKeys.includes('info')) {
    const rulesRes = await ensureServerRulesPanel(guild, client, nextLocks, guildConfig).catch(() => null);
    if (rulesRes?.messageId) nextLocks.rulesMessageId = rulesRes.messageId;
    panelReport.rules = rulesRes?.status || null;

    const rrRes = await ensureReactionRolesPanel(guild, client, nextLocks).catch(() => null);
    if (rrRes?.messageId) nextLocks.selfrolesMessageId = rrRes.messageId;
    if (rrRes?.pingRoleIds) nextLocks.pingRoleIds = { ...nextLocks.pingRoleIds, ...rrRes.pingRoleIds };
    panelReport.reactionRoles = rrRes?.status || null;
  }

  if (validKeys.includes('tickets')) {
    const ticketRes = await ensureTicketPanel(guild, client, nextLocks, guildConfig).catch(() => null);
    if (ticketRes?.messageId) nextLocks.ticketPanelMessageId = ticketRes.messageId;
    panelReport.ticketPanel = ticketRes?.status || null;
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

    result.locks = await saveGuildChannelLocks(client, guild.id, updatedLocks);
  }

  return result;
}

function hasDetectedSetupChannels(guild) {
  if (!guild?.channels?.cache) return false;
  const markers = new Set(['serverrules', 'supportticket', 'minigames', 'bank', 'bankandwork', 'crime', 'crimeandrob']);
  let hits = 0;
  for (const ch of guild.channels.cache.values()) {
    if (markers.has(normalizeSetupName(ch.name))) {
      hits += 1;
      if (hits >= 2) return true;
    }
  }
  return false;
}

async function sendOwnerAutoSyncSummaryDm(client, guild, existingLocks, syncResult) {
  try {
    const owner = await guild.fetchOwner().catch(() => null);
    if (!owner) return null;

    const dmChannel = await owner.createDM().catch(() => null);
    if (!dmChannel) return null;

    // Delete any previous Setup / Auto-Sync DM so the owner only sees the latest clean summary
    await cleanupPreviousSetupMessage(client, existingLocks);

    const createdRoles = (syncResult.roleSetupResult?.roles || [])
      .filter((r) => r.status === 'created')
      .map((r) => `• **${r.name}** (<@&${r.id}>)`);

    const panelLines = [];
    if (syncResult.panelReport?.rules === 'posted') panelLines.push('• **Server Rules** posted in `#📖・server-rules`');
    if (syncResult.panelReport?.reactionRoles === 'posted') panelLines.push('• **Reaction Roles** posted in `#🪸・self-roles`');
    if (syncResult.panelReport?.ticketPanel === 'posted') panelLines.push('• **Ticket Modal Panel** posted in `#🎟️・support_ticket`');

    const createdChannelsList = (syncResult.createdItems || []).map((item) => `• ${item}`);

    const fields = [];
    if (createdChannelsList.length > 0) {
      fields.push({
        name: '✨ Newly Added Channels & Categories',
        value: createdChannelsList.slice(0, 12).join('\n') + '\n\u200B',
        inline: false,
      });
    } else {
      fields.push({
        name: '🔗 Existing Channels Linked',
        value: 'All existing categories and channels were detected by name and linked without duplicating anything.\n\u200B',
        inline: false,
      });
    }

    if (createdRoles.length > 0) {
      fields.push({
        name: '🛡️ Newly Created Roles',
        value: createdRoles.slice(0, 12).join('\n') + '\n\u200B',
        inline: false,
      });
    }

    if (panelLines.length > 0) {
      fields.push({
        name: '📌 Auto-Posted Panels',
        value: panelLines.join('\n') + '\n\u200B',
        inline: false,
      });
    }

    const embed = createGameEmbed({
      title: `🔄 Auto-Sync Complete — ${guild.name}`,
      description: [
        `Fallen Angel started up and automatically synced **${guild.name}** to Setup **v${CURRENT_SETUP_VERSION}**.`,
        '━━━━━━━━━━━━━━━━━━━━',
        'Existing channels, categories, and roles were **never duplicated** — only missing additions or panels were synced.',
        '━━━━━━━━━━━━━━━━━━━━',
      ].join('\n\n'),
      color: 'success',
      fields,
      footer: `Setup v${CURRENT_SETUP_VERSION} • Use the buttons below to customize or unlink anytime`,
    });

    const actionRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`autosync_customize:${guild.id}`)
        .setLabel('Customize Setup')
        .setEmoji('🛠️')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`autosync_remove:${guild.id}`)
        .setLabel('Unlink Setup')
        .setEmoji('🧹')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`autosync_dismiss:${guild.id}`)
        .setLabel('Dismiss')
        .setEmoji('✖️')
        .setStyle(ButtonStyle.Danger),
    );

    const dmMsg = await dmChannel.send({ embeds: [embed], components: [actionRow] }).catch(() => null);
    if (!dmMsg) return null;

    return { dmMessageId: dmMsg.id, dmChannelId: dmMsg.channelId };
  } catch (error) {
    logger.debug(`Could not send Auto-Sync Summary DM for guild ${guild?.id}:`, error?.message || error);
    return null;
  }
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
      // Pre-warm guildConfig & guildChannelLocks caches so slash commands respond in <50ms
      await getGuildConfig(client, guild.id).catch(() => null);
      const existing = await getGuildChannelLocks(client, guild.id);
      const prevVersion = existing ? (Number(existing.lastSyncedVersion) || 0) : 0;
      const detectedExisting = !existing && hasDetectedSetupChannels(guild);

      if (!existing && !detectedExisting) {
        continue;
      }

      const needsVersionSync = prevVersion < CURRENT_SETUP_VERSION;
      const needsGiveaway = !existing?.giveawaysChannelId;
      const needsPingRoles = !existing?.pingRoleIds || Object.keys(existing.pingRoleIds).length < PING_ROLE_DEFINITIONS.length;
      const needsPanels = !existing?.rulesMessageId || !existing?.selfrolesMessageId || !existing?.ticketPanelMessageId;

      if (!detectedExisting && !needsVersionSync && !needsGiveaway && !needsPingRoles && !needsPanels) {
        continue;
      }

      const res = await syncGuildSetup(guild, client);
      if (!res?.success) {
        continue;
      }

      summary.synced += 1;
      const didPostPanel =
        res.panelReport?.rules === 'posted' ||
        res.panelReport?.reactionRoles === 'posted' ||
        res.panelReport?.ticketPanel === 'posted';
      if (didPostPanel) {
        summary.panelsPosted += 1;
      }

      const createdRoleCount = (res.roleSetupResult?.roles || []).filter((r) => r.status === 'created').length;
      const hasChanges =
        needsVersionSync ||
        (res.createdItems?.length || 0) > 0 ||
        createdRoleCount > 0 ||
        didPostPanel;

      if (hasChanges) {
        const dmRef = await sendOwnerAutoSyncSummaryDm(client, guild, existing || res.locks, res);
        if (dmRef) {
          summary.dmsSent += 1;
          await saveGuildChannelLocks(client, guild.id, {
            ...(res.locks || {}),
            lastSyncedVersion: CURRENT_SETUP_VERSION,
            lastSetupDmId: dmRef.dmMessageId,
            lastSetupChannelId: dmRef.dmChannelId,
          }).catch(() => null);
        }
      }
    } catch (error) {
      summary.errors += 1;
      logger.warn(`Startup setup sync failed for guild ${guild.id}:`, error?.message || error);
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
 * 6-minute per-guild debounce/rate-limit guard and silent 10003 cleanup.
 */
export async function scheduleSetupMemberCountUpdate(client, guild) {
  if (!guild?.id) return;

  const locks = await getGuildChannelLocks(client, guild.id);
  const channelId = locks?.membersCounterChannelId;
  if (!channelId) return;

  const performRename = async () => {
    const state = memberCounterState.get(guild.id) || { lastUpdatedAt: 0, timer: null };
    state.timer = null;
    memberCounterState.set(guild.id, state);

    const latestLocks = await getGuildChannelLocks(client, guild.id);
    const targetChannelId = latestLocks?.membersCounterChannelId;
    if (!targetChannelId) return;

    let channel = guild.channels.cache.get(targetChannelId);
    if (!channel) {
      try {
        channel = await guild.channels.fetch(targetChannelId);
      } catch (err) {
        if (err?.code === 10003) {
          await saveGuildChannelLocks(client, guild.id, {
            ...latestLocks,
            membersCounterChannelId: null,
            createdChannelIds: (latestLocks.createdChannelIds || []).filter((id) => id !== targetChannelId),
          }).catch(() => {});
          return;
        }
        return;
      }
    }

    if (!channel) {
      await saveGuildChannelLocks(client, guild.id, {
        ...latestLocks,
        membersCounterChannelId: null,
        createdChannelIds: (latestLocks.createdChannelIds || []).filter((id) => id !== targetChannelId),
      }).catch(() => {});
      return;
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
          createdChannelIds: (latestLocks.createdChannelIds || []).filter((id) => id !== targetChannelId),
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
      color: 'warning',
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
    color: 'info',
    fields,
  });
}

export function buildQuickStartGuideEmbed(locks) {
  const fields = [];
  const createdChannels = locks?.createdIds?.channels || {};

  if (locks.membersCounterChannelId || locks.statusChannelId) {
    const lines = [];
    if (locks.membersCounterChannelId) lines.push(`<#${locks.membersCounterChannelId}> — Auto-updates member count (6m rate-limit guard).`);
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

  if (locks.gamesChannelId || locks.partyChannelId) {
    const lines = [];
    if (locks.gamesChannelId) {
      lines.push(`<#${locks.gamesChannelId}> — \`/tictactoe\`, \`/connect4\`, \`/blackjack\`, \`/wordle\`, \`/memory\`, \`/rps\`, \`/guessnumber\`, \`/coinflip\``);
    }
    if (locks.partyChannelId) {
      lines.push(`<#${locks.partyChannelId}> — \`/trivia\`, \`/fight\`, \`/roll\``);
    }
    fields.push({ name: '🎯 Activity Hub', value: lines.join('\n'), inline: false });
  }

  if (locks.economyChannelId || locks.crimeChannelId) {
    const lines = [];
    if (locks.economyChannelId) {
      lines.push(`<#${locks.economyChannelId}> — \`/balance\`, \`/work\`, \`/daily\`, \`/deposit\`, \`/withdraw\`, \`/shop\`, \`/buy\`, \`/pay\`, \`/fish\`, \`/mine\`, \`/beg\``);
    }
    if (locks.crimeChannelId) {
      lines.push(`<#${locks.crimeChannelId}> — \`/crime\`, \`/rob\`, \`/gamble\`, \`/slots\`, \`/bet\``);
    }
    fields.push({ name: '💸 Economy & Crime', value: lines.join('\n'), inline: false });
  }

  if (locks.eventsChannelId || locks.giveawaysChannelId || createdChannels.eventVoiceChannelId) {
    const lines = [];
    if (locks.eventsChannelId) lines.push(`<#${locks.eventsChannelId}> — \`/poll\`, \`/countdown\``);
    if (locks.giveawaysChannelId) lines.push(`<#${locks.giveawaysChannelId}> — \`/giveaway create\`, \`/giveaway end\`, \`/giveaway reroll\``);
    if (createdChannels.eventVoiceChannelId) lines.push(`<#${createdChannels.eventVoiceChannelId}> — Event stage voice room.`);
    fields.push({ name: '👑 Events & Giveaways', value: lines.join('\n'), inline: false });
  }

  if (locks.ticketChannelId || locks.transcriptsChannelId || locks.staffChannelId || locks.modLogsChannelId) {
    const lines = [];
    if (locks.ticketChannelId) lines.push(`<#${locks.ticketChannelId}> — Modal ticket panel auto-posted here!`);
    if (locks.transcriptsChannelId) lines.push(`<#${locks.transcriptsChannelId}> — Strictly private transcripts (Support Staff & Admins only).`);
    if (locks.staffChannelId) lines.push(`<#${locks.staffChannelId}> — Private staff/admin info room.`);
    if (locks.modLogsChannelId) lines.push(`<#${locks.modLogsChannelId}> — Private audit & member join/leave logs.`);
    fields.push({ name: '🎫 Tickets & 📜 Logs', value: lines.join('\n'), inline: false });
  }

  fields.push(
    {
      name: '🔒 Channel Locks & Sync',
      value: [
        '• Wrong-channel notices are sent privately (`ephemeral`) so chats stay spotless.',
        '• Toggle locks anytime: `/setup locks enabled:false` or `true`.',
        '• Sync missing channels/panels without duplicating: `/setup sync`.',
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
    description: 'Your server setup is ready! Everything created by Fallen Angel is tracked in PostgreSQL and never conflicts with your existing roles or channels.',
    color: 'primary',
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
