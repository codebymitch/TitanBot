import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import welcomeDashboard from './modules/welcome_dashboard.js';
import { getGreetConfig } from '../../utils/greetConfig.js';

export default {
    data: new SlashCommandBuilder()
        .setName('welcome')
        .setDescription('Welcome dashboard — welcome, goodbye, ban and booster messages')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(subcommand =>
            subcommand
                .setName('dashboard')
                .setDescription('Open the welcome, goodbye, ban and booster dashboard')),

    async execute(interaction, config, client) {
        if (!(await canUseDashboard(interaction))) {
            return await replyUserError(interaction, { type: ErrorTypes.PERMISSION, message: 'You need the **Manage Server** permission or the configured manager role to open the welcome dashboard.' });
        }
        return await welcomeDashboard.execute(interaction, config, client);
    },
};

/**
 * Whether the member may open the dashboard: guild administrators, members with
 * Manage Server, or holders of the guild-configured manager role.
 */
async function canUseDashboard(interaction) {
    const member = interaction.member;
    if (member?.permissions?.has(PermissionFlagsBits.Administrator)) return true;
    if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;

    try {
        const { general } = await getGreetConfig(interaction.client, interaction.guildId);
        if (general?.managerRoleId && member?.roles?.cache?.has(general.managerRoleId)) return true;
    } catch (error) {
        logger.debug(`[Welcome] could not read manager role for ${interaction.guildId}: ${error.message}`);
    }

    return false;
}
