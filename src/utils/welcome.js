// welcome.js

import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { botConfig, getColor } from '../config/bot.js';
import { logger } from './logger.js';

const pendingWelcomeSends = new Map();

export async function sendWelcomeMessage(member, welcomeConfig) {
    const { guild, user, client } = member;
    if (!welcomeConfig?.enabled || !welcomeConfig.channelId) {
        return { sent: false, reason: 'welcome_not_configured' };
    }

    const dedupeKey = `gleemart:${guild.id}:welcome-sent:${user.id}`;
    if (pendingWelcomeSends.has(dedupeKey)) {
        return await pendingWelcomeSends.get(dedupeKey);
    }

    const sendPromise = Promise.resolve().then(async () => {
        if (client.db) {
            try {
                const alreadySent = await client.db.get(dedupeKey);
                if (alreadySent) return { sent: false, reason: 'already_sent' };
            } catch (error) {
                logger.warn('Could not check welcome-message deduplication state', {
                    guildId: guild.id, userId: user.id, error: error.message
                });
            }
        }

        const channel = guild.channels.cache.get(welcomeConfig.channelId)
            || await guild.channels.fetch(welcomeConfig.channelId).catch(() => null);
        const botMember = guild.members.me;
        const permissions = channel?.isTextBased?.() && botMember
            ? channel.permissionsFor(botMember)
            : null;

        if (!channel?.isTextBased?.() || !permissions?.has([
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages
        ])) {
            logger.error('Welcome message could not be sent: configured channel is unavailable or bot lacks permissions', {
                guildId: guild.id, userId: user.id, channelId: welcomeConfig.channelId
            });
            return { sent: false, reason: 'welcome_channel_unavailable_or_forbidden' };
        }

        const formatData = { user, guild, member };
        const welcomeMessage = formatWelcomeMessage(
            welcomeConfig.welcomeMessage
                || welcomeConfig.welcomeEmbed?.description
                || botConfig.welcome?.defaultWelcomeMessage
                || 'Welcome {user} to {server}!',
            formatData
        );
        const messageContent = welcomeConfig.welcomePing ? user.toString() : null;
        const embedTitle = formatWelcomeMessage(welcomeConfig.welcomeEmbed?.title || '🎉 Welcome!', formatData);
        const embedFooter = welcomeConfig.welcomeEmbed?.footer
            ? formatWelcomeMessage(welcomeConfig.welcomeEmbed.footer, formatData)
            : `Welcome to ${guild.name}!`;

        let sentMessage;
        if (!permissions.has(PermissionFlagsBits.EmbedLinks)) {
            sentMessage = await channel.send({ content: messageContent || welcomeMessage });
        } else {
            const embed = new EmbedBuilder()
                .setColor(welcomeConfig.welcomeEmbed?.color || getColor('success'))
                .setTitle(embedTitle)
                .setDescription(welcomeMessage)
                .setThumbnail(user.displayAvatarURL())
                .addFields(
                    { name: 'User', value: `${user.tag} (${user.id})`, inline: true },
                    { name: 'Member Count', value: guild.memberCount.toString(), inline: true }
                )
                .setTimestamp()
                .setFooter({ text: embedFooter });

            if (welcomeConfig.welcomeImage) {
                embed.setImage(welcomeConfig.welcomeImage);
            } else if (welcomeConfig.welcomeEmbed?.image?.url) {
                embed.setImage(welcomeConfig.welcomeEmbed.image.url);
            }

            sentMessage = await channel.send({
                content: messageContent,
                embeds: [embed]
            });
        }

        if (client.db) {
            try {
                await client.db.set(dedupeKey, {
                    messageId: sentMessage.id,
                    channelId: channel.id,
                    sentAt: new Date().toISOString()
                });
            } catch (error) {
                logger.warn('Welcome message sent but deduplication state could not be saved', {
                    guildId: guild.id, userId: user.id, messageId: sentMessage.id, error: error.message
                });
            }
        }

        logger.info('Welcome message sent', {
            guildId: guild.id, userId: user.id, channelId: channel.id, messageId: sentMessage.id
        });
        return { sent: true, messageId: sentMessage.id, channelId: channel.id };
    }).catch(error => {
        logger.error('Failed to send welcome message', {
            guildId: guild.id, userId: user.id, channelId: welcomeConfig.channelId, error: error.message
        });
        return { sent: false, reason: 'send_failed', error: error.message };
    }).finally(() => {
        pendingWelcomeSends.delete(dedupeKey);
    });

    pendingWelcomeSends.set(dedupeKey, sendPromise);
    return await sendPromise;
}

const DEFAULT_TEMPLATES = {
    welcome: 'Welcome {user} to {server}!',
    goodbye: '{user.tag} has left the server.'
};

function replaceAll(message, token, value) {
    if (value === undefined || value === null) {
        return message;
    }
    return message.split(token).join(String(value));
}

export function truncateForEmbedField(value, maxLength = 1024) {
    const text = String(value ?? '').trim();
    if (!text) {
        return '—';
    }
    return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`;
}

export function formatWelcomeMessage(message, data) {
    
    if (typeof message !== 'string') return '';
    if (!message) return '';
    if (!data || typeof data !== 'object') return message;

    const user = data?.user;
    const guild = data?.guild;

    if (!user || typeof user !== 'object') {
        logger.warn('Invalid user object passed to formatWelcomeMessage');
    }
    if (!guild || typeof guild !== 'object') {
        logger.warn('Invalid guild object passed to formatWelcomeMessage');
    }

    const tokens = {
        '{user}': user?.toString?.() || 'User',
        '{user.mention}': user?.toString?.() || 'User',
        '{user.tag}': user?.tag || 'Unknown#0000',
        '{user.username}': user?.username || 'Unknown',
        '{username}': user?.username || 'Unknown',
        '{user.discriminator}': user?.discriminator || '0000',
        '{user.id}': user?.id || 'unknown',
        '{server}': guild?.name || 'Server',
        '{server.name}': guild?.name || 'Server',
        '{guild.name}': guild?.name || 'Server',
        '{guild.id}': guild?.id || 'unknown',
        '{guild.memberCount}': guild?.memberCount?.toString?.() || '0',
        '{memberCount}': guild?.memberCount?.toString?.() || '0',
        '{membercount}': guild?.memberCount?.toString?.() || '0'
    };

    let result = message;
    for (const [token, value] of Object.entries(tokens)) {
        if (value === undefined || value === null) continue;
        result = replaceAll(result, token, String(value));
    }

    return result;
}

export function getDefaultWelcomeMessage() {
    return DEFAULT_TEMPLATES.welcome;
}

export function getDefaultGoodbyeMessage() {
    return DEFAULT_TEMPLATES.goodbye;
}