import { MessageFlags } from 'discord.js';
import { createGameEmbed } from '../../../commands/Fun/modules/gameUtils.js';
import { setBirthday } from '../../../services/birthdayService.js';

export default {
  name: 'birthday_set_modal',
  async execute(interaction, client) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const monthRaw = interaction.fields.getTextInputValue('birthday_month')?.trim();
    const dayRaw = interaction.fields.getTextInputValue('birthday_day')?.trim();
    const tzRaw = interaction.fields.getTextInputValue('birthday_timezone')?.trim() || null;

    const month = Number.parseInt(monthRaw, 10);
    const day = Number.parseInt(dayRaw, 10);

    if (!/^\d+$/.test(monthRaw) || !/^\d+$/.test(dayRaw) || Number.isNaN(month) || Number.isNaN(day)) {
      await interaction.editReply({
        embeds: [
          createGameEmbed({
            title: '⚠️ Invalid Date',
            description: 'Please enter whole numbers for **Month (1-12)** and **Day (1-31)**.',
            color: 0xEF4444,
          }),
        ],
      });
      return;
    }

    const result = await setBirthday(client, interaction.guildId, interaction.user.id, month, day, tzRaw);
    const { monthName, nextBirthdayUnix, timezone } = result.data;

    await interaction.editReply({
      embeds: [
        createGameEmbed({
          title: '🎂 Birthday Saved!',
          description: [
            `Your birthday is set to **${monthName} ${day}** (${timezone}).`,
            '',
            `Next celebration: <t:${nextBirthdayUnix}:D> (<t:${nextBirthdayUnix}:R>)`,
            '',
            'On your birthday, Fallen Angel will ping you here with a **24-hour Birthday Role** and a **$1,000 coin gift**!',
          ].join('\n'),
          color: 0xEC4899,
          footer: 'You can update or remove your birthday anytime via /birthday',
        }),
      ],
    });
  },
};
