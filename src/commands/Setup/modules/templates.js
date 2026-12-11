// Server setup templates (V2)
//
// Setiap template mendeskripsikan struktur server yang berbeda: roles,
// categories, text/voice channels dan permission-nya. Nama tampil di Discord
// dirangkai oleh helper di bawah — channel memakai format ╭／│／╰ + emoji,
// category memakai ═════・NAMA・═════ — jadi data di sini tetap mudah dibaca.
//
// Provisioner (provisioner.js) yang mengeksekusi pembuatannya, file ini hanya
// berisi data + helper kecil.

import { PermissionFlagsBits } from 'discord.js';

const P = PermissionFlagsBits;

/** Separator yang dipakai Discord communities (U+30FB). */
export const NAME_SEPARATOR = '・';

/**
 * Format penamaan channel di server — prefix ditentukan otomatis dari posisi
 * channel di dalam category-nya:
 *   channel pertama : ╭ㆍ{emoji}﹕{nama}
 *   channel tengah  : │ㆍ{emoji}﹕{nama}
 *   channel terakhir: ╰ㆍ{emoji}﹕{nama}
 * Karakter: ╭ (U+256D), │ (U+2502), ╰ (U+2570), ㆍ (U+318D), ﹕ (U+FE55).
 */
const CHANNEL_BRANCH_FIRST = '╭ㆍ';
const CHANNEL_BRANCH_MIDDLE = '│ㆍ';
const CHANNEL_BRANCH_LAST = '╰ㆍ';
const CHANNEL_EMOJI_SEPARATOR = '﹕';

/** Dekorasi nama category: ═════・NAMA・═════ (tetap, tidak berubah). */
const CATEGORY_DECORATION = '═════';

// Reusable permission groups -------------------------------------------------
const ADMIN = [
  P.ManageGuild,
  P.ManageRoles,
  P.ManageChannels,
  P.KickMembers,
  P.BanMembers,
  P.ManageMessages,
  P.ModerateMembers,
  P.ViewAuditLog,
  P.ManageWebhooks,
  P.ManageNicknames,
];
const MOD = [P.ManageMessages, P.KickMembers, P.ModerateMembers, P.ViewAuditLog, P.ManageNicknames];
const DJ = [P.MuteMembers, P.MoveMembers, P.PrioritySpeaker];
const SUPPORT = [P.ManageMessages, P.ModerateMembers];

/**
 * Role factory. Mengembalikan objek baru tiap pemanggilan supaya template tidak
 * saling berbagi referensi.
 *
 * Catatan hierarchy: hanya role Owner yang memakai Administrator. Role lain
 * diberi permission secukupnya. Role dibuat dari yang paling tinggi ke paling
 * rendah agar urutan hierarchy di Discord benar.
 */
const roles = {
  owner: () => ({ emoji: '👑', name: 'Owner', color: '#f1c40f', hoist: true, mentionable: true, permissions: [P.Administrator] }),
  administrator: () => ({ emoji: '🛡️', name: 'Administrator', color: '#e74c3c', hoist: true, mentionable: true, permissions: [...ADMIN] }),
  moderator: () => ({ emoji: '🔨', name: 'Moderator', color: '#3498db', hoist: true, mentionable: true, permissions: [...MOD] }),
  vip: () => ({ emoji: '💎', name: 'VIP', color: '#eb459e', hoist: true, permissions: [] }),
  booster: () => ({ emoji: '🌟', name: 'Booster', color: '#ff88d7', hoist: true, permissions: [] }),
  member: () => ({ emoji: '🎖️', name: 'Member', color: '#99aab5', permissions: [] }),
  newbie: () => ({ emoji: '🌱', name: 'Newbie', color: '#57f287', permissions: [] }),
  bots: () => ({ emoji: '🤖', name: 'Bots', color: '#5865f2', permissions: [] }),
  proGamer: () => ({ emoji: '🏆', name: 'Pro Gamer', color: '#9b59b6', hoist: true, permissions: [] }),
  gamer: () => ({ emoji: '🎮', name: 'Gamer', color: '#57f287', permissions: [] }),
  dj: () => ({ emoji: '🎧', name: 'DJ', color: '#e67e22', hoist: true, permissions: [...DJ] }),
  listener: () => ({ emoji: '🎵', name: 'Listener', color: '#57f287', permissions: [] }),
  otaku: () => ({ emoji: '🍥', name: 'Otaku', color: '#9b59b6', hoist: true, permissions: [] }),
  supportTeam: () => ({ emoji: '🎫', name: 'Support Team', color: '#3498db', hoist: true, mentionable: true, permissions: [...SUPPORT] }),
  verifiedSeller: () => ({ emoji: '💎', name: 'Verified Seller', color: '#57f287', hoist: true, permissions: [] }),
  middleman: () => ({ emoji: '🤝', name: 'Middleman', color: '#f1c40f', hoist: true, mentionable: true, permissions: [...SUPPORT] }),
  buyer: () => ({ emoji: '🛒', name: 'Buyer', color: '#99aab5', permissions: [] }),
};

/** Channel/role builders keep the template data terse and consistent. */
const ch = (emoji, name, extra = {}) => ({ emoji, name, type: 'text', ...extra });
const vc = (emoji, name, extra = {}) => ({ emoji, name, type: 'voice', ...extra });
const announce = (emoji, name, extra = {}) => ({ emoji, name, type: 'announcement', readonly: true, ...extra });

/**
 * @typedef {Object} TemplateChannel
 * @property {string} emoji
 * @property {string} name
 * @property {'text'|'voice'|'announcement'} type
 * @property {boolean} [readonly]
 * @property {string} [topic]
 * @property {number} [userLimit]
 *
 * @typedef {Object} TemplateCategory
 * @property {string} emoji
 * @property {string} name
 * @property {boolean} [staff]  Private area — hidden from @everyone.
 * @property {TemplateChannel[]} channels
 *
 * @typedef {Object} ServerTemplate
 * @property {string} id
 * @property {string} label
 * @property {string} emoji
 * @property {string} summary
 * @property {string[]} staffRoles
 * @property {object[]} roles
 * @property {TemplateCategory[]} categories
 */

/** @type {ServerTemplate[]} */
export const serverTemplates = [
  {
    id: 'community',
    label: 'Community Server',
    emoji: '🌐',
    summary: 'A welcoming general hub with info, chat, voice lounges and a private staff area.',
    staffRoles: ['Owner', 'Administrator', 'Moderator'],
    roles: [roles.owner(), roles.administrator(), roles.moderator(), roles.vip(), roles.booster(), roles.member(), roles.newbie(), roles.bots()],
    categories: [
      {
        emoji: '📌',
        name: 'INFORMATION',
        channels: [
          ch('👋', 'welcome', { topic: 'Welcome to the community! Please introduce yourself.' }),
          ch('📜', 'rules', { readonly: true, topic: 'Read and follow the rules before chatting.' }),
          announce('📢', 'announcements', { topic: 'Official server announcements.' }),
          ch('🎭', 'roles', { readonly: true, topic: 'Pick your roles here.' }),
          ch('📋', 'server-info', { readonly: true, topic: 'Everything you need to know about the server.' }),
        ],
      },
      {
        emoji: '💬',
        name: 'COMMUNITY',
        channels: [
          ch('💬', 'general', { topic: 'General chat for everyone.' }),
          ch('🌍', 'introductions', { topic: 'Tell us a bit about yourself.' }),
          ch('📸', 'media', { topic: 'Share photos, art and videos.' }),
          ch('💡', 'suggestions', { topic: 'Share ideas to improve the server.' }),
          ch('🤝', 'partnership', { topic: 'Partner with us.' }),
          ch('🤖', 'bot-commands', { topic: 'Use bot commands here.' }),
        ],
      },
      {
        emoji: '🔊',
        name: 'VOICE LOUNGE',
        channels: [
          ch('🎶', 'chat-music'),
          ch('⚙️', 'interface'),
          vc('➕', 'create-voice'),
        ],
      },
      {
        emoji: '🔒',
        name: 'STAFF AREA',
        staff: true,
        channels: [
          ch('🤖', 'bot-admin', { topic: 'Bot configuration and admin controls.' }),
          ch('🛡️', 'staff-chat', { topic: 'Private staff discussion.' }),
          ch('📋', 'staff-logs', { topic: 'Server logs and audits.' }),
          vc('☎️', 'staff-meeting'),
        ],
      },
    ],
  },
  {
    id: 'gaming',
    label: 'Gaming Server',
    emoji: '🎮',
    summary: 'Squad up with game zones, voice lobbies, clips and tournament channels.',
    staffRoles: ['Owner', 'Administrator', 'Moderator'],
    roles: [roles.owner(), roles.administrator(), roles.moderator(), roles.proGamer(), roles.gamer(), roles.booster(), roles.bots()],
    categories: [
      {
        emoji: '📌',
        name: 'INFORMATION',
        channels: [
          ch('👋', 'welcome', { topic: 'Welcome to the squad!' }),
          ch('📜', 'rules', { readonly: true, topic: 'House rules for fair play.' }),
          announce('📢', 'game-news', { topic: 'Patch notes, updates and events.' }),
          ch('🎮', 'game-roles', { readonly: true, topic: 'Choose the games you play.' }),
        ],
      },
      {
        emoji: '🎮',
        name: 'GAMING ZONE',
        channels: [
          ch('💬', 'general-gaming', { topic: 'Talk about anything gaming.' }),
          ch('🕹️', 'game-chat', { topic: 'Discuss your current games.' }),
          ch('🏆', 'game-clips', { topic: 'Post your best plays.' }),
          ch('📸', 'screenshots', { topic: 'Share your screenshots.' }),
          ch('🔎', 'looking-for-team', { topic: 'Find teammates for your next match.' }),
          ch('🏅', 'tournament', { topic: 'Tournament announcements and sign-ups.' }),
        ],
      },
      {
        emoji: '🔊',
        name: 'GAMING VOICE',
        channels: [
          ch('🎶', 'chat-music'),
          ch('⚙️', 'interface'),
          vc('➕', 'create-voice'),
        ],
      },
      {
        emoji: '🔒',
        name: 'STAFF AREA',
        staff: true,
        channels: [ch('🤖', 'bot-admin'), ch('🛡️', 'staff-chat'), ch('📋', 'game-logs'), vc('☎️', 'staff-meeting')],
      },
    ],
  },
  {
    id: 'social',
    label: 'Social Server',
    emoji: '💬',
    summary: 'A casual hangout with daily chat, memes, creativity and always-on voice rooms.',
    staffRoles: ['Owner', 'Administrator', 'Moderator'],
    roles: [roles.owner(), roles.administrator(), roles.moderator(), roles.vip(), roles.booster(), roles.member(), roles.bots()],
    categories: [
      {
        emoji: '📌',
        name: 'INFORMATION',
        channels: [
          ch('👋', 'welcome', { topic: 'Say hi and make yourself at home.' }),
          ch('📜', 'rules', { readonly: true, topic: 'Keep the vibes friendly.' }),
          announce('📢', 'announcements', { topic: 'News and events.' }),
        ],
      },
      {
        emoji: '💬',
        name: 'SOCIAL ZONE',
        channels: [
          ch('💬', 'general', { topic: 'Chill and talk about anything.' }),
          ch('💕', 'daily-chat', { topic: 'Chat about your day.' }),
          ch('📸', 'selfies', { topic: 'Share your selfies.' }),
          ch('🎨', 'creativity', { topic: 'Art, edits and creations.' }),
          ch('🎵', 'music-sharing', { topic: 'Share what you are listening to.' }),
          ch('😂', 'memes', { topic: 'Only the freshest memes.' }),
          ch('❓', 'confessions', { topic: 'Anonymous confessions.' }),
        ],
      },
      {
        emoji: '🔊',
        name: 'HANGOUT',
        channels: [
          ch('🎶', 'chat-music'),
          ch('⚙️', 'interface'),
          vc('➕', 'create-voice'),
        ],
      },
      {
        emoji: '🔒',
        name: 'STAFF AREA',
        staff: true,
        channels: [ch('🤖', 'bot-admin'), ch('🛡️', 'staff-chat'), ch('📋', 'staff-logs'), vc('☎️', 'staff-meeting')],
      },
    ],
  },
  {
    id: 'music',
    label: 'Music Server',
    emoji: '🎵',
    summary: 'Listening rooms, song requests, karaoke and artist talk for music lovers.',
    staffRoles: ['Owner', 'Administrator', 'Moderator', 'DJ'],
    roles: [roles.owner(), roles.administrator(), roles.moderator(), roles.dj(), roles.listener(), roles.bots()],
    categories: [
      {
        emoji: '📌',
        name: 'INFORMATION',
        channels: [
          ch('👋', 'welcome', { topic: 'Welcome to the station!' }),
          ch('📜', 'rules', { readonly: true, topic: 'Respect the DJs and the queue.' }),
          announce('📢', 'announcements', { topic: 'Events, releases and updates.' }),
        ],
      },
      {
        emoji: '🎵',
        name: 'MUSIC ZONE',
        channels: [
          ch('🎧', 'music-chat', { topic: 'Talk music with everyone.' }),
          ch('🎼', 'song-requests', { topic: 'Drop your song requests here.' }),
          ch('🎤', 'lyrics', { topic: 'Share and discuss lyrics.' }),
          ch('🎹', 'music-sharing', { topic: 'Share your own mixes and covers.' }),
          ch('💿', 'artist-talk', { topic: 'Talk about your favourite artists.' }),
        ],
      },
      {
        emoji: '🔊',
        name: 'MUSIC LOUNGE',
        channels: [
          ch('🎶', 'chat-music'),
          ch('⚙️', 'interface'),
          vc('➕', 'create-voice'),
        ],
      },
      {
        emoji: '🔒',
        name: 'STAFF AREA',
        staff: true,
        channels: [ch('🤖', 'bot-admin'), ch('🛡️', 'staff-chat'), ch('📋', 'music-logs'), vc('☎️', 'staff-meeting')],
      },
    ],
  },
  {
    id: 'anime',
    label: 'Anime Server',
    emoji: '🍥',
    summary: 'Anime talk, manga, fan-art, spoiler zones and watch-party voice rooms.',
    staffRoles: ['Owner', 'Administrator', 'Moderator'],
    roles: [roles.owner(), roles.administrator(), roles.moderator(), roles.otaku(), roles.newbie(), roles.bots()],
    categories: [
      {
        emoji: '📌',
        name: 'INFORMATION',
        channels: [
          ch('👋', 'welcome', { topic: 'Welcome, nakama!' }),
          ch('📜', 'rules', { readonly: true, topic: 'No spoilers without tags.' }),
          announce('📢', 'announcements', { topic: 'Simulcast and event news.' }),
          ch('🎭', 'anime-roles', { readonly: true, topic: 'Pick the series you follow.' }),
        ],
      },
      {
        emoji: '🍥',
        name: 'ANIME ZONE',
        channels: [
          ch('💬', 'anime-chat', { topic: 'General anime chat.' }),
          ch('📺', 'currently-watching', { topic: 'What are you watching right now?' }),
          ch('📖', 'manga-corner', { topic: 'Manga and light novels.' }),
          ch('🎬', 'anime-recommendations', { topic: 'Recommend and request series.' }),
          ch('⚠️', 'spoilers', { topic: 'Spoiler discussion goes here only.' }),
          ch('🎨', 'fan-art', { topic: 'Show off your fan-art.' }),
          ch('😂', 'anime-memes', { topic: 'Anime memes and edits.' }),
        ],
      },
      {
        emoji: '🔊',
        name: 'OTAKU LOUNGE',
        channels: [
          ch('🎶', 'chat-music'),
          ch('⚙️', 'interface'),
          vc('➕', 'create-voice'),
        ],
      },
      {
        emoji: '🔒',
        name: 'STAFF AREA',
        staff: true,
        channels: [ch('🤖', 'bot-admin'), ch('🛡️', 'staff-chat'), ch('📋', 'anime-logs'), vc('☎️', 'staff-meeting')],
      },
    ],
  },
  {
    id: 'support',
    label: 'Support Server',
    emoji: '🎫',
    summary: 'FAQ, ticket intake, help desk and dedicated staff coordination.',
    staffRoles: ['Owner', 'Administrator', 'Moderator', 'Support Team'],
    roles: [roles.owner(), roles.administrator(), roles.moderator(), roles.supportTeam(), roles.member(), roles.bots()],
    categories: [
      {
        emoji: '📌',
        name: 'INFORMATION',
        channels: [
          ch('👋', 'welcome', { topic: 'Welcome! How can we help?' }),
          ch('📜', 'rules', { readonly: true, topic: 'Read before opening a ticket.' }),
          announce('📢', 'announcements', { topic: 'Status updates and maintenance.' }),
          ch('📚', 'faq', { readonly: true, topic: 'Answers to common questions.' }),
        ],
      },
      {
        emoji: '🎫',
        name: 'SUPPORT CENTER',
        channels: [
          ch('🎫', 'open-ticket', { topic: 'Open a ticket from here.' }),
          ch('❓', 'help', { topic: 'Ask the community for help.' }),
          ch('💡', 'suggestions', { topic: 'Suggest improvements.' }),
          ch('📋', 'status', { readonly: true, topic: 'Service status updates.' }),
        ],
      },
      {
        emoji: '🔊',
        name: 'SUPPORT VOICE',
        channels: [
          ch('🎶', 'chat-music'),
          ch('⚙️', 'interface'),
          vc('➕', 'create-voice'),
        ],
      },
      {
        emoji: '🔒',
        name: 'STAFF AREA',
        staff: true,
        channels: [
          ch('🤖', 'bot-admin'),
          ch('🛡️', 'staff-chat'),
          ch('🎫', 'ticket-logs'),
          ch('📋', 'staff-logs'),
          vc('☎️', 'staff-meeting'),
        ],
      },
    ],
  },
  {
    id: 'marketplace',
    label: 'Marketplace Server',
    emoji: '🛒',
    summary: 'Buy, sell and trade with listings, reviews, order tracking and customer service.',
    staffRoles: ['Owner', 'Administrator', 'Moderator', 'Middleman'],
    roles: [roles.owner(), roles.administrator(), roles.moderator(), roles.middleman(), roles.verifiedSeller(), roles.buyer(), roles.bots()],
    categories: [
      {
        emoji: '📌',
        name: 'INFORMATION',
        channels: [
          ch('👋', 'welcome', { topic: 'Welcome to the marketplace!' }),
          ch('📜', 'rules', { readonly: true, topic: 'Trade safely and follow the rules.' }),
          announce('📢', 'announcements', { topic: 'Store updates and featured deals.' }),
          ch('🏷️', 'seller-info', { readonly: true, topic: 'How to become a verified seller.' }),
        ],
      },
      {
        emoji: '🛍️',
        name: 'MARKETPLACE',
        channels: [
          ch('🛒', 'product-listing', { topic: 'Browse current products.' }),
          ch('💰', 'buy-sell', { topic: 'Post what you are buying or selling.' }),
          ch('🔎', 'looking-for', { topic: 'Request specific items.' }),
          ch('⭐', 'reviews', { topic: 'Leave a review after a trade.' }),
          ch('📦', 'order-status', { topic: 'Track your orders.' }),
          ch('🤝', 'partnership', { topic: 'Partnership requests.' }),
        ],
      },
      {
        emoji: '🎫',
        name: 'CUSTOMER SERVICE',
        channels: [
          ch('🎫', 'open-ticket', { topic: 'Open a ticket from here.' }),
          ch('❓', 'customer-help', { topic: 'Get help with your order.' }),
          ch('⚠️', 'report-seller', { topic: 'Report a seller to staff.' }),
        ],
      },
      {
        emoji: '🔒',
        name: 'STAFF AREA',
        staff: true,
        channels: [
          ch('🤖', 'bot-admin'),
          ch('🛡️', 'staff-chat'),
          ch('📋', 'transaction-logs'),
          ch('🚨', 'reports'),
          vc('☎️', 'staff-meeting'),
        ],
      },
    ],
  },
];

/**
 * Tentukan prefix (branch) channel berdasarkan posisinya di dalam category.
 * @param {number} index posisi channel (0-based)
 * @param {number} total jumlah channel di category tersebut
 */
export function channelBranch(index, total) {
  if (total <= 1 || index === 0) return CHANNEL_BRANCH_FIRST;
  if (index === total - 1) return CHANNEL_BRANCH_LAST;
  return CHANNEL_BRANCH_MIDDLE;
}

/**
 * Discord display name untuk sebuah channel spec, memakai format
 * `╭ㆍ{emoji}﹕{nama}`, `│ㆍ...` atau `╰ㆍ...` sesuai posisinya.
 */
export function channelDisplayName(spec, index = 0, total = 1) {
  return `${channelBranch(index, total)}${spec.emoji}${CHANNEL_EMOJI_SEPARATOR}${spec.name}`;
}

/** Discord display name untuk sebuah category spec: `═════・NAMA・═════`. */
export function categoryDisplayName(spec) {
  return `${CATEGORY_DECORATION}${NAME_SEPARATOR}${spec.name}${NAME_SEPARATOR}${CATEGORY_DECORATION}`;
}

/** Discord display name for a role spec. */
export function roleDisplayName(spec) {
  return `${spec.emoji} ${spec.name}`;
}

/** Look up a template by its id. */
export function getTemplate(id) {
  return serverTemplates.find((template) => template.id === id) || null;
}

/** Flattened channels of a template with their parent category attached. */
export function listTemplateChannels(template) {
  const entries = [];
  for (const category of template.categories) {
    for (const channel of category.channels) {
      entries.push({ category, ...channel });
    }
  }
  return entries;
}

/**
 * Count what a template will create, for the preview and progress screens.
 * @returns {{ categories: number, textChannels: number, voiceChannels: number, roles: number }}
 */
export function countTemplate(template) {
  let textChannels = 0;
  let voiceChannels = 0;
  for (const category of template.categories) {
    for (const channel of category.channels) {
      if (channel.type === 'voice') voiceChannels += 1;
      else textChannels += 1;
    }
  }
  return {
    categories: template.categories.length,
    textChannels,
    voiceChannels,
    roles: template.roles.length,
  };
}

/** Human-readable permission configuration summary for the preview embed. */
export function summarizePermissions(template) {
  const staffAreas = template.categories.filter((category) => category.staff).length;
  const readOnlyChannels = listTemplateChannels(template).filter(
    (channel) => channel.readonly || channel.type === 'announcement',
  ).length;

  const parts = [];
  if (staffAreas > 0) parts.push(`🔒 ${staffAreas} private staff area`);
  if (readOnlyChannels > 0) parts.push(`📢 ${readOnlyChannels} restricted channel(s)`);
  parts.push(`🎭 ${template.staffRoles.length} staff role(s)`);
  return parts.join(' • ');
}

// ---------------------------------------------------------------------------
// Template gabungan "All-in-One"
//
// Menggabungkan seluruh category dari semua template menjadi satu struktur yang
// rapi: category dengan nama tampil sama dilebur menjadi satu, semua voice
// lounge disatukan menjadi satu VOICE LOUNGE, dan STAFF AREA ditaruh paling
// akhir. Dipakai agar user cukup sekali setup untuk membuat server lengkap.
// ---------------------------------------------------------------------------

/** Normalisasi nama untuk perbandingan yang stabil. */
const normalizeKey = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Category dianggap voice lounge bila punya channel trigger "create-voice". */
const isVoiceLoungeCategory = (category) =>
  category.channels.some((channel) => channel.type === 'voice' && channel.name === 'create-voice');

/** Gabungkan seluruh template menjadi satu template lengkap. */
function buildCombinedTemplate() {
  const roleByKey = new Map();
  const staffRoles = [];
  const categories = [];
  const categoryByKey = new Map();
  const channelKeys = new Map();
  let voiceLounge = null;
  let staffArea = null;

  const register = (owner) => {
    channelKeys.set(owner, new Set());
    return owner;
  };

  const mergeChannels = (owner, category) => {
    const seen = channelKeys.get(owner) || register(owner);
    for (const channel of category.channels) {
      const key = `${channel.type}|${channel.emoji}|${channel.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      owner.channels.push({ ...channel });
    }
  };

  for (const template of serverTemplates) {
    for (const name of template.staffRoles || []) {
      if (!staffRoles.includes(name)) staffRoles.push(name);
    }

    for (const role of template.roles) {
      const key = normalizeKey(role.name);
      if (roleByKey.has(key)) continue;
      roleByKey.set(key, { ...role });
    }

    for (const category of template.categories) {
      if (category.staff) {
        if (!staffArea) {
          staffArea = register({ emoji: category.emoji, name: category.name, staff: true, channels: [] });
        }
        mergeChannels(staffArea, category);
      } else if (isVoiceLoungeCategory(category)) {
        if (!voiceLounge) {
          voiceLounge = register({ emoji: '🔊', name: 'VOICE LOUNGE', channels: [] });
        }
        mergeChannels(voiceLounge, category);
      } else {
        const key = categoryDisplayName(category);
        if (!categoryByKey.has(key)) {
          const merged = register({ emoji: category.emoji, name: category.name, channels: [] });
          categoryByKey.set(key, merged);
          categories.push(merged);
        }
        mergeChannels(categoryByKey.get(key), category);
      }
    }
  }

  const ordered = [...categories];
  if (voiceLounge) ordered.push(voiceLounge);
  if (staffArea) ordered.push(staffArea);

  return {
    id: 'allinone',
    label: 'All-in-One Server',
    emoji: '🧩',
    summary: 'Every category from all templates merged into one complete server.',
    staffRoles,
    roles: [...roleByKey.values()],
    categories: ordered,
  };
}

serverTemplates.push(buildCombinedTemplate());
