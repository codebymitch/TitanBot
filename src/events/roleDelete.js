import { Events } from 'discord.js';
import { logEvent, EVENT_TYPES } from '../services/loggingService.js';
import { logger } from '../utils/logger.js';
import { buildRoleAuditLines } from '../utils/logging/logEmbeds.js';

export default {
  name: Events.GuildRoleDelete,
  once: false,

  async execute(role) {
    try {
      if (!role?.guild || !role?.client) return;

      const lines = buildRoleAuditLines(role, { includeMemberCount: true });
      const roleName = role.name || 'Unknown Role';

      await logEvent({
        client: role.client,
        guildId: role.guild.id,
        eventType: EVENT_TYPES.ROLE_DELETE,
        data: {
          title: 'Role Deleted',
          headline: `**${roleName}** was deleted`,
          lines,
        },
      });
    } catch (error) {
      logger.error('Error in roleDelete event:', error);
    }
  },
};
