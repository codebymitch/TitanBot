// Handler select menu editor /guide. customId: "setupguide:<action>"
//
// Aksi:
//   menu       : pilih bagian -> buka modal langsung (header/closing/footer/color/images)
//                atau tampilkan picker section/tombol
//   sections   : pilih section untuk diedit / tambah section baru
//   delsection : hapus section (working copy)
//   buttons    : pilih tombol untuk diedit / tambah tombol baru
//   delbutton  : hapus tombol (working copy)
//
// Hanya Owner Bot yang diizinkan.

import { MessageFlags } from 'discord.js';
import { isBotOwner } from '../../config/bot.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { createEmbed } from '../../utils/embeds.js';
import { getSetupGuideConfig } from '../../services/setupGuideService.js';
import {
  DIRECT_MODAL_KINDS,
  buildEditorMessage,
  buildSectionPicker,
  buildButtonPicker,
  buildModal,
  buildPendingPreview,
  getPending,
  setPending,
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

async function loadWorkingConfig(client, userId) {
  const pending = getPending(userId);
  if (pending) {
    return pending;
  }
  const config = await getSetupGuideConfig(client);
  setPending(userId, config);
  return config;
}

function resolveIndex(value) {
  const index = Number(String(value).split(':')[1]);
  return Number.isInteger(index) && index >= 0 ? index : -1;
}

export default {
  name: 'setupguide',
  async execute(interaction, client, args) {
    if (!(await guardOwner(interaction))) {
      return;
    }

    const action = args[0];
    const userId = interaction.user.id;
    const value = interaction.values?.[0];

    try {
      if (action === 'menu') {
        if (value === 'sections' || value === 'buttons') {
          await interaction.deferUpdate();
          const config = await loadWorkingConfig(client, userId);
          const isSections = value === 'sections';
          await interaction.editReply({
            embeds: [
              buildEditorMessage(
                config,
                isSections
                  ? 'Kelola **section** pesan panduan. Pilih section untuk diedit atau tambah section baru.'
                  : 'Kelola **tombol** link pesan panduan. Pilih tombol untuk diedit atau tambah tombol baru.',
              ),
            ],
            components: isSections ? buildSectionPicker(config) : buildButtonPicker(config),
          });
          return;
        }

        if (DIRECT_MODAL_KINDS.has(value)) {
          const config = await loadWorkingConfig(client, userId);
          await InteractionHelper.safeShowModal(interaction, buildModal(value, null, config));
          return;
        }
        return;
      }

      if (action === 'sections') {
        const config = await loadWorkingConfig(client, userId);
        if (value === 'add') {
          await InteractionHelper.safeShowModal(interaction, buildModal('section', 'new', config));
          return;
        }
        await InteractionHelper.safeShowModal(interaction, buildModal('section', resolveIndex(value), config));
        return;
      }

      if (action === 'delsection') {
        await interaction.deferUpdate();
        const config = await loadWorkingConfig(client, userId);
        const index = resolveIndex(value);
        if (index >= 0 && index < config.sections.length) {
          config.sections.splice(index, 1);
          setPending(userId, config);
        }
        await interaction.editReply(buildPendingPreview(config));
        return;
      }

      if (action === 'buttons') {
        const config = await loadWorkingConfig(client, userId);
        if (value === 'add') {
          await InteractionHelper.safeShowModal(interaction, buildModal('button', 'new', config));
          return;
        }
        await InteractionHelper.safeShowModal(interaction, buildModal('button', resolveIndex(value), config));
        return;
      }

      if (action === 'delbutton') {
        await interaction.deferUpdate();
        const config = await loadWorkingConfig(client, userId);
        const index = resolveIndex(value);
        if (index >= 0 && index < config.buttons.length) {
          config.buttons.splice(index, 1);
          setPending(userId, config);
        }
        await interaction.editReply(buildPendingPreview(config));
        return;
      }
    } catch (error) {
      logger.error('Setup guide select menu handler error:', error);
      try {
        const payload = {
          embeds: [
            createEmbed({
              title: 'Terjadi Kesalahan',
              description: 'Gagal memproses pilihan. Coba lagi.',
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
        logger.error('Failed to report setup guide select error:', replyError);
      }
    }
  },
};
