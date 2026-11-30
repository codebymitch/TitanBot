// commands/notify/toggle.js
//
// /notify toggle — enable/disable a platform or an individual event type.

import { SlashCommandBuilder } from 'discord.js';

import { getNotifyConfig, updateNotifyConfig } from '../../database/database.js';
import { EVENT_KEYS, EVENT_META } from '../../config/notify.js';
import { guardNotify, defer, replySuccess, boolBadge } from '../../utils/notifyCommands.js';
import { logger } from '../../utils/logger.js';

const TOGGLE_CHOICES = [
  { name: 'TikTok monitoring (all TikTok events)', value: 'platform:tiktok' },
  { name: 'YouTube monitoring (all YouTube events)', value: 'platform:youtube' },
  ...EVENT_KEYS.map((key) => ({ name: EVENT_META[key].label, value: key })),
  { name: 'All events', value: 'all' },
];

const STATE_CHOICES = [
  { name: 'Enable (on)', value: 'on' },
  { name: 'Disable (off)', value: 'off' },
];

export default {
  data: new SlashCommandBuilder()
    .setName('toggle')
    .setDescription('Enable or disable a platform or event type.')
    .addStringOption((option) =>
      option
        .setName('target')
        .setDescription('What to toggle.')
        .addChoices(...TOGGLE_CHOICES)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName('state')
        .setDescription('Turn it on or off.')
        .addChoices(...STATE_CHOICES)
        .setRequired(true),
    )
    .setDMPermission(false),

  async execute(interaction, guildConfig, client) {
    if (!(await guardNotify(interaction, client))) return;
    await defer(interaction);

    const target = interaction.options.getString('target');
    const on = interaction.options.getString('state') === 'on';
    const config = await getNotifyConfig(client, interaction.guildId);

    let summary;

    if (target.startsWith('platform:')) {
      const platform = target.slice('platform:'.length);
      const platforms = { ...config.platforms, [platform]: on };
      await updateNotifyConfig(client, interaction.guildId, { platforms });
      summary = `${platform === 'youtube' ? 'YouTube' : 'TikTok'} monitoring is now ${boolBadge(on)}.`;
    } else {
      const keys = target === 'all' ? [...EVENT_KEYS] : [target];
      const events = { ...config.events };
      for (const key of keys) events[key] = on;
      await updateNotifyConfig(client, interaction.guildId, { events });
      summary = target === 'all'
        ? `All event notifications are now ${boolBadge(on)}.`
        : `${EVENT_META[target]?.label || target} notifications are now ${boolBadge(on)}.`;
    }

    logger.info('Notify toggle updated', {
      guildId: interaction.guildId,
      target,
      on,
      userId: interaction.user.id,
    });

    await replySuccess(interaction, 'Toggle updated', summary);
  },
};
