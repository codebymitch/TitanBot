import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { logger } from '../utils/logger.js';
import {
  clearGuildChannelLocks,
  getGuildChannelLocks,
  saveGuildChannelLocks,
} from './channelLockService.js';

export const ACTIVITY_CATEGORY_NAME = '🎯 | Activity Hub';

export const ACTIVITY_CHANNELS = {
  economy: {
    name: '💰・Bank',
    topic: 'Economy & Banking hub: /balance, /work, /daily, /deposit, /withdraw, /shop, /buy, /pay',
  },
  crime: {
    name: '🔫・Crime',
    topic: 'Crime & High-Risk hub: /crime, /rob, /gamble, /slut',
  },
  games: {
    name: '🧩・Games',
    topic: 'Mini-Games hub: /connect4, /blackjack, /wordle, /memory, /guessnumber, /coinflip, /fight, /roll',
  },
};

function hasManageChannelsPermission(guild) {
  const botMember = guild?.members?.me;
  if (!botMember) return false;
  return botMember.permissions.has(PermissionFlagsBits.ManageChannels);
}

async function resolveExistingChannel(guild, channelId) {
  if (!channelId || !guild) return null;
  const cached = guild.channels.cache.get(channelId);
  if (cached) return cached;
  return await guild.channels.fetch(channelId).catch(() => null);
}

async function safeDeleteChannel(channel, reason) {
  if (!channel || typeof channel.delete !== 'function') return;
  try {
    await channel.delete(reason);
  } catch (error) {
    logger.debug(`Could not delete channel ${channel.id}: ${error?.message || error}`);
  }
}

export async function setupGuildActivityChannels(guild, client, { forceReset = false } = {}) {
  if (!guild) {
    return { success: false, reason: 'no_guild', message: 'This command must be run inside a server.' };
  }

  if (!hasManageChannelsPermission(guild)) {
    return {
      success: false,
      reason: 'missing_permissions',
      message: 'I need the **Manage Channels** permission to create the Activity Hub category and channels.',
    };
  }

  const existingLocks = await getGuildChannelLocks(client, guild.id);

  if (forceReset && existingLocks) {
    const reason = 'Resetting FallenAngel Activity Hub channels';
    const oldEconomy = await resolveExistingChannel(guild, existingLocks.economyChannelId);
    const oldCrime = await resolveExistingChannel(guild, existingLocks.crimeChannelId);
    const oldGames = await resolveExistingChannel(guild, existingLocks.gamesChannelId);
    const oldCategory = await resolveExistingChannel(guild, existingLocks.categoryId);

    await safeDeleteChannel(oldEconomy, reason);
    await safeDeleteChannel(oldCrime, reason);
    await safeDeleteChannel(oldGames, reason);

    if (oldCategory && oldCategory.type === ChannelType.GuildCategory) {
      const remainingChildren = guild.channels.cache.filter((ch) => ch.parentId === oldCategory.id);
      if (remainingChildren.size === 0) {
        await safeDeleteChannel(oldCategory, reason);
      }
    }

    await clearGuildChannelLocks(client, guild.id);
  }

  let category = !forceReset
    ? await resolveExistingChannel(guild, existingLocks?.categoryId)
    : null;
  let economyChannel = !forceReset
    ? await resolveExistingChannel(guild, existingLocks?.economyChannelId)
    : null;
  let crimeChannel = !forceReset
    ? await resolveExistingChannel(guild, existingLocks?.crimeChannelId)
    : null;
  let gamesChannel = !forceReset
    ? await resolveExistingChannel(guild, existingLocks?.gamesChannelId)
    : null;

  if (!forceReset && category && economyChannel && crimeChannel && gamesChannel) {
    return {
      success: true,
      alreadyConfigured: true,
      locks: existingLocks,
    };
  }

  if (!category || category.type !== ChannelType.GuildCategory) {
    const existingByName = !forceReset
      ? guild.channels.cache.find(
          (ch) => ch.type === ChannelType.GuildCategory && ch.name === ACTIVITY_CATEGORY_NAME,
        )
      : null;

    category =
      existingByName ||
      (await guild.channels.create({
        name: ACTIVITY_CATEGORY_NAME,
        type: ChannelType.GuildCategory,
        reason: 'FallenAngel Activity Hub setup',
      }));
  }

  if (!economyChannel) {
    economyChannel = await guild.channels.create({
      name: ACTIVITY_CHANNELS.economy.name,
      type: ChannelType.GuildText,
      parent: category.id,
      topic: ACTIVITY_CHANNELS.economy.topic,
      reason: 'FallenAngel Activity Hub setup (Economy & Bank)',
    });
  }

  if (!crimeChannel) {
    crimeChannel = await guild.channels.create({
      name: ACTIVITY_CHANNELS.crime.name,
      type: ChannelType.GuildText,
      parent: category.id,
      topic: ACTIVITY_CHANNELS.crime.topic,
      reason: 'FallenAngel Activity Hub setup (Crime & Gambling)',
    });
  }

  if (!gamesChannel) {
    gamesChannel = await guild.channels.create({
      name: ACTIVITY_CHANNELS.games.name,
      type: ChannelType.GuildText,
      parent: category.id,
      topic: ACTIVITY_CHANNELS.games.topic,
      reason: 'FallenAngel Activity Hub setup (Mini-Games)',
    });
  }

  const savedLocks = await saveGuildChannelLocks(client, guild.id, {
    categoryId: category.id,
    economyChannelId: economyChannel.id,
    crimeChannelId: crimeChannel.id,
    gamesChannelId: gamesChannel.id,
    enforceChannels: forceReset ? true : (existingLocks?.enforceChannels ?? true),
  });

  return {
    success: true,
    alreadyConfigured: false,
    locks: savedLocks,
  };
}

export function buildActivitySetupEmbed(locks, { title, description, color = 'success' } = {}) {
  const embed = createEmbed({
    title: title || 'Activity Hub Ready',
    description:
      description ||
      'Dedicated channels are configured and persisted in PostgreSQL.',
    color,
  });

  embed.addFields(
    {
      name: 'Bank & Economy',
      value: locks?.economyChannelId
        ? `<#${locks.economyChannelId}> — \`/balance\`, \`/work\`, \`/daily\`, \`/deposit\`, \`/withdraw\`, \`/shop\`, \`/buy\`, \`/pay\``
        : 'Not configured',
      inline: false,
    },
    {
      name: 'Crime & Gambling',
      value: locks?.crimeChannelId
        ? `<#${locks.crimeChannelId}> — \`/crime\`, \`/rob\`, \`/gamble\`, \`/slut\``
        : 'Not configured',
      inline: false,
    },
    {
      name: 'Mini-Games',
      value: locks?.gamesChannelId
        ? `<#${locks.gamesChannelId}> — \`/connect4\`, \`/blackjack\`, \`/wordle\`, \`/memory\`, \`/guessnumber\`, \`/coinflip\`, \`/fight\`, \`/roll\``
        : 'Not configured',
      inline: false,
    },
    {
      name: 'Channel Lock Enforcement',
      value: locks?.enforceChannels !== false ? 'Enabled (commands locked to their channels)' : 'Disabled (commands allowed in any channel)',
      inline: false,
    },
  );

  return embed;
}

export async function sendGuildJoinSetupConfirmation(guild, locks) {
  if (!guild || !locks) return;

  const botMember = guild.members?.me;
  if (!botMember) return;

  const candidateChannels = [
    guild.systemChannel,
    guild.channels.cache.get(locks.gamesChannelId),
    guild.channels.cache.get(locks.economyChannelId),
  ].filter(Boolean);

  for (const channel of candidateChannels) {
    if (!channel.isTextBased?.()) continue;
    const perms = channel.permissionsFor(botMember);
    if (perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      try {
        await channel.send({
          embeds: [
            buildActivitySetupEmbed(locks, {
              title: 'Activity Hub Created',
              description:
                'Thanks for adding Fallen Angel! I created dedicated channels for Banking, Crime, and Mini-Games. Admins can toggle or reset channel locks anytime via `/setup-channels`.',
              color: 'primary',
            }),
          ],
        });
        return;
      } catch (error) {
        logger.debug(`Could not send setup confirmation to channel ${channel.id}:`, error?.message || error);
      }
    }
  }
}
