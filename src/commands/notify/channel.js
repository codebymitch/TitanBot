// commands/notify/channel.js
//
// /notify channel — set (or clear) the channel that receives notifications.

import { SlashCommandBuilder, ChannelType } from 'discord.js';

import { getNotifyConfig, updateNotifyConfig } from '../../database/database.js';
import { guardNotify, defer, replySuccess, replyInfo, replyWarning } from '../../utils/notifyCommands.js';
import { logger } from '../../utils/logger.js';

export default {
  data: new SlashCommandBuilder()
    .setName('channel')
    .setDescription('Set the channel where notifications are posted.')
    .addChannelOption((option) =>
      option
        .setName('channel')
        .setDescription('The new notification channel.')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(false),
    )
    .addBooleanOption((option) =>
      option.setName('clear').setDescription('Remove the configured channel instead.').setRequired(false),
    )
    .setDMPermission(false),

  async execute(interaction, guildConfig, client) {
    if (!(await guardNotify(interaction, client))) return;
    await defer(interaction);

    const channel = interaction.options.getChannel('channel');
    const clear = interaction.options.getBoolean('clear') || false;

    if (!channel && !clear) {
      const config = await getNotifyConfig(client, interaction.guildId);
      await replyInfo(
        interaction,
        'Notification channel',
        config.channelId ? `Currently set to <#${config.channelId}>.` : 'Not set. Provide a `channel` to configure it.',
      );
      return;
    }

    if (clear) {
      await updateNotifyConfig(client, interaction.guildId, { channelId: null });
      logger.info('Notify channel cleared', { guildId: interaction.guildId, userId: interaction.user.id });
      await replySuccess(interaction, 'Channel cleared', 'Notifications are paused until a channel is set again.');
      return;
    }

    await updateNotifyConfig(client, interaction.guildId, { channelId: channel.id, enabled: true });
    logger.info('Notify channel updated', { guildId: interaction.guildId, channelId: channel.id });
    await replySuccess(interaction, 'Channel updated', `Notifications will be posted to <#${channel.id}>.`);
  },
};
