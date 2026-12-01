// commandGroupLoader.js
//
// Membangun "parent command" dari definisi di config/commands/commandGroups.js.
//
// Tujuan: mengurangi jumlah slash command TOP-LEVEL (batas Discord = 100) dengan
// menggabungkan fitur sejenis menjadi subcommand, TANPA menyentuh file command
// aslinya. File child tetap utuh (data + execute sendiri), hanya saja:
//   - child yang diserap ditandai `__groupParent` supaya tidak diregistrasi
//     sebagai command top-level lagi;
//   - parent baru dipasang di `client.commands` dan bertugas merutekan eksekusi
//     ke child yang sesuai.
//
// Karena file child tidak diubah, prefix command & alias lama tetap jalan
// (mereka memakai `client.commands.get(nama)` langsung).

import { logger } from '../../utils/logger.js';
import { commandGroups } from '../../config/commands/commandGroups.js';
import { enforceDefaultCommandPermissions } from '../../utils/permissionGuard.js';
import { enforceAbuseProtection, formatCooldownDuration } from '../../utils/abuseProtection.js';
import { createError, ErrorTypes } from '../../utils/errorHandler.js';

const SUBCOMMAND = 1;
const SUBCOMMAND_GROUP = 2;

// Discord: maksimal 25 subcommand + subcommand group per command.
const MAX_CHILD_ENTRIES = 25;
// Discord: deskripsi command maksimal 100 karakter.
const MAX_DESCRIPTION = 100;

function toJson(command) {
  if (!command?.data) return null;
  try {
    return typeof command.data.toJSON === 'function' ? command.data.toJSON() : command.data;
  } catch (error) {
    logger.warn(`commandGroupLoader: gagal membaca data command: ${error.message}`);
    return null;
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function truncate(text, max = MAX_DESCRIPTION) {
  const value = String(text ?? '').trim();
  if (!value) return 'No description';
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function mapChildSubcommand(sub) {
  return {
    type: SUBCOMMAND,
    name: sub.name,
    description: truncate(sub.description),
    options: clone(sub.options || []),
  };
}

/**
 * Bangun semua parent command dari `commandGroups` lalu pasang ke `client.commands`.
 * @param {import('discord.js').Client} client
 */
export function buildCommandGroups(client) {
  if (!client?.commands) {
    return;
  }

  let groupedTotal = 0;

  for (const group of commandGroups) {
    try {
      const grouped = applyGroup(client, group);
      if (grouped > 0) groupedTotal += grouped;
    } catch (error) {
      logger.error(`commandGroupLoader: gagal membangun group "${group?.name}":`, error);
    }
  }

  if (groupedTotal > 0) {
    logger.info(`commandGroupLoader: ${groupedTotal} command digabung ke dalam subcommand`);
  }
}

function applyGroup(client, group) {
  if (!group?.name) return 0;

  const entries = [];
  const routes = new Map();
  const absorbed = [];
  let category = null;

  // 1) Base command: subcommand-nya sendiri tetap dipertahankan.
  if (group.base) {
    const base = client.commands.get(group.base);
    if (!base) {
      logger.warn(`commandGroupLoader: base "${group.base}" untuk group "${group.name}" tidak ditemukan; dilewati`);
      return 0;
    }

    const baseJson = toJson(base);
    const baseOptions = baseJson?.options || [];

    if (baseOptions.some((opt) => opt.type === SUBCOMMAND_GROUP)) {
      logger.warn(`commandGroupLoader: base "${group.base}" memakai subcommand group; group "${group.name}" dilewati`);
      return 0;
    }

    category = base.category || 'Core';

    for (const opt of baseOptions) {
      if (opt.type !== SUBCOMMAND) continue;
      entries.push(mapChildSubcommand(opt));
      routes.set(opt.name, base);
    }
  }

  // 2) Members: diubah jadi subcommand (kalau plain) atau subcommand group
  //    (kalau dia sendiri punya subcommand).
  for (const memberName of group.members || []) {
    const member = client.commands.get(memberName);
    if (!member) {
      logger.warn(`commandGroupLoader: member "${memberName}" untuk group "${group.name}" tidak ditemukan; dilewati`);
      continue;
    }

    const memberJson = toJson(member);
    if (!memberJson?.name) continue;

    const memberOptions = memberJson.options || [];

    if (memberOptions.some((opt) => opt.type === SUBCOMMAND_GROUP)) {
      logger.warn(`commandGroupLoader: member "${memberName}" memakai subcommand group; dibiarkan top-level`);
      continue;
    }

    if (!category) category = member.category || 'Core';

    // Nama yang tampil sebagai subcommand di parent. Command boleh menimpa
    // namanya sendiri lewat __groupSubcommandName (mis. notify setup) supaya
    // nama top-level-nya bisa unik tanpa mengubah UX "/notify setup".
    const subcommandName = member.__groupSubcommandName || memberJson.name;

    const subs = memberOptions.filter((opt) => opt.type === SUBCOMMAND);

    if (subs.length > 0) {
      entries.push({
        type: SUBCOMMAND_GROUP,
        name: subcommandName,
        description: truncate(memberJson.description),
        options: subs.map(mapChildSubcommand),
      });
      for (const sub of subs) {
        routes.set(`${subcommandName} ${sub.name}`, member);
      }
    } else {
      entries.push({
        type: SUBCOMMAND,
        name: subcommandName,
        description: truncate(memberJson.description),
        options: clone(memberOptions.filter((opt) => opt.type !== SUBCOMMAND && opt.type !== SUBCOMMAND_GROUP)),
      });
      routes.set(subcommandName, member);
    }

    absorbed.push(memberName);
  }

  if (routes.size === 0) {
    logger.warn(`commandGroupLoader: group "${group.name}" tidak punya member yang bisa dipakai; dilewati`);
    return 0;
  }

  if (entries.length > MAX_CHILD_ENTRIES) {
    logger.warn(
      `commandGroupLoader: group "${group.name}" punya ${entries.length} subcommand (> ${MAX_CHILD_ENTRIES}); merge dilewati agar aman`,
    );
    return 0;
  }

  const parentData = {
    type: 1,
    name: group.name,
    description: truncate(group.description),
    options: entries,
    dm_permission: false,
  };

  const parentCommand = {
    category,
    filePath: null,
    __isCommandGroup: true,
    // Gate abuse dilakukan per-child di dalam router, bukan di parent.
    abuseProtection: { enabled: false },
    data: {
      ...parentData,
      toJSON() {
        return parentData;
      },
    },
    async execute(interaction, guildConfig, client) {
      const groupName = interaction.options.getSubcommandGroup?.(false) ?? null;
      const subName = interaction.options.getSubcommand?.(false) ?? null;
      const routeKey = groupName ? `${groupName} ${subName}` : subName;
      const target = routeKey ? routes.get(routeKey) : null;

      if (!target) {
        throw createError(
          `Tidak ada handler untuk ${interaction.commandName} ${routeKey || '(subcommand kosong)'}`,
          ErrorTypes.CONFIGURATION,
          'Subcommand itu tidak tersedia.',
          { commandName: interaction.commandName, subcommand: routeKey },
        );
      }

      // Permission milik child tetap ditegakkan (parent sengaja tanpa default perms).
      const allowed = await enforceDefaultCommandPermissions(interaction, target, {
        source: 'commandGroupLoader',
        guildConfig,
      });
      if (!allowed) return;

      // Abuse protection pakai nama child supaya cooldown-nya per-command asli.
      const abuse = await enforceAbuseProtection(interaction, target, target.data?.name);
      if (!abuse.allowed) {
        throw createError(
          `Risky command cooldown active for ${target.data?.name}`,
          ErrorTypes.RATE_LIMIT,
          `This command is on cooldown. Please wait ${formatCooldownDuration(abuse.remainingMs)} before trying again.`,
          { commandName: target.data?.name, subtype: 'command_cooldown', cooldownMs: abuse.remainingMs },
        );
      }

      await target.execute(interaction, guildConfig, client);
    },
  };

  // Kalau ada child yang punya autocomplete, teruskan juga lewat parent.
  const autocompleteTargets = [...new Set(routes.values())];
  const hasAutocomplete = autocompleteTargets.some((cmd) => typeof cmd.autocomplete === 'function');

  if (hasAutocomplete) {
    parentCommand.autocomplete = async (interaction, client) => {
      const groupName = interaction.options.getSubcommandGroup?.(false) ?? null;
      const subName = interaction.options.getSubcommand?.(false) ?? null;
      const routeKey = groupName ? `${groupName} ${subName}` : subName;
      const target = routeKey ? routes.get(routeKey) : null;

      if (typeof target?.autocomplete === 'function') {
        return target.autocomplete(interaction, client);
      }

      return interaction.respond([]).catch(() => {});
    };
  }

  // Tandai child yang diserap supaya tidak diregistrasi sebagai command top-level.
  for (const memberName of absorbed) {
    const member = client.commands.get(memberName);
    if (member) {
      member.__groupParent = group.name;
    }
  }

  client.commands.set(group.name, parentCommand);
  logger.info(`commandGroupLoader: group "${group.name}" menggabungkan ${absorbed.length} command jadi ${entries.length} subcommand`);

  return absorbed.length;
}

export default buildCommandGroups;
