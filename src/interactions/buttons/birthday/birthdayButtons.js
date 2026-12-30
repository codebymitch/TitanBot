import {
  ActionRowBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { createGameEmbed } from '../../../commands/Fun/modules/gameUtils.js';
import { getUpcomingBirthdays, getUserBirthday } from '../../../services/birthdayService.js';

const openBirthdayModalHandler = {
  name: 'birthday_open_modal',
  async execute(interaction, client) {
    const existing = interaction.guildId
      ? await getUserBirthday(client, interaction.guildId, interaction.user.id).catch(() => null)
      : null;

    const modal = new ModalBuilder()
      .setCustomId('birthday_set_modal')
      .setTitle('🎂 Set Your Birthday');

    const monthInput = new TextInputBuilder()
      .setCustomId('birthday_month')
      .setLabel('Birth Month (1-12)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('e.g. 8')
      .setMinLength(1)
      .setMaxLength(2)
      .setRequired(true);
    if (existing?.month) {
      monthInput.setValue(String(existing.month));
    }

    const dayInput = new TextInputBuilder()
      .setCustomId('birthday_day')
      .setLabel('Birth Day (1-31)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('e.g. 24')
      .setMinLength(1)
      .setMaxLength(2)
      .setRequired(true);
    if (existing?.day) {
      dayInput.setValue(String(existing.day));
    }

    const tzInput = new TextInputBuilder()
      .setCustomId('birthday_timezone')
      .setLabel('Timezone (optional)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('e.g. UTC, Asia/Kolkata, EST, PST')
      .setMaxLength(50)
      .setRequired(false);
    if (existing?.timezone) {
      tzInput.setValue(String(existing.timezone));
    }

    modal.addComponents(
      new ActionRowBuilder().addComponents(monthInput),
      new ActionRowBuilder().addComponents(dayInput),
      new ActionRowBuilder().addComponents(tzInput),
    );

    await interaction.showModal(modal);
  },
};

const upcomingBirthdaysHandler = {
  name: 'birthday_upcoming',
  async execute(interaction, client) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const upcoming = await getUpcomingBirthdays(client, interaction.guildId, 10);
    if (!upcoming || upcoming.length === 0) {
      await interaction.editReply({
        embeds: [
          createGameEmbed({
            title: '📅 Upcoming Birthdays',
            description: 'No member birthdays have been registered yet! Click **🎂 Set My Birthday** to be the first.',
            color: 0xEC4899,
          }),
        ],
      });
      return;
    }

    const lines = upcoming.map((b, idx) => {
      const when = b.daysUntil === 0
        ? '**TODAY!** 🎉'
        : `<t:${b.nextBirthdayUnix}:D> (<t:${b.nextBirthdayUnix}:R>)`;
      return `**${idx + 1}.** <@${b.userId}> — ${when}`;
    });

    await interaction.editReply({
      embeds: [
        createGameEmbed({
          title: `📅 Upcoming Birthdays — ${interaction.guild?.name || 'Server'}`,
          description: lines.join('\n'),
          color: 0xEC4899,
          footer: `Showing next ${upcoming.length} registered birthday${upcoming.length === 1 ? '' : 's'}`,
        }),
      ],
    });
  },
};

export default [openBirthdayModalHandler, upcomingBirthdaysHandler];
