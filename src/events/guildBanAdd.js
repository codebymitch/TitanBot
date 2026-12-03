import { AuditLogEvent, Events, PermissionFlagsBits } from 'discord.js';
import { getWelcomeConfig } from '../utils/database.js';
import { getGreetMessagePayload } from '../services/greetFeatureService.js';
import { logger } from '../utils/logger.js';

export default {
    name: Events.GuildBanAdd,
    once: false,

    async execute(ban) {
        const { guild, user } = ban;
        try {
            const config = await getWelcomeConfig(guild.client, guild.id);
            const feature = config?.greetSystems?.ban;
            if (!feature?.enabled || !feature.channelId) return;

            const channel = guild.channels.cache.get(feature.channelId);
            const me = guild.members.me;
            const permissions = channel?.isTextBased?.() && me ? channel.permissionsFor(me) : null;
            if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) return;
            if (feature.type === 'embed' && !permissions.has(PermissionFlagsBits.EmbedLinks)) return;

            let moderator = null;
            let reason = ban.reason || '';
            try {
                const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.MemberBanAdd, limit: 5 });
                const entry = logs.entries.find(item =>
                    item.target?.id === user.id && Date.now() - item.createdTimestamp < 15_000
                );
                if (entry) {
                    moderator = entry.executor;
                    reason = reason || entry.reason || '';
                }
            } catch (error) {
                logger.debug(`Could not read ban audit log for ${guild.id}:`, error.message);
            }

            const payload = getGreetMessagePayload(feature, { user, guild, moderator, reason });
            if (feature.type === 'text') payload.allowedMentions = { parse: [] };
            await channel.send(payload);
        } catch (error) {
            logger.error(`Error sending ban notification in guild ${guild.id}:`, error);
        }
    },
};
