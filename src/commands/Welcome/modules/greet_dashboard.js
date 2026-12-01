import { getColor } from '../../../config/bot.js';
import {
    ActionRowBuilder,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ChannelSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    MessageFlags,
    ComponentType,
    EmbedBuilder,
} from 'discord.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { successEmbed } from '../../../utils/embeds.js';
import { logger } from '../../../utils/logger.js';
import { TitanBotError, ErrorTypes, replyUserError } from '../../../utils/errorHandler.js';
import { getWelcomeConfig, saveWelcomeConfig } from '../../../utils/database.js';
import { botHasPermission } from '../../../utils/permissionGuard.js';

function normalizeGreetConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};

    const channelId =
        src.channelId ??
        src.welcomeChannelId ??
        src.welcome_channel_id ??
        src.welcomeChannel ??
        null;

    const goodbyeChannelId =
        src.goodbyeChannelId ??
        src.goodbye_channel_id ??
        src.leaveChannelId ??
        src.leave_channel_id ??
        src.goodbyeChannel ??
        null;

    const welcomeMessage =
        src.welcomeMessage ??
        src.welcome_message ??
        src.joinMessage ??
        'Welcome {user} to {server}!';

    const leaveMessage =
        src.leaveMessage ??
        src.leave_message ??
        src.goodbyeMessage ??
        src.goodbye_message ??
        '{username} has left the server.';

    const welcomeImage =
        src.welcomeImage ??
        src.welcome_image ??
        src.joinImage ??
        null;

    const goodbyeImage =
        src.goodbyeImage ??
        src.goodbye_image ??
        src.leaveImage ??
        null;

    const enabled =
        typeof src.enabled === 'boolean'
            ? src.enabled
            : typeof src.welcomeEnabled === 'boolean'
                ? src.welcomeEnabled
                : typeof src.welcome_enabled === 'boolean'
                    ? src.welcome_enabled
                    : Boolean(channelId);

    const goodbyeEnabled =
        typeof src.goodbyeEnabled === 'boolean'
            ? src.goodbyeEnabled
            : typeof src.goodbye_enabled === 'boolean'
                ? src.goodbye_enabled
                : typeof src.leaveEnabled === 'boolean'
                    ? src.leaveEnabled
                    : Boolean(goodbyeChannelId);

    const welcomePing =
        typeof src.welcomePing === 'boolean'
            ? src.welcomePing
            : typeof src.welcome_ping === 'boolean'
                ? src.welcome_ping
                : false;

    const goodbyePing =
        typeof src.goodbyePing === 'boolean'
            ? src.goodbyePing
            : typeof src.goodbye_ping === 'boolean'
                ? src.goodbye_ping
                : false;

    return {
        ...src,
        channelId,
        goodbyeChannelId,
        welcomeMessage,
        leaveMessage,
        welcomeImage,
        goodbyeImage,
        enabled,
        goodbyeEnabled,
        welcomePing,
        goodbyePing,
    };
}

async function deferComponent(interaction) {
    if (interaction.deferred || interaction.replied) {
        return true;
    }

    try {
        await interaction.deferUpdate();
        return true;
    } catch (error) {
        logger.debug('Component interaction expired or already acknowledged:', error.message);
        return false;
    }
}

async function sendEphemeralFollowUp(interaction, payload) {
    try {
        await interaction.followUp({
            ...payload,
            flags: MessageFlags.Ephemeral,
        });
    } catch (error) {
        logger.debug('Failed to send ephemeral follow-up:', error.message);
    }
}

function isValidHttpUrl(value) {
    try {
        const parsed = new URL(value);
        return ['http:', 'https:'].includes(parsed.protocol);
    } catch {
        return false;
    }
}

function buildDashboardEmbed(cfg, guild) {
    const welcomeChannel = cfg.channelId ? `<#\${cfg.channelId}>` : '`Not set`';
    const goodbyeChannel = cfg.goodbyeChannelId ? `<#\${cfg.goodbyeChannelId}>` : '`Not set`';

    const rawWelcome = cfg.welcomeMessage || 'Welcome {user} to {server}!';
    const rawGoodbye = cfg.leaveMessage || '{username} has left the server.';
    const welcomePreview = `\`${rawWelcome.length > 55 ? rawWelcome.substring(0, 55) + '…' : rawWelcome}\``;
    const goodbyePreview = `\`${rawGoodbye.length > 55 ? rawGoodbye.substring(0, 55) + '…' : rawGoodbye}\``;

    return new EmbedBuilder()
        .setTitle('👋 Greet System Dashboard')
        .setDescription(
            `Manage welcome & goodbye settings for **\${guild.name}**.\nUse the toggles to enable/disable each side, then select an option to edit.`,
        )
        .setColor(getColor('info'))
        .addFields(
            { name: 'Welcome Channel', value: welcomeChannel, inline: true },
            { name: 'Welcome Status', value: cfg.enabled ? 'Enabled' : 'Disabled', inline: true },
            { name: 'Welcome Ping', value: cfg.welcomePing ? 'On' : 'Off', inline: true },
            { name: 'Goodbye Channel', value: goodbyeChannel, inline: true },
            { name: 'Goodbye Status', value: cfg.goodbyeEnabled ? 'Enabled' : 'Disabled', inline: true },
            { name: 'Goodbye Ping', value: cfg.goodbyePing ? 'On' : 'Off', inline: true },
            { name: 'Welcome Message', value: welcomePreview, inline: false },
            { name: 'Goodbye Message', value: goodbyePreview, inline: false },
        )
        .setFooter({ text: 'Dashboard closes after 10 minutes of inactivity' })
        .setTimestamp();
}

function buildSelectMenu(guildId) {
    return new StringSelectMenuBuilder()
        .setCustomId(`greet_cfg_\${guildId}`)
        .setPlaceholder('Select a setting to configure...')
        .addOptions(
            new StringSelectMenuOptionBuilder()
                .setLabel('Welcome Channel')
                .setDescription('Set the channel where welcome messages are sent')
                .setValue('welcome_channel')
                .setEmoji('🟢'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Welcome Message')
                .setDescription('Edit the text shown when a member joins')
                .setValue('welcome_message')
                .setEmoji('💬'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Welcome Image')
                .setDescription('Set the image for welcome messages')
                .setValue('welcome_image')
                .setEmoji('🖼️'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Goodbye Channel')
                .setDescription('Set the channel where goodbye messages are sent')
                .setValue('goodbye_channel')
                .setEmoji('🔴'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Goodbye Message')
                .setDescription('Edit the text shown when a member leaves')
                .setValue('goodbye_message')
                .setEmoji('💬'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Goodbye Image')
                .setDescription('Set the image for goodbye messages')
                .setValue('goodbye_image')
                .setEmoji('🖼️'),
        );
}

function buildButtonRow(cfg, guildId, disabled = false) {
    const welcomeOn = cfg.enabled === true;
    const goodbyeOn = cfg.goodbyeEnabled === true;
    const welcomePingOn = cfg.welcomePing === true;
    const goodbyePingOn = cfg.goodbyePing === true;

    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`greet_cfg_toggle_welcome_${guildId}`) .setLabel('Welcome') .setStyle(welcomeOn ? ButtonStyle.Success : ButtonStyle.Danger) .setEmoji('🟢') .setDisabled(disabled), new ButtonBuilder() .setCustomId(`greet_cfg_toggle_goodbye_${guildId}`)
                .setLabel('Goodbye')
                .setStyle(goodbyeOn ? ButtonStyle.Success : ButtonStyle.Danger)
                .setEmoji('🔴')
                .setDisabled(disabled),
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`greet_cfg_ping
