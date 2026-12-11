// commands/notify/list.js
//
// /notify list — show every monitored account and the current target channel.

import { SlashCommandBuilder } from 'discord.js';

import { getNotifyConfig, getNotifySources } from '../../database/database.js';
import { createEmbed } from '../../utils/embeds.js';
import { guardNotify, defer, replyEmbed, boolBadge } from '../../utils/notifyCommands.js';

function formatTikTok(entries, defaultChannelId) {
  if (entries.length === 0) return 'None';
  return entries
    .map((entry) => {
      const target = entry.channelId
        ? `<#${entry.channelId}>`
        : defaultChannelId
          ? `<#${defaultChannelId}> (default)`
          : '`no channel`';
      const msg = entry.message ? `\n> ↳ "${entry.message}"` : '';
      return `> \`@${entry.username}\` → ${target}${msg}`;
    })
    .join('\n');
}

export default {
  data: new SlashCommandBuilder()
    .setName('list')
    .setDescription('List all monitored TikTok accounts.')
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
          name: 'Notification channel',
          value: config.channelId ? `<#${config.channelId}>` : 'Not set — run `/notify setup`',
          inline: false,
        },
        { name: `TikTok (${sources.tiktok.length})`, value: formatTikTok(sources.tiktok, config.channelId), inline: false },
        {
          name: 'Monitoring',
          value: `System ${boolBadge(config.enabled)} · TikTok ${boolBadge(config.platforms.tiktok)} · every ${config.intervalSec}s`,
          inline: false,
        },
      ],
    });

    await replyEmbed(interaction, embed);
  },
};
