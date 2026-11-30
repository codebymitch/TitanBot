// commands/notify/remove.js
//
// /notify remove — remove a monitored account and clear its tracked state.

import { SlashCommandBuilder } from 'discord.js';

import { getNotifySources, saveNotifySources, getNotifyState, saveNotifyState } from '../../database/database.js';
import { tiktokStateKey, youtubeStateKey } from '../../config/notify.js';
import { guardNotify, defer, replySuccess, replyWarning, PLATFORM_CHOICES } from '../../utils/notifyCommands.js';
import { logger } from '../../utils/logger.js';

export default {
  data: new SlashCommandBuilder()
    .setName('remove')
    .setDescription('Remove an account from the monitor list.')
    .addStringOption((option) =>
      option
        .setName('platform')
        .setDescription('Platform of the account to remove.')
        .addChoices(...PLATFORM_CHOICES)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName('account')
        .setDescription('The @username (TikTok) or channel ID (YouTube) to remove.')
        .setAutocomplete(true)
        .setRequired(true),
    )
    .setDMPermission(false),

  async autocomplete(interaction, client) {
    const platform = interaction.options.getString('platform');
    const focused = interaction.options.getFocused().toLowerCase();

    let choices = [];
    try {
      const sources = await getNotifySources(client, interaction.guildId);
      if (platform === 'tiktok') {
        choices = sources.tiktok.map((entry) => ({ name: `@${entry.username}`, value: entry.username }));
      } else if (platform === 'youtube') {
        choices = sources.youtube.map((entry) => ({
          name: entry.displayName ? `${entry.displayName} (${entry.channelId})` : entry.channelId,
          value: entry.channelId,
        }));
      }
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

    const platform = interaction.options.getString('platform');
    const account = interaction.options.getString('account').replace(/^@/, '').trim();
    const sources = await getNotifySources(client, interaction.guildId);

    if (platform === 'tiktok') {
      const before = sources.tiktok.length;
      const removed = sources.tiktok.find((entry) => entry.username.toLowerCase() === account.toLowerCase());

      if (!removed) {
        await replyWarning(interaction, 'Not found', `\`@${account}\` is not on the TikTok list.`);
        return;
      }

      sources.tiktok = sources.tiktok.filter((entry) => entry.username.toLowerCase() !== account.toLowerCase());
      await saveNotifySources(client, interaction.guildId, sources);

      const state = await getNotifyState(client, interaction.guildId);
      delete state.tiktok[tiktokStateKey(account)];
      await saveNotifyState(client, interaction.guildId, state);

      logger.info('Notify source removed (tiktok)', { guildId: interaction.guildId, username: account, removed: before - sources.tiktok.length });
      await replySuccess(interaction, 'Removed', `\`@${account}\` is no longer monitored.`);
      return;
    }

    const removed = sources.youtube.find((entry) => entry.channelId === account);
    if (!removed) {
      await replyWarning(interaction, 'Not found', `\`${account}\` is not on the YouTube list.`);
      return;
    }

    sources.youtube = sources.youtube.filter((entry) => entry.channelId !== account);
    await saveNotifySources(client, interaction.guildId, sources);

    const state = await getNotifyState(client, interaction.guildId);
    delete state.youtube[youtubeStateKey(account)];
    await saveNotifyState(client, interaction.guildId, state);

    logger.info('Notify source removed (youtube)', { guildId: interaction.guildId, channelId: account });
    await replySuccess(interaction, 'Removed', `\`${account}\` is no longer monitored.`);
  },
};
