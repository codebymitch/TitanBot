import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from 'discord.js';
import { logger } from '../../utils/logger.js';
import {
    buildBoosterRolePanel,
    buildBoosterRoleTutorialEmbed,
} from '../../services/boosterCustomRoleService.js';

export default {
    slashOnly: true,
    // Ditampilkan sebagai "/boosterrole message" setelah digabung ke group
    // "boosterrole" (lihat config/commands/commandGroups.js).
    __groupSubcommandName: 'message',
    data: new SlashCommandBuilder()
        .setName('boosterrole')
        .setDescription('Kirim panel custom role Server Booster')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    async execute(interaction) {
        const channel = interaction.channel;
        if (!channel?.isTextBased?.() || typeof channel.send !== 'function') {
            await interaction.reply({
                content: '⚠️ Perintah ini hanya dapat digunakan di kanal teks.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        const botMember = interaction.guild?.members?.me;
        const permissions = botMember ? channel.permissionsFor(botMember) : null;
        if (!permissions?.has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
            await interaction.reply({
                content: '⚠️ Bot memerlukan izin **Send Messages** dan **Embed Links** di kanal ini.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        const buttons = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('booster_role_create')
                .setLabel('Create Role')
                .setEmoji('🚀')
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId('booster_role_edit')
                .setLabel('Edit Role')
                .setEmoji('🎨')
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId('booster_role_icon')
                .setLabel('Upload Icon')
                .setEmoji('🖼️')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('booster_role_delete')
                .setLabel('Delete Role')
                .setEmoji('🗑️')
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
                .setCustomId('booster_role_info')
                .setLabel('Info Role')
                .setEmoji('ℹ️')
                .setStyle(ButtonStyle.Secondary),
        );

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            await channel.send({
                embeds: [buildBoosterRolePanel(), buildBoosterRoleTutorialEmbed()],
                components: [buttons],
                allowedMentions: { parse: [] },
            });
            await interaction.editReply({
                content: `✅ Panel custom role booster berhasil dikirim ke ${channel}.`,
                allowedMentions: { parse: [] },
            });
        } catch (error) {
            logger.error('Failed to post booster custom role panel:', error);
            await interaction.editReply({
                content: '⚠️ Panel custom role booster tidak dapat dikirim ke kanal ini.',
            }).catch(() => {});
        }
    },
};
