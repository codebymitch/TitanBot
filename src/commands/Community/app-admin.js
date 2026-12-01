import {
    SlashCommandBuilder,
    PermissionFlagsBits,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ComponentType,
} from 'discord.js';
import { createEmbed, successEmbed } from '../../utils/embeds.js';
import { botConfig, getColor } from '../../config/bot.js';
import { logger } from '../../utils/logger.js';
import { withErrorHandling, ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import ApplicationService from '../../services/applicationService.js';
import {
    getApplicationSettings,
    getApplication,
    getApplications,
    getApplicationRoles,
    saveApplicationRoles,
    saveApplicationRoleSettings,
    deleteApplication,
} from '../../utils/database.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import appDashboard from './modules/app_dashboard.js';

function getStatusColorByValue(statusValue) {
    const normalized = typeof statusValue === 'string' ? statusValue.trim().toLowerCase() : '';
    const statusColors = botConfig.applications?.statusColors || {};
    if (normalized === 'pending') return statusColors.pending || getColor('warning');
    if (normalized === 'approved') return statusColors.approved || getColor('success');
    if (normalized === 'denied') return statusColors.denied || getColor('error');
    return getColor('info');
}

function getApplicationStatusPresentation(statusValue) {
    const normalized = typeof statusValue === 'string' ? statusValue.trim().toLowerCase() : 'unknown';
    const statusLabel =
        normalized === 'pending' ? 'In Progress' :
        normalized === 'approved' ? 'Accepted' :
        normalized === 'denied' ? 'Denied' :
        'Unknown';
    const statusEmoji =
        normalized === 'pending' ? '🟡' :
        normalized === 'approved' ? '🟢' :
        normalized === 'denied' ? '🔴' :
        '⚪';

    return { normalized, statusLabel, statusEmoji };
}

export default {
    data: new SlashCommandBuilder()
        .setName('app-admin')
        .setDescription('Manage staff applications')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((subcommand) =>
            subcommand
                .setName('setup')
                .setDescription('Set up a new application'),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('review')
                .setDescription('Approve or deny an application')
                .addStringOption((option) =>
                    option
                        .setName('id')
                        .setDescription('The application ID')
                        .setRequired(true),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('list')
                .setDescription('List all applications')
                .addStringOption((option) =>
                    option
                        .setName('status')
                        .setDescription('Filter by status')
                        .addChoices(
                            { name: 'Pending', value: 'pending' },
                            { name: 'Approved', value: 'approved' },
                            { name: 'Denied', value: 'denied' },
                        ),
                )
                .addStringOption((option) =>
                    option.setName('role').setDescription('Filter by role ID'),
                )
                .addUserOption((option) =>
                    option.setName('user').setDescription('Filter by user'),
                )
                .addNumberOption((option) =>
                    option
                        .setName('limit')
                        .setDescription('Maximum number of applications to show (default: 10)')
                        .setMinValue(1)
                        .setMaxValue(25),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('dashboard')
                .setDescription('Open the applications configuration dashboard')
                .addStringOption((option) =>
                    option
                        .setName('application')
                        .setDescription('Select an application to configure')
                        .setRequired(false)
                        .setAutocomplete(true),
                ),
        ),

    category: 'Community',

    execute: withErrorHandling(async (interaction) => {
        if (!interaction?.inGuild?.()) {
            return await replyUserError(interaction, {
                type: ErrorTypes.UNKNOWN,
                message: 'This command can only be used in a server.',
            });
        }

        const { options, guild, member } = interaction;
        const subcommand = options.getSubcommand();

        if (subcommand !== 'dashboard' && subcommand !== 'setup') {
            await InteractionHelper.safeDefer(interaction, { flags: ['Ephemeral'] });
        }

        logger.info(`App-admin command executed: ${subcommand}`, {
            userId: interaction.user.id,
            guildId: guild.id,
            subcommand,
        });

        await ApplicationService.checkManagerPermission(interaction.client, guild.id, member);

        if (subcommand === 'setup') {
            await handleSetup(interaction);
        } else if (subcommand === 'review') {
            await handleReview(interaction);
        } else if (subcommand === 'list') {
            await handleList(interaction);
        } else if (subcommand === 'dashboard') {
            const selectedAppName = interaction.options.getString('application');
            await appDashboard.execute(interaction, null, interaction.client, selectedAppName);
        }
    }, { type: 'command', commandName: 'app-admin' }),
};

async function handleSetup(interaction) {
    if (interaction.deferred || interaction.replied) {
        return await replyUserError(interaction, {
            type: ErrorTypes.UNKNOWN,
            message: 'This interaction has already been processed. Please try the command again.',
        });
    }

    const modal = new ModalBuilder()
        .setCustomId('app_setup_modal')
        .setTitle('Set Up New Application');

    const appNameInput = new TextInputBuilder()
        .setCustomId('app_name')
        .setLabel('Application Name')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('e.g., Moderator, Helper, Developer')
        .setMaxLength(50)
        .setMinLength(1)
        .setRequired(true);

    const roleIdInput = new TextInputBuilder()
        .setCustomId('role_id')
        .setLabel('Application Role ID')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Enter the Discord role ID')
        .setMinLength(17)
        .setMaxLength(25)
        .setRequired(true);

    const q1Input = new TextInputBuilder()
        .setCustomId('app_question_1')
        .setLabel('Question 1 (required)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Why do you want this role?')
        .setMaxLength(100)
        .setMinLength(1)
        .setRequired(true);

    const q2Input = new TextInputBuilder()
        .setCustomId('app_question_2')
        .setLabel('Question 2 (optional)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('What experience do you have?')
        .setMaxLength(100)
        .setRequired(false);

    const q3Input = new TextInputBuilder()
        .setCustomId('app_question_3')
        .setLabel('Question 3 (optional)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Additional notes or availability')
        .setMaxLength(100)
        .setRequired(false);

    modal.addComponents(
        new ActionRowBuilder().addComponents(appNameInput),
        new ActionRowBuilder().addComponents(roleIdInput),
        new ActionRowBuilder().addComponents(q1Input),
        new ActionRowBuilder().addComponents(q2Input),
        new ActionRowBuilder().addComponents(q3Input),
    );

    await interaction.showModal(modal);

    const submitted = await interaction.awaitModalSubmit({
        time: 15 * 60 * 1000,
        filter: (i) =>
            i.customId === 'app_setup_modal' &&
            i.user.id === interaction.user.id,
    }).catch(() => null);

    if (!submitted) {
        logger.info('App setup modal dismissed or timed out', {
            guildId: interaction.guild.id,
            userId: interaction.user.id,
        });
        return;
    }

    const appName = submitted.fields.getTextInputValue('app_name').trim();
    const roleId = submitted.fields.getTextInputValue('role_id').trim();

    if (!roleId) {
        await replyUserError(submitted, {
            type: ErrorTypes.USER_INPUT,
            message: 'You must provide a valid role ID for the application.',
        });
        return;
    }

    const questions = [
        submitted.fields.getTextInputValue('app_question_1').trim(),
        submitted.fields.getTextInputValue('app_question_2')?.trim() || '',
        submitted.fields.getTextInputValue('app_question_3')?.trim() || '',
    ].filter((q) => q.length > 0);

    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (!role) {
        await replyUserError(submitted, {
            type: ErrorTypes.VALIDATION,
            message: 'The specified role could not be found in this server.',
        });
        return;
    }

    const rawRoles = await getApplicationRoles(interaction.client, interaction.guild.id);
    const existingRoles = Array.isArray(rawRoles) ? rawRoles : [];

    if (existingRoles.some((r) => r.roleId === roleId)) {
        await replyUserError(submitted, {
            type: ErrorTypes.CONFIGURATION,
            message: `The role ${role} is already configured as an application.`,
        });
        return;
    }

    existingRoles.push({
        roleId,
        name: appName,
        enabled: true,
    });

    await saveApplicationRoles(interaction.client, interaction.guild.id, existingRoles);

    const settings = await getApplicationSettings(interaction.client, interaction.guild.id);
    if (!settings?.enabled) {
        await ApplicationService.updateSettings(interaction.client, interaction.guild.id, { enabled: true });
    }

    await saveApplicationRoleSettings(interaction.client, interaction.guild.id, roleId, { questions });

    await submitted.reply({
        embeds: [successEmbed(
            '✅ Application Created',
            `**${appName}** application has been created for ${role}.\n\nYou can customize the log channel, manager roles, questions, and retention period in the dashboard.`,
        )],
        flags: ['Ephemeral'],
    });

    setTimeout(() => {
        appDashboard.execute(submitted, null, interaction.client, appName).catch((err) => {
            logger.warn('Failed to auto-open dashboard after app setup:', err);
        });
    }, 500);
}

async function handleReview(interaction) {
    const appId = interaction.options.getString('id');

    const application = await getApplication(
        interaction.client,
        interaction.guild.id,
        appId,
    );
    if (!application) {
        return await replyUserError(interaction, {
            type: ErrorTypes.USER_INPUT,
            message: 'Application not found.',
        });
    }

    if (application.status !== 'pending') {
        return await replyUserError(interaction, {
            type: ErrorTypes.UNKNOWN,
            message: 'This application has already been processed.',
        });
    }

    const appEmbed = createEmbed({
        title: 'Review Application',
        description: `**User:** <@${application.userId}>\n**Application:** ${application.roleName}\n**Application ID:** \`${appId}\``,
        color: 'info',
    });

    if (Array.isArray(application.answers) && application.answers.length > 0) {
        application.answers.forEach((item, index) => {
            appEmbed.addFields({
                name: `Q${index + 1}: ${item.question}`,
                value: item.answer || '*No answer provided*',
                inline: false,
            });
        });
    }

    const buttonRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`app_review_approve_${appId}`)
            .setLabel('Approve')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`app_review_deny_${appId}`)
            .setLabel('Deny')
            .setStyle(ButtonStyle.Danger),
    );

    await InteractionHelper.safeEditReply(interaction, {
        embeds: [appEmbed],
        components: [buttonRow],
        flags: ['Ephemeral'],
    });

    if (!interaction.channel?.createMessageComponentCollector) {
        logger.warn('Channel component collector unavailable during handleReview', {
            guildId: interaction.guild.id,
            applicationId: appId,
        });
        return;
    }

    const collector = interaction.channel.createMessageComponentCollector({
        componentType: ComponentType.Button,
        filter: (i) =>
            i.user.id === interaction.user.id &&
            (i.customId.startsWith(`app_review_approve_${appId}`) ||
             i.customId.startsWith(`app_review_deny_${appId}`)),
        time: 300_000,
        max: 1,
    });

    collector.on('collect', async (buttonInteraction) => {
        const isApprove = buttonInteraction.customId.includes('approve');

        const reasonModal = new ModalBuilder()
            .setCustomId(`app_review_reason_${appId}_${isApprove ? 'approve' : 'deny'}`)
            .setTitle(`${isApprove ? 'Approve' : 'Deny'} Application - Reason`);

        reasonModal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('review_reason')
                    .setLabel('Reason (optional)')
                    .setStyle(TextInputStyle.Paragraph)
                    .setPlaceholder('Provide a reason for this decision...')
                    .setMaxLength(500)
                    .setRequired(false),
            ),
        );

        await buttonInteraction.showModal(reasonModal);

        try {
            const reasonSubmit = await buttonInteraction.awaitModalSubmit({
                time: 5 * 60 * 1000,
                filter: (i) =>
                    i.customId === `app_review_reason_${appId}_${isApprove ? 'approve' : 'deny'}` &&
                    i.user.id === buttonInteraction.user.id,
            }).catch(() => null);

            if (!reasonSubmit) return;

            const reason = reasonSubmit.fields.getTextInputValue('review_reason').trim() || 'No reason provided.';
            const action = isApprove ? 'approve' : 'deny';
            const status = isApprove ? 'approved' : 'denied';

            await ApplicationService.reviewApplication(
                reasonSubmit.client,
                interaction.guild.id,
                appId,
                {
                    action,
                    reason,
                    reviewerId: reasonSubmit.user.id,
                },
            );

            try {
                const user = await reasonSubmit.client.users.fetch(application.userId);
                const statusColor = getStatusColorByValue(status);
                const reviewStatus = getApplicationStatusPresentation(status);
                const dmEmbed = createEmbed({
                    title: `${reviewStatus.statusEmoji} Application ${reviewStatus.statusLabel}`,
                    description:
                        `Your application for **${application.roleName}** has been **${status}**\n` +
                        `**Note:** ${reason}\n\n` +
                        `Use \`/apply status id:${appId}\` to view details.`,
                }).setColor(statusColor);

                await user.send({ embeds: [dmEmbed] });
            } catch (error) {
                logger.warn('Failed to send DM to user for application review', {
                    error: error.message,
                    userId: application.userId,
                    applicationId: appId,
                });
            }

            if (application.logMessageId && application.logChannelId) {
                try {
                    const statusColor = getStatusColorByValue(status);
                    const logChannel = interaction.guild.channels.cache.get(
                        application.logChannelId,
                    );
                    if (logChannel) {
                        const logMessage = await logChannel.messages.fetch(
                            application.logMessageId,
                        );
                        const embed = logMessage?.embeds?.[0];
                        if (embed) {
                            const reviewStatus = getApplicationStatusPresentation(status);
                            const newEmbed = EmbedBuilder.from(embed)
                                .setColor(statusColor)
                                .spliceFields(0, 1, {
                                    name: 'Status',
                                    value: `${reviewStatus.statusEmoji} ${reviewStatus.statusLabel}`,
                                });

                            await logMessage.edit({
                                embeds: [newEmbed],
                                components: [],
                            });
                        }
                    }
                } catch (error) {
                    logger.warn('Failed to update log message for application', {
                        error: error.message,
                        applicationId: appId,
                        logMessageId: application.logMessageId,
                    });
                }
            }

            if (isApprove && application.roleId) {
                try {
                    const member = await interaction.guild.members.fetch(
                        application.userId,
                    );
                    await member.roles.add(application.roleId);
                } catch (error) {
                    logger.error('Failed to assign role to approved applicant', {
                        error: error.message,
                        userId: application.userId,
                        roleId: application.roleId,
                        applicationId: appId,
                    });
                }
            }

            await reasonSubmit.reply({
                embeds: [
                    successEmbed(
                        `Application ${status}`,
                        `The application has been **${status}**.`,
                    ),
                ],
                flags: ['Ephemeral'],
            });
        } catch (error) {
            logger.error('Error reviewing application:', error);
            await replyUserError(buttonInteraction, {
                type: ErrorTypes.UNKNOWN,
                message: 'An error occurred while reviewing the application.',
            }).catch(() => {});
        }
    });

    collector.on('end', async (_collected, reason) => {
        if (reason === 'time') {
            const timeoutEmbed = createEmbed({
                title: 'Review Timeout',
                description: 'The review buttons have timed out.',
                color: 'warning',
            });

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [timeoutEmbed],
                components: [],
            }).catch(() => {});
        }
    });
}

async function handleList(interaction) {
    const status = interaction.options.getString('status');
    const roleFilter = interaction.options.getString('role');
    const user = interaction.options.getUser('user');
    const limit = interaction.options.getNumber('limit') || 10;

    const filters = {
        status: status || 'pending',
    };

    const rawApplications = await getApplications(
        interaction.client,
        interaction.guild.id,
        filters,
    );
    let applications = Array.isArray(rawApplications) ? rawApplications : [];

    if (roleFilter) {
        applications = applications.filter((app) => app.roleId === roleFilter);
    }

    if (!user) {
        applications = await Promise.all(
            applications.map(async (app) => {
                try {
                    await interaction.guild.members.fetch(app.userId);
                    return app;
                } catch {
                    await deleteApplication(interaction.client, interaction.guild.id, app.id, app.userId).catch(() => null);
                    return null;
                }
            }),
        ).then((results) => results.filter(Boolean));
    } else {
        applications = applications.filter((app) => app.userId === user.id);
    }

    if (applications.length === 0) {
        const rawRoles = await getApplicationRoles(interaction.client, interaction.guild.id);
        const applicationRoles = Array.isArray(rawRoles) ? rawRoles : [];

        if (applicationRoles.length > 0) {
            const embed = createEmbed({
                title: 'No Applications Found',
                description: 'No submitted applications found matching the specified criteria.\n\nHowever, the following application roles are configured:',
            });

            applicationRoles.forEach((appRole, index) => {
                const role = interaction.guild.roles.cache.get(appRole.roleId);
                embed.addFields({
                    name: `${index + 1}. ${appRole.name}`,
                    value: `**Role:** ${role ? `<@&${appRole.roleId}>` : 'Role not found'}\n**Available for applications:** Yes`,
                    inline: false,
                });
            });

            embed.setFooter({
                text: 'Users can apply with /apply submit or see available roles with /apply list',
            });

            return InteractionHelper.safeEditReply(interaction, { embeds: [embed], flags: ['Ephemeral'] });
        }

        return await replyUserError(interaction, {
            type: ErrorTypes.CONFIGURATION,
            message:
                'No applications found and no application roles configured.\n' +
                'Use `/app-admin roles add` to configure application roles first.',
        });
    }

    applications = applications
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
        .slice(0, limit);

    const embed = createEmbed({
        title: `Applications (${filters.status})`,
        description: `Showing **${applications.length}** application(s).`,
        color: 'info',
    });

    for (const app of applications) {
        const presentation = getApplicationStatusPresentation(app.status);
        embed.addFields({
            name: `${presentation.statusEmoji} ${app.roleName || 'Application'} — \`${app.id}\``,
            value: `**Applicant:** <@${app.userId}>\n**Status:** ${presentation.statusLabel}`,
            inline: false,
        });
    }

    return await InteractionHelper.safeEditReply(interaction, {
        embeds: [embed],
        flags: ['Ephemeral'],
    });
}
