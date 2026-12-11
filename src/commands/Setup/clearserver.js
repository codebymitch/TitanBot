// /clearserver — 🧹 Clear Server (keep one channel)
//
// Menghapus SEMUA text channel, voice channel dan category di server, TETAPI
// menyisakan SATU channel supaya server tidak pernah kosong total. Aksi ini
// destruktif & tidak bisa dibatalkan, jadi:
// - hanya administrator;
// - WAJIB dikonfirmasi lewat tombol sebelum eksekusi;
// - tidak menghapus member atau pengaturan server.
//
// Opsional: dengan option `roles:true`, semua role yang bisa dihapus ikut
// dihapus. `@everyone`, role managed (bot/integrasi) dan role di atas role
// tertinggi bot tetap disisakan karena tidak bisa dihapus.
//
// Channel yang disisakan: channel tempat command dijalankan (kalau berupa
// channel biasa). Kalau dijalankan dari category, channel text pertama yang
// dipakai; kalau tetap tidak ada, bot membuat satu channel teks.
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

/** Nama channel teks yang dibuat kalau server sama sekali tidak punya channel. */
const FALLBACK_CHANNEL_NAME = 'general';

const BOT_NAME = botConfig.embeds?.footer?.text || 'Manay';
const BOT_VERSION = pkg?.version || '1.0.0';
const CLEAR_FOOTER = `${BOT_NAME} v${BOT_VERSION} • Keeps 1 channel • Irreversible`;

const VOICE_TYPES = new Set([ChannelType.GuildVoice, ChannelType.GuildStageVoice]);

function isCategory(channel) {
  return channel?.type === ChannelType.GuildCategory;
}

function isVoice(channel) {
  return VOICE_TYPES.has(channel?.type);
}

function isTextChannel(channel) {
  return channel && !isCategory(channel) && !isVoice(channel);
}

/**
 * Role yang aman/bisa dihapus oleh bot: bukan @everyone, bukan role managed
 * (role bot/integrasi), dan posisinya di bawah role tertinggi bot.
 */
function isDeletableRole(guild, role, botHighestPosition) {
  if (!role) return false;
  if (role.id === guild.id) return false;
  if (role.managed) return false;
  return role.position < botHighestPosition;
}

function truncate(value, max = 256) {
  const text = String(value ?? '');
  if (text.length <= max) return text;
  return `${text.slice(0, max - 3)}...`;
}

/**
 * Tentukan satu channel yang akan disisakan dari penghapusan.
 * @returns {Promise<import('discord.js').GuildBasedChannel>}
 */
async function resolveKeeper(guild, invocationChannel, all) {
  if (invocationChannel && !isCategory(invocationChannel)) {
    return invocationChannel;
  }

  const fallback = all.find((channel) => isTextChannel(channel));
  if (fallback) return fallback;

  const voiceFallback = all.find((channel) => isVoice(channel));
  if (voiceFallback) return voiceFallback;

  // Server benar-benar kosong: buat satu channel teks supaya tidak nol channel.
  return guild.channels.create({
    name: FALLBACK_CHANNEL_NAME,
    type: ChannelType.GuildText,
    reason: DELETE_REASON,
  });
}

function buildConfirmEmbed(counts, keeperName) {
  const fields = [
    { name: '💬 Text channels', value: `**${counts.text}**`, inline: true },
    { name: '🔊 Voice channels', value: `**${counts.voice}**`, inline: true },
    { name: '📁 Categories', value: `**${counts.categories}**`, inline: true },
  ];

  if (counts.roles != null) {
    fields.push({ name: '🎭 Roles', value: `**${counts.roles}**`, inline: true });
  }

  fields.push(
    { name: '🧮 Total to delete', value: `**${counts.total}**`, inline: true },
    { name: '🧹 Channel kept', value: `\`${keeperName}\``, inline: true },
  );

  const roleLine = counts.roles != null
    ? '🎭 Every deletable role will be removed too. `@everyone`, managed roles and roles above mine are kept.'
    : '🔒 Roles, members and server settings will **not** be touched.';

  return createRichEmbed({
    title: '🧹 Clear Server — Confirmation',
    description: [
      'This will **permanently delete** every channel and category in this server, ',
      `**except one channel**: \`${keeperName}\`. ⚠️`,
      '',
      '**This action is irreversible.** Once confirmed, there is no way to undo it.',
      roleLine,
    ].join('\n'),
    color: CLEAR_COLOR,
    fields,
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
    title: '🗑️ Clearing Server...',
    description: 'This can take a moment on large servers. ⏳',
    color: CLEAR_COLOR,
    fields: [
      { name: '📈 Progress', value: `${formatProgressBar(done, total)}  (${done}/${total})` },
      { name: '🔧 Current', value: truncate(label || 'Working...') },
    ],
    footer: CLEAR_FOOTER,
  });
}

function buildResultEmbed(result, keeperName, deleteRoles) {
  const deleted = result.text.length + result.voice.length + result.categories.length + result.roles.length;

  const fields = [
    { name: '💬 Text channels', value: `**${result.text.length}**`, inline: true },
    { name: '🔊 Voice channels', value: `**${result.voice.length}**`, inline: true },
    { name: '📁 Categories', value: `**${result.categories.length}**`, inline: true },
  ];

  if (deleteRoles) {
    fields.push({ name: '🎭 Roles', value: `**${result.roles.length}**`, inline: true });
  }

  fields.push(
    { name: '🧮 Total deleted', value: `**${deleted}**`, inline: true },
    { name: '🧹 Channel kept', value: `\`${keeperName}\``, inline: true },
  );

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
      : 'Every channel and category was removed except one. Your server is now a clean slate. 🧹',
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

async function runClear(interaction, groups, keeper, inPlace, deleteRoles) {
  // Children (text + voice, kecuali keeper) dulu, baru category.
  const order = [...groups.text, ...groups.voice, ...groups.categories];
  const roles = groups.roles ?? [];
  const total = order.length + roles.length;

  const result = { text: [], voice: [], categories: [], roles: [], errors: [] };

  const bucketOf = (channel) => {
    if (channel.type === ChannelType.GuildCategory) return result.categories;
    if (isVoice(channel)) return result.voice;
    return result.text;
  };

  // Lepas keeper dari category-nya supaya tidak ikut terkena saat category
  // dihapus (kalau memang sedang berada di dalam category).
  if (keeper.parentId) {
    try {
      await keeper.setParent(null);
    } catch (error) {
      logger.debug('Clear server could not detach keeper from its category', {
        channelId: keeper.id,
        error: error.message,
      });
    }
  }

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
  }).catch(() => {});

  for (const channel of order) {
    if (channel.id === keeper.id) continue;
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

  for (const role of roles) {
    try {
      await role.delete(DELETE_REASON);
      result.roles.push(role.name);
    } catch (error) {
      result.errors.push(`@${role.name}: ${error.message}`);
      logger.warn('Clear server could not delete a role', {
        guildId: interaction.guildId,
        roleId: role.id,
        error: error.message,
      });
    }
    await report(`@${role.name}`);
  }

  logger.info('Clear server finished', {
    guildId: interaction.guildId,
    userId: interaction.user.id,
    keptChannelId: keeper.id,
    deletedText: result.text.length,
    deletedVoice: result.voice.length,
    deletedCategories: result.categories.length,
    deletedRoles: result.roles.length,
    errors: result.errors.length,
  });

  const summary = buildResultEmbed(result, keeper.name, deleteRoles);

  await InteractionHelper.safeEditReply(interaction, {
    embeds: [summary],
    components: [],
  }).catch(() => {});

  // Kalau command dijalankan dari channel lain yang ikut terhapus, kirim juga
  // ringkasan ke channel yang disisakan supaya hasilnya tetap terlihat.
  if (!inPlace) {
    try {
      const target = await interaction.client.channels.fetch(keeper.id);
      if (target?.isTextBased?.()) {
        await target.send({ embeds: [summary] });
      }
    } catch (error) {
      logger.debug('Clear server could not post summary to kept channel', {
        channelId: keeper.id,
        error: error.message,
      });
    }
  }
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('clearserver')
    .setDescription('Delete all channels (and optionally roles) but keep one channel (destructive)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false)
    .addBooleanOption((option) =>
      option
        .setName('roles')
        .setDescription('Also delete every deletable role (keeps @everyone, managed roles and roles above me)')
        .setRequired(false)),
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

      const deleteRoles = interaction.options.getBoolean('roles') ?? false;
      if (deleteRoles && !me?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
        return replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message:
            'I need the **Manage Roles** permission to delete roles. Grant it or run `/clearserver` without the `roles` option.',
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
      const keeper = await resolveKeeper(interaction.guild, interaction.channel, all);
      const inPlace = keeper.id === interaction.channelId;

      const categories = all.filter((channel) => channel.type === ChannelType.GuildCategory);
      const voice = all.filter((channel) => isVoice(channel) && channel.id !== keeper.id);
      const text = all.filter((channel) => isTextChannel(channel) && channel.id !== keeper.id);

      let deletableRoles = [];
      if (deleteRoles) {
        const botHighestPosition = me.roles?.highest?.position ?? 0;
        let rolesCollection;
        try {
          rolesCollection = await interaction.guild.roles.fetch();
        } catch (error) {
          logger.error('Clear server failed to fetch roles', {
            guildId: interaction.guild.id,
            error: error.message,
          });
          return replyUserError(interaction, {
            type: ErrorTypes.UNKNOWN,
            message: 'Failed to read the server roles. Please try again.',
          });
        }
        deletableRoles = [...rolesCollection.values()]
          .filter((role) => isDeletableRole(interaction.guild, role, botHighestPosition));
      }

      const counts = {
        text: text.length,
        voice: voice.length,
        categories: categories.length,
        roles: deleteRoles ? deletableRoles.length : null,
        total: text.length + voice.length + categories.length + deletableRoles.length,
      };

      if (counts.total === 0) {
        await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createRichEmbed({
              title: '🧹 Clear Server',
              description: `Nothing to delete — the only channel left is \`${keeper.name}\`. ✅`,
              color: 'info',
              footer: CLEAR_FOOTER,
            }),
          ],
        });
        return;
      }

      await InteractionHelper.safeEditReply(interaction, {
        embeds: [buildConfirmEmbed(counts, keeper.name)],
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
            await runClear(
              interaction,
              { text, voice, categories, roles: deletableRoles },
              keeper,
              inPlace,
              deleteRoles,
            );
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
