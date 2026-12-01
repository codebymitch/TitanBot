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
    areRoleIconsSupported,
    deleteBoosterRole,
    getBoosterRequirementError,
    isGradientStyleSupported,
    sendBoosterRoleInfo,
} from '../../services/boosterCustomRoleService.js';

async function replyError(interaction, error) {
    logger.warn(`Booster custom role button failed (${interaction.customId}):`, error);
    const content = error?.message || '⚠️ Permintaan tidak dapat diproses. Silakan coba lagi.';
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
            const colorInputs = isGradientStyleSupported(interaction.guild)
                ? [
                    textInput('first_color', '🎨 Warna Pertama (HEX)', 'Contoh: F47FFF atau #F47FFF', { maxLength: 7, minLength: 6 }),
                    textInput('second_color', '🌈 Warna Kedua (HEX)', 'Contoh: 8B5CF6 atau #8B5CF6', { maxLength: 7, minLength: 6 }),
                ]
                : [
                    textInput('role_color', '🔵 Warna Role (HEX)', 'Contoh: 3498DB atau #3498DB', { maxLength: 7, minLength: 6 }),
                ];
            const emojiInput = areRoleIconsSupported(interaction.guild)
                ? [textInput('role_emoji', '😀 Emoji Role (opsional)', 'Contoh: 🌙', { required: false, maxLength: 32 })]
                : [];
            const modal = new ModalBuilder()
                .setCustomId('booster_role_create_modal')
                .setTitle('🚀 Buat Custom Role')
                .addComponents(
                    textInput('role_name', '🏷️ Nama Role', 'Contoh: Role Manay', { minLength: 1 }),
                    ...colorInputs,
                    ...emojiInput,
                );
            await interaction.showModal(modal).catch(error => replyError(interaction, error));
        },
    },
    {
        name: 'booster_role_edit',
        async execute(interaction) {
            if (!boosterGate(interaction)) return;
            const colorInputs = isGradientStyleSupported(interaction.guild)
                ? [
                    textInput('first_color', '🎨 Warna Gradient Pertama (HEX)', 'Kosongkan agar tetap • contoh: F47FFF', { required: false, maxLength: 7, minLength: 6 }),
                    textInput('second_color', '🌈 Warna Gradient Kedua (HEX)', 'Kosongkan agar tetap • contoh: 8B5CF6', { required: false, maxLength: 7, minLength: 6 }),
                ]
                : [
                    textInput('role_color', '🔵 Warna Role (HEX)', 'Kosongkan agar tetap • contoh: 3498DB', { required: false, maxLength: 7, minLength: 6 }),
                ];
            const emojiInput = areRoleIconsSupported(interaction.guild)
                ? [textInput('role_emoji', '😀 Emoji Unicode (opsional)', 'Kosongkan agar tetap • ketik HAPUS untuk menghapus', { required: false, maxLength: 32 })]
                : [];
            const modal = new ModalBuilder()
                .setCustomId('booster_role_edit_modal')
                .setTitle('🎨 Edit Custom Role')
                .addComponents(
                    textInput('role_name', '🏷️ Nama Role (opsional)', 'Kosongkan untuk mempertahankan nama saat ini', { required: false }),
                    ...colorInputs,
                    ...emojiInput,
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
                .setLabel('🖼️ Ikon Role')
                .setDescription('Unggah satu gambar PNG, JPEG, atau WebP maksimal 256 KB.')
                .setFileUploadComponent(upload);
            const modal = new ModalBuilder()
                .setCustomId('booster_role_icon_modal')
                .setTitle('🖼️ Unggah Ikon Role')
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
                    .setLabel('✅ Ya, Hapus')
                    .setStyle(ButtonStyle.Danger),
                new ButtonBuilder()
                    .setCustomId('booster_role_delete_cancel')
                    .setLabel('❌ Batal')
                    .setStyle(ButtonStyle.Secondary),
            );
            await interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xed4245)
                        .setTitle('🗑️ Hapus Custom Role?')
                        .setDescription('Role ini akan dihapus secara permanen dari server dan akunmu. Yakin ingin melanjutkan?'),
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
                await interaction.editReply({ content: '✅ Custom role berhasil dihapus.', components: [] });
            } catch (error) {
                await replyError(interaction, error);
            }
        },
    },
    {
        name: 'booster_role_delete_cancel',
        async execute(interaction) {
            await interaction.update({ content: '❌ Penghapusan role dibatalkan.', embeds: [], components: [] });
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
