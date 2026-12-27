// customCommandService.js — safe prefix-triggered custom commands without eval/template injection

import { EmbedBuilder } from 'discord.js';
import { logger } from '../utils/logger.js';

const customCommandCooldowns = new Map();
const MAX_COOLDOWN_ENTRIES = 10_000;

export function findMatchingCustomCommand(guildConfig, commandName) {
  const list = guildConfig?.customCommands;
  if (!Array.isArray(list) || list.length === 0) return null;
  const target = String(commandName || '').normalize('NFKC').trim().toLowerCase();
  if (!target) return null;

  return list.find(
    (cmd) =>
      cmd &&
      cmd.enabled !== false &&
      String(cmd.trigger || '').normalize('NFKC').trim().toLowerCase() === target
  ) || null;
}

function replaceSafeTokens(template, context) {
  if (!template || typeof template !== 'string') return '';
  const tokens = {
    '{user}': context.userMention,
    '{username}': context.username,
    '{user.tag}': context.userTag,
    '{server}': context.serverName,
    '{channel}': context.channelMention,
    '{args}': context.argsText,
  };
  let output = template;
  for (const [token, value] of Object.entries(tokens)) {
    output = output.split(token).join(value);
  }
  return output.slice(0, 2000);
}

export async function executeCustomCommand(message, customCommand, args, client) {
  try {
    if (!customCommand || customCommand.enabled === false) return false;

    if (Array.isArray(customCommand.allowedRoles) && customCommand.allowedRoles.length > 0) {
      const hasRole = customCommand.allowedRoles.some((roleId) =>
        message.member?.roles?.cache?.has(roleId)
      );
      if (!hasRole && message.guild.ownerId !== message.author.id) {
        return false;
      }
    }

    const cooldownSec = Math.max(0, Number(customCommand.cooldownSec) || 0);
    if (cooldownSec > 0) {
      const key = `${message.guild.id}:${customCommand.id || customCommand.trigger}:${message.author.id}`;
      const expiresAt = customCommandCooldowns.get(key) || 0;
      if (Date.now() < expiresAt) {
        return true;
      }
      if (customCommandCooldowns.size > MAX_COOLDOWN_ENTRIES) {
        const first = customCommandCooldowns.keys().next().value;
        if (first) customCommandCooldowns.delete(first);
      }
      customCommandCooldowns.set(key, Date.now() + cooldownSec * 1000);
    }

    const context = {
      userMention: `<@${message.author.id}>`,
      username: message.author.username || 'User',
      userTag: message.author.tag || message.author.username || 'User',
      serverName: message.guild?.name || 'Server',
      channelMention: `<#${message.channel.id}>`,
      argsText: Array.isArray(args) ? args.join(' ').slice(0, 500) : '',
    };

    const payload = {};
    const content = replaceSafeTokens(customCommand.response, context).trim();
    if (content) {
      payload.content = content;
    }

    if (customCommand.embedTitle || customCommand.embedDescription) {
      const embed = new EmbedBuilder();
      if (customCommand.embedTitle) {
        embed.setTitle(replaceSafeTokens(customCommand.embedTitle, context).slice(0, 256));
      }
      if (customCommand.embedDescription) {
        embed.setDescription(replaceSafeTokens(customCommand.embedDescription, context).slice(0, 2000));
      }
      if (customCommand.embedColor && /^#[0-9a-fA-F]{6}$/.test(customCommand.embedColor)) {
        embed.setColor(customCommand.embedColor);
      } else {
        embed.setColor('#5865F2');
      }
      payload.embeds = [embed];
    }

    if (!payload.content && !payload.embeds) {
      return false;
    }

    payload.allowedMentions = { parse: ['users'] };

    if (customCommand.deleteTrigger) {
      await message.delete().catch(() => {});
    }

    await message.channel.send(payload);
    return true;
  } catch (error) {
    logger.error('Error executing custom command:', error);
    return false;
  }
}
