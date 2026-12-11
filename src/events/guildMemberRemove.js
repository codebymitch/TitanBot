import { Events, PermissionFlagsBits } from 'discord.js';
import { getWelcomeConfig, getUserApplications, deleteApplication } from '../utils/database.js';
import { getGreetFeature, renderGreetPayload, stripAssetAttachments } from '../utils/greetMessages.js';
import { recordGreetEvent } from '../utils/greetConfig.js';
import { logEvent, EVENT_TYPES } from '../services/loggingService.js';
import { getGuildBirthdays, deleteBirthday } from '../utils/database.js';
import { logger } from '../utils/logger.js';

export default {
  name: Events.GuildMemberRemove,
  once: false,
  
  async execute(member) {
    try {
        const { guild, user } = member;
        
        const welcomeConfig = await getWelcomeConfig(member.client, guild.id);

        const feature = getGreetFeature(welcomeConfig, 'goodbye');

        if (feature.enabled && feature.channelId) {
            const channel = guild.channels.cache.get(feature.channelId);
            const me = guild.members.me;
            const permissions = channel?.isTextBased?.() && me ? channel.permissionsFor(me) : null;
            // Sending the goodbye is best-effort: the logging / birthday / application
            // cleanup below must still run even if the channel is unusable.
            if (permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
                const canEmbed =
                    feature.type !== 'embed' || permissions.has(PermissionFlagsBits.EmbedLinks);
                if (canEmbed) {
                    let payload = renderGreetPayload(
                        feature,
                        { user, guild, member },
                        feature.ping ? user.id : null,
                    );
                    if (feature.ping) {
                        const mention = user.toString();
                        if (!payload.content || !payload.content.includes(mention)) {
                            payload.content = `${mention}${payload.content ? ` ${payload.content}` : ''}`;
                        }
                    }
                    if (payload.files?.length && !permissions.has(PermissionFlagsBits.AttachFiles)) {
                        payload = stripAssetAttachments(payload);
                    }
                    await channel.send(payload);
                    await recordGreetEvent(member.client, guild.id, 'goodbye');
                }
            }
        }

        try {
            await logEvent({
                client: member.client,
                guildId: guild.id,
                eventType: EVENT_TYPES.MEMBER_LEAVE,
                data: {
                    title: 'User left',
                    lines: [
                        `**User:** ${user.toString()} (${user.tag})`,
                        `**ID:** \`${user.id}\``,
                        `**Joined:** <t:${Math.floor((member.joinedTimestamp || Date.now()) / 1000)}:R>`,
                        `**Members:** ${guild.memberCount}`,
                    ],
                    quoted: false,
                    thumbnail: user.displayAvatarURL({ dynamic: true }),
                    userId: user.id,
                }
            });
        } catch (error) {
            logger.debug('Error logging member leave:', error);
        }

        try {
            const birthdays = await getGuildBirthdays(member.client, guild.id);
            if (birthdays[user.id]) {
                const backupKey = `guild:${guild.id}:birthdays:left`;
                const backup = (await member.client.db.get(backupKey)) || {};
                backup[user.id] = birthdays[user.id];
                await member.client.db.set(backupKey, backup);
                await deleteBirthday(member.client, guild.id, user.id);
                logger.debug(`Birthday backed up and removed for user ${user.id} in guild ${guild.id}`);
            }
        } catch (error) {
            logger.debug('Error handling birthday on member leave:', error);
        }

        try {
            const userApplications = await getUserApplications(member.client, guild.id, user.id);
            if (userApplications && userApplications.length > 0) {
                for (const app of userApplications) {
                    await deleteApplication(member.client, guild.id, app.id, user.id);
                }
                logger.debug(`Removed ${userApplications.length} applications for user ${user.id} in guild ${guild.id}`);
            }
        } catch (error) {
            logger.debug('Error handling applications on member leave:', error);
        }
        
    } catch (error) {
        logger.error('Error in guildMemberRemove event:', error);
    }
  }
};