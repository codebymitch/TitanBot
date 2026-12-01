import { MessageFlags } from 'discord.js';
import { logger } from '../../utils/logger.js';
import {
    createBoosterRole,
    editBoosterRole,
    uploadBoosterRoleIcon,
} from '../../services/boosterCustomRoleService.js';

async function begin(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
}

async function respondError(interaction, error) {
    logger.warn(`Booster custom role modal failed (${interaction.customId}):`, error);
    await interaction.editReply({
        content: error?.message || 'The request could not be completed. Please try again.',
        allowedMentions: { parse: [] },
    }).catch(() => {});
}

const handlers = [
    {
        name: 'booster_role_create_modal',
        async execute(interaction) {
            await begin(interaction);
            try {
                const role = await createBoosterRole(interaction, {
                    name: interaction.fields.getTextInputValue('role_name'),
                    firstColor: interaction.fields.getTextInputValue('first_color'),
                    secondColor: interaction.fields.getTextInputValue('second_color'),
                });
                await interaction.editReply({
                    content: `Your gradient custom role ${role} has been created and assigned to you.`,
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
                await editBoosterRole(interaction, {
                    name: interaction.fields.getTextInputValue('role_name'),
                    firstColor: interaction.fields.getTextInputValue('first_color'),
                    secondColor: interaction.fields.getTextInputValue('second_color'),
                    emoji: interaction.fields.getTextInputValue('role_emoji'),
                });
                await interaction.editReply({ content: 'Your custom role has been updated.' });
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
                if (!attachment) throw new Error('Attach one PNG, JPEG, or WebP image.');
                await uploadBoosterRoleIcon(interaction, attachment);
                await interaction.editReply({ content: 'Your custom role icon has been uploaded.' });
            } catch (error) {
                await respondError(interaction, error);
            }
        },
    },
];

export default handlers;
