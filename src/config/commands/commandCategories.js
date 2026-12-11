/**
 * Command category metadata for the command access manager.
 */

export const CATEGORY_ICONS = {
  Birthday: '🎂',
  AutoReactions: '🔁',
  ChatLeaderboard: '🏆',
  Community: '👥',
  Core: 'ℹ️',
  Economy: '💰',
  EmojiManager: '😀',
  Fun: '🎮',
  Giveaway: '🎉',
  JoinToCreate: '🔌',
  Leveling: '📈',
  Logging: '📝',
  Moderation: '🛡️',
  Notify: '🔔',
  Owner: '👑',
  Reaction_roles: '🎭',
  Search: '🔍',
  Setup: '🧩',
  Sticky: '📌',
  TagRole: '🏷️',
  Ticket: '🎫',
  Tools: '🛠️',
  Utility: '🔧',
  Verification: '✅',
  VoiceMilestone: '🔊',
  VoiceRole: '🎙️',
  Welcome: '👋',
};

/**
 * Penjelasan singkat fitur tiap kategori untuk menu bantuan.
 * Discord membatasi deskripsi opsi select menu maksimal 100 karakter.
 */
export const CATEGORY_DESCRIPTIONS = {
  AutoReactions: 'Beri reaksi otomatis pada pesan member',
  Birthday: 'Ucapan ulang tahun otomatis & daftar tanggal lahir member',
  ChatLeaderboard: 'Peringkat member paling aktif di chat',
  Community: 'Pendaftaran/lamaran member (apply) & dashboard-nya',
  Core: 'Info bot & pengaturan inti (help, ping, statistik)',
  Economy: 'Ekonomi server: uang, kerja, shop, hadiah harian',
  EmojiManager: 'Kelola emoji server (tambah, atur, hapus)',
  Fun: 'Hiburan: tebak gambar, truth or dare, counting',
  Giveaway: 'Buat & kelola giveaway otomatis',
  JoinToCreate: 'Voice channel dibuat otomatis saat member join',
  Leveling: 'Sistem level & reward dari aktivitas member',
  Logging: 'Catat aktivitas server ke channel log',
  Moderation: 'Moderasi: ban, kick, timeout, warn, purge, dll',
  Notify: 'Notifikasi otomatis (video, pesan, dll) ke channel',
  Owner: 'Perintah khusus owner bot',
  Reaction_roles: 'Beri role otomatis lewat reaksi emoji',
  Search: 'Cari definisi kata & arti dari kamus/urban',
  Setup: 'Pengaturan awal server & template siap pakai',
  Sticky: 'Pesan yang selalu menempel di bawah channel',
  TagRole: 'Beri role otomatis sesuai Discord Server Tag member',
  Ticket: 'Sistem tiket bantuan/support',
  Tools: 'Alat bantu: embed builder, kalkulator, booster role, dll',
  Utility: 'Utilitas: autoreply, userinfo, cuaca, info server',
  Verification: 'Verifikasi member baru untuk akses server',
  VoiceMilestone: 'Reward role saat member capai milestone voice',
  VoiceRole: 'Beri role otomatis saat member join voice channel',
  Welcome: 'Pesan selamat datang & perpisahan (welcome/goodbye) + autorole',
};

/** Commands that always stay available so admins can recover access. */
export const PROTECTED_COMMANDS = new Set(['commands', 'configwizard', 'owner']);

/** Categories only visible to bot owners (hidden from everyone else). */
export const OWNER_CATEGORIES = new Set(['owner']);

export function normalizeCategoryKey(category) {
  return String(category || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
}

export function formatCategoryName(rawCategory) {
  return String(rawCategory || '')
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function getCategoryIcon(category) {
  const key = normalizeCategoryKey(category);
  const match = Object.entries(CATEGORY_ICONS)
    .find(([name]) => normalizeCategoryKey(name) === key);
  return match?.[1] || '📁';
}

export function getCategoryDescription(category) {
  const key = normalizeCategoryKey(category);
  const match = Object.entries(CATEGORY_DESCRIPTIONS)
    .find(([name]) => normalizeCategoryKey(name) === key);
  return match?.[1] || null;
}

export function getCommandCategories(client, { includeOwner = true } = {}) {
  const categories = new Map();
  const commands = client?.commands?.values?.();
  if (!commands) return [];

  for (const command of commands) {
    const category = String(command?.category || '').trim();
    if (!category) continue;

    const key = normalizeCategoryKey(category);
    if (!includeOwner && OWNER_CATEGORIES.has(key)) continue;
    if (!categories.has(key)) categories.set(key, category);
  }

  return [...categories.values()].sort((left, right) =>
    formatCategoryName(left).localeCompare(formatCategoryName(right)));
}
