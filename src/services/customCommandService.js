import { EmbedBuilder } from 'discord.js';
import { pgDb } from '../utils/postgresDatabase.js';
import { logger } from '../utils/logger.js';
import { getGuildEntitlement } from './premiumService.js';
import { FREE_PLAN_LIMITS } from '../config/premium.js';

const KV_PREFIX = 'custom_commands:';
const customCommandCooldowns = new Map();

export function normalizeCustomCommandName(rawName) {
  return String(rawName || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32);
}

async function getKvMap(client, guildId) {
  if (!client?.db?.get || !guildId) return {};
  const stored = await client.db.get(`${KV_PREFIX}${guildId}`, {}).catch(() => ({}));
  return stored && typeof stored === 'object' ? { ...stored } : {};
}

async function setKvMap(client, guildId, map) {
  if (!client?.db?.set || !guildId) return false;
  await client.db.set(`${KV_PREFIX}${guildId}`, map).catch(() => {});
  return true;
}

export async function listCustomCommands(client, guildId) {
  if (!guildId) return [];
  if (pgDb.isAvailable()) {
    try {
      const rows = await pgDb.listCustomCommands(guildId);
      if (Array.isArray(rows)) return rows;
    } catch (error) {
      logger.warn(`Failed listing custom commands from PostgreSQL for ${guildId}:`, error?.message || error);
    }
  }
  const map = await getKvMap(client, guildId);
  return Object.values(map).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getCustomCommand(client, guildId, rawName) {
  const name = normalizeCustomCommandName(rawName);
  if (!guildId || !name) return null;

  if (pgDb.isAvailable()) {
    try {
      const row = await pgDb.getCustomCommand(guildId, name);
      if (row) return row;
    } catch (error) {
      logger.warn(`Failed fetching custom command "${name}" from PostgreSQL:`, error?.message || error);
    }
  }
  const map = await getKvMap(client, guildId);
  return map[name] || null;
}

export async function createCustomCommand(client, guildId, { name, response, title = null, createdBy = null }) {
  const normalized = normalizeCustomCommandName(name);
  if (!normalized) {
    throw new Error('Command name must contain at least one letter, number, hyphen, or underscore.');
  }
  const cleanResponse = String(response || '').trim();
  if (!cleanResponse) {
    throw new Error('Response text cannot be empty.');
  }

  const [existingList, entitlement] = await Promise.all([
    listCustomCommands(client, guildId),
    getGuildEntitlement(client, guildId).catch(() => ({ isPro: false, limits: FREE_PLAN_LIMITS })),
  ]);

  const alreadyExists = existingList.some((cmd) => cmd.name.toLowerCase() === normalized);
  const maxFree = entitlement?.limits?.customCommands ?? FREE_PLAN_LIMITS.customCommands;
  if (!alreadyExists && !entitlement?.isPro && maxFree !== null && existingList.length >= maxFree) {
    throw new Error(
      `Free servers can create up to ${maxFree} custom commands. Upgrade to Fallen Angel Pro for unlimited custom commands!`
    );
  }

  const record = {
    guildId,
    name: normalized,
    title: title ? String(title).trim().slice(0, 200) : null,
    response: cleanResponse.slice(0, 3500),
    createdBy: createdBy || null,
    uses: 0,
    updatedAt: new Date().toISOString(),
  };

  if (pgDb.isAvailable()) {
    await pgDb.upsertCustomCommand(record);
  }
  const map = await getKvMap(client, guildId);
  const existingUses = Number(map[normalized]?.uses || 0);
  map[normalized] = { ...record, uses: existingUses };
  await setKvMap(client, guildId, map);

  return map[normalized];
}

export async function deleteCustomCommand(client, guildId, rawName) {
  const normalized = normalizeCustomCommandName(rawName);
  if (!guildId || !normalized) return false;

  let deleted = false;
  if (pgDb.isAvailable()) {
    deleted = await pgDb.deleteCustomCommand(guildId, normalized);
  }
  const map = await getKvMap(client, guildId);
  if (map[normalized]) {
    delete map[normalized];
    await setKvMap(client, guildId, map);
    deleted = true;
  }
  return deleted;
}

export async function recordCustomCommandUse(client, guildId, rawName) {
  const normalized = normalizeCustomCommandName(rawName);
  if (!guildId || !normalized) return;

  if (pgDb.isAvailable()) {
    await pgDb.incrementCustomCommandUses(guildId, normalized).catch(() => {});
  }
  const map = await getKvMap(client, guildId);
  if (map[normalized]) {
    map[normalized].uses = Number(map[normalized].uses || 0) + 1;
    await setKvMap(client, guildId, map);
  }
}

export function findMatchingCustomCommand(guildConfig, commandName) {
  if (!guildConfig || !commandName) return null;
  const list = Array.isArray(guildConfig.customCommands) ? guildConfig.customCommands : [];
  const normalized = normalizeCustomCommandName(commandName);
  if (!normalized) return null;
  return (
    list.find(
      (cmd) => cmd && cmd.enabled !== false && normalizeCustomCommandName(cmd.trigger) === normalized
    ) || null
  );
}

function interpolateCustomText(text, message, args = []) {
  return String(text || '')
    .replace(/\{user\}/gi, `<@${message.author.id}>`)
    .replace(/\{username\}/gi, message.author.username)
    .replace(/\{server\}/gi, message.guild?.name || 'this server')
    .replace(/\{memberCount\}/gi, String(message.guild?.memberCount || 0))
    .replace(/\{args\}/gi, args.join(' '));
}

export async function executeCustomCommand(message, customCmd, args = [], _client = null) {
  if (!message?.channel || !customCmd) return false;

  const allowedRoles = Array.isArray(customCmd.allowedRoles) ? customCmd.allowedRoles : [];
  if (allowedRoles.length > 0 && message.member) {
    const hasRole = allowedRoles.some((rid) => message.member.roles.cache.has(rid));
    if (!hasRole && !message.member.permissions?.has('Administrator')) {
      return false;
    }
  }

  const cooldownSec = Math.max(0, Number(customCmd.cooldownSec) || 0);
  if (cooldownSec > 0) {
    const key = `${message.guild.id}:${customCmd.trigger}:${message.author.id}`;
    const until = customCommandCooldowns.get(key) || 0;
    if (Date.now() < until) {
      return false;
    }
    customCommandCooldowns.set(key, Date.now() + cooldownSec * 1000);
    if (customCommandCooldowns.size > 5000) {
      const first = customCommandCooldowns.keys().next().value;
      if (first) customCommandCooldowns.delete(first);
    }
  }

  const content = customCmd.response ? interpolateCustomText(customCmd.response, message, args).slice(0, 2000) : undefined;
  let embeds = [];
  if (customCmd.embedTitle || customCmd.embedDescription) {
    const embed = new EmbedBuilder().setColor(customCmd.embedColor || '#2563EB');
    if (customCmd.embedTitle) embed.setTitle(interpolateCustomText(customCmd.embedTitle, message, args).slice(0, 256));
    if (customCmd.embedDescription) embed.setDescription(interpolateCustomText(customCmd.embedDescription, message, args).slice(0, 4000));
    embeds = [embed];
  }

  if (!content && embeds.length === 0) return false;

  await message.channel.send({
    ...(content ? { content } : {}),
    ...(embeds.length ? { embeds } : {}),
  }).catch(() => {});

  if (customCmd.deleteTrigger && message.deletable) {
    await message.delete().catch(() => {});
  }

  return true;
}
