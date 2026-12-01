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
    data: new SlashCommandBuilder()
        .setName('boosterrole')
        .setDescription('Post the Server Booster custom role panel')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    async execute(interaction) {
        const channel = interaction.channel;
        if (!channel?.isTextBased?.() || typeof channel.send !== 'function') {
            await interaction.reply({
                content: 'This command must be used in a text channel.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        const botMember = interaction.guild?.members?.me;
        const permissions = botMember ? channel.permissionsFor(botMember) : null;
        if (!permissions?.has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
            await interaction.reply({
                content: 'I need **Send Messages** and **Embed Links** permissions in this channel.',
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
        );
        const infoButton = new ActionRowBuilder().addComponents(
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
                components: [buttons, infoButton],
                allowedMentions: { parse: [] },
            });
            await interaction.editReply({
                content: `Booster custom role panel posted in ${channel}.`,
                allowedMentions: { parse: [] },
            });
        } catch (error) {
            logger.error('Failed to post booster custom role panel:', error);
            await interaction.editReply({
                content: 'I could not post the booster role panel in this channel.',
            }).catch(() => {});
        }
    },
};
