import { EmbedBuilder } from 'discord.js';
import { setBirthday } from '../../../services/birthdayService.js';
import { logger } from '../../../utils/logger.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';

export default {
    async execute(interaction, config, client) {
        if (!interaction) return;

        await InteractionHelper.safeDefer(interaction);

        const botClient =
            client ||
            (config && typeof config === 'object' && 'user' in config ? config : interaction.client);

        const month = interaction.options?.getInteger('month');
        const day = interaction.options?.getInteger('day');
        const userId = interaction.user?.id;
        const guildId = interaction.guildId || interaction.guild?.id;

        try {
            const result = await setBirthday(botClient, guildId, userId, month, day);

            const monthLabel = result?.data?.monthName || result?.data?.month || String(month ?? '');
            const dayLabel = result?.data?.day ?? String(day ?? '');

            const embed = new EmbedBuilder()
                .setColor(0x00ff00)
                .setTitle('Birthday Set!')
                .setDescription(`Your birthday has been set to **${monthLabel} ${dayLabel}**!`);

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [embed],
            });
        } catch (error) {
            logger.error('Failed to set user birthday:', error);

            const errorEmbed = new EmbedBuilder()
                .setColor(0xff0000)
                .setTitle('Error')
                .setDescription('❌ حدث خطأ أثناء حفظ تاريخ ميلادك.');

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [errorEmbed],
            });
        }
    },
};
