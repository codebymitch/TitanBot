import { Events } from 'discord.js';
import { logger } from '../utils/logger.js';
import { getGuildConfig, setGuildConfig } from '../services/config/guildConfig.js';
import { getGuildChannelLocks } from '../services/channelLockService.js';
import {
  findGuildWizardDestination,
  runInteractiveSetupWizard,
  suppressDefaultSystemMessages,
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

      await suppressDefaultSystemMessages(guild);

      const config = await getGuildConfig(client, guild.id);
      await setGuildConfig(client, guild.id, config);

      const existingLocks = await getGuildChannelLocks(client, guild.id);
      const isAlreadyConfigured = Boolean(
        existingLocks && (
          existingLocks.lastSyncedVersion > 0 ||
          existingLocks.economyChannelId ||
          existingLocks.gamesChannelId ||
          existingLocks.rulesChannelId ||
          existingLocks.ticketChannelId
        )
      );
      if (isAlreadyConfigured) {
        logger.info('Guild already has channel setup configured, skipping guildCreate wizard', {
          event: 'guild.create.wizard_skipped',
          guildId: guild.id,
        });
        return;
      }

      const destination = await findGuildWizardDestination(guild);
      if (destination?.target) {
        await runInteractiveSetupWizard({
          guild,
          client,
          messageTarget: destination.target,
          isOwnerDm: Boolean(destination.isDm),
        });
      }
    } catch (error) {
      logger.error(`Error initializing guild ${guild?.id} on join:`, error);
    }
  },
};
