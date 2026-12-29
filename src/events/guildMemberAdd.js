import { Events, EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { getColor, botConfig } from '../config/bot.js';
import { getGuildConfig } from '../services/config/guildConfig.js';
import { getWelcomeConfig } from '../utils/database.js';
import { formatWelcomeMessage } from '../utils/welcome.js';
import { logEvent, EVENT_TYPES } from '../services/loggingService.js';
import { getServerCounters, updateCounter } from '../services/serverstatsService.js';
import { setBirthday as dbSetBirthday } from '../utils/database.js';
import { evaluateMemberJoinAutoMod } from '../services/moderation/autoModService.js';
import { scheduleSetupMemberCountUpdate } from '../services/channelSetupService.js';
import { logger } from '../utils/logger.js';

export async function sendWelcomeMessageForMember(member, welcomeConfig, { isTest = false } = {}) {
  const { guild, user } = member;
  const welcomeChannelId = welcomeConfig?.channelId;
  if (!welcomeChannelId) return { sent: false, reason: 'no_channel' };

  const channel = guild.channels.cache.get(welcomeChannelId) || await guild.channels.fetch(welcomeChannelId).catch(() => null);
  const me = guild.members.me;
  const permissions = channel?.isTextBased?.() && me ? channel.permissionsFor(me) : null;
  if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
    return { sent: false, reason: 'missing_permissions' };
  }

  const formatData = { user, guild, member };
  const welcomeMessage = formatWelcomeMessage(
    welcomeConfig.welcomeMessage || welcomeConfig.welcomeEmbed?.description || botConfig.welcome?.defaultWelcomeMessage || 'Welcome {user} to {server}!',
    formatData
  );

  const messageContent = welcomeConfig.welcomePing ? user.toString() : null;
  const embedTitle = formatWelcomeMessage(
    welcomeConfig.welcomeEmbed?.title || '🎉 Welcome!',
    formatData
  );
  const embedFooter = welcomeConfig.welcomeEmbed?.footer
    ? formatWelcomeMessage(welcomeConfig.welcomeEmbed.footer, formatData)
    : `Welcome to ${guild.name}!`;

  const canEmbed = permissions.has(PermissionFlagsBits.EmbedLinks);
  if (!canEmbed) {
    const sentMsg = await channel.send({
      content: `${isTest ? '[Test] ' : ''}${messageContent || welcomeMessage}`,
    });
    return { sent: true, messageId: sentMsg.id, channelId: channel.id };
  }

  const embed = new EmbedBuilder()
    .setColor(welcomeConfig.welcomeEmbed?.color || getColor('success'))
    .setTitle(isTest ? `[Test] ${embedTitle}` : embedTitle)
    .setDescription(welcomeMessage)
    .addFields(
      { name: 'User', value: `${user.tag} (${user.id})`, inline: true },
      { name: 'Member Count', value: guild.memberCount.toString(), inline: true }
    )
    .setTimestamp()
    .setFooter({ text: embedFooter });

  if (welcomeConfig.welcomeEmbed?.thumbnail !== false) {
    embed.setThumbnail(user.displayAvatarURL());
  }

  if (welcomeConfig.welcomeImage) {
    embed.setImage(welcomeConfig.welcomeImage);
  } else if (welcomeConfig.welcomeEmbed?.image?.url) {
    embed.setImage(welcomeConfig.welcomeEmbed.image.url);
  } else if (typeof welcomeConfig.welcomeEmbed?.image === 'string' && welcomeConfig.welcomeEmbed.image) {
    embed.setImage(welcomeConfig.welcomeEmbed.image);
  }

  const sentMsg = await channel.send({
    content: messageContent,
    embeds: [embed],
  });
  return { sent: true, messageId: sentMsg.id, channelId: channel.id };
}

export default {
  name: Events.GuildMemberAdd,
  once: false,
  
  async execute(member) {
    try {
        const { guild, user } = member;
        
        const config = await getGuildConfig(member.client, guild.id);
        await evaluateMemberJoinAutoMod(member, member.client, config);
        
        const welcomeConfig = await getWelcomeConfig(member.client, guild.id);
        
        if (welcomeConfig?.enabled && welcomeConfig?.channelId) {
            await sendWelcomeMessageForMember(member, welcomeConfig).catch((err) => {
                logger.warn('Failed to send welcome message:', err?.message);
            });
        }
        
        const targetRoleIds = user.bot
            ? (Array.isArray(welcomeConfig?.botRoleIds) ? welcomeConfig.botRoleIds : [])
            : (Array.isArray(welcomeConfig?.roleIds) ? welcomeConfig.roleIds : []);

        if (targetRoleIds.length > 0) {
            const delay = Math.max(0, Number(welcomeConfig.autoRoleDelay) || 0);
            const assignAllRoles = async () => {
                const botHighest = guild.members.me?.roles?.highest;
                for (const roleId of targetRoleIds) {
                    const role = guild.roles.cache.get(roleId);
                    if (!role || role.managed || (botHighest && role.position >= botHighest.position)) continue;
                    await assignRoleSafely(member, role);
                }
            };

            if (delay > 0) {
                const timeout = setTimeout(assignAllRoles, delay * 1000);
                if (typeof timeout.unref === 'function') {
                    timeout.unref();
                }
            } else {
                await assignAllRoles();
            }
        }
        
        if (config?.verification?.enabled || config?.verification?.autoVerify?.enabled) {
            await handleVerification(member, guild, config.verification, member.client);
        }

        try {
            await logEvent({
                client: member.client,
                guildId: guild.id,
                eventType: EVENT_TYPES.MEMBER_JOIN,
                data: {
                    title: 'User joined',
                    lines: [
                        `**User:** ${user.toString()} (${user.displayName !== user.username ? `@${user.displayName}` : user.tag})`,
                        `**ID:** \`${user.id}\``,
                        `**Created:** <t:${Math.floor(user.createdTimestamp / 1000)}:R>`,
                        `**Members:** ${guild.memberCount}`,
                    ],
                    quoted: false,
                    thumbnail: user.displayAvatarURL({ dynamic: true }),
                    userId: user.id,
                }
            });
        } catch (error) {
            logger.debug('Error logging member join:', error);
        }

        try {
            const counters = await getServerCounters(member.client, guild.id);
            for (const counter of counters) {
                if (counter && counter.type && counter.channelId && counter.enabled !== false) {
                    await updateCounter(member.client, guild, counter);
                }
            }
            await scheduleSetupMemberCountUpdate(member.client, guild);
        } catch (error) {
            logger.debug('Error updating counters on member join:', error);
        }

        try {
            const backupKey = `guild:${guild.id}:birthdays:left`;
            const backup = (await member.client.db.get(backupKey)) || {};
            if (backup[user.id]) {
                const { month, day } = backup[user.id];
                await dbSetBirthday(member.client, guild.id, user.id, month, day);
                delete backup[user.id];
                await member.client.db.set(backupKey, backup);
                logger.debug(`Birthday restored for user ${user.id} in guild ${guild.id}`);
            }
        } catch (error) {
            logger.debug('Error restoring birthday on member join:', error);
        }
        
    } catch (error) {
        logger.error('Error in guildMemberAdd event:', error);
    }
  }
};

async function handleVerification(member, guild, verificationConfig, client) {
    const { autoVerifyOnJoin } = await import('../services/verificationService.js');
    
    try {
        const result = await autoVerifyOnJoin(client, guild, member, verificationConfig);
        
        if (result.autoVerified) {
            logger.info('User auto-verified on join', {
                guildId: guild.id,
                userId: member.id,
                userTag: member.user.tag,
                roleName: result.roleName,
                criteria: result.criteria
            });
        } else {
            logger.debug('User not auto-verified on join', {
                guildId: guild.id,
                userId: member.id,
                reason: result.reason
            });
        }

    } catch (error) {
        logger.error('Error in auto-verification for member', {
            guildId: guild.id,
            userId: member.id,
            userTag: member.user.tag,
            error: error.message
        });
    }
}

async function assignRoleSafely(member, role) {
    try {
        await member.roles.add(role);
    } catch (error) {
        if (error?.code === 10011) {
            logger.debug(`Skipped deleted auto-role ${role.id} for member ${member.id}`);
            return;
        }
        logger.warn(`Failed to assign role ${role.id} to member ${member.id}:`, error);
    }
}