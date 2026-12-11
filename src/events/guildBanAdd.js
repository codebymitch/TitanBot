import { AuditLogEvent, Events, PermissionFlagsBits } from 'discord.js';
import { getWelcomeConfig } from '../utils/database.js';
import { getGreetFeature, renderGreetPayload, stripAssetAttachments } from '../utils/greetMessages.js';
import { markRecentBan } from '../utils/recentBans.js';
import { logger } from '../utils/logger.js';

async function findModerator(guild, userId) {
    try {
        const logs = await guild.fetchAuditLogs({
            type: AuditLogEvent.MemberBanAdd,
            limit: 5,
        });
        const entry = logs.entries.find(
            item =>
                item.target?.id === userId &&
                Date.now() - item.createdTimestamp < 15_000,
        );
        return entry || null;
    } catch (error) {
        logger.debug(`Could not read ban audit log for guild ${guild.id}: ${error.message}`);
        return null;
    }
}

export default {
    name: Events.GuildBanAdd,
    once: false,

    async execute(ban) {
        const { guild, user } = ban;
        markRecentBan(guild.id, user.id);

        try {
            const config = await getWelcomeConfig(guild.client, guild.id);
            const feature = getGreetFeature(config, 'ban');
            if (!feature.enabled || !feature.channelId) return;

            const channel = guild.channels.cache.get(feature.channelId);
            const me = guild.members.me;
            const permissions = channel?.isTextBased?.() && me
                ? channel.permissionsFor(me)
                : null;
            if (
                !permissions?.has([
                    PermissionFlagsBits.ViewChannel,
                    PermissionFlagsBits.SendMessages,
                ])
            ) {
                logger.debug(`Skipping ban message in channel ${feature.channelId}: missing bot permissions`);
                return;
            }

            const auditEntry = await findModerator(guild, user.id);
            const payload = renderGreetPayload(
                feature,
                {
                    user,
                    guild,
                    moderator: auditEntry?.executor || 'Unknown moderator',
                    reason: ban.reason || auditEntry?.reason || 'No reason provided',
                },
                user.id,
            );
            if (
                feature.type === 'embed' &&
                !permissions.has(PermissionFlagsBits.EmbedLinks)
            ) {
                logger.debug(`Skipping ban embed in channel ${feature.channelId}: missing Embed Links permission`);
                return;
            }

            await channel.send(
                payload.files?.length &&
                    !permissions.has(PermissionFlagsBits.AttachFiles)
                    ? stripAssetAttachments(payload)
                    : payload,
            );
        } catch (error) {
            logger.error(`Failed to send ban message for ${user.id} in guild ${guild.id}:`, error);
        }
    },
};
