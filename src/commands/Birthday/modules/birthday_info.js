import { EmbedBuilder } from 'discord.js';
import { getNextBirthdayUnix, getUserBirthday } from '../../../services/birthdayService.js';
import { logger } from '../../../utils/logger.js';

import { InteractionHelper } from '../../../utils/interactionHelper.js';
export default {
    async execute(interaction, config, client) {
        await InteractionHelper.safeDefer(interaction);

        const targetUser = interaction.options.getUser("user") || interaction.user;
        const userId = targetUser.id;
        const guildId = interaction.guildId;

        const birthdayData = await getUserBirthday(client, guildId, userId);

        if (!birthdayData) {
            const embed = new EmbedBuilder()
                .setColor(0xFF0000)
                .setTitle('No Birthday Found')
                .setDescription(targetUser.id === interaction.user.id 
                    ? "You haven't set your birthday yet. Use `/birthday set` to add it!"
                    : `${targetUser.username} hasn't set their birthday yet.`);
            return await InteractionHelper.safeEditReply(interaction, {
                embeds: [embed]
            });
        }

        const nextUnix = getNextBirthdayUnix(birthdayData.month, birthdayData.day, birthdayData.timezone);
        const embed = new EmbedBuilder()
            .setColor(0xEC4899)
            .setTitle('🎂 Birthday Information')
            .setDescription(`**Date:** ${birthdayData.monthName} ${birthdayData.day}\n**Next:** <t:${nextUnix}:D> (<t:${nextUnix}:R>)\n**User:** ${targetUser.toString()}`);

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [embed]
        });

        logger.info('Birthday info retrieved successfully', {
            userId: interaction.user.id,
            targetUserId: targetUser.id,
            guildId,
            commandName: 'birthday_info'
        });
    }
};