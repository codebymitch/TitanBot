import { EmbedBuilder } from 'discord.js';
import { getUpcomingBirthdays } from '../../../services/birthdayService.js';
import { deleteBirthday } from '../../../utils/database.js';
import { logger } from '../../../utils/logger.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';

function formatTimeUntil(daysUntil) {
    if (daysUntil === 0) {
        return '🎉 **Today!**';
    }
    if (daysUntil === 1) {
        return '📅 **Tomorrow!**';
    }
    const safeDays = Number(daysUntil) || 0;
    return `In ${safeDays} day${safeDays === 1 ? '' : 's'}`;
}

export default {
    async execute(interaction, config, client) {
        if (!interaction) return;

        await InteractionHelper.safeDefer(interaction);

        const botClient =
            client ||
            (config && typeof config === 'object' && 'user' in config ? config : interaction.client);

        const guild = interaction.guild;
        const guildId = interaction.guildId || guild?.id;

        if (!guild || !guildId) {
            const embed = new EmbedBuilder()
                .setColor(0xff0000)
                .setTitle('Error')
                .setDescription('❌ هذا الأمر يعمل داخل السيرفرات فقط.');
            return await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
        }

        try {
            const rawUpcoming = await getUpcomingBirthdays(botClient, guildId, 5);
            const next5 = Array.isArray(rawUpcoming) ? rawUpcoming : [];

            if (next5.length === 0) {
                const embed = new EmbedBuilder()
                    .setColor(0xff0000)
                    .setTitle('No Birthdays Found')
                    .setDescription('No birthdays have been set up in this server yet. Use `/birthday set` to add birthdays!');
                return await InteractionHelper.safeEditReply(interaction, {
                    embeds: [embed],
                });
            }

            const validEntries = [];
            const staleUserIds = [];

            for (const birthday of next5) {
                if (!birthday?.userId) continue;

                const member = await guild.members.fetch(birthday.userId).catch(() => null);
                if (!member) {
                    staleUserIds.push(birthday.userId);
                    continue;
                }

                validEntries.push({ birthday, member });
            }

            if (staleUserIds.length > 0) {
                await Promise.allSettled(
                    staleUserIds.map((userId) => deleteBirthday(botClient, guildId, userId)),
                );
            }

            if (validEntries.length === 0) {
                const embed = new EmbedBuilder()
                    .setColor(0xff0000)
                    .setTitle('No Upcoming Birthdays')
                    .setDescription('No upcoming birthdays found for current server members.');
                return await InteractionHelper.safeEditReply(interaction, {
                    embeds: [embed],
                });
            }

            let birthdayList = `🎂 **Next 5 Upcoming Birthdays**\n\nHere are the next 5 birthdays in ${guild.name}:\n\n`;

            validEntries.forEach(({ birthday, member }, index) => {
                const displayIndex = index + 1;
                const monthLabel = birthday.monthName || birthday.month || 'Unknown';
                const dayLabel = birthday.day ?? '?';
                const timeUntil = formatTimeUntil(birthday.daysUntil);

                birthdayList += `${displayIndex}. **${member.displayName}**\n<@${birthday.userId}>\n📅 **Date:** ${monthLabel} ${dayLabel}\n⏰ **Time:** ${timeUntil}\n\n`;
            });

            birthdayList += 'Use /birthday set to add your birthday!';

            const embed = new EmbedBuilder()
                .setColor(0x00ff00)
                .setTitle('Next 5 Upcoming Birthdays')
                .setDescription(birthdayList.slice(0, 4096));

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [embed],
            });

            logger.info('Next birthdays retrieved successfully', {
                userId: interaction.user?.id,
                guildId,
                upcomingCount: validEntries.length,
                staleRemoved: staleUserIds.length,
                commandName: 'next_birthdays',
            });
        } catch (error) {
            logger.error('Failed to retrieve upcoming birthdays:', error);

            const errorEmbed = new EmbedBuilder()
                .setColor(0xff0000)
                .setTitle('Error')
                .setDescription('❌ حدث خطأ أثناء جلب أعياد الميلاد القادمة.');

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [errorEmbed],
            });
        }
    },
};
