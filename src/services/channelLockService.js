import { PermissionFlagsBits } from 'discord.js';
import { pgDb } from '../utils/postgresDatabase.js';
import { createGameEmbed } from '../commands/Fun/modules/gameUtils.js';
import { logger } from '../utils/logger.js';

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 2000;
const lockCache = new Map();

export const ECONOMY_LOCKED_COMMANDS = new Set([
  'balance',
  'bank',
  'beg',
  'buy',
  'daily',
  'deposit',
  'eleaderboard',
  'fish',
  'inventory',
  'mine',
  'pay',
  'shop',
  'withdraw',
  'work',
]);

export const CRIME_LOCKED_COMMANDS = new Set([
  'crime',
  'rob',
  'bail',
  'bet',
]);

export const CASINO_LOCKED_COMMANDS = new Set([
  'blackjack',
  'gamble',
  'coinflip',
  'roulette',
  'slots',
  'mines',
]);

export const GAMES_LOCKED_COMMANDS = new Set([
  'tictactoe',
  'connect4',
  'wordle',
  'memory',
  'rps',
  'guessnumber',
]);

export const PUZZLE_LOCKED_COMMANDS = new Set([
  'puzzle',
]);

export const PARTY_LOCKED_COMMANDS = new Set([
  'trivia',
  'fight',
  'roll',
]);

export const LEVEL_LOCKED_COMMANDS = new Set([
  'rank',
  'leaderboard',
  'level',
]);

export const EVENTS_LOCKED_COMMANDS = new Set([
  'poll',
  'countdown',
]);

export const GIVEAWAYS_LOCKED_COMMANDS = new Set([
  'giveaway',
  'gcreate',
  'gend',
  'gdelete',
  'greroll',
]);

export const MUSIC_LOCKED_COMMANDS = new Set([
  'play',
  'music',
  'join',
  'queue',
  'nowplaying',
]);

export const MODERATION_LOCKED_COMMANDS = new Set([
  'ban',
  'cases',
  'dm',
  'kick',
  'lock',
  'massban',
  'masskick',
  'purge',
  'role',
  'say',
  'timeout',
  'unban',
  'unlock',
  'untimeout',
  'usernotes',
  'warnings',
  'warn',
]);

export function getRequiredChannelType(commandName) {
  const normalized = String(commandName || '').trim().toLowerCase();
  if (!normalized) return null;
  if (ECONOMY_LOCKED_COMMANDS.has(normalized)) return 'economy';
  if (CRIME_LOCKED_COMMANDS.has(normalized)) return 'crime';
  if (CASINO_LOCKED_COMMANDS.has(normalized)) return 'casino';
  if (GAMES_LOCKED_COMMANDS.has(normalized)) return 'games';
  if (PUZZLE_LOCKED_COMMANDS.has(normalized)) return 'puzzle';
  if (PARTY_LOCKED_COMMANDS.has(normalized)) return 'party';
  if (LEVEL_LOCKED_COMMANDS.has(normalized)) return 'level';
  if (EVENTS_LOCKED_COMMANDS.has(normalized)) return 'events';
  if (GIVEAWAYS_LOCKED_COMMANDS.has(normalized)) return 'giveaways';
  if (MUSIC_LOCKED_COMMANDS.has(normalized)) return 'music';
  if (MODERATION_LOCKED_COMMANDS.has(normalized)) return 'moderation';
  return null;
}

function isModeratorOrAdmin(member, guildConfig = null) {
  if (!member) return false;
  if (member.guild?.ownerId && member.id === member.guild.ownerId) return true;
  if (
    member.permissions?.has(PermissionFlagsBits.Administrator) ||
    member.permissions?.has(PermissionFlagsBits.ManageGuild) ||
    member.permissions?.has(PermissionFlagsBits.ModerateMembers) ||
    member.permissions?.has(PermissionFlagsBits.KickMembers) ||
    member.permissions?.has(PermissionFlagsBits.BanMembers) ||
    member.permissions?.has(PermissionFlagsBits.ManageRoles)
  ) {
    return true;
  }
  if (guildConfig?.adminRole && member.roles?.cache?.has(guildConfig.adminRole)) return true;
  if (guildConfig?.modRole && member.roles?.cache?.has(guildConfig.modRole)) return true;
  return Boolean(
    member.roles?.cache?.some((r) => {
      const lower = r.name.toLowerCase();
      return lower === 'admin' || lower === 'moderator';
    }),
  );
}

function getFallbackKey(guildId) {
  return `guild:${guildId}:channel_locks`;
}

function setCachedLock(guildId, value) {
  if (!guildId) return;
  if (lockCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = lockCache.keys().next().value;
    if (oldestKey) lockCache.delete(oldestKey);
  }
  lockCache.set(guildId, {
    value: value ?? null,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function getCachedLock(guildId) {
  const entry = lockCache.get(guildId);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    lockCache.delete(guildId);
    return undefined;
  }
  return entry.value;
}

export function invalidateGuildChannelLockCache(guildId) {
  if (guildId) {
    lockCache.delete(guildId);
  }
}

export async function getGuildChannelLocks(client, guildId) {
  if (!guildId) return null;

  const cached = getCachedLock(guildId);
  if (cached !== undefined) {
    return cached;
  }

  let record = null;
  try {
    if (pgDb.isAvailable()) {
      record = await pgDb.getGuildChannelLocks(guildId);
    } else if (client?.db?.get) {
      record = await client.db.get(getFallbackKey(guildId), null);
    }
  } catch (error) {
    logger.warn(`Failed to read channel locks for guild ${guildId}:`, error?.message || error);
  }

  setCachedLock(guildId, record || null);
  return record || null;
}

export async function saveGuildChannelLocks(client, guildId, lockData) {
  if (!guildId) return null;

  let saved = null;
  if (pgDb.isAvailable()) {
    saved = await pgDb.upsertGuildChannelLocks(guildId, lockData);
  } else if (client?.db?.set) {
    saved = {
      guildId,
      categoryId: lockData.categoryId ?? null,
      economyChannelId: lockData.economyChannelId ?? null,
      crimeChannelId: lockData.crimeChannelId ?? null,
      gamesChannelId: lockData.gamesChannelId ?? null,
      puzzleChannelId: lockData.puzzleChannelId ?? null,
      partyChannelId: lockData.partyChannelId ?? null,
      eventsChannelId: lockData.eventsChannelId ?? null,
      giveawaysChannelId: lockData.giveawaysChannelId ?? null,
      ticketChannelId: lockData.ticketChannelId ?? null,
      transcriptsChannelId: lockData.transcriptsChannelId ?? null,
      staffChannelId: lockData.staffChannelId ?? null,
      modLogsChannelId: lockData.modLogsChannelId ?? null,
      memberLogsChannelId: lockData.memberLogsChannelId ?? null,
      membersCounterChannelId: lockData.membersCounterChannelId ?? null,
      statusChannelId: lockData.statusChannelId ?? null,
      welcomeChannelId: lockData.welcomeChannelId ?? null,
      rulesChannelId: lockData.rulesChannelId ?? null,
      boostsChannelId: lockData.boostsChannelId ?? null,
      levelChannelId: lockData.levelChannelId ?? null,
      selfrolesChannelId: lockData.selfrolesChannelId ?? null,
      birthdaysChannelId: lockData.birthdaysChannelId ?? null,
      activityInfoChannelId: lockData.activityInfoChannelId ?? null,
      economyInfoChannelId: lockData.economyInfoChannelId ?? null,
      casinoChannelId: lockData.casinoChannelId ?? null,
      musicChannelId: lockData.musicChannelId ?? null,
      jtcChannelId: lockData.jtcChannelId ?? null,
      rulesMessageId: lockData.rulesMessageId ?? null,
      selfrolesMessageId: lockData.selfrolesMessageId ?? null,
      birthdayPanelMessageId: lockData.birthdayPanelMessageId ?? null,
      ticketPanelMessageId: lockData.ticketPanelMessageId ?? null,
      wantedBoardMessageId: lockData.wantedBoardMessageId ?? null,
      crimeRulesMessageId: lockData.crimeRulesMessageId ?? null,
      casinoRulesMessageId: lockData.casinoRulesMessageId ?? null,
      activityInfoMessageId: lockData.activityInfoMessageId ?? null,
      economyInfoMessageId: lockData.economyInfoMessageId ?? null,
      musicGuideMessageId: lockData.musicGuideMessageId ?? null,
      pingRoleIds: lockData.pingRoleIds && typeof lockData.pingRoleIds === 'object' ? lockData.pingRoleIds : {},
      autoPanelMessages: lockData.autoPanelMessages && typeof lockData.autoPanelMessages === 'object' ? lockData.autoPanelMessages : {},
      panelHashes: lockData.panelHashes && typeof lockData.panelHashes === 'object' ? lockData.panelHashes : {},
      levelTierRoles: lockData.levelTierRoles && typeof lockData.levelTierRoles === 'object' ? lockData.levelTierRoles : {},
      achievementRoles: lockData.achievementRoles && typeof lockData.achievementRoles === 'object' ? lockData.achievementRoles : {},
      createdIds: lockData.createdIds && typeof lockData.createdIds === 'object' ? lockData.createdIds : {},
      createdChannelIds: Array.isArray(lockData.createdChannelIds) ? lockData.createdChannelIds : [],
      createdCategoryIds: Array.isArray(lockData.createdCategoryIds) ? lockData.createdCategoryIds : [],
      createdRoleIds: Array.isArray(lockData.createdRoleIds) ? lockData.createdRoleIds : [],
      lastSyncedVersion: Number(lockData.lastSyncedVersion) || 0,
      lastPromptedVersion: Number(lockData.lastPromptedVersion) || 0,
      lastNotifiedSetupHash: lockData.lastNotifiedSetupHash ?? null,
      lastSetupDmId: lockData.lastSetupDmId ?? null,
      lastSetupChannelId: lockData.lastSetupChannelId ?? null,
      enforceChannels: lockData.enforceChannels !== false,
      updatedAt: new Date().toISOString(),
    };
    await client.db.set(getFallbackKey(guildId), saved);
  }

  setCachedLock(guildId, saved);
  return saved;
}

export async function setGuildChannelEnforcement(client, guildId, enforceChannels) {
  if (!guildId) return null;

  let updated = null;
  if (pgDb.isAvailable()) {
    updated = await pgDb.setGuildChannelEnforcement(guildId, enforceChannels);
  } else if (client?.db?.get && client?.db?.set) {
    const existing = await client.db.get(getFallbackKey(guildId), null);
    if (existing) {
      updated = {
        ...existing,
        enforceChannels: Boolean(enforceChannels),
        updatedAt: new Date().toISOString(),
      };
      await client.db.set(getFallbackKey(guildId), updated);
    }
  }

  if (updated) {
    setCachedLock(guildId, updated);
  } else {
    invalidateGuildChannelLockCache(guildId);
  }
  return updated;
}

export async function clearGuildChannelLocks(client, guildId) {
  if (!guildId) return false;

  let ok = false;
  if (pgDb.isAvailable()) {
    ok = await pgDb.deleteGuildChannelLocks(guildId);
  } else if (client?.db?.delete) {
    ok = await client.db.delete(getFallbackKey(guildId));
  }

  invalidateGuildChannelLockCache(guildId);
  return ok;
}

/**
 * Check whether `commandName` is allowed in `channelId` for `guild`.
 */
export async function checkCommandChannelLock(
  client,
  guild,
  channelId,
  commandName,
  { member = null, guildConfig = null } = {},
) {
  if (!guild?.id || !channelId) {
    return { allowed: true };
  }

  const channelType = getRequiredChannelType(commandName);
  if (!channelType) {
    return { allowed: true };
  }

  const locks = await getGuildChannelLocks(client, guild.id);

  if (channelType === 'moderation') {
    if (isModeratorOrAdmin(member, guildConfig)) {
      return { allowed: true };
    }
    const staffChannelId = locks?.staffChannelId || null;
    if (!locks || locks.enforceChannels === false) {
      return { allowed: true };
    }
    return {
      allowed: false,
      requiredChannelId: staffChannelId || channelId,
      channelType,
      commandName,
      modOnly: true,
    };
  }

  if (!locks || locks.enforceChannels === false) {
    return { allowed: true };
  }

  const fieldMap = {
    economy: locks.economyChannelId,
    crime: locks.crimeChannelId,
    casino: locks.casinoChannelId || locks.createdIds?.channels?.casinoChannelId || locks.crimeChannelId,
    games: locks.gamesChannelId,
    puzzle: locks.puzzleChannelId || locks.createdIds?.channels?.puzzleChannelId || locks.gamesChannelId,
    party: locks.partyChannelId || locks.gamesChannelId,
    level: locks.levelChannelId || locks.createdIds?.channels?.levelChannelId || locks.gamesChannelId,
    events: locks.eventsChannelId,
    giveaways: locks.giveawaysChannelId || locks.eventsChannelId,
    music: locks.musicChannelId || locks.createdIds?.channels?.musicChannelId,
  };

  const requiredChannelId = fieldMap[channelType];
  if (!requiredChannelId) {
    return { allowed: true };
  }

  if (guild.channels?.cache && !guild.channels.cache.has(requiredChannelId)) {
    return { allowed: true };
  }

  if (channelId === requiredChannelId) {
    return { allowed: true };
  }

  if (channelType === 'giveaways' && locks.staffChannelId && channelId === locks.staffChannelId) {
    return { allowed: true };
  }

  if (channelType === 'puzzle' || channelType === 'crime') {
    try {
      const { isMeZeroChannelForGuild } = await import('./realmService.js');
      if (await isMeZeroChannelForGuild(guild.id, channelId)) {
        return { allowed: true };
      }
    } catch {
      // Non-blocking
    }
  }

  return {
    allowed: false,
    requiredChannelId,
    channelType,
    commandName,
  };
}

export function buildChannelRestrictionEmbed(commandName, requiredChannelId, channelType, { modOnly = false } = {}) {
  if (modOnly) {
    return createGameEmbed({
      title: '🛡️ Staff Only Command',
      description: `\`/${commandName}\` is reserved for **Moderators** and **Administrators**.`,
      color: 0xEF4444,
    });
  }

  const labelMap = {
    economy: 'Economy & Banking',
    crime: 'Crime & Bail',
    casino: 'Casino Floor',
    games: 'Mini-Games',
    puzzle: 'Puzzle Arena',
    party: 'Party & Trivia',
    level: 'Leveling & Rank',
    events: 'Events & Polls',
    giveaways: 'Giveaways',
    music: 'Music & Lounge',
  };
  const label = labelMap[channelType] || 'Activity';

  return createGameEmbed({
    title: '📍 Wrong Channel',
    description: `**${label}** commands like \`/${commandName}\` belong in <#${requiredChannelId}>.\n\nJump to <#${requiredChannelId}> to run it there!`,
    color: 0xF59E0B,
  });
}
