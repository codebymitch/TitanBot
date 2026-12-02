// chatRoleRewardService.js — Beri role otomatis ke member yang chat di channel
// tertentu. Dikonfigurasi lewat command /chatrole.
//
// Data per guild disimpan lewat DB wrapper dengan bentuk:
//   { nextId, rules: [{ id, channelId, roleId, enabled, createdAt }] }
// Satu aturan = satu pasangan channel → role. Beberapa aturan boleh menunjuk
// channel yang sama (member dapat beberapa role) atau role yang sama.

import { logger } from '../utils/logger.js';
import { getFromDb, setInDb } from '../utils/database.js';

const STATE_PREFIX = 'chatRoleRewards';
const MAX_RULES_PER_GUILD = 50;
const DEFAULT_STATE = { nextId: 1, rules: [] };

function getStateKey(guildId) {
  return `${STATE_PREFIX}:${guildId}`;
}

function normalizeRule(rule) {
  if (!rule || typeof rule !== 'object') {
    return null;
  }

  const channelId = rule.channelId ? String(rule.channelId) : null;
  const roleId = rule.roleId ? String(rule.roleId) : null;
  if (!channelId || !roleId) {
    return null;
  }

  return {
    id: String(rule.id),
    channelId,
    roleId,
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

/** Semua aturan chat role untuk sebuah guild. */
export async function getRules(_client, guildId) {
  return (await getState(guildId)).rules;
}

/**
 * Tambah aturan channel → role. Kalau pasangan itu sudah ada, kembalikan
 * yang lama tanpa membuat duplikat.
 * @returns {Promise<{ rule: object, created: boolean }>}
 */
export async function addRule(guildId, { channelId, roleId }) {
  if (!channelId || !roleId) {
    throw new Error('channelId dan roleId wajib diisi.');
  }

  const state = await getState(guildId);
  const existing = state.rules.find(
    (rule) => rule.channelId === String(channelId) && rule.roleId === String(roleId),
  );
  if (existing) {
    return { rule: existing, created: false };
  }

  if (state.rules.length >= MAX_RULES_PER_GUILD) {
    throw new Error(`Server ini sudah mencapai batas ${MAX_RULES_PER_GUILD} aturan chat role.`);
  }

  const rule = {
    id: String(state.nextId),
    channelId: String(channelId),
    roleId: String(roleId),
    enabled: true,
    createdAt: new Date().toISOString(),
  };

  state.rules.push(rule);
  state.nextId += 1;
  await saveState(guildId, state);
  return { rule, created: true };
}

/**
 * Hapus aturan. Kalau `roleId` diisi, hanya aturan channel+role itu yang
 * dihapus; kalau kosong, semua aturan di channel tersebut dihapus.
 * @returns {Promise<number>} jumlah aturan yang terhapus
 */
export async function removeRules(guildId, { channelId, roleId = null }) {
  const state = await getState(guildId);
  const before = state.rules.length;

  state.rules = state.rules.filter((rule) => {
    if (rule.channelId !== String(channelId)) return true;
    if (roleId && rule.roleId !== String(roleId)) return true;
    return false;
  });

  const removed = before - state.rules.length;
  if (removed > 0) {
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

/**
 * Dipanggil dari event messageCreate. Beri role ke pengirim pesan kalau channel
 * pesan itu punya aturan chat role dan member belum punya role-nya.
 */
export async function handleChatRoleReward(message, client) {
  try {
    if (!message.guild || message.author?.bot) {
      return;
    }

    const rules = await getRules(client, message.guild.id);
    if (rules.length === 0) {
      return;
    }

    const matching = rules.filter((rule) => rule.enabled && rule.channelId === message.channel.id);
    if (matching.length === 0) {
      return;
    }

    const member = message.member
      ?? await message.guild.members.fetch(message.author.id).catch(() => null);
    if (!member) {
      return;
    }

    const botHighestPosition = message.guild.members.me?.roles?.highest?.position ?? 0;

    for (const rule of matching) {
      if (member.roles.cache.has(rule.roleId)) {
        continue;
      }

      const role = message.guild.roles.cache.get(rule.roleId);
      if (!role || role.managed) {
        continue;
      }

      // Bot tidak bisa memberi role yang posisinya sama/lebih tinggi darinya.
      if (role.position >= botHighestPosition) {
        logger.warn(`chatRoleReward: role ${rule.roleId} lebih tinggi dari role bot; dilewati (guild ${message.guild.id})`);
        continue;
      }

      await member.roles.add(role, 'Chat reward role').catch((error) => {
        logger.warn(`chatRoleReward: gagal menambah role ${rule.roleId} ke ${member.id}: ${error.message}`);
      });
    }
  } catch (error) {
    logger.error('Error handling chat role reward:', error);
  }
}
