// commands/notify/mention.js
//
// /notify mention — configure the mention used per event (or all events).
// Mentions are only ever applied when an administrator explicitly sets them.

import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';

import { getNotifyConfig, updateNotifyConfig } from '../../database/database.js';
import { EVENT_META } from '../../config/notify.js';
import {
  guardNotify,
  defer,
  replySuccess,
  replyWarning,
  buildEventChoices,
  resolveEventKeys,
  MENTION_CHOICES,
} from '../../utils/notifyCommands.js';
import { logger } from '../../utils/logger.js';

function labelFor(type, roleId) {
  if (type === 'everyone') return '@everyone';
  if (type === 'here') return '@here';
  if (type === 'role') return roleId ? `<@&${roleId}>` : 'role (unset)';
  return 'none';
}

export default {
  data: new SlashCommandBuilder()
    .setName('mention')
    .setDescription('Configure the mention ping for notifications.')
    .addStringOption((option) =>
      option
        .setName('event')
        .setDescription('Which event to configure.')
        .addChoices(...buildEventChoices({ includeAll: true }))
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName('type')
        .setDescription('Mention type.')
        .addChoices(...MENTION_CHOICES)
        .setRequired(true),
    )
    .addRoleOption((option) =>
      option.setName('role').setDescription('The role to ping when type is "Custom role".').setRequired(false),
    )
    .setDMPermission(false),

  async execute(interaction, guildConfig, client) {
    if (!(await guardNotify(interaction, client))) return;
    await defer(interaction);

    const eventValue = interaction.options.getString('event');
    const type = interaction.options.getString('type');
    const role = interaction.options.getRole('role');
    const keys = resolveEventKeys(eventValue);

    if (keys.length === 0) {
      await replyWarning(interaction, 'Unknown event', 'Pick a valid event.');
      return;
    }

    if (type === 'role' && !role) {
      await replyWarning(interaction, 'Role required', 'Choose a `role` option when the mention type is "Custom role".');
      return;
    }

    if (type === 'everyone' || type === 'here') {
      const canMentionEveryone = interaction.memberPermissions?.has(PermissionFlagsBits.MentionEveryone);
      if (!canMentionEveryone) {
        await replyWarning(
          interaction,
          'Permission required',
          'You need the **Mention @everyone, @here, and All Roles** permission to configure that mention type.',
        );
        return;
      }
    }

    const config = await getNotifyConfig(client, interaction.guildId);
    const mention = { ...config.mention };
    const mentionRoles = { ...config.mentionRoles };

    for (const key of keys) {
      mention[key] = type;
      mentionRoles[key] = type === 'role' ? role.id : null;
    }

    await updateNotifyConfig(client, interaction.guildId, { mention, mentionRoles });

    logger.info('Notify mention updated', {
      guildId: interaction.guildId,
      events: keys,
      type,
      roleId: role?.id || null,
      userId: interaction.user.id,
    });

    const scope = eventValue === 'all'
      ? 'All events'
      : EVENT_META[eventValue]?.label || eventValue;
    await replySuccess(
      interaction,
      'Mention updated',
      `**${scope}** will now ping: **${labelFor(type, role?.id)}**`,
    );
  },
};
