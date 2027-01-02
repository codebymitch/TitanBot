import { Events } from 'discord.js';
import { logger } from '../utils/logger.js';
import { getLevelingConfig, getUserLevelData } from '../services/leveling/leveling.js';
import { addXp } from '../services/leveling/xpSystem.js';
import { checkRateLimit } from '../utils/rateLimiter.js';
import { parsePrefixCommand } from '../utils/prefixParser.js';
import { supportsPrefixExecution, executePrefixCommand, resolvePrefixAccessKey } from '../utils/messageAdapter.js';
import { resolveCommandAlias, resolveSubcommandAlias } from '../config/commands/commandAliases.js';
import { getPrefixRestriction } from '../config/commands/prefixRestrictions.js';
import { getGuildConfig } from '../services/config/guildConfig.js';
import { getCommandPrefix, getBotMessage, isBotOwner, isCommandCategoryEnabled, isMaintenanceMode } from '../config/bot.js';
import { enforceAbuseProtection, formatCooldownDuration } from '../utils/abuseProtection.js';
import { createEmbed } from '../utils/embeds.js';
import { getTicketData } from '../utils/database.js';
import { isCommandEnabled, isCommandAllowedForContext } from '../services/commandAccessService.js';
import { evaluateMessageAutoMod } from '../services/moderation/autoModService.js';
import { findMatchingCustomCommand, executeCustomCommand } from '../services/customCommandService.js';
import {
  getCountingGameConfig,
  saveCountingGameConfig,
  isValidCountingMessage,
  recordCorrectCount,
} from '../services/countingGameService.js';
import {
  buildChannelRestrictionEmbed,
  checkCommandChannelLock,
} from '../services/channelLockService.js';
import {
  handleRealmMessageCreate,
  isGuildInPeaceHarmony,
  HARMONY_XP_MULTIPLIER,
} from '../services/realmService.js';

const MESSAGE_XP_RATE_LIMIT_ATTEMPTS = 12;
const MESSAGE_XP_RATE_LIMIT_WINDOW_MS = 10000;
const ticketHelperCooldowns = new Map();

async function handleProTicketAutoHelper(message, client, guildConfig) {
  try {
    const enabled = Boolean(
      guildConfig?.tickets?.autoHelperEnabled || guildConfig?.proFeatures?.ticketAutoHelperEnabled
    );
    if (!enabled || !message?.content) return;

    const now = Date.now();
    const lastRepliedAt = ticketHelperCooldowns.get(message.channel.id) || 0;
    if (now - lastRepliedAt < 15_000) return;

    const ticketData = await getTicketData(message.guild.id, message.channel.id).catch(() => null);
    if (!ticketData || ticketData.status === 'closed') return;

    const { getGuildEntitlement } = await import('../services/premiumService.js');
    const entitlement = await getGuildEntitlement(client, message.guild.id).catch(() => null);
    if (!entitlement?.isPro) return;

    const faqs =
      (Array.isArray(guildConfig?.proFeatures?.ticketFaqEntries) && guildConfig.proFeatures.ticketFaqEntries.length
        ? guildConfig.proFeatures.ticketFaqEntries
        : guildConfig?.tickets?.faqEntries) || [];

    const lower = message.content.toLowerCase();
    const matched = faqs.find((faq) => {
      const kws = String(faq.keywords || '')
        .split(',')
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean);
      return kws.some((kw) => lower.includes(kw));
    });

    if (!matched) return;

    ticketHelperCooldowns.set(message.channel.id, now);
    const embed = createEmbed({
      title: '👑 Ticket Auto-Helper',
      description: matched.answer,
      color: 'info',
      footer: { text: 'Automated FAQ Response • Staff will also review your ticket soon.' },
    });
    await message.reply({ embeds: [embed], allowedMentions: { repliedUser: false } }).catch(() => {});
  } catch (err) {
    logger.debug('Pro Ticket Auto-Helper skipped:', err?.message || err);
  }
}

export default {
  name: Events.MessageCreate,
  async execute(message, client) {
    try {
      if (message.author.bot || !message.guild) return;

      logger.debug(`Message received from ${message.author.tag}: ${message.content}`);

      const guildConfig = await getGuildConfig(client, message.guild.id);
      const autoModBlocked = await evaluateMessageAutoMod(message, client, guildConfig);
      if (autoModBlocked) {
        return;
      }

      const realmHandled = await handleRealmMessageCreate(message, client);
      if (realmHandled) {
        await handleLeveling(message, client);
        return;
      }

      await handleProTicketAutoHelper(message, client, guildConfig);

      const countingProcessed = await handleCountingGame(message, client);
      if (countingProcessed) {
        return;
      }

      await handlePrefixCommand(message, client, guildConfig);

      await handleLeveling(message, client);
    } catch (error) {
      logger.error('Error in messageCreate event:', error);
    }
  }
};

async function handlePrefixCommand(message, client, preloadedGuildConfig = null) {
  try {
    const guildConfig = preloadedGuildConfig || await getGuildConfig(client, message.guild.id);
    const prefix = guildConfig?.prefix || getCommandPrefix();
    const parsed = parsePrefixCommand(message.content, prefix);
    
    if (!parsed) {
      return; 
    }

    let { commandName, args } = parsed;
    const prefixShortcut = commandName.toLowerCase();
    const MUSIC_PREFIX_SHORTCUTS = new Set(['leave', 'pause', 'resume', 'skip', 'stop', 'volume']);
    if (MUSIC_PREFIX_SHORTCUTS.has(prefixShortcut)) {
      commandName = 'music';
      args = [prefixShortcut, ...args];
    } else if (prefixShortcut === 'leveladd' || prefixShortcut === 'levelremove' || prefixShortcut === 'levelset') {
      commandName = 'level';
      args = [prefixShortcut.replace('level', ''), ...args];
    }

    logger.info(`Prefix command detected: ${commandName}, args: ${args.join(', ')}`);

    const resolvedCommandName = resolveCommandAlias(commandName);
    logger.info(`Resolved command name: ${resolvedCommandName}`);
    const command = client.commands.get(resolvedCommandName);

    if (!command) {
      const customCmd = findMatchingCustomCommand(guildConfig, commandName);
      if (customCmd) {
        await executeCustomCommand(message, customCmd, args, client);
        return;
      }
      logger.warn(`Command not found: ${resolvedCommandName}`);
      return; 
    }

    if (isMaintenanceMode() && !isBotOwner(message.author.id)) {
      await message.channel.send({
        embeds: [createEmbed({
          title: 'Maintenance Mode',
          description: getBotMessage('maintenanceMode'),
          color: 'warning',
        })],
      }).catch(() => {});
      return;
    }

    if (!isCommandCategoryEnabled(command.category)) {
      await message.channel.send({
        embeds: [createEmbed({
          title: 'Feature Disabled',
          description: getBotMessage('commandDisabled'),
          color: 'error',
        })],
      }).catch(() => {});
      return;
    }

    const restriction = getPrefixRestriction(command, args, resolveSubcommandAlias);
    if (!supportsPrefixExecution(command) || restriction.blocked) {
      if (restriction.blocked && restriction.reason) {
        const embed = createEmbed({
          title: 'Slash Command Only',
          description: `${restriction.reason}\nUse \`/${resolvedCommandName}\` instead.`,
          color: 'info',
        });
        await message.channel.send({ embeds: [embed] }).catch(() => {});
      }
      return;
    }

    const accessKey = resolvePrefixAccessKey(command.data, args);
    if (!(await isCommandEnabled(client, message.guild.id, accessKey, command.category))) {
      const embed = createEmbed({
        title: 'Command Disabled',
        description: 'This command has been disabled for this server.',
        color: 'error',
      });
      await message.channel.send({ embeds: [embed] }).catch(() => {});
      return;
    }

    const accessCheck = isCommandAllowedForContext(guildConfig, accessKey, {
      member: message.member,
      channelId: message.channel.id,
    });
    if (!accessCheck.allowed) {
      const embed = createEmbed({
        title: 'Command Restricted',
        description: accessCheck.reason || 'You cannot use this command here.',
        color: 'error',
      });
      await message.channel.send({ embeds: [embed] }).catch(() => {});
      return;
    }

    const lockCheck = await checkCommandChannelLock(
      client,
      message.guild,
      message.channel.id,
      resolvedCommandName,
      { member: message.member, guildConfig },
    );
    if (!lockCheck.allowed) {
      const restrictEmbed = buildChannelRestrictionEmbed(
        resolvedCommandName,
        lockCheck.requiredChannelId,
        lockCheck.channelType,
        { modOnly: Boolean(lockCheck.modOnly) },
      );
      const warnMsg = await message.channel.send({ embeds: [restrictEmbed] }).catch(() => null);
      if (warnMsg?.deletable) {
        const timer = setTimeout(() => warnMsg.delete().catch(() => {}), 8000);
        if (typeof timer.unref === 'function') timer.unref();
      }
      return;
    }

    const mockInteractionForProtection = {
      guildId: message.guild.id,
      user: message.author,
    };
    const abuseProtection = await enforceAbuseProtection(
      mockInteractionForProtection,
      command,
      resolvedCommandName,
    );
    if (!abuseProtection.allowed) {
      const formattedCooldown = formatCooldownDuration(abuseProtection.remainingMs);
      const embed = createEmbed({
        title: 'Command Cooldown',
        description: `This command is on cooldown. Please wait ${formattedCooldown} before trying again.`,
        color: 'error',
      });
      await message.channel.send({ embeds: [embed] }).catch(() => {});
      return;
    }

    logger.info(`Executing prefix command: ${prefix}${commandName} (resolved to ${resolvedCommandName}) by ${message.author.tag}`);
    
    await executePrefixCommand(command, message, args, client, prefix, guildConfig);
  } catch (error) {
    logger.error('Error handling prefix command:', error);
  }
}

async function handleCountingGame(message, client) {
  try {
    const config = await getCountingGameConfig(client, message.guild.id);
    if (!config.enabled || !config.channelId || message.channel.id !== config.channelId) {
      return false;
    }

    const content = message.content.trim();
    const validCount = isValidCountingMessage(content, config);
    const invalidAttempt = !validCount || message.author.id === config.lastUserId;

    if (invalidAttempt) {
      await message.delete().catch(() => {});
      await saveCountingGameConfig(client, message.guild.id, {
        ...config,
        nextNumber: 1,
        lastUserId: null,
        currentStreak: 0,
      });

      const failureMessage = await message.channel.send(`❌ Count broken by <@${message.author.id}>. The sequence has been reset to **1**.`);
      setTimeout(() => {
        failureMessage.delete().catch(() => {});
      }, 10000);

      return true;
    }

    await recordCorrectCount(client, message.guild.id, message.author.id);
    return true;
  } catch (error) {
    logger.error('Error handling counting game:', error);
    return false;
  }
}

async function handleLeveling(message, client) {
  try {
    const rateLimitKey = `xp-event:${message.guild.id}:${message.author.id}`;
    const canProcess = await checkRateLimit(rateLimitKey, MESSAGE_XP_RATE_LIMIT_ATTEMPTS, MESSAGE_XP_RATE_LIMIT_WINDOW_MS);
    if (!canProcess) {
      return;
    }

    const levelingConfig = await getLevelingConfig(client, message.guild.id);
    
    if (!levelingConfig?.enabled) {
      return;
    }

    if (levelingConfig.ignoredChannels?.includes(message.channel.id)) {
      return;
    }

    if (levelingConfig.ignoredRoles?.length > 0) {
      const member = await message.guild.members.fetch(message.author.id).catch(() => {
        return null;
      });
      if (member && member.roles.cache.some(role => levelingConfig.ignoredRoles.includes(role.id))) {
        return;
      }
    }

    if (levelingConfig.blacklistedUsers?.includes(message.author.id)) {
      return;
    }

    if (!message.content || message.content.trim().length === 0) {
      return;
    }

    const userData = await getUserLevelData(client, message.guild.id, message.author.id);

    const cooldownTime = levelingConfig.xpCooldown || 60;
    const now = Date.now();
    const lastXpAt = Number(userData.lastXpAt || userData.lastMessage || 0);
    const timeSinceLastMessage = now - lastXpAt;

    if (timeSinceLastMessage < cooldownTime * 1000) {
      return;
    }

    const minXP = levelingConfig.xpRange?.min || levelingConfig.xpPerMessage?.min || 15;
    const maxXP = levelingConfig.xpRange?.max || levelingConfig.xpPerMessage?.max || 25;

    const safeMinXP = Math.max(1, minXP);
    const safeMaxXP = Math.max(safeMinXP, maxXP);

    const xpToGive = Math.floor(Math.random() * (safeMaxXP - safeMinXP + 1)) + safeMinXP;

    let finalXP = xpToGive;
    if (levelingConfig.xpMultiplier && levelingConfig.xpMultiplier > 1) {
      finalXP = Math.floor(finalXP * levelingConfig.xpMultiplier);
    }

    const { getGuildEntitlement } = await import('../services/premiumService.js');
    const entitlement = await getGuildEntitlement(client, message.guild.id).catch(() => null);
    if (entitlement?.isPro && entitlement.xpMultiplier > 1) {
      finalXP = Math.floor(finalXP * entitlement.xpMultiplier);
    }

    if (await isGuildInPeaceHarmony(message.guild.id).catch(() => false)) {
      finalXP = Math.max(finalXP + 1, Math.round(finalXP * HARMONY_XP_MULTIPLIER));
    }

    const result = await addXp(client, message.guild, message.member, finalXP);

    if (result?.leveledUp) {
      logger.info(
        `${message.author.tag} leveled up to level ${result.level} in ${message.guild.name}`
      );
    }
  } catch (error) {
    logger.error('Error handling leveling for message:', error);
  }
}