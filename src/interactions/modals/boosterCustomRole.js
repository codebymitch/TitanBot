import { MessageFlags } from 'discord.js';
import { logger } from '../../utils/logger.js';
import {
    areRoleIconsSupported,
    createBoosterRole,
    editBoosterRole,
    isGradientStyleSupported,
    uploadBoosterRoleIcon,
} from '../../services/boosterCustomRoleService.js';

async function begin(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
}

async function respondError(interaction, error) {
    logger.warn(`Booster custom role modal failed (${interaction.customId}):`, error);
    await interaction.editReply({
        content: error?.message || '⚠️ Permintaan tidak dapat diproses. Silakan coba lagi.',
        allowedMentions: { parse: [] },
    }).catch(() => {});
}

const handlers = [
    {
        name: 'booster_role_create_modal',
        async execute(interaction) {
            await begin(interaction);
            try {
                const colorOptions = isGradientStyleSupported(interaction.guild)
                    ? {
                        firstColor: interaction.fields.getTextInputValue('first_color'),
                        secondColor: interaction.fields.getTextInputValue('second_color'),
                    }
                    : { color: interaction.fields.getTextInputValue('role_color') };
                const role = await createBoosterRole(interaction, {
                    name: interaction.fields.getTextInputValue('role_name'),
                    ...colorOptions,
                    emoji: areRoleIconsSupported(interaction.guild)
                        ? interaction.fields.getTextInputValue('role_emoji')
                        : '',
                });
                await interaction.editReply({
                    content: `✅ Custom role ${role} berhasil dibuat dengan warna ${isGradientStyleSupported(interaction.guild) ? 'gradient' : 'solid'} dan diberikan kepadamu.`,
                    allowedMentions: { parse: [] },
                });
            } catch (error) {
                await respondError(interaction, error);
            }
        },
    },
    {
        name: 'booster_role_edit_modal',
        async execute(interaction) {
            await begin(interaction);
            try {
                const colorOptions = isGradientStyleSupported(interaction.guild)
                    ? {
                        firstColor: interaction.fields.getTextInputValue('first_color'),
                        secondColor: interaction.fields.getTextInputValue('second_color'),
                    }
                    : { color: interaction.fields.getTextInputValue('role_color') };
                await editBoosterRole(interaction, {
                    name: interaction.fields.getTextInputValue('role_name'),
                    ...colorOptions,
                    emoji: areRoleIconsSupported(interaction.guild)
                        ? interaction.fields.getTextInputValue('role_emoji')
                        : '',
                });
                await interaction.editReply({ content: '✅ Custom role berhasil diperbarui.' });
            } catch (error) {
                await respondError(interaction, error);
            }
        },
    },
    {
        name: 'booster_role_icon_modal',
        async execute(interaction) {
            await begin(interaction);
            try {
                const uploaded = interaction.fields.getUploadedFiles('role_icon_file');
                const attachment = uploaded?.first?.()
                    ?? uploaded?.values?.().next?.().value;
                if (!attachment) throw new Error('🖼️ Lampirkan satu gambar PNG, JPEG, atau WebP.');
                await uploadBoosterRoleIcon(interaction, attachment);
                await interaction.editReply({ content: '✅ Ikon custom role berhasil diunggah.' });
            } catch (error) {
                await respondError(interaction, error);
            }
        },
    },
];

export default handlers;
