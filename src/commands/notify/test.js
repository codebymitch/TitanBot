// commands/notify/test.js
//
// /notify test — send sample embeds to preview the design and verify custom
// emoji availability.

import { SlashCommandBuilder, ChannelType } from 'discord.js';

import { getNotifyConfig } from '../../database/database.js';
import { areEmojisAvailable } from '../../config/emojis.js';
import { EVENT_KEYS, EVENT_META } from '../../config/notify.js';
import {
  guardNotify,
  defer,
  replySuccess,
  replyWarning,
  buildEventChoices,
  resolveEventKeys,
} from '../../utils/notifyCommands.js';
import { deliverEvent, sampleEventData } from '../../handlers/notificationHandler.js';
import { logger } from '../../utils/logger.js';

export default {
  data: new SlashCommandBuilder()
    .setName('test')
    .setDescription('Send sample notification embeds to verify the design.')
    .addStringOption((option) =>
      option
        .setName('event')
        .setDescription('Which notification to preview (default: all).')
        .addChoices(...buildEventChoices({ includeAll: true }))
        .setRequired(false),
    )
    .addChannelOption((option) =>
      option
        .setName('channel')
        .setDescription('Send the preview to this channel instead of the configured one.')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(false),
    )
    .setDMPermission(false),

  async execute(interaction, guildConfig, client) {
    if (!(await guardNotify(interaction, client))) return;
    await defer(interaction);

    const config = await getNotifyConfig(client, interaction.guildId);
    const targetChannel = interaction.options.getChannel('channel') || null;
    const eventValue = interaction.options.getString('event') || 'all';

    const channelId = targetChannel?.id || config.channelId;
    if (!channelId) {
      await replyWarning(
        interaction,
        'No target channel',
        'Set a notification channel with `/notify setup`, or pass the `channel` option.',
      );
      return;
    }

    const emojiStatus = areEmojisAvailable(client);
    const keys = eventValue === 'all' ? [...EVENT_KEYS] : resolveEventKeys(eventValue);
    const testConfig = { ...config, channelId };

    let sent = 0;
    for (const eventKey of keys) {
      const meta = EVENT_META[eventKey];
      const data = sampleEventData(eventKey);
      // eslint-disable-next-line no-await-in-loop
      const ok = await deliverEvent(
        client,
        interaction.guildId,
        testConfig,
        { eventKey, platform: meta.platform, data },
        { emojiStatus, force: true },
      );
      if (ok) sent += 1;
    }

    logger.info('Notify test executed', {
      guildId: interaction.guildId,
      channelId,
      events: keys,
      sent,
      userId: interaction.user.id,
    });

    const lines = [`Sent **${sent}/${keys.length}** sample notification(s) to <#${channelId}>.`];

    if (!emojiStatus.available) {
      lines.push(
        '',
        '**Custom emoji unavailable:** ' +
          emojiStatus.missing.map((name) => `\`${name}\``).join(', '),
        'Upload the custom emoji (`open`, `close`, `tiktok`, `youtube`) to a server the bot is in, ' +
          'or register them as application emoji, then run `/notify test` again. Until then Discord shows the raw `:name:` text.',
      );
    } else {
      lines.push('', 'All custom emoji were found and are rendering correctly.');
    }

    await replySuccess(interaction, 'Test notifications sent', lines.join('\n'));
  },
};
