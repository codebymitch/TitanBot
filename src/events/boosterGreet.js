import { Events, PermissionFlagsBits } from 'discord.js';
import { getWelcomeConfig } from '../utils/database.js';
import { getGreetFeature, renderGreetPayload, stripAssetAttachments } from '../utils/greetMessages.js';
import { logger } from '../utils/logger.js';

export default {
    name: Events.GuildMemberUpdate,
    once: false,

    async execute(oldMember, newMember) {
        // Only react when a member starts boosting (premiumSince goes from empty to set).
        if (oldMember?.premiumSince || !newMember?.premiumSince) return;
        if (!newMember.guild) return;

        try {
            const config = await getWelcomeConfig(newMember.client, newMember.guild.id);
            const feature = getGreetFeature(config, 'booster');
            if (!feature.enabled || !feature.channelId) return;

            const channel = newMember.guild.channels.cache.get(feature.channelId);
            const me = newMember.guild.members.me;
            const permissions = channel?.isTextBased?.() && me ? channel.permissionsFor(me) : null;
            if (
                !permissions?.has([
                    PermissionFlagsBits.ViewChannel,
                    PermissionFlagsBits.SendMessages,
                ])
            ) {
                logger.debug(`Skipping booster message in channel ${feature.channelId}: missing bot permissions`);
                return;
            }

            const payload = renderGreetPayload(
                feature,
                { user: newMember.user, guild: newMember.guild, member: newMember },
                newMember.id,
            );
            if (
                feature.ping &&
                (!payload.content || !payload.content.includes(newMember.user.toString()))
            ) {
                payload.content = `${newMember.user}${payload.content ? ` ${payload.content}` : ''}`;
            }
            if (
                feature.type !== 'embed' ||
                permissions.has(PermissionFlagsBits.EmbedLinks)
            ) {
                await channel.send(
                    payload.files?.length &&
                        !permissions.has(PermissionFlagsBits.AttachFiles)
                        ? stripAssetAttachments(payload)
                        : payload,
                );
            }
        } catch (error) {
            logger.error(`Failed to send booster message for ${newMember.id} in guild ${newMember.guild?.id}:`, error);
        }
    },
};
