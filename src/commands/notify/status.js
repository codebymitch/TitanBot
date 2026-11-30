// commands/notify/status.js
//
// /notify status — health + configuration overview for the notification system.

import { SlashCommandBuilder } from 'discord.js';

import { getNotifyConfig, getNotifySources } from '../../database/database.js';
import { areEmojisAvailable } from '../../config/emojis.js';
import { EVENT_KEYS, EVENT_META, hasYouTubeApiKey, isTikTokProviderConfigured } from '../../config/notify.js';
import { createEmbed } from '../../utils/embeds.js';
import { guardNotify, defer, replyEmbed, boolBadge } from '../../utils/notifyCommands.js';

export default {
  data: new SlashCommandBuilder()
    .setName('status')
    .setDescription('Show the monitoring status and configuration.')
    .setDMPermission(false),

  async execute(interaction, guildConfig, client) {
    if (!(await guardNotify(interaction, client))) return;
    await defer(interaction);

    const [config, sources] = await Promise.all([
      getNotifyConfig(client, interaction.guildId),
      getNotifySources(client, interaction.guildId),
    ]);

    const emoji = areEmojisAvailable(client);
    const dbStatus = client.db?.getStatus?.() || { isDegraded: true, connectionType: 'none' };
    const running = Boolean(client.notifyMonitorTimer);

    const eventsSummary = EVENT_KEYS
      .map((key) => `${EVENT_META[key].label}: ${boolBadge(config.events[key])}`)
      .join('\n');

    const providerSummary = [
      `YouTube API key: ${boolBadge(hasYouTubeApiKey())}`,
      `YouTube RSS feed: ${boolBadge(true)}`,
      `TikTok provider: ${boolBadge(isTikTokProviderConfigured())}`,
    ].join('\n');

    const embed = createEmbed({
      title: 'Notification System Status',
      color: running ? 'success' : 'warning',
      fields: [
        {
          name: 'Overview',
          value: [
            `Scheduler: ${boolBadge(running)}`,
            `System: ${boolBadge(config.enabled)}`,
            `Channel: ${config.channelId ? `<#${config.channelId}>` : 'Not set'}`,
            `Interval: every ${config.intervalSec}s`,
          ].join('\n'),
          inline: true,
        },
        {
          name: 'Sources',
          value: [
            `TikTok ${boolBadge(config.platforms.tiktok)}: ${sources.tiktok.length} account(s)`,
            `YouTube ${boolBadge(config.platforms.youtube)}: ${sources.youtube.length} channel(s)`,
          ].join('\n'),
          inline: true,
        },
        { name: 'Events', value: eventsSummary, inline: false },
        { name: 'Providers', value: providerSummary, inline: true },
        {
          name: 'Custom emoji',
          value: emoji.available
            ? 'All emoji available'
            : `Missing: ${emoji.missing.map((name) => `\`${name}\``).join(', ')}`,
          inline: true,
        },
        {
          name: 'Storage',
          value: dbStatus.isDegraded
            ? 'In-memory (DEGRADED) — state resets on restart'
            : `Persistent (${dbStatus.connectionType})`,
          inline: false,
        },
      ],
    });

    await replyEmbed(interaction, embed);
  },
};
