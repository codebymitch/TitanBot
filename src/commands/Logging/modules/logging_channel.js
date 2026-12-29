import { PermissionsBitField, ChannelType } from 'discord.js';
import { setLogChannel } from '../../../services/loggingService.js';
import { successEmbed } from '../../../utils/embeds.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { logger } from '../../../utils/logger.js';

import { replyUserError, ErrorTypes } from '../../../utils/errorHandler.js';
const DESTINATION_LABELS = {
  audit: 'Audit Log',
  applications: 'Applications',
  reports: 'Reports',
};

export default {
  prefixOnly: false,
  async execute(interaction, config, client) {
    try {
      if (!interaction.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) {
        return await replyUserError(interaction, { type: ErrorTypes.PERMISSION, message: 'uh oh! you need **Manage Server** permission to set up log channels!' });
      }

      await InteractionHelper.safeDefer(interaction, { ephemeral: true });

      const destination = interaction.options.getString('destination');
      const channel = interaction.options.getChannel('channel');
      const disable = interaction.options.getBoolean('disable') ?? false;

      if (disable) {
        await setLogChannel(client, interaction.guildId, destination, null);
        return InteractionHelper.safeEditReply(interaction, {
          embeds: [successEmbed(
            'byebye log channel!',
            `cleared the **${DESTINATION_LABELS[destination]}** channel!`,
          )],
        });
      }

      if (!channel || ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type)) {
        return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'oopsies! please pick a valid text or announcement channel!' });
      }

      const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
      const botPerms = me ? channel.permissionsFor(me) : null;
      if (!botPerms?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) {
        return await replyUserError(interaction, { type: ErrorTypes.PERMISSION, message: `nuu... i need **View Channel**, **Send Messages**, and **Embed Links** in ${channel}!` });
      }

      await setLogChannel(client, interaction.guildId, destination, channel.id);

      return InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed(
          'wonderhoy! channel updated!',
          `**${DESTINATION_LABELS[destination]}** logs will now zoom into ${channel}!\nuse \`/logging dashboard\` to pick which events to log!`,
        )],
      });
    } catch (error) {
      logger.error('logging_channel error:', error);
      await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'nuu... i failed to update that log channel!' });
    }
  },
};
