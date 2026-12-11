// Handler tombol editor /guide. customId: "setupguide:<action>"
//
// Aksi yang ditangani (lihat services/setupGuideEditor.js -> ID):
//   toggle  : aktif/nonaktif fitur (perubahan ditahan sampai Simpan)
//   preview : lihat tampilan pesan panduan
//   reset   : kembalikan working copy ke template default (belum disimpan)
//   back    : kembali ke menu editor
//   save    : simpan working copy ke database
//   cancel  : buang perubahan dan kembali ke menu editor
//
// Hanya Owner Bot yang diizinkan memakai tombol ini.

import { MessageFlags } from 'discord.js';
import { isBotOwner } from '../../config/bot.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { createEmbed } from '../../utils/embeds.js';
import {
  getSetupGuideConfig,
  saveSetupGuideConfig,
  DEFAULT_SETUP_GUIDE,
} from '../../services/setupGuideService.js';
import {
  buildEditorMessage,
  buildEditorComponents,
  buildPendingPreview,
  buildPreviewView,
  getPending,
  setPending,
  clearPending,
} from '../../services/setupGuideEditor.js';

async function guardOwner(interaction) {
  if (isBotOwner(interaction.user?.id)) {
    return true;
  }
  await InteractionHelper.safeReply(interaction, {
    embeds: [
      createEmbed({
        title: 'Akses Ditolak',
        description: 'Hanya **mnaymann** yang bisa memakai editor ini.',
        color: 'error',
      }),
    ],
    flags: MessageFlags.Ephemeral,
  });
  return false;
}

/** Ambil working copy milik owner; buat dari DB bila belum ada. */
async function loadWorkingConfig(client, userId) {
  const pending = getPending(userId);
  if (pending) {
    return pending;
  }
  const config = await getSetupGuideConfig(client);
  setPending(userId, config);
  return config;
}

async function showEditor(interaction, config, note) {
  await interaction.editReply({
    embeds: [buildEditorMessage(config, note)],
    components: buildEditorComponents(config),
  });
}

export default {
  name: 'setupguide',
  async execute(interaction, client, args) {
    if (!(await guardOwner(interaction))) {
      return;
    }

    const action = args[0];
    const userId = interaction.user.id;

    try {
      if (action === 'toggle') {
        await interaction.deferUpdate();
        const config = await loadWorkingConfig(client, userId);
        config.enabled = !config.enabled;
        config.enabledAt = Date.now();
        setPending(userId, config);
        await showEditor(
          interaction,
          config,
          config.enabled
            ? '✅ Fitur **diaktifkan**. Tekan **Simpan** untuk menerapkan.'
            : '⛔ Fitur **dinonaktifkan**. Tekan **Simpan** untuk menerapkan.',
        );
        return;
      }

      if (action === 'preview') {
        await interaction.deferUpdate();
        const config = await loadWorkingConfig(client, userId);
        await interaction.editReply(buildPreviewView(config));
        return;
      }

      if (action === 'reset') {
        await interaction.deferUpdate();
        const config = JSON.parse(JSON.stringify(DEFAULT_SETUP_GUIDE));
        setPending(userId, config);
        await interaction.editReply(buildPendingPreview(config));
        return;
      }

      if (action === 'back') {
        await interaction.deferUpdate();
        const config = await loadWorkingConfig(client, userId);
        await showEditor(interaction, config);
        return;
      }

      if (action === 'save') {
        await interaction.deferUpdate();
        const config = getPending(userId);
        if (!config) {
          const fresh = await getSetupGuideConfig(client);
          await showEditor(interaction, fresh, 'Tidak ada perubahan untuk disimpan.');
          return;
        }
        await saveSetupGuideConfig(client, config);
        clearPending(userId);
        const saved = await getSetupGuideConfig(client);
        await showEditor(
          interaction,
          saved,
          '💾 Perubahan **berhasil disimpan**. Template baru berlaku untuk server baru berikutnya.',
        );
        return;
      }

      if (action === 'cancel') {
        await interaction.deferUpdate();
        clearPending(userId);
        const config = await getSetupGuideConfig(client);
        await showEditor(interaction, config, '✖️ Perubahan **dibatalkan**.');
        return;
      }
    } catch (error) {
      logger.error('Setup guide button handler error:', error);
      try {
        const payload = {
          embeds: [
            createEmbed({
              title: 'Terjadi Kesalahan',
              description: 'Gagal memproses aksi editor. Coba lagi.',
              color: 'error',
            }),
          ],
        };
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply(payload);
        } else {
          await InteractionHelper.safeReply(interaction, { ...payload, flags: MessageFlags.Ephemeral });
        }
      } catch (replyError) {
        logger.error('Failed to report setup guide button error:', replyError);
      }
    }
  },
};
