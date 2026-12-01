import { Events } from 'discord.js';
import { logger } from '../utils/logger.js';
import { getGuildConfig, setGuildConfig } from '../services/config/guildConfig.js';

export default {
  name: Events.GuildCreate,
  async execute(guild, client) {
    if (!guild?.id) {
      logger.warn('guildCreate executed without a valid guild object');
      return;
    }

    const botClient = client || guild.client;

    try {
      logger.info('Bot joined guild', {
        event: 'guild.create',
        guildId: guild.id,
        guildName: guild.name,
        memberCount: guild.memberCount,
      });

      const config = await getGuildConfig(botClient, guild.id);
      if (config) {
        await setGuildConfig(botClient, guild.id, config);
      }
    } catch (error) {
      logger.error(`Error initializing guild ${guild.id} on join:`, error);
    }
  },
};
