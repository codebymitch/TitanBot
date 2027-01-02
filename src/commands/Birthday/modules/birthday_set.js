import { EmbedBuilder } from 'discord.js';
import { getNextBirthdayUnix, setBirthday } from '../../../services/birthdayService.js';

import { InteractionHelper } from '../../../utils/interactionHelper.js';
export default {
    async execute(interaction, config, client) {
        await InteractionHelper.safeDefer(interaction);

        const month = interaction.options.getInteger("month");
        const day = interaction.options.getInteger("day");
        const userId = interaction.user.id;
        const guildId = interaction.guildId;

        const result = await setBirthday(client, guildId, userId, month, day);
        const nextUnix = getNextBirthdayUnix(month, day);

        const embed = new EmbedBuilder()
            .setColor(0xEC4899)
            .setTitle('🎂 Birthday Set!')
            .setDescription([
                `Your birthday has been saved as **${result.data.monthName} ${result.data.day}**!`,
                `Next celebration: <t:${nextUnix}:D> (<t:${nextUnix}:R>)`,
            ].join('\n'));

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [embed]
        });
    }
};