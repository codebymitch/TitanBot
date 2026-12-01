// Server setup provisioner
//
// Membuat roles, categories dan channels dari sebuah template ke guild, tanpa
// pernah menghapus apa pun dan tanpa membuat duplikat:
// - role dengan nama sama dilewati;
// - category dengan nama sama dipakai ulang;
// - channel dengan nama sama di dalam category yang sama dilewati.
//
// Progress dilaporkan lewat callback onProgress agar command bisa menampilkan
// status pembuatan secara berkala.

import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { logger } from '../../../utils/logger.js';

const AUDIT_REASON = 'Advanced Server Setup (/setup)';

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

function buildPermissionOverwrites(guild, channelSpec, roleMap) {
  const overwrites = [];

  if (channelSpec.readonly) {
    overwrites.push({
      id: guild.roles.everyone.id,
      deny: [PermissionFlagsBits.SendMessages],
    });
  }

  if (channelSpec.private) {
    overwrites.push({
      id: guild.roles.everyone.id,
      deny: [PermissionFlagsBits.ViewChannel],
    });

    for (const roleName of channelSpec.allowRoles || []) {
      const role = roleMap.get(normalizeName(roleName));
      if (role) {
        overwrites.push({
          id: role.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.Connect],
        });
      }
    }
  }

  return overwrites;
}

/** Count every item the template will attempt to create (used for progress). */
export function countTemplateItems(template) {
  const categories = template.categories.length;
  const channels = template.categories.reduce((sum, category) => sum + category.channels.length, 0);
  return template.roles.length + categories + channels;
}

/**
 * Provision a template into a guild.
 * @param {import('discord.js').Guild} guild
 * @param {import('discord.js').import('./templates.js').ServerTemplate} template
 * @param {{ onProgress?: (progress: { done: number, total: number, label: string }) => void }} [options]
 */
export async function provisionTemplate(guild, template, { onProgress } = {}) {
  const total = countTemplateItems(template);
  let done = 0;

  const result = {
    roles: [],
    categories: [],
    channels: [],
    skippedRoles: [],
    skippedCategories: [],
    skippedChannels: [],
    errors: [],
  };

  const report = (label) => {
    if (typeof onProgress === 'function') {
      done += 1;
      try {
        onProgress({ done, total, label });
      } catch (error) {
        logger.debug('setup provisioner onProgress callback failed', { error: error.message });
      }
    }
  };

  // 1) Roles -----------------------------------------------------------------
  const existingRoleNames = new Set(guild.roles.cache.map((role) => normalizeName(role.name)));

  for (const roleSpec of template.roles) {
    const key = normalizeName(roleSpec.name);

    if (existingRoleNames.has(key)) {
      result.skippedRoles.push(roleSpec.name);
      report(`Role ${roleSpec.name} (already exists)`);
      continue;
    }

    try {
      const role = await guild.roles.create({
        name: roleSpec.name,
        color: roleSpec.color,
        hoist: Boolean(roleSpec.hoist),
        mentionable: Boolean(roleSpec.mentionable),
        permissions: roleSpec.permissions || [],
        reason: AUDIT_REASON,
      });
      existingRoleNames.add(key);
      result.roles.push(role.name);
      report(`Role ${role.name}`);
    } catch (error) {
      result.errors.push(`Role "${roleSpec.name}": ${error.message}`);
      report(`Role ${roleSpec.name} (failed)`);
    }
  }

  // Role lookup for permission overwrites (after creation so new roles resolve).
  const roleMap = new Map(guild.roles.cache.map((role) => [normalizeName(role.name), role]));

  // 2) Categories & channels -------------------------------------------------
  for (const categorySpec of template.categories) {
    const categoryKey = normalizeName(categorySpec.name);
    let parent = guild.channels.cache.find(
      (channel) => channel.type === ChannelType.GuildCategory && normalizeName(channel.name) === categoryKey,
    );

    if (parent) {
      result.skippedCategories.push(categorySpec.name);
      report(`Category ${categorySpec.name} (already exists)`);
    } else {
      try {
        parent = await guild.channels.create({
          name: categorySpec.name,
          type: ChannelType.GuildCategory,
          reason: AUDIT_REASON,
        });
        result.categories.push(parent.name);
        report(`Category ${parent.name}`);
      } catch (error) {
        result.errors.push(`Category "${categorySpec.name}": ${error.message}`);
        report(`Category ${categorySpec.name} (failed)`);
        continue;
      }
    }

    for (const channelSpec of categorySpec.channels) {
      const existing = guild.channels.cache.find(
        (channel) => channel.parentId === parent.id && normalizeName(channel.name) === normalizeName(channelSpec.name),
      );

      if (existing) {
        result.skippedChannels.push(channelSpec.name);
        report(`Channel #${channelSpec.name} (already exists)`);
        continue;
      }

      const createOptions = {
        name: channelSpec.name,
        type: resolveChannelType(channelSpec.type),
        parent: parent.id,
        permissionOverwrites: buildPermissionOverwrites(guild, channelSpec, roleMap),
        reason: AUDIT_REASON,
      };

      if (channelSpec.type === 'voice') {
        if (channelSpec.userLimit) {
          createOptions.userLimit = channelSpec.userLimit;
        }
      } else if (channelSpec.topic) {
        createOptions.topic = channelSpec.topic;
      }

      try {
        const channel = await guild.channels.create(createOptions);
        result.channels.push(channel.name);
        report(`Channel ${channelSpec.name}`);
      } catch (error) {
        // Announcement channels need the COMMUNITY feature; fall back to text.
        if (createOptions.type === ChannelType.GuildAnnouncement) {
          try {
            const fallback = await guild.channels.create({ ...createOptions, type: ChannelType.GuildText });
            result.channels.push(fallback.name);
            report(`Channel ${fallback.name}`);
            continue;
          } catch (fallbackError) {
            result.errors.push(`Channel "${channelSpec.name}": ${fallbackError.message}`);
            report(`Channel ${channelSpec.name} (failed)`);
            continue;
          }
        }

        result.errors.push(`Channel "${channelSpec.name}": ${error.message}`);
        report(`Channel ${channelSpec.name} (failed)`);
      }
    }
  }

  return result;
}
