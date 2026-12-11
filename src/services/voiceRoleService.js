// voiceRoleService.js — Beri role otomatis ke member ketika mereka masuk ke
// Voice Channel mana pun di server, dan lepas role itu ketika mereka keluar.
//
// Dikonfigurasi lewat command /voicerole. Data per-guild disimpan lewat
// client.db dengan bentuk: { enabled: boolean, roleId: string|null }.
//
// Aturan penting:
// - Role hanya diberikan saat member benar-benar MASUK voice (oldState kosong).
// - Role hanya dilepas saat member benar-benar KELUAR dari semua voice.
// - Perpindahan antar Voice Channel tidak menyentuh role (tidak lepas & beri ulang).
// - Role lain milik member tidak pernah disentuh.

import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } from 'discord.js';
import { getColor } from '../config/bot.js';
import { logger } from '../utils/logger.js';
import { getVoiceRoleConfigKey } from '../utils/database/keys.js';

export const VOICE_ROLE_BUTTON_ID = 'voicerole';

const DEFAULT_CONFIG = Object.freeze({ enabled: false, roleId: null });

function getClientDb(client) {
  return client?.db && typeof client.db.get === 'function' ? client.db : null;
}

/** Konfigurasi Voice Role untuk sebuah guild. */
export async function getVoiceRoleConfig(client, guildId) {
  const db = getClientDb(client);
  if (!db) {
    return { ...DEFAULT_CONFIG };
  }

  try {
    const raw = await db.get(getVoiceRoleConfigKey(guildId), null);
    const base = raw && typeof raw === 'object' ? raw : {};
    const roleId = base.roleId ? String(base.roleId) : null;
    return {
      enabled: base.enabled === true && Boolean(roleId),
      roleId,
    };
  } catch (error) {
    logger.error(`Error reading voice role config for guild ${guildId}:`, error);
    return { ...DEFAULT_CONFIG };
  }
}

/** Simpan konfigurasi Voice Role. Enabled dipaksa false kalau role belum diatur. */
export async function saveVoiceRoleConfig(client, guildId, config) {
  const db = getClientDb(client);
  const roleId = config?.roleId ? String(config.roleId) : null;
  const normalized = {
    enabled: Boolean(roleId) && config?.enabled === true,
    roleId,
  };

  if (!db) {
    return normalized;
  }

  await db.set(getVoiceRoleConfigKey(guildId), normalized);
  return normalized;
}

/** Aktif/nonaktifkan fitur tanpa mengubah role yang tersimpan. */
export async function setVoiceRoleEnabled(client, guildId, enabled) {
  const current = await getVoiceRoleConfig(client, guildId);
  return saveVoiceRoleConfig(client, guildId, { ...current, enabled });
}

/**
 * Pastikan role target memang bisa diberikan bot.
 * @returns {string|null} pesan error, atau null kalau valid.
 */
export function validateVoiceRole(guild, role) {
  const me = guild?.members?.me;
  if (!me?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return 'Aku butuh permission **Manage Roles** untuk memberi role ini.';
  }

  if (!role) {
    return 'Role itu tidak ditemukan di server ini.';
  }

  if (role.id === guild.id) {
    return 'Role @everyone tidak bisa dipakai.';
  }

  if (role.managed) {
    return 'Role itu dikelola integrasi/bot lain, jadi tidak bisa diberikan manual.';
  }

  if (role.position >= me.roles.highest.position) {
    return 'Role itu posisinya lebih tinggi dari role tertinggi bot, jadi aku tidak bisa memberikannya. Naikkan posisi role bot dulu.';
  }

  return null;
}

async function resolveRole(guild, roleId) {
  const cached = guild?.roles?.cache?.get?.(roleId);
  if (cached) return cached;
  if (typeof guild?.roles?.fetch !== 'function') return null;
  return guild.roles.fetch(roleId).catch(() => null);
}

function countMembersInVoice(guild) {
  const states = guild?.voiceStates?.cache;
  if (!states) return 0;

  let count = 0;
  for (const state of states.values()) {
    if (state?.channelId && !state.member?.user?.bot) {
      count += 1;
    }
  }
  return count;
}

/**
 * Inti fitur: dipanggil dari event voiceStateUpdate.
 * Memberikan role saat join, melepas role saat keluar. Move tidak diapa-apakan.
 */
export async function handleVoiceRoleUpdate(oldState, newState, client) {
  const member = newState?.member ?? oldState?.member;
  if (!member || member.user?.bot) {
    return;
  }

  const guild = newState?.guild ?? oldState?.guild;
  if (!guild) {
    return;
  }

  const oldChannelId = oldState?.channelId ?? null;
  const newChannelId = newState?.channelId ?? null;

  // Tidak ada perubahan channel (mis. self-mute/self-deaf) → tidak ada yang dilakukan.
  if (oldChannelId === newChannelId) {
    return;
  }

  const joined = !oldChannelId && Boolean(newChannelId);
  const left = Boolean(oldChannelId) && !newChannelId;

  // Perpindahan antar Voice Channel → pertahankan role, jangan lepas & beri ulang.
  if (!joined && !left) {
    return;
  }

  const config = await getVoiceRoleConfig(client, guild.id);
  if (!config.enabled || !config.roleId) {
    return;
  }

  const role = await resolveRole(guild, config.roleId);
  if (!role) {
    logger.warn(`voiceRole: role ${config.roleId} tidak ditemukan (guild ${guild.id})`);
    return;
  }

  const me = guild.members?.me;
  const hasRole = member.roles?.cache?.has?.(role.id) ?? false;

  if (joined) {
    // Cegah duplikasi: kalau member sudah punya role, tidak perlu ditambah lagi.
    if (hasRole) {
      return;
    }

    const validationError = validateVoiceRole(guild, role);
    if (validationError) {
      logger.warn(`voiceRole: tidak bisa memberi role ${role.id} di guild ${guild.id} — ${validationError}`);
      return;
    }

    await member.roles.add(role, 'Voice role: member masuk Voice Channel').catch((error) => {
      logger.warn(`voiceRole: gagal menambah role ${role.id} ke ${member.id}: ${error.message}`);
    });
    return;
  }

  // left
  if (!hasRole) {
    return;
  }

  // Bot hanya melepas role yang dikonfigurasi; role lain tidak disentuh.
  if (!me?.roles?.highest || role.position >= me.roles.highest.position) {
    logger.warn(`voiceRole: tidak bisa melepas role ${role.id} di guild ${guild.id} — posisi role terlalu tinggi.`);
    return;
  }

  await member.roles.remove(role, 'Voice role: member keluar dari Voice Channel').catch((error) => {
    logger.warn(`voiceRole: gagal melepas role ${role.id} dari ${member.id}: ${error.message}`);
  });
}

/**
 * Terapkan role ke semua member yang SEDANG berada di Voice Channel dan belum
 * memilikinya (mis. saat fitur baru diaktifkan). Tidak melepas role siapa pun.
 * @returns {Promise<number>} jumlah member yang diproses
 */
export async function syncGuildVoiceRoles(client, guild) {
  const config = await getVoiceRoleConfig(client, guild?.id);
  if (!config.enabled || !config.roleId) {
    return 0;
  }

  const states = guild?.voiceStates?.cache;
  if (!states) {
    return 0;
  }

  const role = await resolveRole(guild, config.roleId);
  const validationError = validateVoiceRole(guild, role);
  if (validationError) {
    logger.warn(`voiceRole: sync dilewati di guild ${guild.id} — ${validationError}`);
    return 0;
  }

  let processed = 0;
  for (const state of states.values()) {
    const member = state?.member;
    if (!state?.channelId || !member || member.user?.bot) {
      continue;
    }
    if (member.roles?.cache?.has?.(role.id)) {
      continue;
    }

    try {
      await member.roles.add(role, 'Voice role: sinkronisasi member yang sedang di voice');
      processed += 1;
    } catch (error) {
      logger.warn(`voiceRole: gagal sinkronisasi role ${role.id} ke ${member.id}: ${error.message}`);
    }
  }

  return processed;
}

/** Baris tombol interaktif untuk dashboard Voice Role. */
export function buildVoiceRoleComponents(config) {
  const enabled = config?.enabled === true;
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${VOICE_ROLE_BUTTON_ID}:toggle`)
        .setLabel(enabled ? 'Nonaktifkan' : 'Aktifkan')
        .setStyle(enabled ? ButtonStyle.Danger : ButtonStyle.Success)
        .setDisabled(!config?.roleId),
    ),
  ];
}

/** Embed dashboard konfigurasi Voice Role. */
export function buildVoiceRoleEmbed(guild, config) {
  const role = config?.roleId ? guild?.roles?.cache?.get?.(config.roleId) ?? null : null;

  let roleValue = '`Belum diatur`';
  if (config?.roleId) {
    roleValue = role ? `${role}` : `⚠️ Role tidak ditemukan (\`${config.roleId}\`)`;
  }

  let readiness = '`—`';
  if (role) {
    const validationError = validateVoiceRole(guild, role);
    readiness = validationError ? `⚠️ ${validationError}` : '✅ Siap diberikan';
  }

  const enabled = config?.enabled === true;
  const inVoice = countMembersInVoice(guild);

  return new EmbedBuilder()
    .setTitle('🎙️ Voice Role')
    .setColor(enabled ? getColor('success') : getColor('warning'))
    .setDescription(
      'Member otomatis mendapat role saat masuk Voice Channel, dan role dilepas saat keluar.\n'
      + 'Berlaku untuk semua Voice Channel di server ini, dan perpindahan antar channel tidak mengubah role.',
    )
    .addFields(
      { name: 'Status', value: enabled ? '✅ Aktif' : '❌ Nonaktif', inline: true },
      { name: 'Role', value: roleValue, inline: true },
      { name: 'Member di Voice', value: `${inVoice} member`, inline: true },
      { name: 'Kesiapan Role', value: readiness, inline: false },
    );
}

export default {
  VOICE_ROLE_BUTTON_ID,
  getVoiceRoleConfig,
  saveVoiceRoleConfig,
  setVoiceRoleEnabled,
  validateVoiceRole,
  handleVoiceRoleUpdate,
  syncGuildVoiceRoles,
  buildVoiceRoleComponents,
  buildVoiceRoleEmbed,
};
