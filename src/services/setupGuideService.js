// setupGuideService.js
//
// Sistem "Automatic Server Welcome & Setup Guide".
//
// - Template pesan panduan disimpan di database (key global) dan bisa diedit
//   owner lewat command /guide tanpa restart bot.
// - Saat bot pertama kali diundang ke server baru (event guildCreate), pesan
//   dikirim SEKALI ke channel yang paling cocok (general → chat → system → pertama).
// - Status pengiriman (channel & message id) disimpan per-server supaya pesan
//   tidak dikirim ulang saat reconnect/restart.

import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
} from 'discord.js';
import { db } from '../utils/database/wrapper.js';
import {
  getSetupGuideConfigKey,
  getSetupGuideGuildKey,
} from '../utils/database/keys.js';
import { getColor } from '../config/bot.js';
import { logger } from '../utils/logger.js';

/** Batas jumlah section, baris per section, dan tombol agar embed tetap valid. */
export const MAX_SECTIONS = 6;
export const MAX_LINES_PER_SECTION = 25;
export const MAX_BUTTONS = 5;

const TITLE_MAX = 256;
const DESCRIPTION_MAX = 4096;
const FOOTER_MAX = 2048;
const HEADING_MAX = 100;
const LINE_MAX = 200;
const BUTTON_LABEL_MAX = 80;

const DEFAULT_COLOR = '#5865F2';
const SUPPORT_URL = 'https://discord.gg/wmxB2qgUBQ';

/** Template default pesan panduan. */
export const DEFAULT_SETUP_GUIDE = {
  enabled: true,
  enabledAt: null,
  emoji: '',
  title: 'THANK YOU FOR USING MANAY 🫰🏼',
  description:
    'Berikut beberapa command penting untuk memulai\n> ⚠️ pastikan geser role manay ke atas supaya bisa menjalani semua command dengan baik',
  sections: [
    {
      heading: 'MANAGEMENT FITUR DASAR',
      lines: [
        '- `/setupserver` — Setup server otomatis dari berbagai template',
        '- `/clearserver` — Menghapus semua channel & kategori. Bisa ikut menghapus role dengan `roles:true`. Perlu konfirmasi dan tidak bisa dibatalkan',
        '- `/configwizard` — Mengganti prefix command',
        '- `/commands dashboard` — Mengaktifkan/menonaktifkan command',
      ],
    },
    {
      heading: 'COMMAND LAINNYA SEPERTI',
      lines: [
        '- `/welcome dashboard` — Mengatur welcome message',
        '- `/verification setup` — Sistem verifikasi member',
        '- `/ticket setup` — Membuat ticket system',
        '- `/logging dashboard` — Log aktivitas server',
        '- `/reactroles setup` — Membuat reaction role',
        '- `/jointocreate panel` — Mengirim ManayVoice Panel',
        '- `/join247` — Bot standby 24/7 di voice',
      ],
    },
  ],
  closing:
    '**Gunakan** `/help` **untuk melihat seluruh command dll, kategori fitur, dan panduan penggunaan Manay secara lengkap**',
  footer: 'Manay • Thanks for using Manay',
  color: DEFAULT_COLOR,
  thumbnail: null,
  image: null,
  buttons: [
    { label: 'Help', url: SUPPORT_URL, emoji: '❓' },
    { label: 'Commands', url: SUPPORT_URL, emoji: '📜' },
    { label: 'Support', url: SUPPORT_URL, emoji: '💬' },
  ],
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/** Wrapper DB: pakai client.db kalau ada, kalau tidak pakai singleton db. */
function resolveStore(client) {
  return client?.db ?? db;
}

/** Cek apakah string adalah URL http/https yang valid. */
export function isValidHttpUrl(value) {
  if (!value || typeof value !== 'string') {
    return false;
  }
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Ubah '#RRGGBB' / 'RRGGBB' / nama warna config jadi number; fallback bila invalid. */
export function parseColor(value, fallback = DEFAULT_COLOR) {
  if (value == null || value === '') {
    return toColorNumber(fallback);
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  const str = String(value).trim();
  const hex = str.startsWith('#') ? str.slice(1) : str;

  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    return parseInt(hex, 16);
  }

  try {
    const resolved = getColor(str);
    if (typeof resolved === 'number') {
      return resolved;
    }
  } catch {
    // abaikan, pakai fallback
  }

  return toColorNumber(fallback);
}

function toColorNumber(value) {
  const hex = String(value).replace('#', '');
  return /^[0-9a-fA-F]{6}$/.test(hex) ? parseInt(hex, 16) : 0x5865f2;
}

function normalizeSections(rawSections) {
  if (!Array.isArray(rawSections)) {
    return clone(DEFAULT_SETUP_GUIDE.sections);
  }

  return rawSections
    .slice(0, MAX_SECTIONS)
    .map((section) => ({
      heading: typeof section?.heading === 'string' ? section.heading.slice(0, HEADING_MAX) : '',
      lines: Array.isArray(section?.lines)
        ? section.lines
            .map((line) => String(line).slice(0, LINE_MAX))
            .filter((line) => line.trim().length > 0)
            .slice(0, MAX_LINES_PER_SECTION)
        : [],
    }))
    .filter((section) => section.heading || section.lines.length > 0);
}

function normalizeButtons(rawButtons) {
  if (!Array.isArray(rawButtons)) {
    return clone(DEFAULT_SETUP_GUIDE.buttons);
  }

  return rawButtons
    .slice(0, MAX_BUTTONS)
    .map((button) => ({
      label: typeof button?.label === 'string' ? button.label.slice(0, BUTTON_LABEL_MAX) : '',
      url: typeof button?.url === 'string' ? button.url.trim() : '',
      emoji: typeof button?.emoji === 'string' ? button.emoji.trim() : '',
    }))
    .filter((button) => button.label || button.url);
}

/** Gabungkan data mentah dari DB dengan default + validasi tipe. */
export function normalizeSetupGuideConfig(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};

  return {
    enabled: source.enabled === undefined ? DEFAULT_SETUP_GUIDE.enabled : Boolean(source.enabled),
    enabledAt: Number.isFinite(source.enabledAt) ? source.enabledAt : null,
    emoji: typeof source.emoji === 'string' ? source.emoji.slice(0, 32) : DEFAULT_SETUP_GUIDE.emoji,
    title:
      typeof source.title === 'string' ? source.title.slice(0, TITLE_MAX) : DEFAULT_SETUP_GUIDE.title,
    description:
      typeof source.description === 'string'
        ? source.description.slice(0, DESCRIPTION_MAX)
        : DEFAULT_SETUP_GUIDE.description,
    sections: normalizeSections(source.sections),
    closing:
      typeof source.closing === 'string' ? source.closing.slice(0, DESCRIPTION_MAX) : DEFAULT_SETUP_GUIDE.closing,
    footer:
      typeof source.footer === 'string' ? source.footer.slice(0, FOOTER_MAX) : DEFAULT_SETUP_GUIDE.footer,
    color: typeof source.color === 'string' && source.color.trim() ? source.color.trim() : DEFAULT_COLOR,
    thumbnail: isValidHttpUrl(source.thumbnail) ? String(source.thumbnail).trim() : null,
    image: isValidHttpUrl(source.image) ? String(source.image).trim() : null,
    buttons: normalizeButtons(source.buttons),
  };
}

export async function getSetupGuideConfig(client) {
  const store = resolveStore(client);
  try {
    const raw = await store.get(getSetupGuideConfigKey(), null);
    return normalizeSetupGuideConfig(raw);
  } catch (error) {
    logger.error('Failed to read setup guide config, using defaults:', error);
    return normalizeSetupGuideConfig(null);
  }
}

export async function saveSetupGuideConfig(client, config) {
  const store = resolveStore(client);
  const normalized = normalizeSetupGuideConfig(config);
  try {
    await store.set(getSetupGuideConfigKey(), normalized);
    return normalized;
  } catch (error) {
    logger.error('Failed to save setup guide config:', error);
    throw error;
  }
}

export async function resetSetupGuideConfig(client) {
  return saveSetupGuideConfig(client, clone(DEFAULT_SETUP_GUIDE));
}

export async function getGuildGuideRecord(client, guildId) {
  const store = resolveStore(client);
  try {
    const record = await store.get(getSetupGuideGuildKey(guildId), null);
    return record && typeof record === 'object' ? record : null;
  } catch (error) {
    logger.error(`Failed to read setup guide record for guild ${guildId}:`, error);
    return null;
  }
}

export async function setGuildGuideRecord(client, guildId, record) {
  const store = resolveStore(client);
  try {
    await store.set(getSetupGuideGuildKey(guildId), record);
    return true;
  } catch (error) {
    logger.error(`Failed to save setup guide record for guild ${guildId}:`, error);
    return false;
  }
}

/** Susun embed pesan panduan dari konfigurasi. */
export function buildSetupGuideEmbed(config, options = {}) {
  const embed = new EmbedBuilder();

  let title = config.title || '';
  if (config.emoji && title && !title.startsWith(config.emoji)) {
    title = `${config.emoji} ${title}`;
  }
  if (title) {
    embed.data.title = title.slice(0, TITLE_MAX);
  }

  const descriptionParts = [];
  if (config.description) {
    descriptionParts.push(config.description);
  }

  for (const section of config.sections) {
    const block = [];
    if (section.heading) {
      block.push(section.heading);
    }
    if (section.lines.length > 0) {
      block.push(section.lines.join('\n'));
    }
    if (block.length > 0) {
      descriptionParts.push(block.join('\n'));
    }
  }

  if (config.closing) {
    descriptionParts.push(config.closing);
  }

  // Rapatkan: trim tiap blok, buang blok kosong, dan batasi maksimal satu baris kosong antar blok.
  const description = descriptionParts
    .map((part) => String(part).trim())
    .filter(Boolean)
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (description) {
    embed.data.description = description.slice(0, DESCRIPTION_MAX);
  }

  embed.data.color = parseColor(config.color);

  if (config.footer) {
    embed.data.footer = { text: config.footer.slice(0, FOOTER_MAX) };
  }
  if (config.thumbnail) {
    embed.data.thumbnail = { url: config.thumbnail };
  }
  if (config.image) {
    embed.data.image = { url: config.image };
  }

  // Timestamp waktu bot mengirim pesan (muncul di footer embed).
  if (Number.isFinite(options.timestamp)) {
    embed.data.timestamp = new Date(options.timestamp).toISOString();
  }

  return embed;
}

/** Susun komponen tombol link (hanya tombol dengan URL valid yang ditampilkan). */
export function buildSetupGuideComponents(config) {
  const validButtons = config.buttons.filter((button) => button.label && isValidHttpUrl(button.url));

  if (validButtons.length === 0) {
    return [];
  }

  const row = new ActionRowBuilder();
  for (const button of validButtons.slice(0, MAX_BUTTONS)) {
    const builder = new ButtonBuilder()
      .setLabel(button.label.slice(0, BUTTON_LABEL_MAX))
      .setStyle(ButtonStyle.Link)
      .setURL(button.url);
    if (button.emoji) {
      builder.setEmoji(button.emoji);
    }
    row.addComponents(builder);
  }

  return [row];
}

/** Payload lengkap siap dikirim: { embeds, components }. */
export function buildSetupGuideMessage(config, options = {}) {
  const timestamp = Number.isFinite(options.timestamp) ? options.timestamp : Date.now();
  return {
    embeds: [buildSetupGuideEmbed(config, { timestamp })],
    components: buildSetupGuideComponents(config),
  };
}

/** Pilih channel tujuan: general → chat → system → text pertama yang bisa dikirim bot. */
export function findSetupGuideChannel(guild) {
  const me = guild?.members?.me;
  if (!me) {
    return null;
  }

  const channelCollection = guild.channels.cache.filter(
    (channel) => channel.type === ChannelType.GuildText,
  );

  const canSend = (channel) => {
    if (!channel) {
      return false;
    }
    const perms = channel.permissionsFor(me);
    return Boolean(
      perms &&
        perms.has(PermissionFlagsBits.ViewChannel) &&
        perms.has(PermissionFlagsBits.SendMessages) &&
        perms.has(PermissionFlagsBits.EmbedLinks),
    );
  };

  const byName = (name) =>
    channelCollection.find((channel) => channel.name?.toLowerCase() === name && canSend(channel)) || null;

  const preferred = byName('general') || byName('chat');
  if (preferred) {
    return preferred;
  }

  if (guild.systemChannel && canSend(guild.systemChannel)) {
    return guild.systemChannel;
  }

  return channelCollection.find((channel) => canSend(channel)) || null;
}

/**
 * Kirim pesan panduan ke server.
 * @returns {Promise<{sent:boolean, reason:string, channelId?:string, messageId?:string}>}
 */
export async function sendSetupGuideToGuild(client, guild, { force = false } = {}) {
  if (!guild) {
    return { sent: false, reason: 'no_guild' };
  }

  try {
    const config = await getSetupGuideConfig(client);
    if (!config.enabled && !force) {
      return { sent: false, reason: 'disabled' };
    }

    const record = await getGuildGuideRecord(client, guild.id);
    if (!force && record?.sent) {
      return { sent: false, reason: 'already_sent' };
    }

    const channel = findSetupGuideChannel(guild);
    if (!channel) {
      return { sent: false, reason: 'no_channel' };
    }

    const message = await channel.send(buildSetupGuideMessage(config));

    await setGuildGuideRecord(client, guild.id, {
      sent: true,
      channelId: channel.id,
      messageId: message.id,
      sentAt: Date.now(),
    });

    return { sent: true, reason: 'ok', channelId: channel.id, messageId: message.id };
  } catch (error) {
    logger.error(`Failed to send setup guide to guild ${guild.id}:`, error);
    return { sent: false, reason: 'error', error };
  }
}

/**
 * Perbarui pesan panduan yang sudah terkirim di server ini (pakai template terbaru).
 * @returns {Promise<{updated:boolean, reason:string}>}
 */
export async function updateGuildSetupGuideMessage(client, guild) {
  if (!guild) {
    return { updated: false, reason: 'no_guild' };
  }

  try {
    const record = await getGuildGuideRecord(client, guild.id);
    if (!record?.messageId || !record?.channelId) {
      return { updated: false, reason: 'no_record' };
    }

    const channel = await guild.channels.fetch(record.channelId).catch(() => null);
    if (!channel) {
      return { updated: false, reason: 'no_channel' };
    }

    const message = await channel.messages.fetch(record.messageId).catch(() => null);
    if (!message) {
      return { updated: false, reason: 'no_message' };
    }

    const config = await getSetupGuideConfig(client);
    await message.edit(
      buildSetupGuideMessage(config, {
        timestamp: Number.isFinite(record.sentAt) ? record.sentAt : Date.now(),
      }),
    );

    return { updated: true, reason: 'ok' };
  } catch (error) {
    logger.error(`Failed to update setup guide message in guild ${guild.id}:`, error);
    return { updated: false, reason: 'error', error };
  }
}

export default {
  DEFAULT_SETUP_GUIDE,
  MAX_SECTIONS,
  MAX_BUTTONS,
  MAX_LINES_PER_SECTION,
  getSetupGuideConfig,
  saveSetupGuideConfig,
  resetSetupGuideConfig,
  normalizeSetupGuideConfig,
  buildSetupGuideEmbed,
  buildSetupGuideComponents,
  buildSetupGuideMessage,
  findSetupGuideChannel,
  sendSetupGuideToGuild,
  updateGuildSetupGuideMessage,
  getGuildGuideRecord,
  setGuildGuideRecord,
  isValidHttpUrl,
  parseColor,
};
