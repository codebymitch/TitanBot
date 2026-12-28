import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { createEmbed, errorEmbed } from '../../utils/embeds.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getLastDeletedMessage, getLastEditedMessage } from '../../services/messageSnapshotService.js';

const MAX_DESCRIPTION_TEXT = 3800;
const MAX_FIELD_TEXT = 1024;

function fitText(value, maxLength) {
  const fallback = '*(No message text was available.)*';
  const text = typeof value === 'string' && value.length ? value : fallback;
  if (text.length <= maxLength) {
    return text;
  }

  return `${text.slice(0, maxLength - 3)}...`;
}

function formatAttachments(attachments = []) {
  if (!attachments.length) {
    return null;
  }

  return attachments
    .map((attachment) => `[${attachment.name}](${attachment.url})`)
    .join('\n')
    .slice(0, 1024);
}

function addMessageMetadata(embed, snapshot) {
  embed.addFields({
    name: 'Author',
    value: snapshot.authorId ? `<@${snapshot.authorId}>` : snapshot.authorTag,
    inline: true,
  });

  if (snapshot.createdTimestamp) {
    embed.addFields({
      name: 'Sent',
      value: `<t:${Math.floor(snapshot.createdTimestamp / 1000)}:R>`,
      inline: true,
    });
  }

  const attachmentText = formatAttachments(snapshot.attachments);
  if (attachmentText) {
    embed.addFields({ name: 'Attachments', value: attachmentText, inline: false });
  }

  if (snapshot.authorAvatar) {
    embed.setThumbnail(snapshot.authorAvatar);
  }
}

export default {
  data: new SlashCommandBuilder()
    .setName('snipe')
    .setDescription('View the latest deleted or edited message in this channel')
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('deleted')
        .setDescription('View the latest deleted message in this channel')
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('edited')
        .setDescription('View the latest edited message in this channel')
    ),
  category: 'Moderation',

  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();
    const snapshot = subcommand === 'edited'
      ? getLastEditedMessage(interaction.guildId, interaction.channelId)
      : getLastDeletedMessage(interaction.guildId, interaction.channelId);

    if (!snapshot) {
      return InteractionHelper.safeReply(interaction, {
        embeds: [errorEmbed(
          'Nothing to Snipe',
          `There is no recent ${subcommand === 'edited' ? 'edited' : 'deleted'} message in this channel.`
        )],
        flags: MessageFlags.Ephemeral,
      });
    }

    const embed = createEmbed({
      title: subcommand === 'edited' ? 'Last Edited Message' : 'Last Deleted Message',
      description: subcommand === 'edited'
        ? ''
        : fitText(snapshot.content, MAX_DESCRIPTION_TEXT),
      color: 'primary',
    });

    addMessageMetadata(embed, snapshot);

    if (subcommand === 'edited') {
      embed.addFields(
        { name: 'Before', value: fitText(snapshot.before, MAX_FIELD_TEXT), inline: false },
        { name: 'After', value: fitText(snapshot.after, MAX_FIELD_TEXT), inline: false },
      );
    }

    return InteractionHelper.safeReply(interaction, {
      embeds: [embed],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  },
};
