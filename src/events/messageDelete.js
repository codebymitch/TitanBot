import { Events } from 'discord.js';
import { logEvent, EVENT_TYPES } from '../services/loggingService.js';
import { logger } from '../utils/logger.js';
import { getReactionRoleMessage, deleteReactionRoleMessage } from '../services/reactionRoleService.js';
import { formatLogLine } from '../utils/logging/logEmbeds.js';

const MAX_LOGGED_MESSAGE_CONTENT_LENGTH = 1024;

export default {
  name: Events.MessageDelete,
  once: false,

  async execute(message) {
    try {
      if (!message?.guild || !message?.client) return;

      try {
        const reactionRoleData = await getReactionRoleMessage(message.client, message.guild.id, message.id);
        if (reactionRoleData) {
          await deleteReactionRoleMessage(message.client, message.guild.id, message.id);
          logger.info(
            `Cleaned up reaction role database entry for manually deleted message ${message.id} in guild ${message.guild.id}`,
          );

          try {
            await logEvent({
              client: message.client,
              guildId: message.guild.id,
              eventType: EVENT_TYPES.REACTION_ROLE_DELETE,
              data: {
                title: 'Reaction Role Removed',
                lines: [
                  formatLogLine(
                    'Channel',
                    message.channel ? `${message.channel.name} ${message.channel.toString()}` : 'Unknown',
                  ),
                  formatLogLine('Message ID', `\`${message.id}\``),
                  formatLogLine('Cleanup', 'Database entry removed automatically'),
                ],
                quoted: true,
              },
            });
          } catch (logCleanupError) {
            logger.warn('Failed to log reaction role cleanup after manual message deletion:', logCleanupError);
          }
        }
      } catch (reactionRoleCleanupError) {
        logger.warn(`Failed to clean up reaction role data for deleted message ${message.id}:`, reactionRoleCleanupError);
      }

      if (message.author?.bot) return;

      const createdTimestampSec = message.createdTimestamp
        ? Math.floor(message.createdTimestamp / 1000)
        : Math.floor(Date.now() / 1000);

      const metaLines = [
        formatLogLine(
          'Channel',
          message.channel ? `${message.channel.name} ${message.channel.toString()}` : 'Unknown',
        ),
        formatLogLine('Message ID', `\`${message.id}\``),
        formatLogLine('Message author', message.author ? message.author.toString() : 'Unknown'),
        formatLogLine('Message created', `<t:${createdTimestampSec}:R>`),
      ];

      let messageBody = null;
      if (typeof message.content === 'string' && message.content.length > 0) {
        messageBody = message.content.length > MAX_LOGGED_MESSAGE_CONTENT_LENGTH
          ? `${message.content.substring(0, MAX_LOGGED_MESSAGE_CONTENT_LENGTH - 3)}...`
          : message.content;
      }

      const attachmentsCount = message.attachments?.size ?? 0;
      if (attachmentsCount > 0) {
        metaLines.push(formatLogLine('Attachments', String(attachmentsCount)));
      }

      await logEvent({
        client: message.client,
        guildId: message.guild.id,
        eventType: EVENT_TYPES.MESSAGE_DELETE,
        data: {
          title: 'Message deleted',
          lines: metaLines,
          quoted: true,
          section: messageBody ? { title: 'Message', body: messageBody } : null,
          userId: message.author?.id,
          channelId: message.channel?.id ?? null,
        },
      });
    } catch (error) {
      logger.error('Error in messageDelete event:', error);
    }
  },
};
