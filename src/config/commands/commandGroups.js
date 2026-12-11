/**
 * Command groups — konsolidasi banyak command jadi satu command + subcommand.
 *
 * Tujuan: Discord hanya menghitung command TOP-LEVEL (batas 100 global).
 * Dengan menggabungkan fitur sejenis jadi subcommand, jumlah command yang
 * diregistrasi turun drastis tanpa mengubah kode fitur itu sendiri.
 *
 * Cara kerja (lihat commandGroupLoader.js):
 * - File command TIDAK dipindah/diubah; tiap child tetap punya data + execute sendiri.
 * - Runtime membuat command "parent" berisi subcommand/subcommand-group dari child.
 * - Saat dipanggil, parent meneruskan eksekusi ke child yang sesuai
 *   (permission & abuse-protection child tetap ditegakkan).
 *
 * Aturan yang dijaga:
 * - `base`  : command yang sudah punya subcommand sendiri dan dipakai sebagai
 *             wadah parent (subcommand-nya tetap dipertahankan).
 * - `members`: command yang digabung ke dalam parent.
 *
 * Catatan: command yang memakai SUBCOMMAND GROUP (mis. musicstatus) atau yang
 * di-hardcode di alur autocomplete (mis. apply/app-admin) sengaja TIDAK
 * digabung. Loader otomatis membiarkan child seperti itu tetap top-level.
 */

export const commandGroups = [
  {
    name: 'economy',
    description: 'Server economy — coins, shop, jobs, gambling and leaderboards',
    base: 'economy', // sudah punya subcommand "dashboard"
    members: [
      'balance', 'beg', 'buy', 'crime', 'daily', 'deposit', 'eleaderboard',
      'expireitem', 'fish', 'fishdex', 'gamble', 'give', 'inventory', 'mine',
      'netting', 'pay', 'rob', 'servertransfer', 'shop', 'slut', 'undo',
      'use', 'withdraw', 'work',
    ],
  },
  {
    name: 'mod',
    description: 'Moderation tools — bans, kicks, warnings, purge and automod',
    members: [
      'ban', 'kick', 'unban', 'timeout', 'untimeout', 'warn', 'warnings',
      'cases', 'purge', 'lock', 'unlock', 'say', 'dm', 'massban', 'masskick',
      'automod', 'usernotes',
    ],
  },
  {
    name: 'utility',
    description: 'Utility tools — user/server info, weather and reports',
    members: ['firstmsg', 'serverinfo', 'weather', 'wipedata', 'userinfo', 'report'],
  },
  {
    name: 'tools',
    description: 'Everyday tools — calculator, time, countdown and embed builder',
    members: ['calculate', 'countdown', 'embedbuilder', 'time'],
  },
  {
    name: 'fun',
    description: 'Fun & games — counting, guess the image and truth or dare',
    members: ['count', 'tebakgambar', 'truthordare'],
  },
  {
    name: 'giveaway',
    description: 'Create and manage giveaways',
    members: ['gcreate', 'gend', 'gdelete', 'greroll'],
  },
  {
    name: 'ticket',
    description: 'Support ticket system',
    base: 'ticket', // sudah punya subcommand "setup", "dashboard"
    members: ['claim', 'close', 'priority'],
  },
  {
    name: 'verification',
    description: 'Server verification system',
    base: 'verification', // sudah punya subcommand "setup", "remove", "dashboard"
    members: ['verify', 'autoverify'],
  },
  {
    name: 'welcome',
    description: 'Welcome, goodbye, ban and booster messages plus auto-role',
    base: 'welcome', // sudah punya subcommand "dashboard"
    members: ['autorole'],
  },
  {
    name: 'boosterrole',
    description: 'Custom role untuk Server Booster',
    // Command "boosterrole" diserap jadi subcommand "message"
    // (lihat __groupSubcommandName pada file-nya) → "/boosterrole message".
    members: ['boosterrole'],
  },
  {
    name: 'notify',
    description: 'TikTok live/video notifications',
    // Tiap member adalah command mandiri yang diserap jadi subcommand /notify.
    // 'notifysetup' menampilkan sebagai "setup" (lihat __groupSubcommandName).
    members: [
      'notifysetup', 'add', 'remove', 'list', 'channel', 'mention',
      'message', 'test', 'status', 'interval', 'toggle',
    ],
  },
];

export default commandGroups;
