import { Events, PermissionFlagsBits } from 'discord.js';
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
import { isCommandEnabled } from '../services/commandAccessService.js';
import {
  getCountingGameConfig,
  saveCountingGameConfig,
  isValidCountingMessage,
  recordCorrectCount,
} from '../services/countingGameService.js';

const MESSAGE_XP_RATE_LIMIT_ATTEMPTS = 12;
const MESSAGE_XP_RATE_LIMIT_WINDOW_MS = 10000;

export default {
  name: Events.MessageCreate,
  async execute(message, client) {
    try {
      if (message.author.bot || !message.guild) return;

      logger.debug(`Message received from ${message.author.tag}: ${message.content}`);

      const countingProcessed = await handleCountingGame(message, client);
      if (countingProcessed) {
        return;
      }

      await handlePrefixCommand(message, client);

      await handleLeveling(message, client);
    } catch (error) {
      logger.error('Error in messageCreate event:', error);
    }
  }
};

async function handlePrefixCommand(message, client) {
  try {
    const guildConfig = await getGuildConfig(client, message.guild.id);
    const prefix = guildConfig?.prefix || getCommandPrefix();
    let parsed;
    const invocation = /^O\s+Don\s+Dragon(?:\s*,\s*|\s+|$)(.*)$/i.exec(message.content.trim());
    if (invocation) {
      if (message.guild.id !== process.env.DRAGON_TENURE_GUILD_ID?.trim()) return;
      const phrase = invocation[1].trim();
      const add = /^(?:grant|give)\s+(<@!?\d+>)\s+(?:the\s+)?(<@&\d+>)(?:\s+role)?[.!]?$/i.exec(phrase);
      const remove = /^(?:revoke|remove)\s+(?:the\s+)?(<@&\d+>)(?:\s+role)?\s+from\s+(<@!?\d+>)[.!]?$/i.exec(phrase);
      const info = /^(?:reveal|show(?:\s+me)?)\s+(<@!?\d+>)(?:['’]s)?\s+roles[.!]?$/i.exec(phrase);
      const canManage = message.member?.permissions.has(PermissionFlagsBits.ManageRoles);
      if (add || remove || info) {
        if (!canManage) return;
        if (add) parsed = { commandName: 'role', args: ['add', add[1], add[2]] };
        else if (remove) parsed = { commandName: 'role', args: ['remove', remove[2], remove[1]] };
        else parsed = { commandName: 'role', args: ['info', info[1]] };
      } else {
        const activities = new Set(['fish', 'mine', 'work', 'daily', 'balance', 'inventory', 'beg', 'eleaderboard', 'flip', 'roll', 'rank', 'leaderboard', 'ping', 'uptime', 'crime', 'deposit', 'withdraw', 'rob', 'gamble', 'pay', 'buy']);
        const normalized = phrase.toLowerCase().replace(/[.!?]+$/, '').trim();
        const ranks = [['1492225496107450468', 'my King'], ['1495576457617870969', 'SectDragon'], ['1492224262810112010', 'ExaDragon'], ['1492217600879624353', 'MugenDragon'], ['1495568844515966996', 'TrustedDragon'], ['1492219451054096554', 'young Dragon']];
        const address = ranks.find(([id]) => message.member?.roles.cache.has(id))?.[1] || 'Tamer';
        const respond = content => message.reply({content, allowedMentions: {parse: [], repliedUser: false}});
        if (/^(?:hello|hi|hey|good morning|good afternoon|good evening|good night)$/.test(normalized)) {
          await respond(`Greetings, ${address}. May your journey bring honor to the Sect.`);
          return;
        }
        const aliases = new Map([['take me fishing','fish'], ["let's go mining",'mine'], ['send me to work','work'], ['claim my daily reward','daily'], ['how much money do i have','balance'], ['show my belongings','inventory'], ['go fishing','fish'], ['go mining','mine']]);
        const candidate = parsePrefixCommand('!' + (aliases.get(normalized) || phrase), '!');
        const name = candidate && resolveCommandAlias(candidate.commandName);
        if (name && activities.has(name)) {
          const args = candidate.args;
          if (name === 'crime') {
            const type = args.join(' ').toLowerCase().replace(/\s+/g, '-');
            if (!['pickpocketing','burglary','bank-heist','art-theft','cybercrime'].includes(type)) {
              await respond(`${address}, choose an in-game crime: pickpocketing, burglary, bank-heist, art-theft or cybercrime. Example: O Don Dragon, crime burglary`);
              return;
            }
            parsed = {commandName: name, args: [type]};
          } else {
            const usage = {deposit:'deposit 100', withdraw:'withdraw 100', rob:'rob @Member', gamble:'gamble 100', pay:'pay @Member 100', buy:'buy item_id 1'};
            if (usage[name] && !args.length) {
              await respond(`Example: O Don Dragon, ${usage[name]}`);
              return;
            }
            parsed = { commandName: name, args };
          }
        } else {
          const adminHelp = canManage ? "\n**Leadership:** grant @Member @Role; revoke @Role from @Member; reveal @Member's roles." : '';
          await respond(`**Dragon Invocation Directory — ${address}**\n**Activities:** fish, mine, work, daily, beg, crime <type>, rob @Member, gamble <amount>\n**Economy:** balance, inventory, eleaderboard, deposit <amount>, withdraw <amount>, pay @Member <amount>, buy <item_id> [quantity]\n**Fun:** flip, roll\n**Utility:** rank, leaderboard, ping, uptime\n**Greetings:** hello, good morning, good evening\nStart with **O Don Dragon,** followed by a command.${adminHelp}`);
          return;
        }
      }
    } else {
      parsed = parsePrefixCommand(message.content, prefix);
    }
    
    if (!parsed) {
      return; 
    }

    let { commandName, args } = parsed;
    const musicPrefixShortcut = commandName.toLowerCase();
    const MUSIC_PREFIX_SHORTCUTS = new Set(['leave', 'pause', 'resume', 'skip', 'stop', 'volume']);
    if (MUSIC_PREFIX_SHORTCUTS.has(musicPrefixShortcut)) {
      commandName = 'music';
      args = [musicPrefixShortcut, ...args];
    }

    logger.info(`Prefix command detected: ${commandName}, args: ${args.join(', ')}`);

    const resolvedCommandName = resolveCommandAlias(commandName);
    logger.info(`Resolved command name: ${resolvedCommandName}`);
    const command = client.commands.get(resolvedCommandName);

    if (!command) {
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

    if (!(await isCommandEnabled(client, message.guild.id, resolvePrefixAccessKey(command.data, args), command.category))) {
      const embed = createEmbed({
        title: 'Command Disabled',
        description: 'This command has been disabled for this server.',
        color: 'error',
      });
      await message.channel.send({ embeds: [embed] }).catch(() => {});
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
    
    await executePrefixCommand(command, message, args, client, invocation ? 'O Don Dragon, ' : prefix, guildConfig);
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
    const timeSinceLastMessage = now - (userData.lastMessage || 0);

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