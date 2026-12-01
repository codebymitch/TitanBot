import { EmbedBuilder } from 'discord.js';
import { deleteBirthday } from '../../../services/birthdayService.js';
import { logger } from '../../../utils/logger.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';

export default {
    async execute(interaction, config, client) {
        if (!interaction) return;

        await InteractionHelper.safeDefer(interaction);

        const botClient =
            client ||
            (config && typeof config === 'object' && 'user' in config ? config : interaction.client);

        const userId = interaction.user?.id;
        const guildId = interaction.guildId || interaction.guild?.id;

        try {
            const result = await deleteBirthday(botClient, guildId, userId);

            if (result?.status === 'not_found') {
                const embed = new EmbedBuilder()
                    .setColor(0xff0000)
                    .setTitle('No Birthday Found')
                    .setDescription("You don't have a birthday set to remove.");

                await InteractionHelper.safeEditReply(interaction, {
                    embeds: [embed],
                });
                return;
            }

            const embed = new EmbedBuilder()
                .setColor(0x00ff00)
                .setTitle('Birthday Removed')
                .setDescription('Your birthday has been successfully removed from the server.');

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [embed],
            });
        } catch (error) {
            logger.error('Failed to delete user birthday:', error);

            const errorEmbed = new EmbedBuilder()
                .setColor(0xff0000)
                .setTitle('Error')
                .setDescription('❌ حدث خطأ أثناء حذف تاريخ ميلادك.');

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [errorEmbed],
            });
        }
    },
};
