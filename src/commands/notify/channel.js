// commands/notify/channel.js
//
// /notify channel — set (or clear) the channel that receives notifications.
//
// Two levels of routing are supported:
//   * Without `account` → the guild-wide default channel.
//   * With `account`    → a per-streamer override; that creator's alerts go to
//     their own channel while everyone else keeps the default.

import { SlashCommandBuilder, ChannelType } from 'discord.js';

import {
  getNotifyConfig,
  getNotifySources,
  saveNotifySources,
  updateNotifyConfig,
} from '../../database/database.js';
import { guardNotify, defer, replySuccess, replyInfo, replyWarning } from '../../utils/notifyCommands.js';
import { logger } from '../../utils/logger.js';

export default {
  data: new SlashCommandBuilder()
    .setName('channel')
    .setDescription('Set the notification channel (guild default or per streamer).')
    .addChannelOption((option) =>
      option
        .setName('channel')
        .setDescription('The new notification channel.')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName('account')
        .setDescription('Atur channel khusus untuk streamer ini saja (opsional).')
        .setAutocomplete(true)
        .setRequired(false),
    )
    .addBooleanOption((option) =>
      option
        .setName('clear')
        .setDescription('Hapus channel yang di-set (default atau khusus streamer).')
        .setRequired(false),
    )
    .setDMPermission(false),

  async autocomplete(interaction, client) {
    const focused = interaction.options.getFocused().toLowerCase();

    let choices = [];
    try {
      const sources = await getNotifySources(client, interaction.guildId);
      choices = sources.tiktok.map((entry) => ({ name: `@${entry.username}`, value: entry.username }));
    } catch {
      choices = [];
    }

    const filtered = choices
      .filter((choice) => choice.name.toLowerCase().includes(focused) || choice.value.toLowerCase().includes(focused))
      .slice(0, 25);

    await interaction.respond(filtered).catch(() => {});
  },

  async execute(interaction, guildConfig, client) {
    if (!(await guardNotify(interaction, client))) return;
    await defer(interaction);

    const channel = interaction.options.getChannel('channel');
    const accountInput = interaction.options.getString('account');
    const clear = interaction.options.getBoolean('clear') || false;

    // --- per-streamer override ---------------------------------------------
    if (accountInput) {
      const account = accountInput.replace(/^@/, '').trim();
      const sources = await getNotifySources(client, interaction.guildId);
      const source = sources.tiktok.find((entry) => entry.username.toLowerCase() === account.toLowerCase());

      if (!source) {
        await replyWarning(interaction, 'Not found', `\`@${account}\` is not on the TikTok list.`);
        return;
      }

      if (!channel && !clear) {
        await replyInfo(
          interaction,
          `Channel for @${source.username}`,
          source.channelId
            ? `Currently <#${source.channelId}>.`
            : 'Using the guild default channel. Provide a `channel` to override it.',
        );
        return;
      }

      if (clear) {
        source.channelId = null;
        await saveNotifySources(client, interaction.guildId, sources);
        logger.info('Notify per-source channel cleared', { guildId: interaction.guildId, username: source.username });
        await replySuccess(
          interaction,
          'Per-streamer channel cleared',
          `\`@${source.username}\` now follows the guild default channel.`,
        );
        return;
      }

      source.channelId = channel.id;
      await saveNotifySources(client, interaction.guildId, sources);
      logger.info('Notify per-source channel updated', {
        guildId: interaction.guildId,
        username: source.username,
        channelId: channel.id,
        userId: interaction.user.id,
      });
      await replySuccess(
        interaction,
        'Per-streamer channel updated',
        `\`@${source.username}\` alerts will be posted to <#${channel.id}>.`,
      );
      return;
    }

    // --- guild-wide default ------------------------------------------------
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
      await replySuccess(
        interaction,
        'Channel cleared',
        'Streamers with their own channel keep posting; others are paused until a default channel is set.',
      );
      return;
    }

    await updateNotifyConfig(client, interaction.guildId, { channelId: channel.id, enabled: true });
    logger.info('Notify channel updated', { guildId: interaction.guildId, channelId: channel.id });
    await replySuccess(interaction, 'Channel updated', `Notifications will be posted to <#${channel.id}>.`);
  },
};
