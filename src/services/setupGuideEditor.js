// setupGuideEditor.js
//
// UI editor /guide: menu pilihan bagian, picker section/tombol, pembuat
// modal, dan penyimpanan perubahan sementara (pending) sebelum disimpan permanen.
// Semua customId memakai prefix "setupguide:" supaya dirutekan ke satu handler.

import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { parseColor, buildSetupGuideMessage } from './setupGuideService.js';

export const ID = {
  menu: 'setupguide:menu',
  sections: 'setupguide:sections',
  deleteSection: 'setupguide:delsection',
  buttons: 'setupguide:buttons',
  deleteButton: 'setupguide:delbutton',
  toggle: 'setupguide:toggle',
  preview: 'setupguide:preview',
  reset: 'setupguide:reset',
  back: 'setupguide:back',
  save: 'setupguide:save',
  cancel: 'setupguide:cancel',
};

export const MODAL_PREFIX = 'setupguide:modal';

const EDITOR_COLOR = 0x5865f2;

export const EDITOR_MENU_OPTIONS = [
  { value: 'header', label: 'Judul & Deskripsi', description: 'Emoji, judul, dan deskripsi embed' },
  { value: 'sections', label: 'Section (Fitur/Command)', description: 'Kelola heading dan daftar baris' },
  { value: 'closing', label: 'Pesan Penutup', description: 'Teks penutup di bawah section' },
  { value: 'footer', label: 'Footer', description: 'Teks footer embed' },
  { value: 'color', label: 'Warna Embed', description: 'Warna embed (format hex, mis. #5865F2)' },
  { value: 'images', label: 'Thumbnail & Gambar', description: 'URL thumbnail dan gambar utama' },
  { value: 'buttons', label: 'Tombol', description: 'Atur tombol link (Help/Commands/Support)' },
];

/** Modal yang dibuka langsung dari menu (bukan dari picker). */
export const DIRECT_MODAL_KINDS = new Set(['header', 'closing', 'footer', 'color', 'images']);

function truncate(text, max) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** Format timestamp (ms) jadi tag waktu Discord; null bila tidak valid. */
export function formatTimestamp(ms) {
  if (!Number.isFinite(ms)) {
    return null;
  }
  const seconds = Math.floor(ms / 1000);
  return `<t:${seconds}:f> (<t:${seconds}:R>)`;
}

/** Embed utama editor beserta ringkasan konfigurasi saat ini. */
export function buildEditorMessage(config, note) {
  const activeButtons = config.buttons.filter((button) => button.label && button.url).length;

  const statusTime = formatTimestamp(config.enabledAt);
  const statusValue = `${config.enabled ? '✅ Aktif' : '⛔ Nonaktif'}${
    statusTime ? `\n${statusTime}` : ''
  }`;

  const embed = new EmbedBuilder()
    .setTitle('⚙️ Setup Guide Editor')
    .setColor(parseColor(config.color))
    .setDescription(
      note ||
        'Pilih bagian yang ingin diedit dari menu di bawah. Pesan panduan ini otomatis dikirim ke setiap server baru yang mengundang bot.',
    )
    .addFields(
      { name: 'Status', value: statusValue, inline: true },
      { name: 'Warna', value: config.color || '-', inline: true },
      { name: 'Section', value: String(config.sections.length), inline: true },
      { name: 'Tombol aktif', value: `${activeButtons}/${config.buttons.length}`, inline: true },
      { name: 'Judul', value: truncate(config.title || '-', 100) },
      { name: 'Footer', value: truncate(config.footer || '-', 100) },
    );

  return embed;
}

/** Komponen editor utama: select menu + tombol toggle/preview/reset. */
export function buildEditorComponents(config) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(ID.menu)
    .setPlaceholder('Pilih bagian yang ingin diedit…')
    .addOptions(
      EDITOR_MENU_OPTIONS.map((option) => ({
        value: option.value,
        label: option.label,
        description: option.description,
      })),
    );

  const actionRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(ID.toggle)
      .setLabel(config.enabled ? 'Nonaktifkan' : 'Aktifkan')
      .setStyle(config.enabled ? ButtonStyle.Danger : ButtonStyle.Success)
      .setEmoji(config.enabled ? '⛔' : '✅'),
    new ButtonBuilder()
      .setCustomId(ID.preview)
      .setLabel('Preview')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('👀'),
    new ButtonBuilder()
      .setCustomId(ID.reset)
      .setLabel('Reset Default')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('♻️'),
  );

  return [new ActionRowBuilder().addComponents(menu), actionRow];
}

/** Picker untuk memilih section yang diedit + opsi tambah section baru. */
export function buildSectionPicker(config) {
  const options = config.sections.map((section, index) => ({
    value: `edit:${index}`,
    label: truncate(section.heading || `Section ${index + 1}`, 100),
    description: `${section.lines.length} baris`,
  }));

  if (config.sections.length < 6) {
    options.push({ value: 'add', label: '➕ Tambah Section Baru', description: 'Buat section baru' });
  }

  const select = new StringSelectMenuBuilder()
    .setCustomId(ID.sections)
    .setPlaceholder('Pilih section untuk diedit…')
    .addOptions(options.slice(0, 25));

  const backRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(ID.back).setLabel('Kembali').setStyle(ButtonStyle.Secondary).setEmoji('↩️'),
  );

  const rows = [new ActionRowBuilder().addComponents(select)];

  if (config.sections.length > 0) {
    const deleteSelect = new StringSelectMenuBuilder()
      .setCustomId(ID.deleteSection)
      .setPlaceholder('Hapus section…')
      .addOptions(
        config.sections.slice(0, 25).map((section, index) => ({
          value: `del:${index}`,
          label: truncate(`🗑️ ${section.heading || `Section ${index + 1}`}`, 100),
        })),
      );
    rows.push(new ActionRowBuilder().addComponents(deleteSelect));
  }

  rows.push(backRow);
  return rows;
}

/** Picker untuk memilih tombol yang diedit + opsi tambah tombol baru. */
export function buildButtonPicker(config) {
  const options = config.buttons.map((button, index) => ({
    value: `edit:${index}`,
    label: truncate(button.label || `Tombol ${index + 1}`, 100),
    description: truncate(button.url || 'URL belum diisi', 100),
  }));

  if (config.buttons.length < 5) {
    options.push({ value: 'add', label: '➕ Tambah Tombol Baru', description: 'Buat tombol link baru' });
  }

  const select = new StringSelectMenuBuilder()
    .setCustomId(ID.buttons)
    .setPlaceholder('Pilih tombol untuk diedit…')
    .addOptions(options.slice(0, 25));

  const rows = [new ActionRowBuilder().addComponents(select)];

  if (config.buttons.length > 0) {
    const deleteSelect = new StringSelectMenuBuilder()
      .setCustomId(ID.deleteButton)
      .setPlaceholder('Hapus tombol…')
      .addOptions(
        config.buttons.slice(0, 25).map((button, index) => ({
          value: `del:${index}`,
          label: truncate(`🗑️ ${button.label || `Tombol ${index + 1}`}`, 100),
        })),
      );
    rows.push(new ActionRowBuilder().addComponents(deleteSelect));
  }

  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(ID.back).setLabel('Kembali').setStyle(ButtonStyle.Secondary).setEmoji('↩️'),
    ),
  );

  return rows;
}

function textInput(id, label, value, { required = false, style = TextInputStyle.Short, maxLength = 1024 } = {}) {
  const input = new TextInputBuilder()
    .setCustomId(id)
    .setLabel(label)
    .setStyle(style)
    .setRequired(required)
    .setMaxLength(maxLength);

  if (value != null && value !== '') {
    input.setValue(truncate(String(value), maxLength));
  }

  return new ActionRowBuilder().addComponents(input);
}

/**
 * Buat modal untuk sebuah bagian editor.
 * @param {string} kind header|closing|footer|color|images|section|button
 * @param {number|'new'|null} index index section/tombol (untuk kind section/button)
 * @param {object} config konfigurasi saat ini
 */
export function buildModal(kind, index, config) {
  const suffix = index != null ? `:${index}` : '';
  const modal = new ModalBuilder()
    .setCustomId(`${MODAL_PREFIX}:${kind}${suffix}`)
    .setTitle(modalTitle(kind, index));

  switch (kind) {
    case 'header':
      modal.addComponents(
        textInput('emoji', 'Emoji (opsional, prefix judul)', config.emoji, { maxLength: 32 }),
        textInput('title', 'Judul Embed', config.title, { required: true, maxLength: 256 }),
        textInput('description', 'Deskripsi Embed', config.description, {
          style: TextInputStyle.Paragraph,
          maxLength: 1024,
        }),
      );
      break;
    case 'closing':
      modal.addComponents(
        textInput('closing', 'Pesan Penutup', config.closing, {
          style: TextInputStyle.Paragraph,
          maxLength: 1024,
        }),
      );
      break;
    case 'footer':
      modal.addComponents(
        textInput('footer', 'Teks Footer', config.footer, { maxLength: 1024 }),
      );
      break;
    case 'color':
      modal.addComponents(
        textInput('color', 'Warna Embed (hex, mis. #5865F2)', config.color, { required: true, maxLength: 20 }),
      );
      break;
    case 'images':
      modal.addComponents(
        textInput('thumbnail', 'URL Thumbnail (kosongkan untuk hapus)', config.thumbnail ?? '', { maxLength: 512 }),
        textInput('image', 'URL Gambar Utama (kosongkan untuk hapus)', config.image ?? '', { maxLength: 512 }),
      );
      break;
    case 'section': {
      const section = index !== 'new' && index != null ? config.sections[Number(index)] : null;
      modal.addComponents(
        textInput('heading', 'Judul Section', section?.heading ?? '', { required: true, maxLength: 100 }),
        textInput('lines', 'Isi Section (1 baris = 1 item)', section?.lines?.join('\n') ?? '', {
          style: TextInputStyle.Paragraph,
          maxLength: 4000,
        }),
      );
      break;
    }
    case 'button': {
      const button = index !== 'new' && index != null ? config.buttons[Number(index)] : null;
      modal.addComponents(
        textInput('label', 'Label Tombol', button?.label ?? '', { required: true, maxLength: 80 }),
        textInput('url', 'URL Tombol (http/https)', button?.url ?? '', { required: true, maxLength: 512 }),
        textInput('emoji', 'Emoji (opsional)', button?.emoji ?? '', { maxLength: 32 }),
      );
      break;
    }
    default:
      break;
  }

  return modal;
}

function modalTitle(kind, index) {
  switch (kind) {
    case 'header':
      return 'Edit Judul & Deskripsi';
    case 'closing':
      return 'Edit Pesan Penutup';
    case 'footer':
      return 'Edit Footer';
    case 'color':
      return 'Edit Warna Embed';
    case 'images':
      return 'Edit Thumbnail & Gambar';
    case 'section':
      return index === 'new' ? 'Tambah Section Baru' : 'Edit Section';
    case 'button':
      return index === 'new' ? 'Tambah Tombol Baru' : 'Edit Tombol';
    default:
      return 'Edit Setup Guide';
  }
}

function buildBackRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(ID.back).setLabel('Kembali').setStyle(ButtonStyle.Secondary).setEmoji('↩️'),
  );
}

/**
 * Pesan preview dengan tombol Simpan/Batal (dipakai sebelum perubahan disimpan).
 */
export function buildPendingPreview(config) {
  const message = buildSetupGuideMessage(config);
  const actionRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(ID.save).setLabel('Simpan').setStyle(ButtonStyle.Success).setEmoji('💾'),
    new ButtonBuilder().setCustomId(ID.cancel).setLabel('Batal').setStyle(ButtonStyle.Danger).setEmoji('✖️'),
  );

  return {
    embeds: message.embeds,
    components: [...message.components, actionRow],
  };
}

/**
 * Preview tampilan pesan panduan (tanpa menyimpan) dengan tombol Kembali.
 */
export function buildPreviewView(config) {
  const message = buildSetupGuideMessage(config);
  return {
    embeds: message.embeds,
    components: [...message.components, buildBackRow()],
  };
}

// ---------------------------------------------------------------------------
// Penyimpanan perubahan sementara (belum ditulis ke DB sampai owner menekan Simpan)
// ---------------------------------------------------------------------------

const pendingChanges = new Map();

export function setPending(userId, config) {
  pendingChanges.set(userId, config);
}

export function getPending(userId) {
  return pendingChanges.get(userId) ?? null;
}

export function clearPending(userId) {
  pendingChanges.delete(userId);
}

export default {
  ID,
  MODAL_PREFIX,
  EDITOR_MENU_OPTIONS,
  DIRECT_MODAL_KINDS,
  formatTimestamp,
  buildEditorMessage,
  buildEditorComponents,
  buildSectionPicker,
  buildButtonPicker,
  buildModal,
  buildPendingPreview,
  buildPreviewView,
  setPending,
  getPending,
  clearPending,
};
