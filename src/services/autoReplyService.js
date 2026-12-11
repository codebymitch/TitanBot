import { logger } from '../utils/logger.js';
import { getFromDb, setInDb } from '../utils/database.js';
import { getGuildConfig } from './config/guildConfig.js';
import { getCommandPrefix } from '../config/bot.js';

const STATE_PREFIX = 'autoReplies';
const MAX_RULES_PER_GUILD = 50;
const MAX_REPLY_LENGTH = 2000;
const MAX_TRIGGER_LENGTH = 100;
const MAX_COOLDOWN_SECONDS = 3600;
const DEFAULT_COOLDOWN_SECONDS = 0;
const DEFAULT_STATE = { nextId: 1, rules: [] };
const cooldowns = new Map();

function getStateKey(guildId) {
  return `${STATE_PREFIX}:${guildId}`;
}

function getStorage(client) {
  if (client?.db && typeof client.db.get === 'function' && typeof client.db.set === 'function') {
    return client.db;
  }

  return {
    get: getFromDb,
    set: setInDb,
  };
}

function normalizeEmbed(embed = {}) {
  if (!embed || typeof embed !== 'object') {
    return null;
  }

  const normalized = {
    title: typeof embed.title === 'string' ? embed.title.trim() : '',
    description: typeof embed.description === 'string' ? embed.description.trim() : '',
    color: typeof embed.color === 'string' ? embed.color.trim() : '',
    footer: typeof embed.footer === 'string' ? embed.footer.trim() : '',
    url: typeof embed.url === 'string' ? embed.url.trim() : '',
    image: typeof embed.image === 'string' ? embed.image.trim() : '',
    thumbnail: typeof embed.thumbnail === 'string' ? embed.thumbnail.trim() : '',
  };

  return normalized;
}

export function normalizeRule(rule) {
  if (!rule || typeof rule !== 'object') {
    return null;
  }

  const channelId = rule.channelId ? String(rule.channelId) : null;
  if (!channelId) {
    return null;
  }

  const legacyReply = typeof rule.reply === 'string' ? rule.reply.trim() : '';
  const responseType = rule.responseType === 'embed' ? 'embed' : 'text';
  const reply = typeof rule.reply === 'string' ? rule.reply : '';
  const embed = normalizeEmbed(rule.embed);
  const rawTrigger = typeof rule.trigger === 'string' ? rule.trigger.trim() : '';
  // Trigger '*' atau kosong = catch-all (balas semua pesan di channel).
  const trigger = rawTrigger && rawTrigger !== '*'
    ? rawTrigger.slice(0, MAX_TRIGGER_LENGTH)
    : null;

  if (responseType === 'text' && !reply.trim() && !legacyReply) {
    return null;
  }
  if (responseType === 'embed' && !embed?.title && !embed?.description) {
    return null;
  }

  const cooldownSeconds = Number.isFinite(Number(rule.cooldownSeconds))
    ? Math.min(Math.max(Math.trunc(Number(rule.cooldownSeconds)), 0), MAX_COOLDOWN_SECONDS)
    : DEFAULT_COOLDOWN_SECONDS;

  return {
    id: String(rule.id ?? ''),
    channelId,
    trigger,
    matchMode: rule.matchMode === 'exact' ? 'exact' : 'contains',
    responseType,
    reply: responseType === 'text' ? reply.slice(0, MAX_REPLY_LENGTH) : '',
    embed: responseType === 'embed' ? embed : null,
    cooldownSeconds,
    enabled: rule.enabled !== false,
    createdAt: rule.createdAt || null,
    updatedAt: rule.updatedAt || null,
  };
}

async function getState(client, guildId) {
  const storage = getStorage(client);
  const raw = await storage.get(getStateKey(guildId), null);
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_STATE, rules: [] };
  }

  const rules = Array.isArray(raw.rules) ? raw.rules.map(normalizeRule).filter(Boolean) : [];
  const maxId = rules.reduce((max, rule) => Math.max(max, Number(rule.id) || 0), 0);
  const nextId = Number.isInteger(raw.nextId) && raw.nextId > maxId
    ? raw.nextId
    : maxId + 1;

  return { nextId: Math.max(nextId, 1), rules };
}

async function saveState(client, guildId, state) {
  await getStorage(client).set(getStateKey(guildId), state);
  return state;
}

function validateRuleInput(input, { partial = false } = {}) {
  const result = { ...input };

  if (!partial || Object.hasOwn(result, 'channelId')) {
    if (typeof result.channelId !== 'string' || !/^\d{16,22}$/.test(result.channelId)) {
      throw new Error('Channel autoreply tidak valid.');
    }
  }

  if (!partial || Object.hasOwn(result, 'trigger')) {
    // Trigger null/undefined/'*' = rule membalas semua pesan di channel.
    if (result.trigger === null || result.trigger === undefined) {
      result.trigger = null;
    } else if (typeof result.trigger !== 'string' || !result.trigger.trim()) {
      throw new Error('Trigger wajib diisi dan tidak boleh kosong.');
    } else if (result.trigger.trim() === '*') {
      result.trigger = null;
    } else {
      result.trigger = result.trigger.trim();
      if (result.trigger.length > MAX_TRIGGER_LENGTH) {
        throw new Error(`Trigger maksimal ${MAX_TRIGGER_LENGTH} karakter.`);
      }
    }
  }

  if (Object.hasOwn(result, 'matchMode') && !['contains', 'exact'].includes(result.matchMode)) {
    throw new Error('Mode trigger harus contains atau exact.');
  }

  if (Object.hasOwn(result, 'responseType') && !['text', 'embed'].includes(result.responseType)) {
    throw new Error('Jenis balasan harus text atau embed.');
  }

  if (Object.hasOwn(result, 'cooldownSeconds')) {
    const cooldown = Number(result.cooldownSeconds);
    if (!Number.isInteger(cooldown) || cooldown < 0 || cooldown > MAX_COOLDOWN_SECONDS) {
      throw new Error(`Cooldown harus bilangan bulat 0-${MAX_COOLDOWN_SECONDS} detik.`);
    }
    result.cooldownSeconds = cooldown;
  }

  if (!partial || Object.hasOwn(result, 'reply')) {
    if (typeof result.reply !== 'string' || !result.reply.trim()) {
      if (result.responseType === 'text') {
        throw new Error('Isi balasan teks wajib diisi.');
      }
    } else {
      result.reply = result.reply.trim();
      if (result.reply.length > MAX_REPLY_LENGTH) {
        throw new Error(`Isi balasan maksimal ${MAX_REPLY_LENGTH} karakter.`);
      }
    }
  }

  if (result.responseType === 'embed' && Object.hasOwn(result, 'embed')) {
    result.embed = normalizeEmbed(result.embed);
    validateEmbed(result.embed);
  }

  return result;
}

function validateEmbed(embed) {
  if (!embed || (!embed.title && !embed.description)) {
    throw new Error('Embed harus memiliki title atau description.');
  }
  if (embed.title.length > 256) {
    throw new Error('Judul embed maksimal 256 karakter.');
  }
  if (embed.description.length > 4000) {
    throw new Error('Deskripsi embed maksimal 4000 karakter.');
  }
  if (embed.footer.length > 2048) {
    throw new Error('Footer embed maksimal 2048 karakter.');
  }
  if (embed.title.length + embed.description.length + embed.footer.length > 6000) {
    throw new Error('Total teks embed maksimal 6000 karakter.');
  }

  if (embed.color && !/^#[0-9a-f]{6}$/i.test(embed.color)) {
    throw new Error('Warna embed harus berformat hex, contoh: #5865F2.');
  }

  for (const [label, value] of [['URL', embed.url], ['Image', embed.image], ['Thumbnail', embed.thumbnail]]) {
    if (value.length > 2048) {
      throw new Error(`${label} embed maksimal 2048 karakter.`);
    }
    if (value && !isValidHttpUrl(value)) {
      throw new Error(`${label} embed harus berupa URL http/https yang valid.`);
    }
  }
}

function isValidHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeForMatch(value) {
  return String(value || '').trim().toLocaleLowerCase();
}

export function ruleMatchesMessage(rule, message) {
  if (!rule?.enabled || !message?.channel?.id || rule.channelId !== message.channel.id) {
    return false;
  }

  // Trigger null (catch-all / '*') membalas setiap pesan di channel-nya.
  if (!rule.trigger) return true;

  const content = normalizeForMatch(message.content);
  const trigger = normalizeForMatch(rule.trigger);
  if (!trigger) return false;

  return rule.matchMode === 'exact'
    ? content === trigger
    : content.includes(trigger);
}

function renderTemplate(template, context) {
  const author = context.author || {};
  const replacements = {
    user: `<@${author.id || ''}>`,
    username: author.displayName || author.globalName || author.username || 'User',
    server: context.guild?.name || 'Server',
    channel: context.channel?.name || 'channel',
  };

  return String(template || '').replace(/\{(user|username|server|channel)\}/gi, (_, key) => {
    return replacements[key.toLowerCase()];
  });
}

export function buildResponsePayload(rule, context) {
  const allowedMentions = {
    parse: [],
    users: context.author?.id ? [context.author.id] : [],
  };

  if (rule.responseType !== 'embed') {
    return {
      content: renderTemplate(rule.reply, context),
      allowedMentions,
    };
  }

  const rawEmbed = rule.embed || {};
  const embed = {};
  const title = renderTemplate(rawEmbed.title, context);
  const description = renderTemplate(rawEmbed.description, context);

  if (title) embed.title = title;
  if (description) embed.description = description;
  if (rawEmbed.url) embed.url = rawEmbed.url;
  if (typeof rawEmbed.footer === 'string' && rawEmbed.footer.trim()) {
    embed.footer = { text: renderTemplate(rawEmbed.footer, context) };
  }
  if (rawEmbed.image) embed.image = { url: rawEmbed.image };
  if (rawEmbed.thumbnail) embed.thumbnail = { url: rawEmbed.thumbnail };
  if (rawEmbed.color) embed.color = Number.parseInt(rawEmbed.color.slice(1), 16);

  return { embeds: [embed], allowedMentions };
}

/** Semua aturan auto-reply untuk sebuah guild. */
export async function getRules(client, guildId) {
  return (await getState(client, guildId)).rules;
}

export async function getRule(client, guildId, id) {
  const rules = await getRules(client, guildId);
  return rules.find((rule) => rule.id === String(id)) || null;
}

export async function addRule(client, guildId, input) {
  const normalized = validateRuleInput(input);
  const state = await getState(client, guildId);
  if (state.rules.length >= MAX_RULES_PER_GUILD) {
    throw new Error(`Server ini sudah mencapai batas ${MAX_RULES_PER_GUILD} aturan autoreply.`);
  }

  const existing = state.rules.find((rule) =>
    rule.channelId === normalized.channelId &&
    (rule.trigger || '').toLocaleLowerCase() === (normalized.trigger || '').toLocaleLowerCase() &&
    rule.matchMode === (normalized.matchMode || 'contains'));
  if (existing) {
    return { rule: existing, created: false };
  }

  const rule = normalizeRule({
    id: String(state.nextId),
    ...normalized,
    matchMode: normalized.matchMode || 'contains',
    responseType: normalized.responseType || 'text',
    cooldownSeconds: normalized.cooldownSeconds ?? DEFAULT_COOLDOWN_SECONDS,
    enabled: true,
    createdAt: new Date().toISOString(),
  });

  state.rules.push(rule);
  state.nextId += 1;
  await saveState(client, guildId, state);
  return { rule, created: true };
}

export async function editRule(client, guildId, id, updates) {
  const state = await getState(client, guildId);
  const rule = state.rules.find((entry) => entry.id === String(id));
  if (!rule) return null;

  const merged = {
    ...rule,
    ...updates,
    embed: updates.embed ? { ...rule.embed, ...updates.embed } : rule.embed,
  };
  const normalized = validateRuleInput(merged, { partial: true });
  const duplicate = state.rules.find((entry) =>
    entry.id !== rule.id &&
    entry.channelId === normalized.channelId &&
    (entry.trigger || '').toLocaleLowerCase() === (normalized.trigger || '').toLocaleLowerCase() &&
    entry.matchMode === normalized.matchMode);
  if (duplicate) {
    throw new Error(`Trigger tersebut sudah dipakai di aturan #${duplicate.id}.`);
  }

  Object.assign(rule, normalizeRule({ ...normalized, id: rule.id, createdAt: rule.createdAt, updatedAt: new Date().toISOString() }));
  await saveState(client, guildId, state);
  return rule;
}

export async function removeRule(client, guildId, id) {
  const state = await getState(client, guildId);
  const before = state.rules.length;
  state.rules = state.rules.filter((rule) => rule.id !== String(id));
  if (state.rules.length === before) return false;

  await saveState(client, guildId, state);
  return true;
}

export async function setRuleEnabled(client, guildId, id, enabled) {
  const state = await getState(client, guildId);
  const rule = state.rules.find((entry) => entry.id === String(id));
  if (!rule) return null;

  rule.enabled = enabled !== false;
  rule.updatedAt = new Date().toISOString();
  await saveState(client, guildId, state);
  return rule;
}

export async function clearRules(client, guildId) {
  const state = await getState(client, guildId);
  const removed = state.rules.length;
  state.rules = [];
  await saveState(client, guildId, state);
  return removed;
}

function getRulePriority(rule) {
  if (!rule.trigger) return 2;
  if (rule.matchMode === 'exact') return 0;
  return 1;
}

function isOnCooldown(key, cooldownSeconds, now) {
  if (!cooldownSeconds) return false;
  if (cooldowns.size > 10000) {
    for (const [cooldownKey, expiresAt] of cooldowns) {
      if (expiresAt <= now) cooldowns.delete(cooldownKey);
    }
  }
  const expiresAt = cooldowns.get(key) || 0;
  if (expiresAt <= now) {
    cooldowns.delete(key);
    return false;
  }
  return true;
}

export function clearAutoReplyCooldowns() {
  cooldowns.clear();
}

/** Dipanggil dari messageCreate; satu rule tertinggi boleh membalas per pesan. */
export async function handleAutoReply(message, client, now = Date.now()) {
  try {
    if (!message.guild || !message.channel?.id || !message.author || message.author.bot) return;

    const guildConfig = await getGuildConfig(client, message.guild.id);
    const prefix = guildConfig?.prefix || getCommandPrefix();
    if (prefix && message.content?.startsWith(prefix)) return;

    const rules = await getRules(client, message.guild.id);
    const matchingRules = rules
      .filter((rule) => rule.enabled && rule.channelId === message.channel.id && ruleMatchesMessage(rule, message))
      .sort((left, right) =>
        getRulePriority(left) - getRulePriority(right) ||
        (right.trigger?.length || 0) - (left.trigger?.length || 0) ||
        Number(left.id) - Number(right.id));
    const rule = matchingRules[0];
    if (!rule) return;

    const cooldownKey = `${message.guild.id}:${rule.id}:${message.author.id}`;
    if (isOnCooldown(cooldownKey, rule.cooldownSeconds, now)) return;

    await message.channel.send(buildResponsePayload(rule, message));
    if (rule.cooldownSeconds > 0) {
      cooldowns.set(cooldownKey, now + rule.cooldownSeconds * 1000);
    }
  } catch (error) {
    logger.error('Error handling auto-reply:', error);
  }
}
