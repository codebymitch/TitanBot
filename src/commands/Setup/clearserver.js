// /clearserver — 🗑️ Clear Server
//
// Menghapus SEMUA text channel, voice channel dan category di server. Aksi ini
// destruktif & tidak bisa dibatalkan, jadi:
// - hanya administrator;
// - WAJIB dikonfirmasi lewat tombol sebelum eksekusi;
// - tidak pernah menghapus role, member, atau pengaturan server.
//
// Lihat juga: /setupserver (membangun struktur server dari template).

import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} from 'discord.js';

import pkg from '../../../package.json' with { type: 'json' };

import { botConfig } from '../../config/bot.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { createRichEmbed, formatProgressBar } from '../../utils/embeds.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';

const CONFIRM_ID = 'clearserver_confirm';
const CANCEL_ID = 'clearserver_cancel';

const COLLECTOR_TIME_MS = 120_000;
const PROGRESS_THROTTLE_MS = 1000;
const DELETE_REASON = 'Clear Server (/clearserver)';

// Warna danger supaya jelas bahwa ini aksi destruktif.
const CLEAR_COLOR = 'error';

const BOT_NAME = botConfig.embeds?.footer?.text || 'MannNayla';
const BOT_VERSION = pkg?.version || '1.0.0';
const CLEAR_FOOTER = `${BOT_NAME} v${BOT_VERSION} • This action is irreversible`;

const VOICE_TYPES = new Set([ChannelType.GuildVoice, ChannelType.GuildStageVoice]);

function truncate(value, max = 256) {
  const text = String(value ?? '');
  if (text.length <= max) return text;
  return `${text.slice(0, max - 3)}...`;
}

function buildConfirmEmbed(counts) {
  return createRichEmbed({
    title: '🗑️ Clear Server — Confirmation',
    description: [
      'This will **permanently delete** every channel and category in this server. ⚠️',
      '',
      '**This action is irreversible.** Once confirmed, there is no way to undo it.',
      '🔒 Roles, members and server settings will **not** be touched.',
    ].join('\n'),
    color: CLEAR_COLOR,
    fields: [
      { name: '💬 Text channels', value: `**${counts.text}**`, inline: true },
      { name: '🔊 Voice channels', value: `**${counts.voice}**`, inline: true },
      { name: '📁 Categories', value: `**${counts.categories}**`, inline: true },
      { name: '🧮 Total to delete', value: `**${counts.total}**`, inline: true },
    ],
    footer: CLEAR_FOOTER,
  });
}

function buildConfirmRow(guildId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${CONFIRM_ID}:${guildId}`)
      .setLabel('Confirm Deletion')
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🗑️'),
    new ButtonBuilder()
      .setCustomId(`${CANCEL_ID}:${guildId}`)
      .setLabel('Cancel')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('↩️'),
  );
}

function buildProgressEmbed(done, total, label) {
  return createRichEmbed({
    title: '🗑️ Deleting Channels...',
    description: 'This can take a moment on large servers. ⏳',
    color: CLEAR_COLOR,
    fields: [
      { name: '📈 Progress', value: `${formatProgressBar(done, total)}  (${done}/${total})` },
      { name: '🔧 Current', value: truncate(label || 'Working...') },
    ],
    footer: CLEAR_FOOTER,
  });
}

function buildResultEmbed(result) {
  const deleted = result.text.length + result.voice.length + result.categories.length;

  const fields = [
    { name: '💬 Text channels', value: `**${result.text.length}**`, inline: true },
    { name: '🔊 Voice channels', value: `**${result.voice.length}**`, inline: true },
    { name: '📁 Categories', value: `**${result.categories.length}**`, inline: true },
    { name: '🧮 Total deleted', value: `**${deleted}**`, inline: true },
  ];

  if (result.errors.length > 0) {
    fields.push({
      name: '⚠️ Could not delete',
      value: truncate(result.errors.slice(0, 8).map((error) => `• ${error}`).join('\n'), 1024),
    });
  }

  const hasErrors = result.errors.length > 0;

  return createRichEmbed({
    title: hasErrors ? '✅ Server Clear Completed with Issues' : '✅ Server Clear Completed!',
    description: hasErrors
      ? 'Most channels were removed, but a few could not be deleted. See the details below.'
      : 'All channels and categories have been removed. Your server is now a clean slate. 🧹',
    color: hasErrors ? 'warning' : 'success',
    fields,
    footer: CLEAR_FOOTER,
  });
}

function buildCancelledEmbed() {
  return createRichEmbed({
    title: '🔴 Clear Server Cancelled',
    description: 'Nothing was deleted — your server is unchanged. ✅',
    color: 'primary',
    footer: CLEAR_FOOTER,
  });
}

function buildExpiredEmbed() {
  return createRichEmbed({
    title: '⌛ Confirmation Expired',
    description: 'The confirmation timed out and nothing was deleted. Run `/clearserver` again if needed.',
    color: 'primary',
    footer: CLEAR_FOOTER,
  });
}

async function runClear(interaction, groups) {
  // Children (text + voice) dulu, baru category, supaya rapi.
  const order = [...groups.text, ...groups.voice, ...groups.categories];
  const total = order.length;

  const result = { text: [], voice: [], categories: [], errors: [] };

  const bucketOf = (channel) => {
    if (channel.type === ChannelType.GuildCategory) return result.categories;
    if (VOICE_TYPES.has(channel.type)) return result.voice;
    return result.text;
  };

  let done = 0;
  let lastUpdate = 0;
  const report = async (label) => {
    done += 1;
    const now = Date.now();
    if (now - lastUpdate < PROGRESS_THROTTLE_MS && done < total) {
      return;
    }
    lastUpdate = now;
    await InteractionHelper.safeEditReply(interaction, {
      embeds: [buildProgressEmbed(done, total, label)],
      components: [],
    }).catch(() => {});
  };

  await InteractionHelper.safeEditReply(interaction, {
    embeds: [buildProgressEmbed(0, total, 'Starting...')],
    components: [],
  });

  for (const channel of order) {
    try {
      await channel.delete(DELETE_REASON);
      bucketOf(channel).push(channel.name);
    } catch (error) {
      result.errors.push(`#${channel.name}: ${error.message}`);
      logger.warn('Clear server could not delete a channel', {
        guildId: interaction.guildId,
        channelId: channel.id,
        error: error.message,
      });
    }
    await report(channel.name);
  }

  logger.info('Clear server finished', {
    guildId: interaction.guildId,
    userId: interaction.user.id,
    deletedText: result.text.length,
    deletedVoice: result.voice.length,
    deletedCategories: result.categories.length,
    errors: result.errors.length,
  });

  await InteractionHelper.safeEditReply(interaction, {
    embeds: [buildResultEmbed(result)],
    components: [],
  });
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('clearserver')
    .setDescription('Delete all channels and categories (destructive)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false),
  category: 'Setup',

  async execute(interaction) {
    try {
      const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferred) {
        return;
      }

      if (!interaction.guild) {
        return replyUserError(interaction, {
          type: ErrorTypes.CONFIGURATION,
          message: 'This command can only be used inside a server.',
        });
      }

      if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        return replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message: 'You need the **Administrator** permission to use `/clearserver`.',
        });
      }

      const me = interaction.guild.members?.me;
      if (!me?.permissions?.has(PermissionFlagsBits.ManageChannels)) {
        return replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message:
            'I need the **Manage Channels** permission to delete channels. Please grant it and try again.',
        });
      }

      let channels;
      try {
        channels = await interaction.guild.channels.fetch();
      } catch (error) {
        logger.error('Clear server failed to fetch channels', {
          guildId: interaction.guild.id,
          error: error.message,
        });
        return replyUserError(interaction, {
          type: ErrorTypes.UNKNOWN,
          message: 'Failed to read the server channels. Please try again.',
        });
      }

      const all = [...channels.values()].filter(Boolean);
      const groups = {
        categories: all.filter((channel) => channel.type === ChannelType.GuildCategory),
        voice: all.filter((channel) => VOICE_TYPES.has(channel.type)),
        text: all.filter(
          (channel) => channel.type !== ChannelType.GuildCategory && !VOICE_TYPES.has(channel.type),
        ),
      };

      const counts = {
        text: groups.text.length,
        voice: groups.voice.length,
        categories: groups.categories.length,
        total: all.length,
      };

      if (counts.total === 0) {
        await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createRichEmbed({
              title: '🗑️ Clear Server',
              description: 'There are no channels or categories to delete — this server is already empty. ✅',
              color: 'info',
              footer: CLEAR_FOOTER,
            }),
          ],
        });
        return;
      }

      await InteractionHelper.safeEditReply(interaction, {
        embeds: [buildConfirmEmbed(counts)],
        components: [buildConfirmRow(interaction.guildId)],
      });

      const replyMessage = await interaction.fetchReply().catch(() => null);
      if (!replyMessage) {
        return;
      }

      const collector = replyMessage.createMessageComponentCollector({
        filter: (componentInteraction) =>
          componentInteraction.user.id === interaction.user.id &&
          componentInteraction.customId.includes(`:${interaction.guildId}`),
        time: COLLECTOR_TIME_MS,
      });

      collector.on('collect', async (componentInteraction) => {
        try {
          if (componentInteraction.customId.startsWith(`${CANCEL_ID}:`)) {
            await componentInteraction.deferUpdate();
            await InteractionHelper.safeEditReply(interaction, {
              embeds: [buildCancelledEmbed()],
              components: [],
            });
            collector.stop('cancelled');
            return;
          }

          if (componentInteraction.customId.startsWith(`${CONFIRM_ID}:`)) {
            await componentInteraction.deferUpdate();
            collector.stop('confirmed');
            await runClear(interaction, groups);
          }
        } catch (error) {
          logger.error('Clear server button interaction failed', error);
          await replyUserError(componentInteraction, {
            type: ErrorTypes.UNKNOWN,
            message: 'Failed to process the action. Please try again.',
          }).catch(() => {});
        }
      });

      collector.on('end', async (_collected, reason) => {
        if (reason === 'time') {
          await InteractionHelper.safeEditReply(interaction, {
            embeds: [buildExpiredEmbed()],
            components: [],
          }).catch(() => {});
        }
      });
    } catch (error) {
      logger.error('Clear server command error:', error);
      await replyUserError(interaction, {
        type: ErrorTypes.UNKNOWN,
        message: 'Failed to start the clear process. Please try again.',
      });
    }
  },
};
