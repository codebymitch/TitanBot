// levelingUi.js — Embed & component builders untuk dashboard leveling admin.

import {
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} from 'discord.js';

export function formatNumber(value) {
  return Number(value || 0).toLocaleString('en-US');
}

export function truncateText(text, max = 1024) {
  const value = String(text ?? '');
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

function formatRewards(rewards) {
  if (!rewards.length) return 'Belum ada role reward.';
  return rewards
    .map((reward) => `• Level **${reward.level}** → <@&${reward.roleId}>`)
    .join('\n');
}

export function buildConfigEmbed(config, guild) {
  const xpChannels = config.xpChannels.length
    ? config.xpChannels.map((id) => `<#${id}>`).join(', ')
    : 'Semua channel (kecuali yang dikecualikan)';
  const ignoredChannels = config.ignoredChannels.length
    ? config.ignoredChannels.map((id) => `<#${id}>`).join(', ')
    : 'Tidak ada';
  const notifyChannel = config.notifyChannelId
    ? `<#${config.notifyChannelId}>`
    : 'Channel tempat pengguna naik level';

  return new EmbedBuilder()
    .setColor(config.enabled ? 0x22C55E : 0xE0A52B)
    .setTitle('⚙️ Leveling Configuration')
    .setDescription(
      `Pengaturan sistem leveling untuk **${guild?.name || 'server'}**.\nPilih opsi di bawah untuk mengubah pengaturan.`,
    )
    .addFields(
      { name: 'Status Sistem', value: config.enabled ? '🟢 Aktif' : '🔴 Nonaktif', inline: true },
      { name: 'XP per Pesan', value: `${config.minXp} – ${config.maxXp} XP`, inline: true },
      { name: 'Cooldown', value: `${config.cooldownSeconds} detik`, inline: true },
      { name: 'XP Channels', value: truncateText(xpChannels), inline: false },
      { name: 'Channel Dikecualikan', value: truncateText(ignoredChannels), inline: false },
      {
        name: 'Notifikasi Level Up',
        value: config.notifyEnabled ? `🟢 Aktif • ${notifyChannel}` : '🔴 Nonaktif',
        inline: false,
      },
      {
        name: 'Pesan Level Up',
        value: `\`${truncateText(config.levelUpMessage, 200)}\``,
        inline: false,
      },
      { name: `Role Reward (${config.rewards.length})`, value: truncateText(formatRewards(config.rewards)), inline: false },
    )
    .setFooter({ text: 'Dashboard menutup otomatis setelah 10 menit tidak aktif' });
}

export function buildConfigSelect(guildId) {
  return new StringSelectMenuBuilder()
    .setCustomId(`level_cfg_${guildId}`)
    .setPlaceholder('Pilih pengaturan untuk diubah...')
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel('Aktifkan / Nonaktifkan')
        .setDescription('Nyalakan atau matikan sistem leveling di server')
        .setValue('toggle')
        .setEmoji('🔌'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Rentang XP per Pesan')
        .setDescription('Atur XP minimum dan maksimum yang didapat per pesan')
        .setValue('xp_range')
        .setEmoji('📈'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Cooldown XP')
        .setDescription('Atur jeda (detik) antar perolehan XP')
        .setValue('cooldown')
        .setEmoji('⏱️'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Channel Pemberi XP')
        .setDescription('Batasi XP hanya dari channel tertentu (kosong = semua)')
        .setValue('xp_channels')
        .setEmoji('✅'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Channel Dikecualikan')
        .setDescription('Channel yang tidak memberi XP sama sekali')
        .setValue('ignore_channels')
        .setEmoji('🚫'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Notifikasi Level Up')
        .setDescription('Nyalakan atau matikan pengumuman naik level')
        .setValue('notify_toggle')
        .setEmoji('🔔'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Channel Notifikasi')
        .setDescription('Tentukan channel untuk pengumuman naik level')
        .setValue('notify_channel')
        .setEmoji('📢'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Pesan Level Up')
        .setDescription('Ubah pesan custom saat pengguna naik level')
        .setValue('levelup_message')
        .setEmoji('💬'),
    );
}

export function buildRewardEmbed(config) {
  return new EmbedBuilder()
    .setColor(0xF59E0B)
    .setTitle('🎁 Role Rewards')
    .setDescription(
      'Berikan role otomatis saat pengguna mencapai level tertentu.\nGunakan menu di bawah untuk menambah atau menghapus reward.',
    )
    .addFields({
      name: `Daftar Reward (${config.rewards.length})`,
      value: truncateText(formatRewards(config.rewards)),
      inline: false,
    })
    .setFooter({ text: 'Dashboard menutup otomatis setelah 10 menit tidak aktif' });
}

export function buildRewardSelect(guildId) {
  return new StringSelectMenuBuilder()
    .setCustomId(`level_rw_${guildId}`)
    .setPlaceholder('Pilih aksi...')
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel('Tambah Reward')
        .setDescription('Tambahkan role reward untuk level tertentu')
        .setValue('add')
        .setEmoji('➕'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Hapus Reward')
        .setDescription('Hapus salah satu role reward yang ada')
        .setValue('remove')
        .setEmoji('➖'),
    );
}

export function buildManageSelect(guildId) {
  return new StringSelectMenuBuilder()
    .setCustomId(`level_mg_${guildId}`)
    .setPlaceholder('Pilih aksi manajemen...')
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel('Set Total XP')
        .setDescription('Tetapkan total XP pengguna ke nilai tertentu')
        .setValue('set_xp')
        .setEmoji('🎯'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Tambah / Kurangi XP')
        .setDescription('Tambahkan atau kurangi XP pengguna')
        .setValue('add_xp')
        .setEmoji('➕'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Set Level')
        .setDescription('Tetapkan level pengguna secara langsung')
        .setValue('set_level')
        .setEmoji('🏅'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Reset Data Level')
        .setDescription('Hapus semua XP dan level pengguna di server ini')
        .setValue('reset')
        .setEmoji('🗑️'),
    );
}
