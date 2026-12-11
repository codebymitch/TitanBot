import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { logger } from '../../utils/logger.js';
import {
    VOICE_ROLE_BUTTON_ID,
    getVoiceRoleConfig,
    setVoiceRoleEnabled,
    syncGuildVoiceRoles,
    buildVoiceRoleComponents,
    buildVoiceRoleEmbed,
} from '../../services/voiceRoleService.js';

async function replyEphemeral(interaction, content) {
    const body = typeof content === 'string'
        ? { content, flags: MessageFlags.Ephemeral }
        : { ...content, flags: MessageFlags.Ephemeral };

    try {
        if (interaction.replied || interaction.deferred) {
            await interaction.followUp(body);
        } else {
            await interaction.reply(body);
        }
    } catch (error) {
        logger.debug(`Failed to send Voice Role button response: ${error.message}`);
    }
}

export default {
    name: VOICE_ROLE_BUTTON_ID,
    async execute(interaction, client, args = []) {
        try {
            if (!interaction.inGuild()) {
                await replyEphemeral(interaction, 'Tombol ini hanya berfungsi di dalam server.');
                return;
            }

            if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
                await replyEphemeral(interaction, 'Kamu butuh permission **Manage Server** untuk mengubah Voice Role.');
                return;
            }

            const action = args[0];
            const guild = interaction.guild;
            const config = await getVoiceRoleConfig(client, guild.id);

            if (action !== 'toggle') {
                await replyEphemeral(interaction, 'Aksi tombol tidak dikenal.');
                return;
            }

            if (!config.roleId) {
                await replyEphemeral(interaction, 'Belum ada role yang diatur. Jalankan `/voicerole setup` dulu.');
                return;
            }

            const next = !config.enabled;
            const saved = await setVoiceRoleEnabled(client, guild.id, next);

            if (next) {
                await syncGuildVoiceRoles(client, guild);
            }

            await interaction.update({
                embeds: [buildVoiceRoleEmbed(guild, saved)],
                components: buildVoiceRoleComponents(saved),
            });
        } catch (error) {
            logger.error('Error handling Voice Role button:', error);
            await replyEphemeral(interaction, 'Terjadi kesalahan saat memproses tombol Voice Role.');
        }
    },
};
