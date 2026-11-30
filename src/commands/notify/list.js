// commands/notify/list.js
//
// /notify list — show every monitored account and the current target channel.

import { SlashCommandBuilder } from 'discord.js';

import { getNotifyConfig, getNotifySources } from '../../database/database.js';
import { createEmbed } from '../../utils/embeds.js';
import { guardNotify, defer, replyEmbed, boolBadge } from '../../utils/notifyCommands.js';

function formatTikTok(entries) {
  if (entries.length === 0) return 'None';
  return entries.map((entry) => `> \`@${entry.username}\``).join('\n');
}

function formatYouTube(entries) {
  if (entries.length === 0) return 'None';
  return entries
    .map((entry) => `> ${entry.displayName || entry.channelId}\n> \`${entry.channelId}\``)
    .join('\n');
}

export default {
  data: new SlashCommandBuilder()
    .setName('list')
    .setDescription('List all monitored TikTok accounts and YouTube channels.')
    .setDMPermission(false),

  async execute(interaction, guildConfig, client) {
    if (!(await guardNotify(interaction, client))) return;
    await defer(interaction);

    const [config, sources] = await Promise.all([
      getNotifyConfig(client, interaction.guildId),
      getNotifySources(client, interaction.guildId),
    ]);

    const embed = createEmbed({
      title: 'Monitored Accounts',
      color: 'info',
      fields: [
        {
          name: `Notification channel`,
          value: config.channelId ? `<#${config.channelId}>` : 'Not set — run `/notify setup`',
          inline: false,
        },
        { name: `TikTok (${sources.tiktok.length})`, value: formatTikTok(sources.tiktok), inline: true },
        { name: `YouTube (${sources.youtube.length})`, value: formatYouTube(sources.youtube), inline: true },
        {
          name: 'Monitoring',
          value: `System ${boolBadge(config.enabled)} · TikTok ${boolBadge(config.platforms.tiktok)} · YouTube ${boolBadge(config.platforms.youtube)} · every ${config.intervalSec}s`,
          inline: false,
        },
      ],
    });

    await replyEmbed(interaction, embed);
  },
};
