import { EmbedBuilder } from 'discord.js';
import { getAllBirthdays } from '../../../services/birthdayService.js';
import { deleteBirthday } from '../../../utils/database.js';
import { logger } from '../../../utils/logger.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';

const MAX_DESCRIPTION_LENGTH = 4000;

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
            const rawBirthdays = await getAllBirthdays(botClient, guildId);
            const sortedBirthdays = Array.isArray(rawBirthdays) ? rawBirthdays : [];

            if (sortedBirthdays.length === 0) {
                const embed = new EmbedBuilder()
                    .setColor(0xff0000)
                    .setTitle('No Birthdays')
                    .setDescription('No birthdays have been set in this server yet.');
                return await InteractionHelper.safeEditReply(interaction, {
                    embeds: [embed],
                });
            }

            const userIds = sortedBirthdays.map((b) => b.userId).filter(Boolean);
            const fetchedMembers = userIds.length > 0
                ? await guild.members.fetch({ user: userIds }).catch(() => null)
                : null;

            let birthdayEntries = '';
            let displayIndex = 0;
            const staleUserIds = [];

            for (const birthday of sortedBirthdays) {
                if (!birthday?.userId) continue;

                if (fetchedMembers && !fetchedMembers.has(birthday.userId)) {
                    staleUserIds.push(birthday.userId);
                    continue;
                }

                displayIndex++;
                const monthLabel = birthday.monthName || birthday.month || 'Unknown';
                const dayLabel = birthday.day ?? '?';
                birthdayEntries += `${displayIndex}. <@${birthday.userId}> - ${monthLabel} ${dayLabel}\n`;
            }

            if (fetchedMembers && staleUserIds.length > 0) {
                await Promise.allSettled(
                    staleUserIds.map((userId) => deleteBirthday(botClient, guildId, userId)),
                );
            }

            if (displayIndex === 0) {
                const embed = new EmbedBuilder()
                    .setColor(0xff0000)
                    .setTitle('No Birthdays')
                    .setDescription('No birthdays have been set by current server members.');
                return await InteractionHelper.safeEditReply(interaction, {
                    embeds: [embed],
                });
            }

            const header = `**${displayIndex} birthday${displayIndex !== 1 ? 's' : ''} in ${guild.name}**\n\n`;
            const footer = `\n\nTotal: ${displayIndex} birthday${displayIndex !== 1 ? 's' : ''}`;
            const availableBodyLength = Math.max(
                0,
                MAX_DESCRIPTION_LENGTH - header.length - footer.length,
            );

            let body = birthdayEntries.trimEnd();
            if (body.length > availableBodyLength) {
                body = `${body.slice(0, Math.max(0, availableBodyLength - 3))}...`;
            }

            const embed = new EmbedBuilder()
                .setColor(0x00ff00)
                .setTitle('Server Birthdays')
                .setDescription(`${header}${body}${footer}`);

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [embed],
            });

            logger.info('Birthday list retrieved successfully', {
                userId: interaction.user?.id,
                guildId,
                birthdayCount: displayIndex,
                staleRemoved: staleUserIds.length,
                commandName: 'birthday_list',
            });
        } catch (error) {
            logger.error('Failed to retrieve birthday list:', error);

            const errorEmbed = new EmbedBuilder()
                .setColor(0xff0000)
                .setTitle('Error')
                .setDescription('❌ حدث خطأ أثناء جلب قائمة أعياد الميلاد.');

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [errorEmbed],
            });
        }
    },
};
