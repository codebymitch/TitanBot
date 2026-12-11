// tagRoleService.js — Beri role otomatis berdasarkan Discord Server Tag
// (Primary Guild Tag) yang dipasang member di profil mereka.
//
// Dikonfigurasi lewat command /tagrole. Data per-guild disimpan lewat client.db
// dengan bentuk: { tags: { "ABCD": "roleId", "WXYZ": "roleId2" } }.
//
// CATATAN API (penting & transparan):
// Discord mengekspos Server Tag pada objek User lewat field `primary_guild`
// ({ identity_guild_id, identity_enabled, tag, badge }). Perubahannya dikirim
// oleh gateway di dalam event GUILD_MEMBER_UPDATE, dan discord.js mem-parse-nya
// sebagai perubahan pada objek User sehingga di-emit sebagai event `userUpdate`
// (bukan `guildMemberUpdate`). Fitur ini murni memakai data itu — BUKAN nickname,
// username, custom status, atau message content.
//
// Aturan penting:
// - Hanya role yang terdaftar di konfigurasi yang pernah diberi/dicabut.
// - Role lain milik member tidak pernah disentuh.
// - Pemberian/pencabutan dijaga agar tidak berulang tanpa perubahan nyata.

import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { getColor } from '../config/bot.js';
import { logger } from '../utils/logger.js';
import { getTagRoleConfigKey } from '../utils/database/keys.js';

// Format Server Tag Discord: 2–4 karakter huruf/angka (mis. "ABCD", "X1").
const TAG_PATTERN = /^[A-Z0-9]{2,4}$/;

const EMPTY_CONFIG = Object.freeze({ tags: {} });

function getClientDb(client) {
  return client?.db && typeof client.db.get === 'function' ? client.db : null;
}

/** Normalisasi sebuah tag: rapikan + jadikan huruf besar. */
export function normalizeTag(tag) {
  return String(tag ?? '').trim().toUpperCase();
}

/** @returns {string|null} pesan error, atau null kalau format tag valid. */
export function validateTagFormat(tag) {
  const normalized = normalizeTag(tag);
  if (!normalized) {
    return 'Tag tidak boleh kosong.';
  }
  if (!TAG_PATTERN.test(normalized)) {
    return 'Format tag tidak valid. Gunakan 2–4 karakter huruf/angka tanpa spasi (contoh: `ABCD`).';
  }
  return null;
}

function normalizeConfig(raw) {
  const base = raw && typeof raw === 'object' ? raw : {};
  const source = base.tags && typeof base.tags === 'object' ? base.tags : {};
  const tags = {};

  for (const [rawTag, roleId] of Object.entries(source)) {
    const tag = normalizeTag(rawTag);
    if (!tag || !roleId) {
      continue;
    }
    tags[tag] = String(roleId);
  }

  return { tags };
}

/** Konfigurasi Tag Role untuk sebuah guild. Persisten (tahan restart). */
export async function getTagRoleConfig(client, guildId) {
  const db = getClientDb(client);
  if (!db) {
    return { tags: {} };
  }

  try {
    const raw = await db.get(getTagRoleConfigKey(guildId), null);
    return normalizeConfig(raw);
  } catch (error) {
    logger.error(`Error reading tag role config for guild ${guildId}:`, error);
    return { tags: {} };
  }
}

/** Simpan konfigurasi Tag Role (dinormalisasi). */
export async function saveTagRoleConfig(client, guildId, config) {
  const normalized = normalizeConfig({ tags: config?.tags ?? config });

  const db = getClientDb(client);
  if (!db) {
    return normalized;
  }

  await db.set(getTagRoleConfigKey(guildId), normalized);
  return normalized;
}

/**
 * Hubungkan sebuah tag dengan role. Kalau tag sudah ada, role-nya diperbarui.
 * @returns {Promise<{ config: object, previousRoleId: string|null, created: boolean }>}
 */
export async function addTagRole(client, guildId, tag, roleId) {
  const key = normalizeTag(tag);
  const current = await getTagRoleConfig(client, guildId);
  const previousRoleId = current.tags[key] ?? null;

  const config = await saveTagRoleConfig(client, guildId, {
    tags: { ...current.tags, [key]: String(roleId) },
  });

  return { config, previousRoleId, created: previousRoleId === null };
}

/**
 * Hapus konfigurasi sebuah tag.
 * @returns {Promise<{ config: object, removedRoleId: string|null }>}
 */
export async function removeTagRole(client, guildId, tag) {
  const key = normalizeTag(tag);
  const current = await getTagRoleConfig(client, guildId);
  const removedRoleId = current.tags[key] ?? null;

  const tags = { ...current.tags };
  delete tags[key];

  const config = await saveTagRoleConfig(client, guildId, { tags });
  return { config, removedRoleId };
}

/** Hapus seluruh konfigurasi Tag Role di sebuah guild. */
export async function clearTagRoles(client, guildId) {
  return saveTagRoleConfig(client, guildId, { tags: {} });
}

/**
 * Pastikan bot benar-benar bisa memberikan role ini.
 * @returns {string|null} pesan error, atau null kalau valid.
 */
export function validateTagRole(guild, role) {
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

/**
 * Server Tag yang SEDANG dipajang oleh user (null kalau tidak ada).
 * Hanya dianggap ada kalau identitas guild tag dalam keadaan aktif.
 */
export function getDisplayedTag(user) {
  const primaryGuild = user?.primaryGuild;
  if (!primaryGuild || primaryGuild.identityEnabled !== true) {
    return null;
  }
  const tag = primaryGuild.tag ? normalizeTag(primaryGuild.tag) : '';
  return tag || null;
}

function getManagedRoleIds(config) {
  return new Set(Object.values(config?.tags ?? {}));
}

/**
 * Selaraskan role seorang member dengan tag yang sedang dipajangnya.
 * - Memberikan role milik tag yang cocok.
 * - Mencabut role Tag Role lain yang tidak lagi cocok.
 * - Tidak pernah menyentuh role yang tidak dikelola fitur ini.
 */
async function applyTagRoleForMember(guild, member, config, displayedTag) {
  const desiredRoleId = displayedTag ? config.tags[displayedTag] ?? null : null;

  let changed = 0;

  for (const roleId of getManagedRoleIds(config)) {
    const hasRole = member.roles?.cache?.has?.(roleId) ?? false;
    const shouldHave = roleId === desiredRoleId;

    // Tidak ada yang perlu diubah → hindari operasi berulang yang tak perlu.
    if (shouldHave === hasRole) {
      continue;
    }

    const role = await resolveRole(guild, roleId);
    if (!role) {
      logger.warn(`tagRole: role ${roleId} tidak ditemukan (guild ${guild.id})`);
      continue;
    }

    const validationError = validateTagRole(guild, role);
    if (validationError) {
      logger.warn(`tagRole: tidak bisa ${shouldHave ? 'memberi' : 'mencabut'} role ${roleId} di guild ${guild.id} — ${validationError}`);
      continue;
    }

    try {
      if (shouldHave) {
        await member.roles.add(role, 'Tag role: member memasang Server Tag');
      } else {
        await member.roles.remove(role, 'Tag role: member melepas/mengganti Server Tag');
      }
      changed += 1;
    } catch (error) {
      logger.warn(`tagRole: gagal ${shouldHave ? 'menambah' : 'mencabut'} role ${roleId} pada ${member.id}: ${error.message}`);
    }
  }

  return changed;
}

/**
 * Inti fitur: dipanggil dari event `userUpdate`.
 * Bereaksi HANYA kalau Server Tag yang dipajang berubah, lalu selaraskan role
 * di setiap guild tempat user menjadi member (berdasarkan cache member).
 * @returns {Promise<number>} jumlah perubahan role
 */
export async function handlePrimaryGuildUpdate(oldUser, newUser, client) {
  if (!newUser || newUser.bot) {
    return 0;
  }

  const oldTag = getDisplayedTag(oldUser);
  const newTag = getDisplayedTag(newUser);

  // Tidak ada perubahan Server Tag (mis. hanya ganti username/avatar) → abaikan.
  if (oldTag === newTag) {
    return 0;
  }

  const guilds = client?.guilds?.cache;
  if (!guilds || typeof guilds.values !== 'function') {
    return 0;
  }

  const userId = newUser.id;
  let changed = 0;

  for (const guild of guilds.values()) {
    const member = guild.members?.cache?.get?.(userId) ?? null;
    if (!member || member.user?.bot) {
      continue;
    }

    const config = await getTagRoleConfig(client, guild.id);
    if (getManagedRoleIds(config).size === 0) {
      continue;
    }

    changed += await applyTagRoleForMember(guild, member, config, newTag);
  }

  if (changed > 0) {
    logger.debug(`tagRole: ${changed} perubahan role untuk user ${userId} (tag ${oldTag ?? '—'} → ${newTag ?? '—'})`);
  }

  return changed;
}

/**
 * Terapkan role ke member yang SEDANG memajang tag terdaftar dan belum
 * memilikinya (mis. saat fitur baru dikonfigurasi). Best-effort, hanya atas
 * member yang sudah ada di cache, dan tidak melepas role siapa pun.
 * @returns {Promise<number>} jumlah member yang diproses
 */
export async function syncGuildTagRoles(client, guild) {
  const config = await getTagRoleConfig(client, guild?.id);
  if (getManagedRoleIds(config).size === 0) {
    return 0;
  }

  const members = guild?.members?.cache;
  if (!members || typeof members.values !== 'function') {
    return 0;
  }

  let processed = 0;
  for (const member of members.values()) {
    if (!member || member.user?.bot) {
      continue;
    }

    const displayedTag = getDisplayedTag(member.user);
    if (!displayedTag || !config.tags[displayedTag]) {
      continue;
    }

    if (member.roles?.cache?.has?.(config.tags[displayedTag])) {
      continue;
    }

    processed += await applyTagRoleForMember(guild, member, config, displayedTag);
  }

  return processed;
}

/** Daftar entri { tag, roleId } yang terurut berdasarkan tag. */
export function getTagRoleEntries(config) {
  return Object.entries(config?.tags ?? {})
    .map(([tag, roleId]) => ({ tag, roleId }))
    .sort((a, b) => a.tag.localeCompare(b.tag));
}

function describeEntry(guild, tag, roleId) {
  const role = guild?.roles?.cache?.get?.(roleId) ?? null;
  if (!role) {
    return { tag, roleId, role: null, ok: false, reason: 'Role tidak ditemukan' };
  }
  const error = validateTagRole(guild, role);
  return { tag, roleId, role, ok: !error, reason: error };
}

/** Embed ringkasan/dashboard konfigurasi Tag Role. */
export function buildTagRoleEmbed(guild, config) {
  const entries = getTagRoleEntries(config);
  const active = entries.length > 0;
  const me = guild?.members?.me;
  const hasManageRoles = Boolean(me?.permissions?.has(PermissionFlagsBits.ManageRoles));

  const botStatus = hasManageRoles
    ? `✅ Punya **Manage Roles** (posisi tertinggi: ${me.roles.highest.position})`
    : '⚠️ Bot belum punya permission **Manage Roles**';

  const embed = new EmbedBuilder()
    .setTitle('🏷️ Tag Roles')
    .setColor(active ? getColor('success') : getColor('warning'))
    .setDescription(
      'Hubungkan **Discord Server Tag** dengan role. Member otomatis mendapat role saat memajang tag terdaftar '
      + 'di profilnya, dan role dicabut saat tag dilepas atau diganti.\n'
      + 'Deteksi memakai Server Tag asli dari Discord (bukan nickname/username/custom status).',
    )
    .addFields(
      { name: 'Status', value: active ? '✅ Aktif' : '❌ Belum ada konfigurasi', inline: true },
      { name: 'Jumlah Tag', value: `${entries.length} tag`, inline: true },
      { name: 'Kesiapan Bot', value: botStatus, inline: false },
    );

  if (active) {
    const lines = entries.map(({ tag, roleId }) => {
      const info = describeEntry(guild, tag, roleId);
      if (!info.role) {
        return `\`${tag}\` → ⚠️ Role tidak ditemukan (\`${roleId}\`)`;
      }
      const status = info.ok ? '✅' : '⚠️';
      return `\`${tag}\` → ${info.role} ${status}`;
    });
    embed.addFields({ name: 'Pemetaan Tag → Role', value: lines.join('\n'), inline: false });
  } else {
    embed.addFields({
      name: 'Cara Pakai',
      value: 'Tambahkan pemetaan dengan `/tagrole add`, lalu minta member memasang tag tersebut lewat pengaturan profil Discord mereka.',
      inline: false,
    });
  }

  return embed;
}

/** Embed detail untuk satu tag tertentu. */
export function buildTagRoleDetailEmbed(guild, config, tag) {
  const key = normalizeTag(tag);
  const roleId = config?.tags?.[key] ?? null;

  if (!roleId) {
    return new EmbedBuilder()
      .setTitle(`🏷️ Tag \`${key}\``)
      .setColor(getColor('warning'))
      .setDescription('Tag ini belum dikonfigurasi di server ini.');
  }

  const info = describeEntry(guild, key, roleId);
  const readiness = info.ok
    ? '✅ Siap diberikan otomatis'
    : `⚠️ ${info.reason}`;

  return new EmbedBuilder()
    .setTitle(`🏷️ Tag \`${key}\``)
    .setColor(info.ok ? getColor('success') : getColor('warning'))
    .setDescription('Detail konfigurasi Tag Role untuk tag ini.')
    .addFields(
      { name: 'Tag', value: `\`${key}\``, inline: true },
      { name: 'Role', value: info.role ? `${info.role}` : `⚠️ Tidak ditemukan (\`${roleId}\`)`, inline: true },
      { name: 'Status Sinkronisasi', value: readiness, inline: false },
    );
}

export default {
  normalizeTag,
  validateTagFormat,
  getTagRoleConfig,
  saveTagRoleConfig,
  addTagRole,
  removeTagRole,
  clearTagRoles,
  validateTagRole,
  getDisplayedTag,
  handlePrimaryGuildUpdate,
  syncGuildTagRoles,
  getTagRoleEntries,
  buildTagRoleEmbed,
  buildTagRoleDetailEmbed,
};
