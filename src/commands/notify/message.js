// commands/notify/message.js
//
// /notify message — set a custom text line posted before the embed, per event.

import { SlashCommandBuilder } from 'discord.js';

import { getNotifyConfig, updateNotifyConfig } from '../../database/database.js';
import { EVENT_META } from '../../config/notify.js';
import {
  guardNotify,
  defer,
  replySuccess,
  buildEventChoices,
  resolveEventKeys,
} from '../../utils/notifyCommands.js';
import { logger } from '../../utils/logger.js';

const MAX_LEN = 500;

export default {
  data: new SlashCommandBuilder()
    .setName('message')
    .setDescription('Set the custom message posted before the embed.')
    .addStringOption((option) =>
      option
        .setName('event')
        .setDescription('Which event to configure.')
        .addChoices(...buildEventChoices({ includeAll: true }))
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName('text')
        .setDescription('Custom message (leave empty to clear). e.g. "@here OWNER LIVE NIH!"')
        .setMaxLength(MAX_LEN)
        .setRequired(false),
    )
    .setDMPermission(false),

  async execute(interaction, guildConfig, client) {
    if (!(await guardNotify(interaction, client))) return;
    await defer(interaction);

    const eventValue = interaction.options.getString('event');
    const text = (interaction.options.getString('text') || '').trim();
    const keys = resolveEventKeys(eventValue);

    const config = await getNotifyConfig(client, interaction.guildId);
    const messages = { ...config.messages };
    for (const key of keys) messages[key] = text;

    await updateNotifyConfig(client, interaction.guildId, { messages });

    logger.info('Notify message updated', {
      guildId: interaction.guildId,
      events: keys,
      cleared: text.length === 0,
      userId: interaction.user.id,
    });

    const scope = eventValue === 'all' ? 'All events' : EVENT_META[eventValue]?.label || eventValue;
    if (!text) {
      await replySuccess(interaction, 'Message cleared', `**${scope}** will use no custom message.`);
      return;
    }

    await replySuccess(interaction, 'Message updated', `**${scope}** will post:\n> ${text}`);
  },
};
