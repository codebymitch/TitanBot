// Server setup provisioner (V2)
//
// Membuat roles, categories dan channels dari sebuah template ke guild tanpa
// pernah menghapus apa pun dan tanpa membuat duplikat:
// - role dengan nama tampil sama dilewati;
// - category dengan nama tampil sama dipakai ulang;
// - channel dengan nama tampil sama di dalam category yang sama dilewati.
//
// Urutan pembuatan dibuat per-tahap (roles -> categories -> text channels ->
// voice channels) supaya:
// - progress bisa dilaporkan per tahap ke command,
// - category/parent sudah ada saat child channel dibuat,
// - role sudah ada saat permission overwrite dipasang.
//
// Progress dilaporkan lewat callback onProgress agar command bisa menampilkan
// status pembuatan secara berkala.

import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { logger } from '../../../utils/logger.js';
import {
  channelDisplayName,
  categoryDisplayName,
  roleDisplayName,
} from './templates.js';

const P = PermissionFlagsBits;
const AUDIT_REASON = 'Advanced Server Setup (/setupserver)';

/** Nama channel yang selalu mengizinkan slash command dari semua member. */
const BOT_COMMAND_CHANNEL = 'bot-commands';

/** Lowercase, trim and collapse whitespace for stable name comparison. */
export function normalizeName(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function resolveChannelType(type) {
  switch (type) {
    case 'voice':
      return ChannelType.GuildVoice;
    case 'announcement':
      return ChannelType.GuildAnnouncement;
    case 'forum':
      return ChannelType.GuildForum;
    case 'text':
    default:
      return ChannelType.GuildText;
  }
}

/**
 * Overwrite accumulator yang menggabungkan allow/deny per id sehingga tidak ada
 * dua entri overwrite untuk role yang sama (Discord menolak duplikat).
 */
function createOverwriteSet() {
  const map = new Map();

  const ensure = (id) => {
    if (!map.has(id)) {
      map.set(id, { id, allow: new Set(), deny: new Set() });
    }
    return map.get(id);
  };

  return {
    allow(id, permissions) {
      const entry = ensure(id);
      for (const permission of permissions) entry.allow.add(permission);
    },
    deny(id, permissions) {
      const entry = ensure(id);
      for (const permission of permissions) entry.deny.add(permission);
    },
    toArray() {
      return [...map.values()]
        .map(({ id, allow, deny }) => {
          const overwrite = { id };
          // Jangan pernah menandai allow & deny untuk permission yang sama.
          for (const permission of deny) allow.delete(permission);
          if (allow.size > 0) overwrite.allow = [...allow];
          if (deny.size > 0) overwrite.deny = [...deny];
          return overwrite;
        })
        .filter((overwrite) => overwrite.allow || overwrite.deny);
    },
  };
}

/** Overwrites untuk category STAFF AREA (privat untuk @everyone). */
function buildCategoryOverwrites(guild, staffRoleIds) {
  const set = createOverwriteSet();
  set.deny(guild.roles.everyone.id, [P.ViewChannel]);
  for (const roleId of staffRoleIds) {
    set.allow(roleId, [
      P.ViewChannel,
      P.SendMessages,
      P.ReadMessageHistory,
      P.Connect,
      P.Speak,
    ]);
  }
  return set.toArray();
}

/** Overwrites untuk sebuah channel, memperhitungkan apakah di dalam STAFF AREA. */
function buildChannelOverwrites(guild, channelSpec, { staffRoleIds, isStaffCategory }) {
  const set = createOverwriteSet();
  const everyoneId = guild.roles.everyone.id;
  const isVoice = channelSpec.type === 'voice';
  const isAnnouncement = channelSpec.type === 'announcement';

  if (isStaffCategory) {
    // Staff area: @everyone tidak boleh melihat, staff role boleh penuh.
    set.deny(everyoneId, [P.ViewChannel]);
    for (const roleId of staffRoleIds) {
      set.allow(roleId, [
        P.ViewChannel,
        P.SendMessages,
        P.ReadMessageHistory,
        P.AttachFiles,
        P.EmbedLinks,
        P.Connect,
        P.Speak,
      ]);
    }
    return set.toArray();
  }

  // Channel publik: semua orang boleh melihat (voice juga boleh connect/speak).
  set.allow(everyoneId, isVoice ? [P.ViewChannel, P.Connect, P.Speak] : [P.ViewChannel]);

  // Channel readonly / announcement: hanya staff yang boleh mengirim pesan.
  if (channelSpec.readonly || isAnnouncement) {
    set.deny(everyoneId, [P.SendMessages]);
    for (const roleId of staffRoleIds) {
      set.allow(roleId, [P.SendMessages]);
    }
  }

  // Channel bot-commands: pastikan slash command tetap bisa dipakai.
  if (channelSpec.name === BOT_COMMAND_CHANNEL) {
    set.allow(everyoneId, [P.UseApplicationCommands, P.SendMessages]);
  }

  return set.toArray();
}

/**
 * Best-effort: susun kembali role yang baru dibuat supaya urutan template
 * (index 0 = tertinggi) tercermin di hierarchy Discord. Gagal di tengah jalan
 * tidak menghentikan setup.
 */
async function applyRoleHierarchy(guild, createdRoles) {
  if (createdRoles.length < 2) {
    return;
  }

  const highest = guild.members?.me?.roles?.highest;
  if (!highest) {
    return;
  }

  let target = highest.position - 1;
  for (const role of createdRoles) {
    if (target < 1) break;
    try {
      await role.setPosition(target);
    } catch (error) {
      logger.debug('setup provisioner role reorder skipped', {
        roleId: role.id,
        error: error.message,
      });
    }
    target -= 1;
  }
}

/** Petakan nama role template ke nama tampilnya (agar staffRoles bisa dicari). */
function buildSpecDisplayMap(template) {
  const map = new Map();
  for (const roleSpec of template.roles) {
    map.set(normalizeName(roleSpec.name), roleDisplayName(roleSpec));
  }
  return map;
}

function resolveStaffRoleIds(guild, template, specDisplayMap) {
  const ids = [];
  for (const staffName of template.staffRoles || []) {
    const display = specDisplayMap.get(normalizeName(staffName)) || staffName;
    const role = guild.roles.cache.find((candidate) => normalizeName(candidate.name) === normalizeName(display));
    if (role) {
      ids.push(role.id);
    } else {
      logger.debug('setup provisioner could not resolve staff role', { staffName });
    }
  }
  return ids;
}

/**
 * Provision a template into a guild.
 * @param {import('discord.js').Guild} guild
 * @param {import('./templates.js').ServerTemplate} template
 * @param {{ onProgress?: (progress: { done: number, total: number, label: string }) => void }} [options]
 */
export async function provisionTemplate(guild, template, { onProgress } = {}) {
  const textChannelSpecs = [];
  const voiceChannelSpecs = [];
  for (const category of template.categories) {
    // index/total dipakai untuk menentukan prefix ╭／│／╰ tiap channel.
    const total = category.channels.length;
    category.channels.forEach((channel, index) => {
      const entry = { category, channel, index, total };
      if (channel.type === 'voice') voiceChannelSpecs.push(entry);
      else textChannelSpecs.push(entry);
    });
  }

  const total =
    template.roles.length +
    template.categories.length +
    textChannelSpecs.length +
    voiceChannelSpecs.length;

  let done = 0;
  const report = (label) => {
    done += 1;
    if (typeof onProgress === 'function') {
      try {
        onProgress({ done, total, label });
      } catch (error) {
        logger.debug('setup provisioner onProgress callback failed', { error: error.message });
      }
    }
  };

  const result = {
    roles: [],
    categories: [],
    textChannels: [],
    voiceChannels: [],
    skippedRoles: [],
    skippedCategories: [],
    skippedTextChannels: [],
    skippedVoiceChannels: [],
    errors: [],
  };

  // 1) Roles -----------------------------------------------------------------
  const existingRoleNames = new Set(guild.roles.cache.map((role) => normalizeName(role.name)));
  const createdRoles = [];

  for (const roleSpec of template.roles) {
    const displayName = roleDisplayName(roleSpec);
    const key = normalizeName(displayName);

    if (existingRoleNames.has(key)) {
      result.skippedRoles.push(displayName);
      report(`Role ${displayName} (already exists)`);
      continue;
    }

    try {
      const role = await guild.roles.create({
        name: displayName,
        color: roleSpec.color,
        hoist: Boolean(roleSpec.hoist),
        mentionable: Boolean(roleSpec.mentionable),
        permissions: roleSpec.permissions || [],
        reason: AUDIT_REASON,
      });
      existingRoleNames.add(key);
      createdRoles.push(role);
      result.roles.push(role.name);
      report(`Role ${role.name}`);
    } catch (error) {
      result.errors.push(`Role "${displayName}": ${error.message}`);
      report(`Role ${displayName} (failed)`);
    }
  }

  await applyRoleHierarchy(guild, createdRoles);

  // Role lookup untuk permission overwrites (setelah role dibuat).
  const specDisplayMap = buildSpecDisplayMap(template);
  const staffRoleIds = resolveStaffRoleIds(guild, template, specDisplayMap);

  // 2) Categories ------------------------------------------------------------
  const parentByCategory = new Map();

  for (const categorySpec of template.categories) {
    const displayName = categoryDisplayName(categorySpec);
    const key = normalizeName(displayName);

    const existingParent = guild.channels.cache.find(
      (channel) => channel.type === ChannelType.GuildCategory && normalizeName(channel.name) === key,
    );

    if (existingParent) {
      parentByCategory.set(categorySpec, existingParent);
      result.skippedCategories.push(displayName);
      report(`Category ${displayName} (already exists)`);
      continue;
    }

    try {
      const parent = await guild.channels.create({
        name: displayName,
        type: ChannelType.GuildCategory,
        ...(categorySpec.staff ? { permissionOverwrites: buildCategoryOverwrites(guild, staffRoleIds) } : {}),
        reason: AUDIT_REASON,
      });
      parentByCategory.set(categorySpec, parent);
      result.categories.push(parent.name);
      report(`Category ${parent.name}`);
    } catch (error) {
      result.errors.push(`Category "${displayName}": ${error.message}`);
      report(`Category ${displayName} (failed)`);
    }
  }

  // 3) & 4) Channels ---------------------------------------------------------
  const createChannels = async (specs, voice) => {
    for (const { category, channel, index, total } of specs) {
      const displayName = channelDisplayName(channel, index, total);
      const parent = parentByCategory.get(category);

      if (!parent) {
        result.errors.push(`Channel "${displayName}": parent category was not created`);
        report(`Channel ${displayName} (skipped)`);
        continue;
      }

      const existing = guild.channels.cache.find(
        (candidate) =>
          candidate.parentId === parent.id && normalizeName(candidate.name) === normalizeName(displayName),
      );

      if (existing) {
        (voice ? result.skippedVoiceChannels : result.skippedTextChannels).push(displayName);
        report(`Channel ${displayName} (already exists)`);
        continue;
      }

      const createOptions = {
        name: displayName,
        type: resolveChannelType(channel.type),
        parent: parent.id,
        permissionOverwrites: buildChannelOverwrites(guild, channel, {
          staffRoleIds,
          isStaffCategory: Boolean(category.staff),
        }),
        reason: AUDIT_REASON,
      };

      if (voice) {
        if (channel.userLimit) {
          createOptions.userLimit = channel.userLimit;
        }
      } else if (channel.topic) {
        createOptions.topic = channel.topic;
      }

      try {
        const created = await guild.channels.create(createOptions);
        (voice ? result.voiceChannels : result.textChannels).push(created.name);
        report(`Channel ${displayName}`);
      } catch (error) {
        // Announcement channels butuh fitur COMMUNITY; fallback ke text channel.
        if (createOptions.type === ChannelType.GuildAnnouncement) {
          try {
            const fallback = await guild.channels.create({ ...createOptions, type: ChannelType.GuildText });
            result.textChannels.push(fallback.name);
            report(`Channel ${displayName}`);
            continue;
          } catch (fallbackError) {
            result.errors.push(`Channel "${displayName}": ${fallbackError.message}`);
            report(`Channel ${displayName} (failed)`);
            continue;
          }
        }

        result.errors.push(`Channel "${displayName}": ${error.message}`);
        report(`Channel ${displayName} (failed)`);
      }
    }
  };

  await createChannels(textChannelSpecs, false);
  await createChannels(voiceChannelSpecs, true);

  return result;
}
