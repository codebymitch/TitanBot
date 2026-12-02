// commands/notify/setup.js
//
// /notify setup — initial setup: pick the notification channel and (optionally)
// the poll interval. Enables the system and both platforms by default.

import { SlashCommandBuilder, ChannelType } from 'discord.js';

import { updateNotifyConfig } from '../../database/database.js';
import {
  DEFAULT_INTERVAL_SEC,
  MIN_INTERVAL_SEC,
  MAX_INTERVAL_SEC,
  parseIntervalInput,
  platformLabel,
} from '../../config/notify.js';
import { guardNotify, defer, replySuccess, replyWarning, boolBadge } from '../../utils/notifyCommands.js';
import { logger } from '../../utils/logger.js';

export default {
  // Discord top-level name is prefixed to avoid clashing with other standalone
  // commands (e.g. /setupserver, advanced server setup). Inside /notify it still shows as
  // "setup" thanks to __groupSubcommandName (honored by commandGroupLoader).
  data: new SlashCommandBuilder()
    .setName('notifysetup')
    .setDescription('Set up the TikTok notification system for this server.')
    .addChannelOption((option) =>
      option
        .setName('channel')
        .setDescription('Channel where notifications are posted.')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName('interval')
        .setDescription(`Poll interval, e.g. 2m or 120s (min ${MIN_INTERVAL_SEC}s, max ${MAX_INTERVAL_SEC}s).`)
        .setRequired(false),
    )
    .setDMPermission(false),

  // Display name used when grouped under /notify (keeps "/notify setup").
  __groupSubcommandName: 'setup',

  async execute(interaction, guildConfig, client) {
    if (!(await guardNotify(interaction, client))) return;
    await defer(interaction);

    const channel = interaction.options.getChannel('channel');
    const intervalInput = interaction.options.getString('interval');

    let intervalSec = DEFAULT_INTERVAL_SEC;
    if (intervalInput) {
      const parsed = parseIntervalInput(intervalInput);
      if (parsed == null) {
        await replyWarning(
          interaction,
          'Invalid interval',
          `Use a value like \`2m\`, \`120s\` or \`1h\` (min ${MIN_INTERVAL_SEC}s, max ${MAX_INTERVAL_SEC}s).`,
        );
        return;
      }
      intervalSec = parsed;
    }

    const config = await updateNotifyConfig(client, interaction.guildId, {
      enabled: true,
      channelId: channel.id,
      intervalSec,
    });

    logger.info('Notify system setup completed', {
      guildId: interaction.guildId,
      channelId: channel.id,
      intervalSec: config.intervalSec,
      userId: interaction.user.id,
    });

    await replySuccess(
      interaction,
      'Notification system ready',
      [
        `**Channel:** <#${channel.id}>`,
        `**Interval:** every ${config.intervalSec}s`,
        `**TikTok:** ${boolBadge(config.platforms.tiktok)}`,
        '',
        `Next: \`/notify add\` a ${platformLabel('tiktok')} account, then \`/notify test\` to preview.`,
      ].join('\n'),
    );
  },
};
