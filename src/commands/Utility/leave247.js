import {
    SlashCommandBuilder,
    PermissionFlagsBits,
    MessageFlags,
} from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { successEmbed } from '../../utils/embeds.js';
import { disableVoice247 } from '../../services/voice247Service.js';

export default {
    data: new SlashCommandBuilder()
        .setName('leave247')
        .setDescription('Stop the 24/7 voice connection and disable auto-rejoin.')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false),

    async execute(interaction, _config, client) {
        const deferred = await InteractionHelper.safeDefer(interaction, {
            flags: MessageFlags.Ephemeral,
        });
        if (!deferred) return;

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: 'Kamu butuh izin **Manage Server** untuk memakai `/leave247`.',
            });
        }

        await disableVoice247(client, interaction.guildId);
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [successEmbed(
                '24/7 Voice Dimatikan',
                'Bot sudah keluar dari voice channel dan tidak akan join ulang saat restart.',
            )],
        });
    },
};
