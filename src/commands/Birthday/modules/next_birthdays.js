import { EmbedBuilder } from 'discord.js';
import { getNextBirthdayUnix, getUpcomingBirthdays } from '../../../services/birthdayService.js';
import { deleteBirthday } from '../../../utils/database.js';
import { logger } from '../../../utils/logger.js';

import { InteractionHelper } from '../../../utils/interactionHelper.js';
export default {
    async execute(interaction, config, client) {
        await InteractionHelper.safeDefer(interaction);

        const next5 = await getUpcomingBirthdays(client, interaction.guildId, 5);

        if (next5.length === 0) {
            const embed = new EmbedBuilder()
                .setColor(0xFF0000)
                .setTitle('No Birthdays Found')
                .setDescription('No birthdays have been set up in this server yet. Use `/birthday set` to add birthdays!');
            return await InteractionHelper.safeEditReply(interaction, {
                embeds: [embed]
            });
        }

        let displayIndex = 0;
        for (const birthday of next5) {
            const member = await interaction.guild.members.fetch(birthday.userId).catch(() => null);
            if (!member) {
                deleteBirthday(client, interaction.guildId, birthday.userId).catch(() => null);
                continue;
            }
            displayIndex++;
        }

        if (displayIndex === 0) {
            const embed = new EmbedBuilder()
                .setColor(0xFF0000)
                .setTitle('No Upcoming Birthdays')
                .setDescription('No upcoming birthdays found for current server members.');
            return await InteractionHelper.safeEditReply(interaction, {
                embeds: [embed]
            });
        }

        let birthdayList = `🎂 **Next 5 Upcoming Birthdays**\n\nHere are the next 5 birthdays in ${interaction.guild.name}:\n\n`;
        displayIndex = 0;
        for (const birthday of next5) {
            const member = await interaction.guild.members.fetch(birthday.userId).catch(() => null);
            if (!member) {
                continue;
            }
            displayIndex++;

            const nextUnix = getNextBirthdayUnix(birthday.month, birthday.day, birthday.timezone);
            const timeUntil = birthday.daysUntil === 0
                ? '🎉 **Today!**'
                : `<t:${nextUnix}:D> (<t:${nextUnix}:R>)`;

            birthdayList += `${displayIndex}. **${member.displayName}** (<@${birthday.userId}>) — **${birthday.monthName} ${birthday.day}** · ${timeUntil}\n`;
        }

        birthdayList += `\nUse /birthday set or the panel in #🎂・birthdays to add yours!`;

        const embed = new EmbedBuilder()
            .setColor(0xEC4899)
            .setTitle('🎂 Next 5 Upcoming Birthdays')
            .setDescription(birthdayList);

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [embed]
        });

        logger.info('Next birthdays retrieved successfully', {
            userId: interaction.user.id,
            guildId: interaction.guildId,
            upcomingCount: displayIndex,
            commandName: 'next_birthdays'
        });
    }
};