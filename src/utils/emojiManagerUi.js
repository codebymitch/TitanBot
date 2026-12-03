import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';

export const EMOJI_MANAGER_DEFAULT_PERMISSIONS = PermissionFlagsBits.ManageGuildExpressions;

export function createEmojiCommandData(name, description) {
  return new SlashCommandBuilder()
    .setName(name)
    .setDescription(description)
    .setDefaultMemberPermissions(EMOJI_MANAGER_DEFAULT_PERMISSIONS)
    .setDMPermission(false);
}

export async function beginEmojiAction(interaction, assertAccess) {
  try {
    await assertAccess(interaction);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    return true;
  } catch (error) {
    const payload = {
      content: `❌ ${error?.message || 'Emoji Manager tidak dapat digunakan.'}`,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    };
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(payload).catch(() => {});
    } else {
      await interaction.reply(payload).catch(() => {});
    }
    return false;
  }
}

export async function reportEmojiError(interaction, error) {
  const payload = {
    content: `❌ ${error?.message || 'Permintaan Emoji Manager gagal.'}`,
    embeds: [],
    components: [],
    allowedMentions: { parse: [] },
  };
  if (interaction.deferred || interaction.replied) {
    await interaction.editReply(payload).catch(() => {});
  } else {
    await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral }).catch(() => {});
  }
}

export function createDashboardPayload() {
  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle('Emoji Manager')
    .setDescription([
      'Kelola emoji custom server dari satu panel.',
      '',
      '• Copy emoji dengan preview sebelum upload',
      '• Upload banyak gambar atau ZIP',
      '• Lihat, hapus, dan ubah nama emoji',
      '',
      'Memerlukan izin **Manage Expressions**.',
    ].join('\n'));

  const firstRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('emoji_manager:copy').setLabel('Copy Emoji').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('emoji_manager:upload').setLabel('Upload Emoji').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('emoji_manager:zip').setLabel('Upload ZIP').setStyle(ButtonStyle.Primary),
  );
  const secondRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('emoji_manager:list').setLabel('Emoji List').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('emoji_manager:delete').setLabel('Delete Emoji').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('emoji_manager:rename').setLabel('Rename Emoji').setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], components: [firstRow, secondRow], flags: MessageFlags.Ephemeral };
}

export function createCopyPreviewPayload(items, failures, token) {
  const names = items.map((item, index) =>
    `${index + 1}. \`${item.name}\` ${item.animated ? '(animated)' : '(static)'}`);
  const failureLines = failures.slice(0, 5).map((failure) =>
    `❌ \`${failure.name}\`: ${failure.error}`);
  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle('Preview Copy Emoji')
    .setDescription([
      `Ditemukan **${items.length}** emoji. Periksa nama sebelum upload:`,
      ...names,
      ...(failures.length ? ['', ...failureLines] : []),
      failures.length > 5 ? `…dan ${failures.length - 5} sumber gagal lainnya.` : '',
    ].filter(Boolean).join('\n'))
    .setFooter({ text: 'Upload hanya dimulai setelah tombol konfirmasi ditekan.' });

  const previewName = `emoji-preview.${items[0].extension}`;
  embed.setImage(`attachment://${previewName}`);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`emoji_copy_upload:${token}`)
      .setLabel(`Upload ${items.length} Emoji`)
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`emoji_copy_cancel:${token}`)
      .setLabel('Batal')
      .setStyle(ButtonStyle.Secondary),
  );
  return {
    embeds: [embed],
    files: [new AttachmentBuilder(items[0].buffer, { name: previewName })],
    components: [row],
  };
}

export function createZipPreviewPayload(items, token) {
  const rows = items.slice(0, 30).map((item, index) => {
    const status = item.error ? '❌' : item.animated ? '🎞️' : '🖼️';
    return `${index + 1}. ${status} \`${item.name}\`${item.error ? ` — ${item.error}` : ''}`;
  });
  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle('Preview Emoji dari ZIP')
    .setDescription([
      `Ditemukan **${items.length}** file gambar. Pilih upload semua atau tentukan nomor file:`,
      '',
      ...rows,
      items.length > 30 ? `…dan ${items.length - 30} file lainnya.` : '',
    ].filter(Boolean).join('\n'))
    .setFooter({ text: 'File diunggah setelah tombol konfirmasi ditekan.' });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`emoji_zip_upload:${token}`)
      .setLabel('Upload Semua')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`emoji_zip_select:${token}`)
      .setLabel('Pilih File')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`emoji_zip_cancel:${token}`)
      .setLabel('Batal')
      .setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [row] };
}

export function createEmojiListPayload(emojiEntries, page = 0) {
  const pageSize = 20;
  const pageCount = Math.max(1, Math.ceil(emojiEntries.length / pageSize));
  const safePage = Math.min(Math.max(0, Number(page) || 0), pageCount - 1);
  const entries = emojiEntries.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const description = entries.length
    ? entries.map((emoji, index) =>
      `${safePage * pageSize + index + 1}. ${emoji.mention} \`${emoji.name}\` · ${emoji.animated ? 'Animated' : 'Static'} · \`${emoji.id}\``)
      .join('\n')
    : 'Server ini belum memiliki custom emoji.';

  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle(`Emoji List · ${emojiEntries.length}`)
    .setDescription(description)
    .setFooter({ text: `Halaman ${safePage + 1}/${pageCount}` });
  const components = [];

  if (pageCount > 1) {
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`emoji_list_page:${safePage - 1}`)
        .setLabel('Sebelumnya')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(safePage === 0),
      new ButtonBuilder()
        .setCustomId(`emoji_list_page:${safePage + 1}`)
        .setLabel('Selanjutnya')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(safePage >= pageCount - 1),
    ));
  }

  return { embeds: [embed], components };
}
