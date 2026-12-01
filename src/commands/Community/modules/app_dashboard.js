import { getColor } from '../../../config/bot.js';
import {
    ActionRowBuilder,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    ModalBuilder,
    ChannelSelectMenuBuilder,
    RoleSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    MessageFlags,
    ComponentType,
    EmbedBuilder,
    LabelBuilder,
    CheckboxBuilder,
    TextDisplayBuilder,
} from 'discord.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { successEmbed } from '../../../utils/embeds.js';
import { logger } from '../../../utils/logger.js';
import { TitanBotError, ErrorTypes, replyUserError } from '../../../utils/errorHandler.js';
import { safeDeferInteraction } from '../../../utils/interactionValidator.js';
import {
    getApplicationSettings,
    saveApplicationSettings,
    getApplicationRoles,
    saveApplicationRoles,
    getApplicationRoleSettings,
    saveApplicationRoleSettings,
} from '../../../utils/database.js';
import { getGuildConfig } from '../../../services/config/guildConfig.js';
import { setLogChannel, resolveApplicationLogChannel, resolveLogChannel } from '../../../services/loggingService.js';

function resolveClient(interaction, config, client) {
    return (
        client ||
        (config && typeof config === 'object' && 'user' in config ? config : interaction?.client) ||
        null
    );
}

async function buildDashboardEmbed(settings, roles, guild, client) {
    const guildConfig = await getGuildConfig(client, guild.id);
    const applicationsChannel = resolveLogChannel(guildConfig, 'applications') || settings.logChannelId;
    const logChannel = applicationsChannel ? `<#${applicationsChannel}>` : '`Not set`';
    const managerRoleList =
        settings.managerRoles?.length > 0
            ? settings.managerRoles.map((id) => `<@&${id}>`).join(', ')
            : '`None configured`';
    const roleList =
        roles.length > 0
            ? roles.map((r) => `<@&${r.roleId}> — ${r.name}`).join('\n')
            : '`No application roles configured`';
    const questionCount = settings.questions?.length ?? 0;
    const firstQ = settings.questions?.[0]
        ? `\`${settings.questions[0].length > 55 ? `${settings.questions[0].substring(0, 55)}…` : settings.questions[0]}\``
        : '`Not set`';

    return new EmbedBuilder()
        .setTitle('Applications Dashboard')
        .setDescription(`Manage application settings for **${guild.name}**.\nSelect an option below to modify a setting.`)
        .setColor(getColor('info'))
        .addFields(
            { name: 'Application Status', value: settings.enabled ? 'Enabled' : 'Disabled', inline: true },
            { name: 'Log Channel', value: logChannel, inline: true },
            { name: '\u200B', value: '\u200B', inline: true },
            { name: 'Manager Roles', value: managerRoleList, inline: false },
            { name: 'Questions', value: `${questionCount} configured — first: ${firstQ}`, inline: false },
            { name: 'Application Roles', value: roleList, inline: false },
            {
                name: 'Retention',
                value: `Pending: **${settings.pendingApplicationRetentionDays ?? 30}d** · Reviewed: **${settings.reviewedApplicationRetentionDays ?? 14}d**`,
                inline: false,
            },
        )
        .setFooter({ text: 'Dashboard closes after 15 minutes of inactivity' })
        .setTimestamp();
}

function buildSelectMenu(guildId) {
    return new StringSelectMenuBuilder()
        .setCustomId(`app_cfg_${guildId}`)
        .setPlaceholder('Select a setting to configure...')
        .addOptions(
            new StringSelectMenuOptionBuilder()
                .setLabel('Log Channel')
                .setDescription('Set the channel where new applications are logged')
                .setValue('log_channel')
                .setEmoji('📢'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Manager Roles')
                .setDescription('Add or remove a role that can manage applications')
                .setValue('manager_role')
                .setEmoji('🛡️'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Edit Questions')
                .setDescription('Customise the questions shown on the application form')
                .setValue('questions')
                .setEmoji('📝'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Add Application Role')
                .setDescription('Add a role that members can apply for')
                .setValue('role_add')
                .setEmoji('➕'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Remove Application Role')
                .setDescription('Remove a role from the applications list')
                .setValue('role_remove')
                .setEmoji('➖'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Retention Period')
                .setDescription('Set how long pending and reviewed applications are kept')
                .setValue('retention')
                .setEmoji('🗑️'),
        );
}

function buildButtonRow(settings, guildId, disabled = false) {
    const systemOn = settings.enabled === true;
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`app_cfg_toggle_${guildId}`)
            .setLabel('Applications')
            .setStyle(systemOn ? ButtonStyle.Success : ButtonStyle.Danger)
            .setDisabled(disabled),
    );
}

async function refreshDashboard(rootInteraction, settings, roles, guildId, client) {
    const selectMenu = buildSelectMenu(guildId);
    await InteractionHelper.safeEditReply(rootInteraction, {
        embeds: [await buildDashboardEmbed(settings, roles, rootInteraction.guild, client)],
        components: [
            buildButtonRow(settings, guildId),
            new ActionRowBuilder().addComponents(selectMenu),
        ],
    }).catch(() => {});
}

export default {
    prefixOnly: false,
    async execute(interaction, config, client, selectedAppName = null) {
        try {
            if (!interaction?.guild) {
                throw new TitanBotError(
                    'Guild context missing',
                    ErrorTypes.VALIDATION,
                    'This command can only be used inside a server.',
                );
            }

            const botClient = resolveClient(interaction, config, client);
            const guildId = interaction.guild.id;

            await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });

            const [rawSettings, rawRoles] = await Promise.all([
                getApplicationSettings(botClient, guildId),
                getApplicationRoles(botClient, guildId),
            ]);

            const settings = rawSettings && typeof rawSettings === 'object' ? rawSettings : {};
            const roles = Array.isArray(rawRoles) ? rawRoles : [];

            const guildConfig = await getGuildConfig(botClient, guildId);
            const applicationsChannel = resolveLogChannel(guildConfig, 'applications') || settings.logChannelId;

            const isCompletelyUnconfigured =
                !applicationsChannel &&
                !settings.enabled &&
                (settings.managerRoles?.length ?? 0) === 0 &&
                roles.length === 0;

            if (isCompletelyUnconfigured) {
                throw new TitanBotError(
                    'Applications system not set up',
                    ErrorTypes.CONFIGURATION,
                    'The applications system has not been configured yet. Please run `/app-admin setup` to create your first application.',
                );
            }

            if (roles.length === 0) {
                await showGlobalDashboard(interaction, settings, roles, guildId, botClient);
                return;
            }

            if (selectedAppName) {
                const selectedRole = roles.find((r) => r.name?.toLowerCase() === String(selectedAppName).toLowerCase());
                if (selectedRole) {
                    await showApplicationDashboard(interaction, selectedRole, settings, roles, guildId, botClient);
                    return;
                }
            }

            const defaultRole = roles[0];
            await showApplicationDashboard(interaction, defaultRole, settings, roles, guildId, botClient);
        } catch (error) {
            if (error instanceof TitanBotError) throw error;
            logger.error('Unexpected error in app_dashboard:', error);
            throw new TitanBotError(
                `Applications dashboard failed: ${error.message}`,
                ErrorTypes.UNKNOWN,
                'Failed to open the applications dashboard.',
            );
        }
    },
};

async function showGlobalDashboard(interaction, settings, roles, guildId, client) {
    const selectMenu = buildSelectMenu(guildId);

    await InteractionHelper.safeEditReply(interaction, {
        embeds: [await buildDashboardEmbed(settings, roles, interaction.guild, client)],
        components: [
            buildButtonRow(settings, guildId),
            new ActionRowBuilder().addComponents(selectMenu),
        ],
    });

    setupCollectors(interaction, settings, roles, guildId, client, null);
}

async function showApplicationDashboard(rootInteraction, selectedRole, settings, roles, guildId, client) {
    const roleObj = rootInteraction.guild.roles.cache.get(selectedRole.roleId);

    const guildConfig = await getGuildConfig(client, guildId);
    const appSettings = await getApplicationRoleSettings(client, guildId, selectedRole.roleId);
    const questions = appSettings?.questions || settings.questions || [];
    const appLogChannelId = resolveApplicationLogChannel(guildConfig, appSettings, settings);
    const isEnabled = selectedRole.enabled !== false;

    const logChannelDisplay = appLogChannelId
        ? `<#${appLogChannelId}>`
        : '`Inherits global log channel`';

    const questionsDisplay = questions.length > 0
        ? questions.map((q, i) => `${i + 1}. \`${q.length > 60 ? `${q.substring(0, 60)}…` : q}\``).join('\n')
        : '`Inherits global questions`';

    const managerRolesDisplay = settings.managerRoles?.length > 0
        ? settings.managerRoles.map((id) => `<@&${id}>`).join(', ')
        : '`None configured`';

    const embed = new EmbedBuilder()
        .setTitle('📋 Application Dashboard')
        .setDescription(`Configuration for **${selectedRole.name}**`)
        .setColor(isEnabled ? getColor('success') : getColor('error'))
        .addFields(
            {
                name: 'Role',
                value: roleObj ? roleObj.toString() : `<@&${selectedRole.roleId}>`,
                inline: true,
            },
            {
                name: 'Application Status',
                value: isEnabled ? '✅ **Enabled**' : '❌ **Disabled**',
                inline: true,
            },
            { name: '\u200B', value: '\u200B', inline: true },
            {
                name: 'Questions',
                value: questionsDisplay,
                inline: false,
            },
            {
                name: 'Log Channel',
                value: logChannelDisplay,
                inline: true,
            },
            {
                name: 'Manager Roles',
                value: managerRolesDisplay,
                inline: true,
            },
            {
                name: 'Retention Period',
                value: `Pending: **${settings.pendingApplicationRetentionDays ?? 30}d** · Reviewed: **${settings.reviewedApplicationRetentionDays ?? 14}d**`,
                inline: false,
            },
        )
        .setFooter({ text: 'Dashboard closes after 10 minutes of inactivity' })
        .setTimestamp();

    const configMenu = buildApplicationSelectMenu(guildId, selectedRole.roleId);

    const controlButtons = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`app_toggle_${selectedRole.roleId}`)
            .setLabel(isEnabled ? 'Disable Application' : 'Enable Application')
            .setStyle(isEnabled ? ButtonStyle.Danger : ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`app_delete_${selectedRole.roleId}`)
            .setLabel('Delete Application')
            .setStyle(ButtonStyle.Danger)
            .setEmoji('🗑️'),
    );

    const menuRow = new ActionRowBuilder().addComponents(configMenu);

    await InteractionHelper.safeEditReply(rootInteraction, {
        embeds: [embed],
        components: [menuRow, controlButtons],
    });

    setupCollectors(rootInteraction, settings, roles, guildId, client, selectedRole.roleId);
}

function buildApplicationSelectMenu(guildId, roleId) {
    return new StringSelectMenuBuilder()
        .setCustomId(`app_cfg_${roleId}`)
        .setPlaceholder('Select a setting to configure...')
        .addOptions(
            new StringSelectMenuOptionBuilder()
                .setLabel('Log Channel')
                .setDescription('Set the channel where applications are logged')
                .setValue('log_channel')
                .setEmoji('📢'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Manager Roles')
                .setDescription('Add or remove a role that can manage applications')
                .setValue('manager_role')
                .setEmoji('🛡️'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Edit Questions')
                .setDescription('Customise the questions shown on the application form')
                .setValue('questions')
                .setEmoji('📝'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Retention Period')
                .setDescription('Set how long pending and reviewed applications are kept')
                .setValue('retention')
                .setEmoji('🗑️'),
        );
}

async function handleLogChannel(selectInteraction, rootInteraction, settings, roles, guildId, client, selectedRoleId) {
    const modal = new ModalBuilder()
        .setCustomId(`app_cfg_log_channel_modal_${guildId}_${selectedRoleId || 'global'}`)
        .setTitle('Configure Log Channel');

    const channelSelect = new ChannelSelectMenuBuilder()
        .setCustomId('log_channel')
        .setPlaceholder('Select a text channel...')
        .setMinValues(1)
        .setMaxValues(1)
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(true);

    const channelLabel = new LabelBuilder()
        .setLabel('Log Channel')
        .setDescription('Channel where new applications will be logged')
        .setChannelSelectMenuComponent(channelSelect);

    modal.addLabelComponents(channelLabel);

    await selectInteraction.showModal(modal);

    try {
        const modalSubmission = await selectInteraction.awaitModalSubmit({
            time: 5 * 60 * 1000,
            filter: (i) =>
                i.user.id === selectInteraction.user.id &&
                i.customId === `app_cfg_log_channel_modal_${guildId}_${selectedRoleId || 'global'}`,
        });

        const channelId = modalSubmission.fields.getField('log_channel').values[0];
        const channel = selectInteraction.guild?.channels?.cache?.get(channelId);

        if (selectedRoleId) {
            const roleSettings = (await getApplicationRoleSettings(client, guildId, selectedRoleId)) || {};
            roleSettings.logChannelId = channelId;
            await saveApplicationRoleSettings(client, guildId, selectedRoleId, roleSettings);
        } else {
            await setLogChannel(client, guildId, 'applications', channelId);
            settings.logChannelId = channelId;
            await saveApplicationSettings(client, guildId, settings);
        }

        await modalSubmission.reply({
            embeds: [
                successEmbed(
                    'Log Channel Updated',
                    `Application logs will now be sent to ${channel ?? `<#${channelId}>`}.\nYou can also manage this from \`/logging dashboard\`.`,
                ),
            ],
            flags: MessageFlags.Ephemeral,
        });

        await refreshDashboard(rootInteraction, settings, roles, guildId, client);
    } catch (error) {
        if (error?.code === 'INTERACTION_TIMEOUT') return;
        logger.error('Error in log channel modal:', error);
        await replyUserError(selectInteraction, {
            type: ErrorTypes.UNKNOWN,
            message: 'An error occurred while updating the log channel.',
        }).catch(() => {});
    }
}

async function handleManagerRole(selectInteraction, rootInteraction, settings, roles, guildId, client, selectedRoleId) {
    const modal = new ModalBuilder()
        .setCustomId(`app_cfg_manager_role_modal_${guildId}_${selectedRoleId || 'global'}`)
        .setTitle('Configure Manager Roles');

    const roleSelect = new RoleSelectMenuBuilder()
        .setCustomId('manager_roles')
        .setPlaceholder('Select roles to manage applications...')
        .setMinValues(1)
        .setMaxValues(10)
        .setRequired(true);

    const roleLabel = new LabelBuilder()
        .setLabel('Manager Roles')
        .setDescription('Select one or more roles allowed to review applications')
        .setRoleSelectMenuComponent(roleSelect);

    modal.addLabelComponents(roleLabel);

    await selectInteraction.showModal(modal);

    try {
        const modalSubmission = await selectInteraction.awaitModalSubmit({
            time: 5 * 60 * 1000,
            filter: (i) =>
                i.user.id === selectInteraction.user.id &&
                i.customId === `app_cfg_manager_role_modal_${guildId}_${selectedRoleId || 'global'}`,
        });

        const selectedRoleIds = modalSubmission.fields.getField('manager_roles').values || [];
        settings.managerRoles = selectedRoleIds;
        await saveApplicationSettings(client, guildId, settings);

        const formattedRoles = selectedRoleIds.length > 0
            ? selectedRoleIds.map((id) => `<@&${id}>`).join(', ')
            : '`None`';

        await modalSubmission.reply({
            embeds: [successEmbed('Manager Roles Updated', `Updated manager roles: ${formattedRoles}`)],
            flags: MessageFlags.Ephemeral,
        });

        await refreshDashboard(rootInteraction, settings, roles, guildId, client);
    } catch (error) {
        if (error?.code === 'INTERACTION_TIMEOUT') return;
        logger.error('Error in manager role modal:', error);
        await replyUserError(selectInteraction, {
            type: ErrorTypes.UNKNOWN,
            message: 'An error occurred while updating manager roles.',
        }).catch(() => {});
    }
}
