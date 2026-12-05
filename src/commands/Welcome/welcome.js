import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import greetEditor from './modules/greet_editor.js';

export default {
    data: new SlashCommandBuilder()
        .setName('welcome')
        .setDescription('Configure the Welcome, Goodbye, Ban, and Booster system')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(subcommand =>
            subcommand
                .setName('dashboard')
                .setDescription('Open the Welcome, Goodbye, Ban, and Booster configuration dashboard')),

    async execute(interaction, config, client) {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return await replyUserError(interaction, { type: ErrorTypes.PERMISSION, message: 'You need the **Manage Server** permission to use `/welcome`.' });
        }

        return await greetEditor.execute(interaction, config, client);
    },
};
