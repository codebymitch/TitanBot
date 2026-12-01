import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    FileUploadBuilder,
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
} from 'discord.js';
import { logger } from '../../utils/logger.js';
import {
    deleteBoosterRole,
    getBoosterRequirementError,
    sendBoosterRoleInfo,
} from '../../services/boosterCustomRoleService.js';

async function replyError(interaction, error) {
    logger.warn(`Booster custom role button failed (${interaction.customId}):`, error);
    const content = error?.message || 'The request could not be completed. Please try again.';
    const options = { content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
    if (interaction.deferred && !interaction.replied) {
        await interaction.editReply({ content, allowedMentions: { parse: [] } }).catch(() => {});
    } else if (interaction.replied) {
        await interaction.followUp(options).catch(() => {});
    } else {
        await interaction.reply(options).catch(() => {});
    }
}

function boosterGate(interaction, requireManageRoles = true) {
    const error = getBoosterRequirementError(interaction, { requireManageRoles });
    if (error) {
        interaction.reply({ content: error, flags: MessageFlags.Ephemeral }).catch(() => {});
        return false;
    }
    return true;
}

function textInput(customId, label, placeholder, options = {}) {
    const input = new TextInputBuilder()
        .setCustomId(customId)
        .setLabel(label)
        .setStyle(TextInputStyle.Short)
        .setRequired(options.required ?? true)
        .setMaxLength(options.maxLength ?? 100)
        .setPlaceholder(placeholder);
    if (options.minLength) input.setMinLength(options.minLength);
    return new ActionRowBuilder().addComponents(input);
}

const handlers = [
    {
        name: 'booster_role_create',
        async execute(interaction) {
            if (!boosterGate(interaction)) return;
            const modal = new ModalBuilder()
                .setCustomId('booster_role_create_modal')
                .setTitle('Create Your Custom Role')
                .addComponents(
                    textInput('role_name', 'Role Name', 'My Moonveil Role', { minLength: 1 }),
                    textInput('first_color', 'First Color (HEX)', 'F47FFF or #F47FFF', { maxLength: 7, minLength: 6 }),
                    textInput('second_color', 'Second Color (HEX)', '8B5CF6 or #8B5CF6', { maxLength: 7, minLength: 6 }),
                );
            await interaction.showModal(modal).catch(error => replyError(interaction, error));
        },
    },
    {
        name: 'booster_role_edit',
        async execute(interaction) {
            if (!boosterGate(interaction)) return;
            const modal = new ModalBuilder()
                .setCustomId('booster_role_edit_modal')
                .setTitle('Edit Your Custom Role')
                .addComponents(
                    textInput('role_name', 'Role Name (optional)', 'Blank keeps the current name', { required: false }),
                    textInput('first_color', 'First Gradient Color (HEX)', 'Blank keeps current • e.g. F47FFF', { required: false, maxLength: 7, minLength: 6 }),
                    textInput('second_color', 'Second Gradient Color (HEX)', 'Blank keeps current • e.g. 8B5CF6', { required: false, maxLength: 7, minLength: 6 }),
                    textInput('role_emoji', 'Unicode Emoji (optional)', 'Blank keeps current • type NONE to clear', { required: false, maxLength: 32 }),
                );
            await interaction.showModal(modal).catch(error => replyError(interaction, error));
        },
    },
    {
        name: 'booster_role_icon',
        async execute(interaction) {
            if (!boosterGate(interaction)) return;
            const upload = new FileUploadBuilder()
                .setCustomId('role_icon_file')
                .setMinValues(1)
                .setMaxValues(1)
                .setRequired(true);
            const uploadLabel = new LabelBuilder()
                .setLabel('Role Icon')
                .setDescription('Upload one PNG, JPEG, or WebP image up to 256 KB.')
                .setFileUploadComponent(upload);
            const modal = new ModalBuilder()
                .setCustomId('booster_role_icon_modal')
                .setTitle('Upload Your Role Icon')
                .addLabelComponents(uploadLabel);
            await interaction.showModal(modal).catch(error => replyError(interaction, error));
        },
    },
    {
        name: 'booster_role_delete',
        async execute(interaction) {
            if (!boosterGate(interaction)) return;
            const buttons = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('booster_role_delete_confirm')
                    .setLabel('Confirm Delete')
                    .setStyle(ButtonStyle.Danger),
                new ButtonBuilder()
                    .setCustomId('booster_role_delete_cancel')
                    .setLabel('Cancel')
                    .setStyle(ButtonStyle.Secondary),
            );
            await interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xed4245)
                        .setTitle('Delete Your Custom Role?')
                        .setDescription('This permanently deletes your role and removes it from your account.'),
                ],
                components: [buttons],
                flags: MessageFlags.Ephemeral,
            });
        },
    },
    {
        name: 'booster_role_delete_confirm',
        async execute(interaction) {
            if (!boosterGate(interaction)) return;
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            try {
                await deleteBoosterRole(interaction);
                await interaction.editReply({ content: 'Your custom role has been deleted.', components: [] });
            } catch (error) {
                await replyError(interaction, error);
            }
        },
    },
    {
        name: 'booster_role_delete_cancel',
        async execute(interaction) {
            await interaction.update({ content: 'Role deletion cancelled.', embeds: [], components: [] });
        },
    },
    {
        name: 'booster_role_info',
        async execute(interaction) {
            if (!boosterGate(interaction, false)) return;
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            try {
                await sendBoosterRoleInfo(interaction);
            } catch (error) {
                await replyError(interaction, error);
            }
        },
    },
];

export default handlers;
