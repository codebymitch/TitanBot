import { Events, PermissionFlagsBits } from 'discord.js';
import { pgDb } from '../utils/postgresDatabase.js';
import { getReactionRoleKey } from '../utils/database/keys.js';
import { logger } from '../utils/logger.js';

function getEmojiKeys(emoji) {
  const keys = new Set();
  if (!emoji) return keys;
  if (emoji.name) keys.add(emoji.name);
  if (emoji.id) {
    keys.add(emoji.id);
    keys.add(emoji.toString());
  }
  if (typeof emoji.identifier === 'string') {
    keys.add(emoji.identifier);
  }
  return keys;
}

async function resolveRoleIdForReaction(client, guildId, messageId, emoji) {
  const emojiKeys = getEmojiKeys(emoji);
  if (emojiKeys.size === 0) return null;

  if (pgDb.isAvailable()) {
    const rows = await pgDb.getReactionRolesByMessage(guildId, messageId);
    for (const row of rows) {
      if (emojiKeys.has(row.emoji)) {
        return row.role_id;
      }
    }
  }

  if (client?.db?.get) {
    const legacy = await client.db.get(getReactionRoleKey(guildId, messageId), null).catch(() => null);
    if (legacy?.roles && typeof legacy.roles === 'object') {
      for (const [mappedEmoji, roleId] of Object.entries(legacy.roles)) {
        if (emojiKeys.has(mappedEmoji)) {
          return roleId;
        }
      }
    }
  }

  return null;
}

export default {
  name: Events.MessageReactionRemove,
  once: false,

  async execute(reaction, user, client) {
    try {
      if (!user || user.bot) return;

      if (reaction.partial) {
        await reaction.fetch().catch(() => null);
      }
      if (reaction.message?.partial) {
        await reaction.message.fetch().catch(() => null);
      }

      const guild = reaction.message?.guild;
      if (!guild) return;

      const botClient = client || reaction.client;
      const roleId = await resolveRoleIdForReaction(
        botClient,
        guild.id,
        reaction.message.id,
        reaction.emoji,
      );
      if (!roleId) return;

      const botMember = guild.members.me;
      if (!botMember?.permissions?.has(PermissionFlagsBits.ManageRoles)) return;

      const role = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null);
      if (!role || role.managed) return;
      if (role.position >= botMember.roles.highest.position) return;

      const member = guild.members.cache.get(user.id) || await guild.members.fetch(user.id).catch(() => null);
      if (!member || !member.roles.cache.has(role.id)) return;

      await member.roles.remove(role, 'FallenAngel Reaction Role removed');
    } catch (error) {
      logger.warn('Error in messageReactionRemove handler:', error?.message || error);
    }
  },
};
