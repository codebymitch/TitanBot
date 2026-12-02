// commands/notify/interval.js
//
// /notify interval — change how often the monitor polls for activity.

import { SlashCommandBuilder } from 'discord.js';

import { getNotifyConfig, updateNotifyConfig } from '../../database/database.js';
import { parseIntervalInput, MIN_INTERVAL_SEC, MAX_INTERVAL_SEC } from '../../config/notify.js';
import { guardNotify, defer, replySuccess, replyWarning } from '../../utils/notifyCommands.js';
import { logger } from '../../utils/logger.js';

export default {
  data: new SlashCommandBuilder()
    .setName('interval')
    .setDescription('Set how often the monitor checks for new activity.')
    .addStringOption((option) =>
      option
        .setName('value')
        .setDescription(`e.g. 2m or 120s (min ${MIN_INTERVAL_SEC}s, max ${MAX_INTERVAL_SEC}s).`)
        .setRequired(true),
    )
    .setDMPermission(false),

  async execute(interaction, guildConfig, client) {
    if (!(await guardNotify(interaction, client))) return;
    await defer(interaction);

    const input = interaction.options.getString('value');
    const parsed = parseIntervalInput(input);

    if (parsed == null) {
      await replyWarning(
        interaction,
        'Invalid interval',
        `Use a value like \`2m\`, \`120s\` or \`1h\` (min ${MIN_INTERVAL_SEC}s, max ${MAX_INTERVAL_SEC}s).`,
      );
      return;
    }

    const config = await updateNotifyConfig(client, interaction.guildId, { intervalSec: parsed });

    logger.info('Notify interval updated', {
      guildId: interaction.guildId,
      intervalSec: config.intervalSec,
      userId: interaction.user.id,
    });

    await replySuccess(interaction, 'Interval updated', `The monitor will now check every **${config.intervalSec}s**.`);
  },
};
