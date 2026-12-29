import { Events } from 'discord.js';
import { logger } from '../utils/logger.js';
import { getGuildConfig, setGuildConfig } from '../services/config/guildConfig.js';
import {
  sendGuildJoinSetupConfirmation,
  setupGuildActivityChannels,
} from '../services/channelSetupService.js';

export default {
  name: Events.GuildCreate,
  async execute(guild, client) {
    try {
      logger.info('Bot joined guild', {
        event: 'guild.create',
        guildId: guild.id,
        guildName: guild.name,
        memberCount: guild.memberCount,
      });

      const config = await getGuildConfig(client, guild.id);
      await setGuildConfig(client, guild.id, config);

      const setupResult = await setupGuildActivityChannels(guild, client, { forceReset: false });
      if (setupResult.success && !setupResult.alreadyConfigured && setupResult.locks) {
        logger.info('Auto-created Activity Hub channels on guildCreate', {
          event: 'guild.create.channels_setup',
          guildId: guild.id,
          categoryId: setupResult.locks.categoryId,
          economyChannelId: setupResult.locks.economyChannelId,
          crimeChannelId: setupResult.locks.crimeChannelId,
          gamesChannelId: setupResult.locks.gamesChannelId,
        });
        await sendGuildJoinSetupConfirmation(guild, setupResult.locks);
      } else if (!setupResult.success) {
        logger.info('Skipped auto channel setup on guildCreate', {
          event: 'guild.create.channels_skipped',
          guildId: guild.id,
          reason: setupResult.reason,
        });
      }
    } catch (error) {
      logger.error(`Error initializing guild ${guild?.id} on join:`, error);
    }
  },
};
