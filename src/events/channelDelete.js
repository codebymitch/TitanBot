import {
    getTicketData,
    saveTicketData,
    setInDb,
} from '../utils/database.js';
import { getServerCounters, saveServerCounters } from '../services/serverstatsService.js';
import { logger } from '../utils/logger.js';

export default {
    name: 'channelDelete',
    async execute(channel, client) {
        const botClient = client || channel?.client;

        if (!channel?.guild) {
            return;
        }

        // معالجة حذف قناة تذكرة نصية (GuildText = 0)
        if (channel.type === 0) {
            try {
                const ticketData = await getTicketData(channel.guild.id, channel.id);
                if (ticketData && ticketData.status === 'open') {
                    ticketData.status = 'deleted';
                    ticketData.closedAt = new Date().toISOString();
                    await saveTicketData(channel.guild.id, channel.id, ticketData);
                    logger.info(
                        `Ticket channel ${channel.id} was manually deleted in guild ${channel.guild.id}, marked as deleted`,
                    );
                }
            } catch (err) {
                logger.warn(`Could not clean up ticket record for deleted channel ${channel.id}:`, err);
            }
            return;
        }

        // متابعة القنوات الصوتية (2) والتصنيفات (4) فقط
        if (channel.type !== 2 && channel.type !== 4) {
            return;
        }

        const guildId = channel.guild.id;

        try {
            const counters = await getServerCounters(botClient, guildId);
            const orphanedCounter = Array.isArray(counters)
                ? counters.find((c) => c.channelId === channel.id)
                : null;

            if (orphanedCounter) {
                logger.info(
                    `Counter channel ${channel.name} (${channel.id}) was deleted, removing counter ${orphanedCounter.id} from database`,
                );

                const updatedCounters = counters.filter((c) => c.channelId !== channel.id);
                const success = await saveServerCounters(botClient, guildId, updatedCounters);

                if (success) {
                    logger.info(
                        `Successfully removed orphaned counter ${orphanedCounter.id} (type: ${orphanedCounter.type}) from guild ${guildId}`,
                    );
                } else {
                    logger.warn(`Failed to remove orphaned counter ${orphanedCounter.id} from guild ${guildId}`);
                }
            }

            // إذا كنت تستخدم Join to Create، اربط دواله من ملفه الصحيح بدلاً من استيرادها من database.js
            const dbRef = botClient?.db;
            const jtcConfig = dbRef?.get
                ? await dbRef.get(`guild:${guildId}:jointocreate`, null)
                : null;

            if (!jtcConfig?.enabled) {
                return;
            }

            if (Array.isArray(jtcConfig.triggerChannels) && jtcConfig.triggerChannels.includes(channel.id)) {
                jtcConfig.triggerChannels = jtcConfig.triggerChannels.filter((id) => id !== channel.id);
                await setInDb(`guild:${guildId}:jointocreate`, jtcConfig);
                logger.info(`Removed deleted Join to Create trigger channel ${channel.id} in guild ${guildId}`);
            }

            if (jtcConfig.temporaryChannels && typeof jtcConfig.temporaryChannels === 'object' && jtcConfig.temporaryChannels[channel.id]) {
                delete jtcConfig.temporaryChannels[channel.id];
                await setInDb(`guild:${guildId}:jointocreate`, jtcConfig);
                logger.info(`Removed deleted Join to Create temporary channel ${channel.id} in guild ${guildId}`);
            }

            if (jtcConfig.categoryId === channel.id) {
                logger.warn(
                    `Category ${channel.name} (${channel.id}) used for Join to Create temporary channels was deleted. Join to Create will be disabled.`,
                );

                jtcConfig.categoryId = null;
                jtcConfig.enabled = false;

                await setInDb(`guild:${guildId}:jointocreate`, jtcConfig);
                logger.info(`Disabled Join to Create for guild ${guildId} due to category deletion`);
            }
        } catch (error) {
            logger.error(`Error in channelDelete event for guild ${guildId}:`, error);
        }
    },
};
