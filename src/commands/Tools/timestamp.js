import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { createGameEmbed } from '../Fun/modules/gameUtils.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import {
  formatDiscordTimestamp,
  handleTimezoneAutocomplete,
  parseHumanDateTime,
} from '../../utils/timeFormatter.js';

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('timestamp')
    .setDescription('Convert a date/time into a viewer-localized Discord timestamp (<t:UNIX:F>)')
    .addStringOption((opt) =>
      opt
        .setName('time')
        .setDescription('Date/time (e.g. "2026-12-31 20:00", "Dec 31 8:00 PM", "tomorrow 6:30 PM")')
        .setRequired(true)
        .setMaxLength(120),
    )
    .addStringOption((opt) =>
      opt
        .setName('timezone')
        .setDescription('Source timezone (defaults to UTC, e.g. Asia/Kolkata, EST, PST, +05:30)')
        .setAutocomplete(true)
        .setRequired(false),
    )
    .addStringOption((opt) =>
      opt
        .setName('style')
        .setDescription('Discord timestamp display style')
        .addChoices(
          { name: 'Full Date & Time + Relative (Default)', value: 'FULL_REL' },
          { name: 'Full Date & Time (F)', value: 'F' },
          { name: 'Short Date & Time (f)', value: 'f' },
          { name: 'Long Date (D)', value: 'D' },
          { name: 'Short Time (t)', value: 't' },
          { name: 'Relative Countdown (R)', value: 'R' },
        )
        .setRequired(false),
    ),
  category: 'Tools',

  async autocomplete(interaction) {
    return await handleTimezoneAutocomplete(interaction);
  },

  async execute(interaction) {
    const deferred = await InteractionHelper.safeDefer(interaction, {
      flags: MessageFlags.Ephemeral,
    });
    if (!deferred) return;

    const rawTime = interaction.options.getString('time', true);
    const timezone = interaction.options.getString('timezone') || 'UTC';
    const style = interaction.options.getString('style') || 'FULL_REL';

    const parsed = parseHumanDateTime(rawTime, timezone);
    if (!parsed) {
      return await replyUserError(interaction, {
        type: ErrorTypes.VALIDATION,
        message: [
          `Could not understand \`${rawTime}\`. Try one of these formats:`,
          '• `2026-12-31 20:00`',
          '• `Dec 31 at 8:00 PM`',
          '• `tomorrow 6:30 PM`',
          '• `Dec 31 8:00 PM IST`',
        ].join('\n'),
      });
    }

    const formatted =
      style === 'FULL_REL'
        ? formatDiscordTimestamp(parsed.unix, { style: 'F', includeRelative: true })
        : formatDiscordTimestamp(parsed.unix, { style, includeRelative: false });

    const embed = createGameEmbed({
      title: '🕒 Localized Timestamp Ready',
      description: [
        `**Preview (in your local timezone):**`,
        `${formatted}`,
        '',
        `**Copy & paste anywhere:**`,
        `\`\`\`\n${formatted}\n\`\`\``,
      ].join('\n'),
      color: 0x06B6D4,
      fields: [
        { name: 'Input', value: `\`${rawTime}\``, inline: true },
        { name: 'Source Timezone', value: `\`${parsed.timezone}\``, inline: true },
        { name: 'Unix Epoch', value: `\`${parsed.unix}\``, inline: true },
      ],
      footer: 'Every viewer automatically sees <t:...> in their own local timezone & language',
    });

    await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
  },
};
