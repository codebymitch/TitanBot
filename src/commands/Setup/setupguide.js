// /guide — Automatic Server Welcome & Setup Guide (Owner only)
//
// Mengelola template pesan panduan yang otomatis dikirim ke setiap server baru
// (lihat events/guildCreate.js). Seluruh subcommand hanya bisa dipakai Owner Bot
// yang ID-nya terdaftar di OWNER_IDS. Administrator server biasa TIDAK bisa
// mengubah template global.
//
// Subcommand:
// - edit    : membuka editor (select menu + modal)
// - preview : melihat preview embed yang akan dikirim
// - reset   : mengembalikan ke template default
// - toggle  : mengaktifkan/menonaktifkan fitur
// - send    : mengirim panduan manual ke channel tertentu
// - update  : memperbarui pesan panduan yang sudah terkirim di server ini

import {
  SlashCommandBuilder,
  MessageFlags,
  ChannelType,
  PermissionFlagsBits,
} from 'discord.js';

import { isBotOwner } from '../../config/bot.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { createEmbed } from '../../utils/embeds.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import {
  getSetupGuideConfig,
  saveSetupGuideConfig,
  resetSetupGuideConfig,
  sendSetupGuideToGuild,
  updateGuildSetupGuideMessage,
  buildSetupGuideMessage,
  setGuildGuideRecord,
} from '../../services/setupGuideService.js';
import {
  buildEditorMessage,
  buildEditorComponents,
} from '../../services/setupGuideEditor.js';

const SUCCESS_COLOR = 'success';

function withPreviewNote(note) {
  return createEmbed({ title: '👀 Preview Setup Guide', description: note, color: 'primary' });
}

async function ensureOwner(interaction) {
  if (isBotOwner(interaction.user?.id)) {
    return true;
  }

  await replyUserError(interaction, {
    type: ErrorTypes.PERMISSION,
    message: 'Command ini hanya bisa dipakai oleh **mnaymann**',
  });
  logger.warn('[SETUPGUIDE] Non-owner blocked', {
    userId: interaction.user?.id,
    guildId: interaction.guildId,
  });
  return false;
}

async function showEditor(interaction, note = null) {
  const config = await getSetupGuideConfig(interaction.client);
  await InteractionHelper.safeEditReply(interaction, {
    embeds: [buildEditorMessage(config, note)],
    components: buildEditorComponents(config),
  });
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('guide')
    .setDescription('Kelola pesan panduan otomatis untuk server baru (Owner Bot)')
    .setDMPermission(false)
    .addSubcommand((sub) =>
      sub.setName('edit').setDescription('Mengedit isi pesan panduan lewat menu interaktif'),
    )
    .addSubcommand((sub) =>
      sub.setName('preview').setDescription('Melihat preview pesan panduan yang akan dikirim'),
    )
    .addSubcommand((sub) =>
      sub.setName('reset').setDescription('Mengembalikan pesan panduan ke template default'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('toggle')
        .setDescription('Mengaktifkan atau menonaktifkan pengiriman otomatis')
        .addBooleanOption((option) =>
          option
            .setName('enabled')
            .setDescription('Aktif/nonaktif. Kosongkan untuk membalik status saat ini.')
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('send')
        .setDescription('Mengirim panduan secara manual ke channel tertentu')
        .addChannelOption((option) =>
          option
            .setName('channel')
            .setDescription('Channel tujuan (kosongkan untuk otomatis: general/chat)')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName('update').setDescription('Memperbarui pesan panduan yang sudah terkirim di server ini'),
    ),
  category: 'Setup',

  async execute(interaction, guildConfig, client) {
    if (!(await ensureOwner(interaction))) {
      return;
    }

    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'edit') {
      const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferred) {
        return;
      }
      await showEditor(interaction);
      return;
    }

    if (subcommand === 'preview') {
      const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferred) {
        return;
      }
      const config = await getSetupGuideConfig(client);
      const message = buildSetupGuideMessage(config);
      await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          withPreviewNote(
            config.enabled
              ? 'Ini tampilan pesan yang akan dikirim ke server baru.'
              : '⚠️ Fitur sedang **nonaktif**. Pesan tidak akan dikirim otomatis.',
          ),
          ...message.embeds,
        ],
        components: message.components,
      });
      return;
    }

    if (subcommand === 'reset') {
      const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferred) {
        return;
      }
      await resetSetupGuideConfig(client);
      await showEditor(interaction, '♻️ Pesan panduan telah dikembalikan ke template **default**.');
      return;
    }

    if (subcommand === 'toggle') {
      const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferred) {
        return;
      }
      const config = await getSetupGuideConfig(client);
      const requested = interaction.options.getBoolean('enabled');
      const nextEnabled = requested === null ? !config.enabled : requested;
      if (nextEnabled !== config.enabled) {
        config.enabled = nextEnabled;
        config.enabledAt = Date.now();
      }
      await saveSetupGuideConfig(client, config);
      await showEditor(
        interaction,
        `${config.enabled ? '✅ Fitur **diaktifkan**.' : '⛔ Fitur **dinonaktifkan**.'}`,
      );
      return;
    }

    if (subcommand === 'send') {
      if (!interaction.guild) {
        return replyUserError(interaction, {
          type: ErrorTypes.CONFIGURATION,
          message: 'Command ini hanya bisa dipakai di dalam server.',
        });
      }

      const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferred) {
        return;
      }

      const targetChannel = interaction.options.getChannel('channel');
      const config = await getSetupGuideConfig(client);

      let result;
      if (targetChannel) {
        try {
          const botMember = interaction.guild.members.me;
          const perms = targetChannel.permissionsFor(botMember);
          if (
            !perms?.has(PermissionFlagsBits.ViewChannel) ||
            !perms?.has(PermissionFlagsBits.SendMessages) ||
            !perms?.has(PermissionFlagsBits.EmbedLinks)
          ) {
            return InteractionHelper.safeEditReply(interaction, {
              embeds: [
                createEmbed({
                  title: 'Tidak Bisa Mengirim',
                  description: `Aku tidak punya izin **View Channel / Send Messages / Embed Links** di ${targetChannel}.`,
                  color: 'error',
                }),
              ],
            });
          }

          const message = await targetChannel.send(buildSetupGuideMessage(config));
          await setGuildGuideRecord(client, interaction.guild.id, {
            sent: true,
            channelId: targetChannel.id,
            messageId: message.id,
            sentAt: Date.now(),
          });
          result = { sent: true, channelId: targetChannel.id };
        } catch (error) {
          logger.error('Failed to send setup guide to channel:', error);
          result = { sent: false, reason: 'error' };
        }
      } else {
        result = await sendSetupGuideToGuild(client, interaction.guild, { force: true });
      }

      const description = result.sent
        ? `Pesan panduan berhasil dikirim ke <#${result.channelId}>.`
        : describeSendFailure(result.reason);

      await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createEmbed({
            title: result.sent ? '✅ Panduan Terkirim' : '⚠️ Gagal Mengirim',
            description,
            color: result.sent ? SUCCESS_COLOR : 'warning',
          }),
        ],
      });
      return;
    }

    if (subcommand === 'update') {
      if (!interaction.guild) {
        return replyUserError(interaction, {
          type: ErrorTypes.CONFIGURATION,
          message: 'Command ini hanya bisa dipakai di dalam server.',
        });
      }

      const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferred) {
        return;
      }

      const result = await updateGuildSetupGuideMessage(client, interaction.guild);
      const description = result.updated
        ? 'Pesan panduan yang sudah terkirim berhasil diperbarui ke template terbaru.'
        : describeUpdateFailure(result.reason);

      await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createEmbed({
            title: result.updated ? '✅ Panduan Diperbarui' : '⚠️ Tidak Bisa Diperbarui',
            description,
            color: result.updated ? SUCCESS_COLOR : 'warning',
          }),
        ],
      });
      return;
    }
  },
};

function describeSendFailure(reason) {
  switch (reason) {
    case 'no_channel':
      return 'Tidak ada channel yang bisa dipakai. Beri aku izin **View Channel**, **Send Messages**, **Embed Links** di minimal satu channel teks, lalu coba `/guide send channel:#channel`.';
    case 'error':
      return 'Terjadi error saat mengirim pesan panduan. Cek log bot untuk detailnya.';
    default:
      return 'Pesan panduan tidak terkirim.';
  }
}

function describeUpdateFailure(reason) {
  switch (reason) {
    case 'no_record':
      return 'Belum ada pesan panduan yang tercatat di server ini. Gunakan `/guide send` untuk mengirim dulu.';
    case 'no_channel':
      return 'Channel pesan panduan sebelumnya sudah tidak bisa diakses. Gunakan `/guide send` untuk mengirim ulang.';
    case 'no_message':
      return 'Pesan panduan sebelumnya sudah dihapus. Gunakan `/guide send` untuk mengirim ulang.';
    case 'error':
      return 'Terjadi error saat memperbarui pesan. Cek log bot untuk detailnya.';
    default:
      return 'Pesan panduan tidak bisa diperbarui.';
  }
}
