import { Events } from 'discord.js';
import { logEvent, EVENT_TYPES } from '../services/loggingService.js';
import { logger } from '../utils/logger.js';
import { formatLogLine } from '../utils/logging/logEmbeds.js';

const MAX_LOGGED_EDIT_CONTENT_LENGTH = 512;

export default {
  name: Events.MessageUpdate,
  once: false,

  async execute(oldMessage, newMessage) {
    try {
      if (!newMessage?.guild || !newMessage?.client || newMessage.author?.bot) return;

      const prevContent = oldMessage?.content ?? null;
      const nextContent = newMessage.content ?? null;

      if (prevContent === nextContent) return;

      const createdTimestampSec = newMessage.createdTimestamp
        ? Math.floor(newMessage.createdTimestamp / 1000)
        : Math.floor(Date.now() / 1000);

      const metaLines = [
        formatLogLine(
          'Channel',
          newMessage.channel ? `${newMessage.channel.name} ${newMessage.channel.toString()}` : 'Unknown',
        ),
        formatLogLine('Message ID', `\`${newMessage.id}\``),
        formatLogLine('Message author', newMessage.author ? newMessage.author.toString() : 'Unknown'),
        formatLogLine('Message created', `<t:${createdTimestampSec}:R>`),
      ];

      const oldContent = prevContent || '*(empty message)*';
      const newContent = nextContent || '*(empty message)*';
      const oldContentTruncated = oldContent.length > MAX_LOGGED_EDIT_CONTENT_LENGTH
        ? `${oldContent.substring(0, MAX_LOGGED_EDIT_CONTENT_LENGTH - 3)}...`
        : oldContent;
      const newContentTruncated = newContent.length > MAX_LOGGED_EDIT_CONTENT_LENGTH
        ? `${newContent.substring(0, MAX_LOGGED_EDIT_CONTENT_LENGTH - 3)}...`
        : newContent;

      await logEvent({
        client: newMessage.client,
        guildId: newMessage.guild.id,
        eventType: EVENT_TYPES.MESSAGE_EDIT,
        data: {
          title: 'Message edited',
          lines: metaLines,
          quoted: true,
          fields: [
            { name: 'Before', value: oldContentTruncated, inline: true },
            { name: 'After', value: newContentTruncated, inline: true },
          ],
          userId: newMessage.author?.id,
          channelId: newMessage.channel?.id ?? null,
        },
      });
    } catch (error) {
      logger.error('Error in messageUpdate event:', error);
    }
  },
};
