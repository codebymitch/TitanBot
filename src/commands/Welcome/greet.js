import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { handleInteractionError, TitanBotError, ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import greetDashboard from './modules/greet_dashboard.js';

export default {
    slashOnly: true,
    category: 'Welcome',
    data: new SlashCommandBuilder()
        .setName('greet')
        .setDescription('Manage welcome & goodbye settings')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(subcommand =>
            subcommand
                .setName('dashboard')
                .setDescription('Open the welcome & goodbye configuration dashboard'),
        ),

    async execute(interaction, config, client) {
        const botClient = client || interaction.client;

        try {
            if (!interaction.inGuild()) {
                return await replyUserError(interaction, {
                    type: ErrorTypes.VALIDATION,
                    message: 'This command can only be used inside a server.'
                });
            }

            if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
                return await replyUserError(interaction, {
                    type: ErrorTypes.PERMISSION,
                    message: 'You need the **Manage Server** permission to use `/greet`.'
                });
            }

            const subcommand = interaction.options.getSubcommand();

            switch (subcommand) {
                case 'dashboard':
                    return await greetDashboard.execute(interaction, config, botClient);
                default:
                    logger.warn(`Unknown /greet subcommand: ${subcommand}`);
                    return await replyUserError(interaction, {
                        type: ErrorTypes.VALIDATION,
                        message: 'Unknown subcommand.'
                    });
            }
        } catch (error) {
            if (error instanceof TitanBotError) {
                return await replyUserError(interaction, {
                    type: ErrorTypes.CONFIGURATION,
                    message: error.userMessage || 'Something went wrong.'
                });
            }
            await handleInteractionError(interaction, error, { command: 'greet' });
        }
    },
};
