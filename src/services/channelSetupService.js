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
import {
  clearGuildChannelLocks,
  getGuildChannelLocks,
  saveGuildChannelLocks,
} from './channelLockService.js';

const MEMBER_COUNTER_COOLDOWN_MS = 6 * 60 * 1000; // 6 minutes (Discord voice rename rate-limit guard)
const memberCounterState = new Map();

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

export const SETUP_MODULES = {
  roles: {
    key: 'roles',
    label: 'Roles & Permissions',
    emoji: '🛡️',
    categoryName: 'Role Hierarchy',
    summary: 'Admin, Moderator, Support Staff, Bots & Member (non-conflicting)',
    isRoleModule: true,
    channels: [],
  },
  status: {
    key: 'status',
    label: 'Live Server Status (Top)',
    emoji: '⛩️',
    categoryName: '⛩️ Server Status',
    summary: 'Pinned at top: Members counter & Active Status voice channels',
    pinnedTop: true,
    accessMode: 'status_locked',
    channels: [
      {
        field: 'membersCounterChannelId',
        name: '🗺️・Members : 0',
        type: ChannelType.GuildVoice,
        dynamicMemberName: true,
      },
      {
        field: 'statusChannelId',
        name: '📊・Status: Active ✅',
        type: ChannelType.GuildVoice,
      },
    ],
  },
  info: {
    key: 'info',
    label: 'Information Hub',
    emoji: '🌎',
    categoryName: '🌎 | Information',
    summary: 'Read-only: welcome, rules, announcements, boosts, level & self-roles',
    accessMode: 'read_only',
    channels: [
      { field: 'welcomeChannelId', name: '👋・welcome', type: ChannelType.GuildText, topic: 'Welcome messages for new members' },
      { field: 'rulesChannelId', name: '📖・server-rules', type: ChannelType.GuildText, topic: 'Server rules and guidelines' },
      { field: 'announcementsChannelId', name: '📣・announcement', type: ChannelType.GuildText, topic: 'Important server announcements' },
      { field: 'boostsChannelId', name: '🚀・boosts', type: ChannelType.GuildText, topic: 'Server boost perks and shoutouts' },
      { field: 'levelChannelId', name: '🔥・level', type: ChannelType.GuildText, topic: 'Leveling announcements and milestones' },
      { field: 'selfRolesChannelId', name: '🪸・self-roles', type: ChannelType.GuildText, topic: 'Pick your community self-roles here' },
    ],
  },
  events: {
    key: 'events',
    label: 'Events & Giveaways',
    emoji: '👑',
    categoryName: '👑 | Events',
    summary: '🥂・event (Text) & 🫧・Event (Voice)',
    accessMode: 'public',
    channels: [
      { field: 'eventsChannelId', name: '🥂・event', type: ChannelType.GuildText, topic: 'Events, polls, countdowns & giveaways (/poll, /countdown, /gcreate)' },
      { field: 'eventVoiceChannelId', name: '🫧・Event', type: ChannelType.GuildVoice },
    ],
  },
  activity: {
    key: 'activity',
    label: 'Activity & Mini-Games',
    emoji: '🎯',
    categoryName: '🎯 | Activity Hub',
    summary: '🕹️・Mini-games & 🎲・party-&-trivia',
    accessMode: 'public',
    channels: [
      { field: 'gamesChannelId', name: '🕹️・Mini-games', type: ChannelType.GuildText, topic: 'Interactive mini-games: /tictactoe, /connect4, /blackjack, /wordle, /memory, /rps, /guessnumber, /coinflip' },
      { field: 'partyChannelId', name: '🎲・party-&-trivia', type: ChannelType.GuildText, topic: 'Party & trivia fun: /trivia, /fight, /roll' },
    ],
  },
  economy: {
    key: 'economy',
    label: 'Economy & Crime',
    emoji: '💸',
    categoryName: '💸 | Economy',
    summary: '🏦・Bank & 🦹・Crime',
    accessMode: 'public',
    channels: [
      { field: 'economyChannelId', name: '🏦・Bank', type: ChannelType.GuildText, topic: 'Economy & Banking: /balance, /work, /daily, /deposit, /withdraw, /shop, /buy, /pay, /fish, /mine, /beg' },
      { field: 'crimeChannelId', name: '🦹・Crime', type: ChannelType.GuildText, topic: 'Crime & Gambling: /crime, /rob, /gamble, /slut' },
    ],
  },
  tickets: {
    key: 'tickets',
    label: 'Ticket Support',
    emoji: '🎫',
    categoryName: '🎫 | Ticket',
    summary: '🎟️・support_ticket (public panel) & 📮・transcripts (staff-only)',
    accessMode: 'ticket_category',
    channels: [
      {
        field: 'ticketChannelId',
        name: '🎟️・support_ticket',
        type: ChannelType.GuildText,
        topic: 'Need help? Click the ticket button below to open a private support ticket.',
        channelMode: 'ticket_public',
      },
      {
        field: 'transcriptsChannelId',
        name: '📮・transcripts',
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
    summary: '📫・server-info & 📬・server-logs (Support Staff & Admins only)',
    accessMode: 'staff_private',
    channels: [
      {
        field: 'staffChannelId',
        name: '📫・server-info',
        type: ChannelType.GuildText,
        topic: 'Private staff info, setup summary, and Fallen Angel Quick-Start Guide',
        channelMode: 'staff_private',
      },
      {
        field: 'modLogsChannelId',
        name: '📬・server-logs',
        type: ChannelType.GuildText,
        topic: 'Private moderation, audit, and member join/leave logs',
        channelMode: 'staff_private',
      },
    ],
  },
};

export const ALL_MODULE_KEYS = Object.keys(SETUP_MODULES);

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
        ],
        deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.CreatePrivateThreads],
      },
    ];
    if (botId) {
      overwrites.push({
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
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
          PermissionFlagsBits.ReadMessageHistory,
        ],
      });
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

async function setupServerRoles(guild, client, { hardenEveryone = true } = {}) {
  const botMember = guild.members.me;
  if (!botMember?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return {
      ok: false,
      reason: 'missing_manage_roles',
      roles: [],
      createdRoleIds: [],
      resolvedMap: {},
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

    // Only grant permissions the bot itself holds (or is Administrator) to prevent Discord API 50013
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

  // Order newly created roles top-to-bottom right under the bot's highest role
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

  // Wire Admin / Mod / Auto-Roles into guild & welcome config when unset
  const guildConfig = await getGuildConfig(client, guild.id);
  const configUpdates = {};
  if (!guildConfig.adminRole && resolvedMap.admin?.id) {
    configUpdates.adminRole = resolvedMap.admin.id;
  }
  if (!guildConfig.modRole && resolvedMap.moderator?.id) {
    configUpdates.modRole = resolvedMap.moderator.id;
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
    everyoneHardened,
  };
}

export async function buildSelectedModules(
  guild,
  client,
  selectedKeys = ALL_MODULE_KEYS,
  { hardenEveryone = true } = {},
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

  const existingLocks = (await getGuildChannelLocks(client, guild.id)) || {};

  // Clean out any IDs that were manually deleted from Discord so we stay 100% conflict-free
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
    roleSetupResult = await setupServerRoles(guild, client, { hardenEveryone });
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
    createdIds,
    createdChannelIds: [...trackedChannels],
    createdCategoryIds: [...trackedCategories],
    createdRoleIds: [...trackedRoles],
    enforceChannels: existingLocks.enforceChannels ?? true,
  };

  const builtModules = [];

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
      const existingByName = guild.channels.cache.find(
        (ch) => ch.type === ChannelType.GuildCategory && ch.name === mod.categoryName,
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

      if (!channel) {
        const mode = chDef.channelMode || mod.accessMode;
        const chOverwrites =
          mode && mode !== 'public' && mode !== 'ticket_category'
            ? buildOverwritesForMode(mode, guild, guildConfig, client?.user?.id, resolvedRolesMap)
            : undefined;

        channel = await guild.channels.create({
          name: channelName,
          type: chDef.type ?? ChannelType.GuildText,
          parent: category.id,
          topic: chDef.type === ChannelType.GuildText ? chDef.topic : undefined,
          permissionOverwrites: chOverwrites,
          reason: `FallenAngel Modular Setup (${mod.label})`,
        });
        trackedChannels.add(channel.id);
      }

      if (chDef.field in nextLocks) {
        nextLocks[chDef.field] = channel.id;
      }
      createdIds.channels[chDef.field] = channel.id;
      moduleChannels.push(channel.id);
    }

    builtModules.push({ key, label: mod.label, categoryId: category.id, channelIds: moduleChannels });
  }

  // Auto-wire Welcome channel if Info module created 👋・welcome and welcomeChannelId isn't set
  const welcomeChId = createdIds.channels.welcomeChannelId;
  if (validKeys.includes('info') && welcomeChId) {
    try {
      const currentWelcome = await getWelcomeConfig(client, guild.id);
      if (!currentWelcome?.channelId) {
        await updateWelcomeConfig(client, guild.id, {
          enabled: true,
          channelId: welcomeChId,
        });
      }
    } catch (error) {
      logger.debug(`Could not wire welcome channel in guild ${guild.id}:`, error?.message || error);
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

  nextLocks.createdChannelIds = [...trackedChannels];
  nextLocks.createdCategoryIds = [...trackedCategories];
  nextLocks.createdRoleIds = [...trackedRoles];

  const savedLocks = await saveGuildChannelLocks(client, guild.id, nextLocks);

  return {
    success: true,
    locks: savedLocks,
    builtModules,
    roleSetupResult,
  };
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
        if (!role) continue; // Already manually deleted (10011-safe)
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
          // Owner manually deleted the counter channel: clean up DB silently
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

  if (createdChannels.welcomeChannelId || createdChannels.rulesChannelId) {
    const infoMentions = [
      createdChannels.welcomeChannelId,
      createdChannels.rulesChannelId,
      createdChannels.announcementsChannelId,
      createdChannels.boostsChannelId,
      createdChannels.levelChannelId,
      createdChannels.selfRolesChannelId,
    ]
      .filter(Boolean)
      .map((id) => `<#${id}>`)
      .join(' · ');
    if (infoMentions) {
      fields.push({ name: '🌎 Information (Read-Only)', value: infoMentions, inline: false });
    }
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
      lines.push(`<#${locks.crimeChannelId}> — \`/crime\`, \`/rob\`, \`/gamble\`, \`/slut\``);
    }
    fields.push({ name: '💸 Economy & Crime', value: lines.join('\n'), inline: false });
  }

  if (locks.eventsChannelId || createdChannels.eventVoiceChannelId) {
    const lines = [];
    if (locks.eventsChannelId) lines.push(`<#${locks.eventsChannelId}> — \`/poll\`, \`/countdown\`, \`/gcreate\`, \`/gend\``);
    if (createdChannels.eventVoiceChannelId) lines.push(`<#${createdChannels.eventVoiceChannelId}> — Event stage voice room.`);
    fields.push({ name: '👑 Events', value: lines.join('\n'), inline: false });
  }

  if (locks.ticketChannelId || locks.transcriptsChannelId || locks.staffChannelId || locks.modLogsChannelId) {
    const lines = [];
    if (locks.ticketChannelId) lines.push(`<#${locks.ticketChannelId}> — Run \`/ticket setup\` here to post the ticket button.`);
    if (locks.transcriptsChannelId) lines.push(`<#${locks.transcriptsChannelId}> — Strictly private transcripts (Support Staff & Admins only).`);
    if (locks.staffChannelId) lines.push(`<#${locks.staffChannelId}> — Private staff/admin info room.`);
    if (locks.modLogsChannelId) lines.push(`<#${locks.modLogsChannelId}> — Private audit & member join/leave logs.`);
    fields.push({ name: '🎫 Tickets & 📜 Logs', value: lines.join('\n'), inline: false });
  }

  fields.push(
    {
      name: '🔒 Channel Locks & Cleanup',
      value: [
        '• Wrong-channel notices are sent privately (`ephemeral`) so chats stay spotless.',
        '• Toggle locks anytime: `/setup locks enabled:false` or `true`.',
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
    guild.systemChannel,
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

function buildWizardEmbed(guild, selectedKeys, hardenEveryone) {
  const selectedSet = new Set(selectedKeys);
  const fields = ALL_MODULE_KEYS.map((key) => {
    const mod = SETUP_MODULES[key];
    const active = selectedSet.has(key);
    return {
      name: `${active ? '✅' : '⬜'} ${mod.emoji} ${mod.label}`,
      value: `${mod.isRoleModule ? 'Creates' : `Category: **${mod.categoryName}**`}\n${mod.summary}`,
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

  return createGameEmbed({
    title: `🛠️ Fallen Angel Setup Wizard — ${guild.name}`,
    description: [
      'Choose which roles, categories, and channels Fallen Angel should set up.',
      '**Already have roles or channels?** Uncheck any module below before clicking **Build Selected Setup**.',
    ].join('\n\n'),
    color: 'primary',
    fields,
    footer: 'Wizard expires after 5 minutes of inactivity.',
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

export async function runInteractiveSetupWizard({ guild, client, interaction = null, messageTarget = null }) {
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

  let selectedKeys = [...ALL_MODULE_KEYS];
  let hardenEveryone = true;
  let finished = false;
  let wizardMessage = null;

  const initialPayload = {
    embeds: [buildWizardEmbed(guild, selectedKeys, hardenEveryone)],
    components: buildWizardComponents(selectedKeys, hardenEveryone, false),
  };

  if (interaction) {
    wizardMessage = await interaction.editReply(initialPayload);
    if (!wizardMessage?.createMessageComponentCollector && typeof interaction.fetchReply === 'function') {
      wizardMessage = await interaction.fetchReply().catch(() => null);
    }
  } else if (messageTarget) {
    wizardMessage = await messageTarget.send(initialPayload).catch(() => null);
  }

  if (!wizardMessage?.createMessageComponentCollector) {
    return;
  }

  const collector = wizardMessage.createMessageComponentCollector({
    filter: (i) => i.customId.startsWith('setup_wizard_'),
    idle: 300_000,
    time: 600_000,
  });

  collector.on('collect', async (i) => {
    try {
      if (finished) return;

      const member = await guild.members.fetch(i.user.id).catch(() => null);
      const isAdmin =
        i.user.id === guild.ownerId ||
        Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator)) ||
        Boolean(member?.permissions?.has(PermissionFlagsBits.ManageGuild));

      if (!isAdmin) {
        await i.reply({
          content: 'Only server administrators can configure the Fallen Angel setup wizard.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (i.customId === 'setup_wizard_select') {
        selectedKeys = ALL_MODULE_KEYS.filter((k) => i.values.includes(k));
        await i.update({
          embeds: [buildWizardEmbed(guild, selectedKeys, hardenEveryone)],
          components: buildWizardComponents(selectedKeys, hardenEveryone, false),
        });
        return;
      }

      if (i.customId === 'setup_wizard_everyone') {
        hardenEveryone = !hardenEveryone;
        await i.update({
          embeds: [buildWizardEmbed(guild, selectedKeys, hardenEveryone)],
          components: buildWizardComponents(selectedKeys, hardenEveryone, false),
        });
        return;
      }

      if (i.customId === 'setup_wizard_all') {
        selectedKeys = [...ALL_MODULE_KEYS];
        await i.update({
          embeds: [buildWizardEmbed(guild, selectedKeys, hardenEveryone)],
          components: buildWizardComponents(selectedKeys, hardenEveryone, false),
        });
        return;
      }

      if (i.customId === 'setup_wizard_cancel') {
        finished = true;
        await i.update({
          embeds: [
            createGameEmbed({
              title: 'Setup Wizard Cancelled',
              description: 'No roles, categories, or channels were modified. Run `/setup wizard` anytime to start again.',
              color: 'secondary',
            }),
          ],
          components: disableRows(buildWizardComponents(selectedKeys, hardenEveryone, true)),
        });
        collector.stop('cancelled');
        return;
      }

      if (i.customId === 'setup_wizard_build') {
        finished = true;
        await i.deferUpdate();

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
            description: 'Selected modules were built and persisted to PostgreSQL (channel locks enabled).',
            color: 'success',
            fields: summaryFields,
          }),
        ];

        if (buildResult.roleSetupResult) {
          replyEmbeds.push(buildRoleAnnouncementEmbed(buildResult.roleSetupResult));
        }

        await i.editReply({
          embeds: replyEmbeds,
          components: disableRows(buildWizardComponents(selectedKeys, hardenEveryone, true)),
        });

        if (!guideChannelId) {
          await i.followUp({
            embeds: [buildQuickStartGuideEmbed(buildResult.locks)],
            flags: MessageFlags.Ephemeral,
          }).catch(() => {});
        }

        collector.stop('built');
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
  const botMember = guild.members?.me;

  if (botMember) {
    const candidates = [
      guild.systemChannel,
      ...guild.channels.cache
        .filter((ch) => ch.type === ChannelType.GuildText)
        .values(),
    ].filter(Boolean);

    for (const ch of candidates) {
      const perms = ch.permissionsFor(botMember);
      if (perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        return ch;
      }
    }
  }

  try {
    const owner = await guild.fetchOwner();
    return owner || null;
  } catch {
    return null;
  }
}
