import { Events, PermissionFlagsBits } from 'discord.js';
import { pgDb } from '../utils/postgresDatabase.js';
import { getReactionRoleKey } from '../utils/database/keys.js';
import { getGuildChannelLocks } from '../services/channelLockService.js';
import { createGameEmbed } from '../commands/Fun/modules/gameUtils.js';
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

async function getReactionPanelContext(client, guildId, messageId) {
  const emojiToRole = new Map();
  let isPanelMessage = false;

  if (pgDb.isAvailable()) {
    const rows = await pgDb.getReactionRolesByMessage(guildId, messageId);
    if (rows.length > 0) {
      isPanelMessage = true;
      for (const row of rows) {
        if (row.emoji && row.role_id) {
          emojiToRole.set(row.emoji, row.role_id);
        }
      }
    }
  }

  if (client?.db?.get) {
    const legacy = await client.db.get(getReactionRoleKey(guildId, messageId), null).catch(() => null);
    if (legacy?.roles && typeof legacy.roles === 'object') {
      isPanelMessage = true;
      for (const [mappedEmoji, roleId] of Object.entries(legacy.roles)) {
        if (!emojiToRole.has(mappedEmoji)) {
          emojiToRole.set(mappedEmoji, roleId);
        }
      }
    }
  }

  if (!isPanelMessage) {
    const locks = await getGuildChannelLocks(client, guildId).catch(() => null);
    if (locks?.selfrolesMessageId && String(locks.selfrolesMessageId) === String(messageId)) {
      isPanelMessage = true;
    }
  }

  return { isPanelMessage, emojiToRole };
}

export default {
  name: Events.MessageReactionAdd,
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
      const { isPanelMessage, emojiToRole } = await getReactionPanelContext(
        botClient,
        guild.id,
        reaction.message.id,
      );

      if (!isPanelMessage) return;

      const emojiKeys = getEmojiKeys(reaction.emoji);
      let matchedRoleId = null;
      for (const key of emojiKeys) {
        if (emojiToRole.has(key)) {
          matchedRoleId = emojiToRole.get(key);
          break;
        }
      }

      const botMember = guild.members.me;

      if (!matchedRoleId) {
        // Invalid emoji reacted on a Reaction Roles panel -> remove & politely warn user
        if (botMember?.permissions?.has(PermissionFlagsBits.ManageMessages)) {
          await reaction.users.remove(user.id).catch(() => null);
        }

        const allowedEmojis = [...emojiToRole.keys()];
        const allowedDisplay = allowedEmojis.length > 0
          ? allowedEmojis.join('  ')
          : '📝  🎉  💈  🥂  📹';

        const warnEmbed = createGameEmbed({
          title: '🎭 Reaction Roles — Invalid Emoji',
          description: [
            `Please only react with the listed role emojis in **${guild.name}** (<#${reaction.message.channelId}>):`,
            '',
            `**Allowed Emojis:** ${allowedDisplay}`,
          ].join('\n'),
          color: 0xF59E0B,
        });

        let dmSent = false;
        try {
          await user.send({ embeds: [warnEmbed] });
          dmSent = true;
        } catch {
          dmSent = false;
        }

        if (!dmSent && reaction.message.channel?.isSendable?.()) {
          const channelWarn = await reaction.message.channel.send({
            content: `<@${user.id}>`,
            embeds: [warnEmbed],
          }).catch(() => null);

          if (channelWarn) {
            const timer = setTimeout(() => {
              channelWarn.delete().catch(() => null);
            }, 6000);
            if (typeof timer.unref === 'function') timer.unref();
          }
        }
        return;
      }

      if (!botMember?.permissions?.has(PermissionFlagsBits.ManageRoles)) return;

      const role = guild.roles.cache.get(matchedRoleId) || await guild.roles.fetch(matchedRoleId).catch(() => null);
      if (!role || role.managed) return;
      if (role.position >= botMember.roles.highest.position) return;

      const member = guild.members.cache.get(user.id) || await guild.members.fetch(user.id).catch(() => null);
      if (!member || member.roles.cache.has(role.id)) return;

      await member.roles.add(role, 'FallenAngel Reaction Role added');
    } catch (error) {
      logger.warn('Error in messageReactionAdd handler:', error?.message || error);
    }
  },
};

