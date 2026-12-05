// commands/notify/add.js
//
// /notify add — add a TikTok creator to the monitor list.

import { SlashCommandBuilder, ChannelType } from 'discord.js';

import { getNotifySources, saveNotifySources } from '../../database/database.js';
import { resolveUsername, supportsUploads } from '../../platforms/tiktok/api.js';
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
    .setDescription('Add a TikTok account to the monitor list.')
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
        .setDescription('masukin tikTok username contoh Baba_donk.1 , atau pake link profil url')
        .setRequired(true),
    )
    .addChannelOption((option) =>
      option
        .setName('channel')
        .setDescription('Channel khusus untuk streamer ini. Kosongkan = ikut channel utama.')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName('message')
        .setDescription('Pesan custom untuk streamer ini (muncul di atas embed). Kosongkan = pakai pesan default.')
        .setMaxLength(500)
        .setRequired(false),
    )
    .setDMPermission(false),

  async execute(interaction, guildConfig, client) {
    if (!(await guardNotify(interaction, client))) return;
    await defer(interaction);

    const platform = interaction.options.getString('platform');
    const account = interaction.options.getString('account');
    const channel = interaction.options.getChannel('channel');
    const message = (interaction.options.getString('message') || '').trim();
    const sources = await getNotifySources(client, interaction.guildId);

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
      channelId: channel?.id || null,
      message: message || null,
      addedBy: interaction.user.id,
      addedAt: Date.now(),
    });
    await saveNotifySources(client, interaction.guildId, sources);

    logger.info('Notify source added (tiktok)', {
      guildId: interaction.guildId,
      username,
      channelId: channel?.id || null,
      hasMessage: Boolean(message),
      userId: interaction.user.id,
    });

    const note = supportsUploads()
      ? ''
      : '\n\nℹ️ Live alerts work out of the box. New-video alerts need an external provider — set `TIKTOK_PROVIDER_URL` in `.env` (see README).';

    const target = channel ? `Channel: <#${channel.id}>` : 'Channel: default (`/notify setup`)';
    const messageLine = message ? `\nMessage: > ${message}` : '\nMessage: default (`/notify message`)';

    await replySuccess(
      interaction,
      'TikTok creator added',
      `**@${username}** is now monitored.\nPlatform: ${platformLabel(platform)}\n${target}${messageLine}${note}`,
    );
  },
};
