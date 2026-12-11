// Handler modal editor /guide. customId: "setupguide:modal:<kind>[:<index>]"
//
// kind: header | closing | footer | color | images | section | button
// index: untuk section/button, angka index atau "new".
//
// Alur: validasi input -> terapkan ke working copy -> tampilkan preview
// dengan tombol Simpan/Batal. Perubahan baru ditulis ke DB saat owner menekan
// Simpan (lihat buttons/setupguide.js).
//
// Hanya Owner Bot yang diizinkan.

import { MessageFlags } from 'discord.js';
import { isBotOwner } from '../../config/bot.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { createEmbed } from '../../utils/embeds.js';
import {
  getSetupGuideConfig,
  isValidHttpUrl,
  MAX_SECTIONS,
  MAX_BUTTONS,
  MAX_LINES_PER_SECTION,
} from '../../services/setupGuideService.js';
import {
  buildPendingPreview,
  getPending,
  setPending,
} from '../../services/setupGuideEditor.js';

function normalizeHex(value) {
  const str = String(value || '').trim();
  const hex = str.startsWith('#') ? str.slice(1) : str;
  return /^[0-9a-fA-F]{6}$/.test(hex) ? `#${hex.toUpperCase()}` : null;
}

function invalid(interaction, message) {
  return InteractionHelper.safeReply(interaction, {
    embeds: [createEmbed({ title: 'Input Tidak Valid', description: message, color: 'error' })],
    flags: MessageFlags.Ephemeral,
  });
}

export default {
  name: 'setupguide',
  async execute(interaction, client, args) {
    if (!isBotOwner(interaction.user?.id)) {
      return invalid(interaction, 'Hanya **mnaymann** yang bisa memakai editor ini.');
    }

    const kind = args[1];
    const indexRaw = args[2];
    const userId = interaction.user.id;

    try {
      const config = getPending(userId) ?? (await getSetupGuideConfig(client));

      if (kind === 'header') {
        config.emoji = interaction.fields.getTextInputValue('emoji').trim().slice(0, 32);
        config.title = interaction.fields.getTextInputValue('title').trim().slice(0, 256);
        config.description = interaction.fields.getTextInputValue('description').trim().slice(0, 1024);
      } else if (kind === 'closing') {
        config.closing = interaction.fields.getTextInputValue('closing').trim().slice(0, 4096);
      } else if (kind === 'footer') {
        config.footer = interaction.fields.getTextInputValue('footer').trim().slice(0, 2048);
      } else if (kind === 'color') {
        const raw = interaction.fields.getTextInputValue('color').trim();
        const normalized = normalizeHex(raw);
        if (!normalized) {
          return invalid(
            interaction,
            'Warna tidak valid. Gunakan format hex 6 digit seperti `#5865F2` atau `5865F2`.',
          );
        }
        config.color = normalized;
      } else if (kind === 'images') {
        const thumbnail = interaction.fields.getTextInputValue('thumbnail').trim();
        const image = interaction.fields.getTextInputValue('image').trim();
        if (thumbnail && !isValidHttpUrl(thumbnail)) {
          return invalid(interaction, 'URL **thumbnail** tidak valid (harus http/https).');
        }
        if (image && !isValidHttpUrl(image)) {
          return invalid(interaction, 'URL **gambar utama** tidak valid (harus http/https).');
        }
        config.thumbnail = thumbnail || null;
        config.image = image || null;
      } else if (kind === 'section') {
        const heading = interaction.fields.getTextInputValue('heading').trim().slice(0, 100);
        const lines = interaction.fields
          .getTextInputValue('lines')
          .split('\n')
          .map((line) => line.trimEnd())
          .filter((line) => line.trim().length > 0)
          .slice(0, MAX_LINES_PER_SECTION);
        if (!heading) {
          return invalid(interaction, 'Judul section tidak boleh kosong.');
        }
        if (indexRaw === 'new') {
          if (config.sections.length >= MAX_SECTIONS) {
            return invalid(interaction, `Maksimal ${MAX_SECTIONS} section.`);
          }
          config.sections.push({ heading, lines });
        } else {
          const index = Number(indexRaw);
          if (!Number.isInteger(index) || index < 0 || index >= config.sections.length) {
            return invalid(interaction, 'Section tidak ditemukan. Coba buka ulang editor.');
          }
          config.sections[index] = { heading, lines };
        }
      } else if (kind === 'button') {
        const label = interaction.fields.getTextInputValue('label').trim().slice(0, 80);
        const url = interaction.fields.getTextInputValue('url').trim();
        const emoji = interaction.fields.getTextInputValue('emoji').trim().slice(0, 32);
        if (!label) {
          return invalid(interaction, 'Label tombol tidak boleh kosong.');
        }
        if (!isValidHttpUrl(url)) {
          return invalid(interaction, 'URL tombol tidak valid (harus http/https).');
        }
        if (indexRaw === 'new') {
          if (config.buttons.length >= MAX_BUTTONS) {
            return invalid(interaction, `Maksimal ${MAX_BUTTONS} tombol.`);
          }
          config.buttons.push({ label, url, emoji });
        } else {
          const index = Number(indexRaw);
          if (!Number.isInteger(index) || index < 0 || index >= config.buttons.length) {
            return invalid(interaction, 'Tombol tidak ditemukan. Coba buka ulang editor.');
          }
          config.buttons[index] = { label, url, emoji };
        }
      } else {
        return invalid(interaction, 'Aksi editor tidak dikenal.');
      }

      setPending(userId, config);
      await interaction.deferUpdate();
      await interaction.editReply(buildPendingPreview(config));
    } catch (error) {
      logger.error('Setup guide modal handler error:', error);
      try {
        const payload = {
          embeds: [
            createEmbed({
              title: 'Terjadi Kesalahan',
              description: 'Gagal menyimpan perubahan. Coba lagi.',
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
        logger.error('Failed to report setup guide modal error:', replyError);
      }
    }
  },
};
