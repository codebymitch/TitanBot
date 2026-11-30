// autoReplyService.js — Bot otomatis membalas pesan di channel tertentu dengan
// teks custom. Dikonfigurasi lewat command /autoreply.
//
// Data per guild disimpan lewat DB wrapper dengan bentuk:
//   { nextId, rules: [{ id, channelId, trigger, reply, enabled, createdAt }] }
// - trigger null/kosong: bot membalas SETIAP pesan di channel itu.
// - trigger diisi: bot membalas hanya jika pesan mengandung kata kunci
//   (case-insensitive, whole-word tidak wajib).
// - reply mendukung placeholder: {user} @mention, {username} displayName,
//   {server} nama guild.

import { logger } from '../utils/logger.js';
import { getFromDb, setInDb } from '../utils/database.js';
import { getGuildConfig } from './config/guildConfig.js';
import { getCommandPrefix } from '../config/bot.js';

const STATE_PREFIX = 'autoReplies';
const MAX_RULES_PER_GUILD = 50;
const MAX_REPLY_LENGTH = 2000;
const MAX_TRIGGER_LENGTH = 100;
const DEFAULT_STATE = { nextId: 1, rules: [] };

function getStateKey(guildId) {
  return `${STATE_PREFIX}:${guildId}`;
}

function normalizeRule(rule) {
  if (!rule || typeof rule !== 'object') {
    return null;
  }

  const channelId = rule.channelId ? String(rule.channelId) : null;
  const reply = typeof rule.reply === 'string' ? rule.reply.slice(0, MAX_REPLY_LENGTH) : null;
  if (!channelId || !reply) {
    return null;
  }

  const rawTrigger = typeof rule.trigger === 'string' ? rule.trigger.trim() : '';
  const trigger = rawTrigger.length > 0 ? rawTrigger.slice(0, MAX_TRIGGER_LENGTH) : null;

  return {
    id: String(rule.id),
    channelId,
    trigger,
    reply,
    enabled: rule.enabled !== false,
    createdAt: rule.createdAt || null,
  };
}

async function getState(guildId) {
  const raw = await getFromDb(getStateKey(guildId), null);
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_STATE, rules: [] };
  }

  const rules = Array.isArray(raw.rules) ? raw.rules.map(normalizeRule).filter(Boolean) : [];
  const nextId = Number.isInteger(raw.nextId) && raw.nextId > 0 ? raw.nextId : rules.length + 1;

  return { nextId, rules };
}

async function saveState(guildId, state) {
  await setInDb(getStateKey(guildId), state);
  return state;
}

/** Semua aturan auto-reply untuk sebuah guild. */
export async function getRules(_client, guildId) {
  return (await getState(guildId)).rules;
}

/**
 * Tambah aturan auto-reply. Duplikat (channel + trigger sama) tidak dibuat.
 * @returns {Promise<{ rule: object, created: boolean }>}
 */
export async function addRule(guildId, { channelId, trigger = null, reply }) {
  if (!channelId || !reply) {
    throw new Error('channelId dan reply wajib diisi.');
  }

  const normalizedTrigger = typeof trigger === 'string' && trigger.trim().length > 0
    ? trigger.trim().slice(0, MAX_TRIGGER_LENGTH)
    : null;

  const state = await getState(guildId);
  const existing = state.rules.find(
    (rule) =>
      rule.channelId === String(channelId) &&
      ((rule.trigger || null) === normalizedTrigger),
  );
  if (existing) {
    return { rule: existing, created: false };
  }

  if (state.rules.length >= MAX_RULES_PER_GUILD) {
    throw new Error(`Server ini sudah mencapai batas ${MAX_RULES_PER_GUILD} aturan auto-reply.`);
  }

  const rule = {
    id: String(state.nextId),
    channelId: String(channelId),
    trigger: normalizedTrigger,
    reply: reply.slice(0, MAX_REPLY_LENGTH),
    enabled: true,
    createdAt: new Date().toISOString(),
  };

  state.rules.push(rule);
  state.nextId += 1;
  await saveState(guildId, state);
  return { rule, created: true };
}

/**
 * Hapus aturan berdasarkan id.
 * @returns {Promise<boolean>} true kalau ada yang terhapus
 */
export async function removeRule(guildId, id) {
  const state = await getState(guildId);
  const before = state.rules.length;
  state.rules = state.rules.filter((rule) => rule.id !== String(id));
  const removed = before > state.rules.length;
  if (removed) {
    await saveState(guildId, state);
  }
  return removed;
}

export async function setRuleEnabled(guildId, id, enabled) {
  const state = await getState(guildId);
  const rule = state.rules.find((entry) => entry.id === String(id));
  if (!rule) {
    return null;
  }

  rule.enabled = enabled !== false;
  await saveState(guildId, state);
  return rule;
}

/** Ganti placeholder di pesan balasan. */
function renderReply(template, message) {
  return template
    .replace(/\{user\}/g, `<@${message.author.id}>`)
    .replace(/\{username\}/g, message.author.displayName || message.author.username)
    .replace(/\{server\}/g, message.guild?.name || 'server ini');
}

/**
 * Dipanggil dari event messageCreate. Cek aturan yang cocok untuk channel & isi
 * pesan, lalu kirim balasan.
 */
export async function handleAutoReply(message, client) {
  try {
    if (!message.guild || message.author?.bot) {
      return;
    }

    // Jangan balas pesan yang merupakan command prefix.
    const guildConfig = await getGuildConfig(client, message.guild.id);
    const prefix = guildConfig?.prefix || getCommandPrefix();
    if (prefix && message.content?.startsWith(prefix)) {
      return;
    }

    const rules = await getRules(client, message.guild.id);
    if (rules.length === 0) {
      return;
    }

    const channelRules = rules.filter((rule) => rule.enabled && rule.channelId === message.channel.id);
    if (channelRules.length === 0) {
      return;
    }

    const content = (message.content || '').toLowerCase();

    for (const rule of channelRules) {
      // Aturan tanpa trigger: balas semua pesan.
      if (rule.trigger && !content.includes(rule.trigger.toLowerCase())) {
        continue;
      }

      const rendered = renderReply(rule.reply, message);
      await message.channel.send({
        content: rendered,
        allowedMentions: { users: [message.author.id] },
      }).catch((error) => {
        logger.warn(`autoReply: gagal kirim balasan di channel ${message.channel.id}: ${error.message}`);
      });

      // Hanya satu balasan per pesan biar tidak spam.
      break;
    }
  } catch (error) {
    logger.error('Error handling auto-reply:', error);
  }
}
