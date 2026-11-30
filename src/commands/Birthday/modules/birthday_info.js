import { EmbedBuilder } from 'discord.js';
import { getUserBirthday } from '../../../services/birthdayService.js';
import { logger } from '../../../utils/logger.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';

export default {
    async execute(interaction, config, client) {
        if (!interaction) return;

        await InteractionHelper.safeDefer(interaction);

        const botClient =
            client ||
            (config && typeof config === 'object' && 'user' in config ? config : interaction.client);

        const targetUser = interaction.options?.getUser('user') || interaction.user;
        const userId = targetUser?.id;
        const guildId = interaction.guildId || interaction.guild?.id;

        try {
            const birthdayData = await getUserBirthday(botClient, guildId, userId);

            if (!birthdayData) {
                const isSelf = targetUser?.id === interaction.user?.id;
                const embed = new EmbedBuilder()
                    .setColor(0xff0000)
                    .setTitle('No Birthday Found')
                    .setDescription(
                        isSelf
                            ? "You haven't set your birthday yet. Use `/birthday set` to add it!"
                            : `${targetUser?.username || 'This user'} hasn't set their birthday yet.`,
                    );

                return await InteractionHelper.safeEditReply(interaction, {
                    embeds: [embed],
                });
            }

            const monthLabel = birthdayData.monthName || birthdayData.month || 'Unknown month';
            const dayLabel = birthdayData.day ?? 'Unknown day';

            const embed = new EmbedBuilder()
                .setColor(0x00ff00)
                .setTitle('Birthday Information')
                .setDescription(
                    `**Date:** ${monthLabel} ${dayLabel}\n**User:** ${targetUser?.toString() || `<@${userId}>`}`,
                );

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [embed],
            });

            logger.info('Birthday info retrieved successfully', {
                userId: interaction.user?.id,
                targetUserId: userId,
                guildId,
                commandName: 'birthday_info',
            });
        } catch (error) {
            logger.error('Failed to retrieve birthday info:', error);

            const errorEmbed = new EmbedBuilder()
                .setColor(0xff0000)
                .setTitle('Error')
                .setDescription('❌ حدث خطأ أثناء جلب بيانات عيد الميلاد.');

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [errorEmbed],
            });
        }
    },
};
