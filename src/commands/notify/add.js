// commands/notify/add.js
//
// /notify add — add a TikTok creator or YouTube channel to monitoring.

import { SlashCommandBuilder } from 'discord.js';

import { getNotifySources, saveNotifySources } from '../../database/database.js';
import { resolveChannelId, fetchChannelInfo, hasApiKey } from '../../platforms/youtube/api.js';
import { resolveUsername, isConfigured as isTikTokConfigured } from '../../platforms/tiktok/api.js';
import { platformLabel } from '../../config/notify.js';
import {
  guardNotify,
  defer,
  replySuccess,
  replyWarning,
  PLATFORM_CHOICES,
  normalizeTikTokUsername,
} from '../../utils/notifyCommands.js';
import { logger } from '../../utils/logger.js';

export default {
  data: new SlashCommandBuilder()
    .setName('add')
    .setDescription('Add a TikTok account or YouTube channel to the monitor list.')
    .addStringOption((option) =>
      option
        .setName('platform')
        .setDescription('Which platform the account belongs to.')
        .addChoices(...PLATFORM_CHOICES)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName('account')
        .setDescription('TikTok @username or YouTube channel ID / URL / @handle.')
        .setRequired(true),
    )
    .setDMPermission(false),

  async execute(interaction, guildConfig, client) {
    if (!(await guardNotify(interaction, client))) return;
    await defer(interaction);

    const platform = interaction.options.getString('platform');
    const account = interaction.options.getString('account');
    const sources = await getNotifySources(client, interaction.guildId);

    if (platform === 'tiktok') {
      const username = normalizeTikTokUsername(resolveUsername(account) || account);
      if (!username) {
        await replyWarning(interaction, 'Invalid TikTok username', 'Provide a username such as `@creator`.');
        return;
      }

      if (sources.tiktok.some((entry) => entry.username.toLowerCase() === username.toLowerCase())) {
        await replyWarning(interaction, 'Already monitored', `\`@${username}\` is already on the TikTok list.`);
        return;
      }

      sources.tiktok.push({
        username,
        displayName: username,
        addedBy: interaction.user.id,
        addedAt: Date.now(),
      });
      await saveNotifySources(client, interaction.guildId, sources);

      logger.info('Notify source added (tiktok)', { guildId: interaction.guildId, username, userId: interaction.user.id });

      const note = isTikTokConfigured()
        ? ''
        : '\n\n⚠️ TikTok monitoring needs a trusted provider — set `TIKTOK_PROVIDER_URL` in `.env` (see README).';
      await replySuccess(
        interaction,
        `TikTok creator added`,
        `**@${username}** is now monitored.\nPlatform: ${platformLabel('tiktok')}${note}`,
      );
      return;
    }

    // YouTube
    const channelId = await resolveChannelId(account);
    if (!channelId) {
      await replyWarning(
        interaction,
        'Could not resolve YouTube channel',
        [
          'Provide the **channel ID** (`UC...`) or a full channel URL.',
          hasApiKey()
            ? 'The `@handle` form could not be resolved — double-check the spelling.'
            : 'Resolving `@handles` requires a `YOUTUBE_API_KEY` in `.env`.',
        ].join('\n'),
      );
      return;
    }

    if (sources.youtube.some((entry) => entry.channelId === channelId)) {
      await replyWarning(interaction, 'Already monitored', `\`${channelId}\` is already on the YouTube list.`);
      return;
    }

    const info = await fetchChannelInfo(channelId).catch(() => null);
    sources.youtube.push({
      channelId,
      username: account,
      displayName: info?.title || account,
      addedBy: interaction.user.id,
      addedAt: Date.now(),
    });
    await saveNotifySources(client, interaction.guildId, sources);

    logger.info('Notify source added (youtube)', { guildId: interaction.guildId, channelId, userId: interaction.user.id });

    const lines = [
      `**${info?.title || channelId}** is now monitored.`,
      `Channel ID: \`${channelId}\``,
      '',
      'ℹ️ New uploads are detected via the public RSS feed; live detection & view counts need `YOUTUBE_API_KEY`.',
    ];
    await replySuccess(interaction, 'YouTube channel added', lines.join('\n'));
  },
};
