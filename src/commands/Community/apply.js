import { getDefaultApplicationQuestions } from '../../config/bot.js';
import { SlashCommandBuilder, ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags } from 'discord.js';
import { createEmbed, successEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { handleInteractionError, withErrorHandling, createError, ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import ApplicationService from '../../services/applicationService.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logEvent, EVENT_TYPES, resolveApplicationLogChannel } from '../../services/loggingService.js';
import { formatLogLine, resolveUserAuthor } from '../../utils/logging/logEmbeds.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';
import {
    getApplicationSettings,
    getUserApplications,
    getApplication,
    getApplicationRoles,
    updateApplication,
    getApplicationRoleSettings,
} from '../../utils/database.js';

const MAX_MODAL_QUESTIONS = 5;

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
    slashOnly: true,
    data: new SlashCommandBuilder()
        .setName('apply')
        .setDescription('Manage role applications')
        .addSubcommand((subcommand) =>
            subcommand
                .setName('submit')
                .setDescription('Submit an application for a role')
                .addStringOption((option) =>
                    option
                        .setName('application')
                        .setDescription('The application you want to submit')
                        .setRequired(true)
                        .setAutocomplete(true),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('status')
                .setDescription('Check the status of your application')
                .addStringOption((option) =>
                    option
                        .setName('id')
                        .setDescription('Application ID (leave empty to see all)')
                        .setRequired(false),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('list')
                .setDescription('List available applications to apply for'),
        ),

    category: 'Community',

    execute: withErrorHandling(async (interaction) => {
        if (!interaction?.inGuild?.()) {
            return await replyUserError(interaction, {
                type: ErrorTypes.UNKNOWN,
                message: 'This command can only be used in a server.',
            });
        }

        const { options, guild } = interaction;
        const subcommand = options.getSubcommand();

        if (subcommand !== 'submit') {
            const isListCommand = subcommand === 'list';
            await InteractionHelper.safeDefer(interaction, {
                flags: isListCommand ? [] : [MessageFlags.Ephemeral],
            });
        }

        logger.info(`Apply command executed: ${subcommand}`, {
            userId: interaction.user.id,
            guildId: guild.id,
            subcommand,
        });

        const settings = await getApplicationSettings(interaction.client, guild.id);

        if (!settings?.enabled) {
            throw createError(
                'Applications are disabled',
                ErrorTypes.CONFIGURATION,
                'Applications are currently disabled in this server.',
                { guildId: guild.id },
            );
        }

        if (subcommand === 'submit') {
            await handleSubmit(interaction, settings);
        } else if (subcommand === 'status') {
            await handleStatus(interaction);
        } else if (subcommand === 'list') {
            await handleList(interaction);
        }
    }, { type: 'command', commandName: 'apply' }),
};

export async function handleApplicationModal(interaction) {
    if (!interaction?.isModalSubmit?.()) return;

    const customId = interaction.customId || '';
    if (!customId.startsWith('app_modal_')) return;

    const roleId = customId.split('_')[2];
    if (!roleId || !interaction.guild) {
        return await replyUserError(interaction, {
            type: ErrorTypes.CONFIGURATION,
            message: 'Invalid application modal context.',
        });
    }

    await InteractionHelper.safeDefer(interaction, { flags: [MessageFlags.Ephemeral] });

    const rawRoles = await getApplicationRoles(interaction.client, interaction.guild.id);
    const applicationRoles = Array.isArray(rawRoles) ? rawRoles : [];
    const applicationRole = applicationRoles.find((appRole) => appRole.roleId === roleId);

    if (!applicationRole) {
        return await replyUserError(interaction, {
            type: ErrorTypes.CONFIGURATION,
            message: 'Application configuration not found.',
        });
    }

    const role = interaction.guild.roles.cache.get(roleId) || (await interaction.guild.roles.fetch(roleId).catch(() => null));
    if (!role) {
        return await replyUserError(interaction, {
            type: ErrorTypes.USER_INPUT,
            message: 'Role not found.',
        });
    }

    const settings = (await getApplicationSettings(interaction.client, interaction.guild.id)) || {};
    const roleSettings = (await getApplicationRoleSettings(interaction.client, interaction.guild.id, roleId)) || {};

    const baseQuestions = Array.isArray(roleSettings.questions) && roleSettings.questions.length > 0
        ? roleSettings.questions
        : Array.isArray(settings.questions) && settings.questions.length > 0
            ? settings.questions
            : getDefaultApplicationQuestions();

    const questions = baseQuestions.slice(0, MAX_MODAL_QUESTIONS);

    const answers = questions.map((question, index) => {
        const answer = interaction.fields.getTextInputValue(`q${index}`)?.trim() || '';
        return {
            question,
            answer,
        };
    });

    try {
        const application = await ApplicationService.submitApplication(interaction.client, {
            guildId: interaction.guild.id,
            userId: interaction.user.id,
            roleId,
            roleName: applicationRole.name,
            username: interaction.user.tag,
            avatar: interaction.user.displayAvatarURL?.() || null,
            answers,
        });

        const embed = successEmbed(
            'Application Submitted',
            `Your application for **${applicationRole.name}** has been submitted successfully!\n\n` +
            `Application ID: \`${application.id}\`\n` +
            `You can check the status with \`/apply status id:${application.id}\``,
        );

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [embed],
            flags: [MessageFlags.Ephemeral],
        });

        const guildConfig = await getGuildConfig(interaction.client, interaction.guild.id);
        const logChannelId = resolveApplicationLogChannel(guildConfig, roleSettings, settings);

        if (logChannelId) {
            const logMessage = await logEvent({
                client: interaction.client,
                guildId: interaction.guild.id,
                eventType: EVENT_TYPES.APPLICATION_SUBMIT,
                channelId: logChannelId,
                data: {
                    title: 'Application Submitted',
                    lines: [
                        formatLogLine('Applicant', `<@${interaction.user.id}> (${interaction.user.tag})`),
                        formatLogLine('Application', applicationRole.name),
                        formatLogLine('Role', role.name),
                        formatLogLine('Application ID', `\`${application.id}\``),
                    ],
                    inlineFields: [
                        { name: 'Status', value: '🟡 In Progress', inline: true },
                    ],
                    author: await resolveUserAuthor(interaction.client, interaction.user.id),
                },
            });

            if (logMessage?.id) {
                await updateApplication(interaction.client, interaction.guild.id, application.id, {
                    logMessageId: logMessage.id,
                    logChannelId,
                });
            }
        }
    } catch (error) {
        logger.error('Error creating application:', {
            error: error.message,
            userId: interaction.user.id,
            guildId: interaction.guild.id,
            roleId,
            stack: error.stack,
        });

        await handleInteractionError(interaction, error, {
            type: 'modal',
            handler: 'application_submission',
        });
    }
}

async function handleList(interaction) {
    try {
        const rawRoles = await getApplicationRoles(interaction.client, interaction.guild.id);
        const applicationRoles = Array.isArray(rawRoles) ? rawRoles : [];

        if (applicationRoles.length === 0) {
            return await replyUserError(interaction, {
                type: ErrorTypes.USER_INPUT,
                message: 'No applications are currently available.',
            });
        }

        const embed = createEmbed({
            title: 'Available Applications',
            description: 'Here are the roles you can apply for:',
        });

        applicationRoles.forEach((appRole, index) => {
            const role = interaction.guild.roles.cache.get(appRole.roleId);
            embed.addFields({
                name: `${index + 1}. ${appRole.name}`,
                value:
                    `**Role:** ${role ? `<@&${appRole.roleId}>` : 'Role not found'}\n` +
                    `**Apply with:** \`/apply submit application:"${appRole.name}"\``,
                inline: false,
            });
        });

        embed.setFooter({
            text: 'Use /apply submit application:<name> to apply for any of these roles.',
        });

        return InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    } catch (error) {
        logger.error('Error listing applications:', {
            error: error.message,
            guildId: interaction.guild.id,
            stack: error.stack,
        });

        throw createError(
            'Failed to load applications',
            ErrorTypes.DATABASE,
            'Failed to load applications. Please try again later.',
            { guildId: interaction.guild.id },
        );
    }
}

async function handleSubmit(interaction, settings) {
    const applicationName = interaction.options.getString('application');

    const rawRoles = await getApplicationRoles(interaction.client, interaction.guild.id);
    const applicationRoles = Array.isArray(rawRoles) ? rawRoles : [];

    const applicationRole = applicationRoles.find(
        (appRole) => appRole.name?.toLowerCase() === String(applicationName || '').toLowerCase(),
    );

    if (!applicationRole) {
        return await replyUserError(interaction, {
            type: ErrorTypes.USER_INPUT,
            message: 'Use `/apply list` to see available applications.',
        });
    }

    if (applicationRole.enabled === false) {
        return await replyUserError(interaction, {
            type: ErrorTypes.CONFIGURATION,
            message: `Applications for **${applicationRole.name}** are currently disabled.`,
        });
    }

    const rawUserApps = await getUserApplications(
        interaction.client,
        interaction.guild.id,
        interaction.user.id,
    );
    const userApps = Array.isArray(rawUserApps) ? rawUserApps : [];
    const pendingApp = userApps.find((app) => app.status === 'pending');

    if (pendingApp) {
        return await replyUserError(interaction, {
            type: ErrorTypes.UNKNOWN,
            message: 'You already have a pending application. Please wait for it to be reviewed.',
        });
    }

    const role = interaction.guild.roles.cache.get(applicationRole.roleId) ||
        (await interaction.guild.roles.fetch(applicationRole.roleId).catch(() => null));

    if (!role) {
        return await replyUserError(interaction, {
            type: ErrorTypes.USER_INPUT,
            message: 'The role for this application no longer exists.',
        });
    }

    const modal = new ModalBuilder()
        .setCustomId(`app_modal_${applicationRole.roleId}`)
        .setTitle(`Application for ${applicationRole.name}`.slice(0, 45));

    const roleSettings = (await getApplicationRoleSettings(interaction.client, interaction.guild.id, applicationRole.roleId)) || {};
    const baseQuestions = Array.isArray(roleSettings.questions) && roleSettings.questions.length > 0
        ? roleSettings.questions
        : Array.isArray(settings?.questions) && settings.questions.length > 0
            ? settings.questions
            : getDefaultApplicationQuestions();

    const questions = baseQuestions.slice(0, MAX_MODAL_QUESTIONS);

    questions.forEach((question, index) => {
        const safeQuestion = String(question || `Question ${index + 1}`);
        const input = new TextInputBuilder()
            .setCustomId(`q${index}`)
            .setLabel(
                safeQuestion.length > 45
                    ? `${safeQuestion.substring(0, 42)}...`
                    : safeQuestion,
            )
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(1000);

        const row = new ActionRowBuilder().addComponents(input);
        modal.addComponents(row);
    });

    await interaction.showModal(modal);
}

async function handleStatus(interaction) {
    const appId = interaction.options.getString('id');

    if (appId) {
        const application = await getApplication(
            interaction.client,
            interaction.guild.id,
            appId,
        );

        if (!application || application.userId !== interaction.user.id) {
            return await replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: 'Application not found or you do not have permission to view it.',
            });
        }

        const submittedAt = application?.createdAt ? new Date(application.createdAt) : null;
        const submittedAtDisplay = submittedAt && !Number.isNaN(submittedAt.getTime())
            ? submittedAt.toLocaleString()
            : 'Unknown date';
        const statusView = getApplicationStatusPresentation(application.status);
        const embed = createEmbed({
            title: `Application #${application.id} - ${application.roleName || 'Unknown Role'}`,
            description:
                `**Application ID:** \`${application.id}\`\n` +
                `**Status:** ${statusView.statusEmoji} ${statusView.statusLabel}\n` +
                `**Submitted:** ${submittedAtDisplay}`,
        });

        return InteractionHelper.safeEditReply(interaction, {
            embeds: [embed],
            flags: [MessageFlags.Ephemeral],
        });
    }

    const rawApplications = await getUserApplications(
        interaction.client,
        interaction.guild.id,
        interaction.user.id,
    );
    const applications = Array.isArray(rawApplications) ? rawApplications : [];

    if (applications.length === 0) {
        return await replyUserError(interaction, {
            type: ErrorTypes.UNKNOWN,
            message: 'You have not submitted any applications yet.',
        });
    }

    const recentApplications = [...applications]
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
        .slice(0, 10);

    const embed = createEmbed({
        title: 'Your Applications',
        description: `Showing ${recentApplications.length} recent application(s).`,
    });

    recentApplications.forEach((application) => {
        const submittedAt = application?.createdAt ? new Date(application.createdAt) : null;
        const submittedAtDisplay = submittedAt && !Number.isNaN(submittedAt.getTime())
            ? submittedAt.toLocaleDateString()
            : 'Unknown date';
        const statusView = getApplicationStatusPresentation(application.status);

        embed.addFields({
            name: `${statusView.statusEmoji} ${application.roleName || 'Unknown Role'} (${statusView.statusLabel})`,
            value:
                `**ID:** \`${application.id}\`\n` +
                `**Status:** ${statusView.statusEmoji} ${statusView.statusLabel}\n` +
                `**Submitted:** ${submittedAtDisplay}`,
            inline: true,
        });
    });

    if (applications.length > recentApplications.length) {
        embed.setFooter({
            text: `Showing latest ${recentApplications.length} of ${applications.length} applications.`,
        });
    }

    return InteractionHelper.safeEditReply(interaction, {
        embeds: [embed],
        flags: [MessageFlags.Ephemeral],
    });
}
