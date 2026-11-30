import { PermissionsBitField, EmbedBuilder, MessageFlags } from 'discord.js';
import { getGuildConfig, setGuildConfig } from '../../../services/config/guildConfig.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { logger } from '../../../utils/logger.js';

export default {
    async execute(interaction, config, client) {
        if (!interaction) return;

        const hasManageGuild =
            typeof interaction.member?.permissions?.has === 'function' &&
            interaction.member.permissions.has(PermissionsBitField.Flags.ManageGuild);

        if (!hasManageGuild) {
            const embed = new EmbedBuilder()
                .setColor(0xff0000)
                .setTitle('Permission Denied')
                .setDescription('You need **Manage Server** permissions to configure the birthday channel.');
            return InteractionHelper.safeReply(interaction, {
                embeds: [embed],
                flags: MessageFlags.Ephemeral,
            });
        }

        const botClient =
            client ||
            (config && typeof config === 'object' && 'user' in config ? config : interaction.client);

        try {
            const channel = interaction.options?.getChannel('channel') ?? null;
            const guildId = interaction.guildId || interaction.guild?.id;
            const currentConfig = await getGuildConfig(botClient, guildId);
            const nextConfig = currentConfig && typeof currentConfig === 'object' ? { ...currentConfig } : {};

            if (channel) {
                nextConfig.birthdayChannelId = channel.id;
                await setGuildConfig(botClient, guildId, nextConfig);

                const embed = new EmbedBuilder()
                    .setColor(0x00ff00)
                    .setTitle('Birthday Announcements Enabled')
                    .setDescription(`Birthday announcements will now be posted in ${channel}.`);

                return InteractionHelper.safeReply(interaction, {
                    embeds: [embed],
                    flags: MessageFlags.Ephemeral,
                });
            }

            nextConfig.birthdayChannelId = null;
            await setGuildConfig(botClient, guildId, nextConfig);

            const embed = new EmbedBuilder()
                .setColor(0xffff00)
                .setTitle('Birthday Announcements Disabled')
                .setDescription('No channel provided — birthday announcements have been disabled.');

            return InteractionHelper.safeReply(interaction, {
                embeds: [embed],
                flags: MessageFlags.Ephemeral,
            });
        } catch (error) {
            logger.error('birthday_setchannel error:', error);

            const embed = new EmbedBuilder()
                .setColor(0xff0000)
                .setTitle('⚠️ Configuration Error')
                .setDescription('Could not save the birthday channel configuration.');

            return InteractionHelper.safeReply(interaction, {
                embeds: [embed],
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};
