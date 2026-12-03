import {
  assertEmojiManagerAccess,
  consumePendingBatch,
  createPendingBatch,
  createPendingCopy,
  deleteGuildEmojis,
  getPendingBatch,
  getUploadedModalFiles,
  listGuildEmojis,
  prepareEmojiCopies,
  prepareImageAttachments,
  prepareImageUploads,
  prepareZipUploads,
  renameGuildEmoji,
  uploadEmojiBatch,
} from './emojiManagerService.js';
import {
  beginEmojiAction,
  createCopyPreviewPayload,
  createDashboardPayload,
  createEmojiListPayload,
  createZipPreviewPayload,
  reportEmojiError,
} from '../utils/emojiManagerUi.js';

function getStringOption(interaction, name) {
  try {
    return interaction.options.getString(name);
  } catch {
    return null;
  }
}

function getAttachmentOption(interaction, name) {
  try {
    return interaction.options.getAttachment(name);
  } catch {
    return null;
  }
}

async function editActionResult(interaction, content) {
  return interaction.editReply({
    content,
    embeds: [],
    components: [],
    allowedMentions: { parse: [] },
  });
}

export async function showEmojiCopyPreview(interaction, source, renameTo = null) {
  if (!(await beginEmojiAction(interaction, assertEmojiManagerAccess))) return;
  try {
    const { items, failures } = await prepareEmojiCopies(source, renameTo);
    if (items.length === 0) {
      const reasons = failures.slice(0, 8)
        .map((failure) => `• ${failure.name}: ${failure.error}`)
        .join('\n');
      throw new Error(reasons || 'Tidak ada emoji yang berhasil dibaca.');
    }
    const token = createPendingCopy(interaction.guild.id, interaction.user.id, items);
    await interaction.editReply(createCopyPreviewPayload(items, failures, token));
  } catch (error) {
    await reportEmojiError(interaction, error);
  }
}

export async function runEmojiUpload(interaction, attachmentOptionNames, modalFiles = null) {
  if (!(await beginEmojiAction(interaction, assertEmojiManagerAccess))) return;
  try {
    const items = modalFiles
      ? await prepareImageAttachments(modalFiles)
      : await prepareImageUploads(interaction, attachmentOptionNames);
    await uploadEmojiBatch(interaction, items);
  } catch (error) {
    await reportEmojiError(interaction, error);
  }
}

export async function runEmojiZipUpload(interaction, modalFile = null) {
  if (!(await beginEmojiAction(interaction, assertEmojiManagerAccess))) return;
  try {
    const prefixAttachment = interaction.sourceMessage?.attachments?.first?.()
      ?? interaction.sourceMessage?.attachments?.values?.().next?.().value
      ?? null;
    const attachment = modalFile
      || prefixAttachment
      || getAttachmentOption(interaction, 'file');
    const url = getStringOption(interaction, 'url')
      || (interaction._isPrefixCommand ? getStringOption(interaction, 'file') : null);
    const source = attachment || (url ? { url, name: 'emojis.zip' } : null);
    if (!source) throw new Error('Lampirkan ZIP atau berikan URL ZIP.');
    const items = await prepareZipUploads(source);
    const token = createPendingBatch(interaction.guild.id, interaction.user.id, items);
    await interaction.editReply(createZipPreviewPayload(items, token));
  } catch (error) {
    await reportEmojiError(interaction, error);
  }
}

export async function runEmojiZipAll(interaction, token) {
  if (!(await beginEmojiAction(interaction, assertEmojiManagerAccess))) return;
  try {
    const items = consumePendingBatch(token, interaction.guildId, interaction.user.id);
    if (!items) throw new Error('Preview ZIP kedaluwarsa atau bukan milikmu. Upload ZIP lagi.');
    await interaction.message?.edit({ components: [] }).catch(() => {});
    await uploadEmojiBatch(interaction, items);
  } catch (error) {
    await reportEmojiError(interaction, error);
  }
}

export async function runEmojiZipSelection(interaction, token, selection) {
  if (!(await beginEmojiAction(interaction, assertEmojiManagerAccess))) return;
  try {
    const indexes = [...new Set(String(selection || '')
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((value) => Number(value)))];
    if (indexes.length === 0 || indexes.some((value) => !Number.isInteger(value) || value < 1)) {
      throw new Error('Masukkan nomor file ZIP, contoh: 1, 3, 5.');
    }
    const pending = getPendingBatch(token, interaction.guildId, interaction.user.id);
    if (!pending) throw new Error('Preview ZIP kedaluwarsa atau bukan milikmu. Upload ZIP lagi.');
    if (indexes.some((value) => value > pending.length)) {
      throw new Error(`Nomor file harus antara 1 dan ${pending.length}.`);
    }
    const items = consumePendingBatch(token, interaction.guildId, interaction.user.id);
    if (!items) throw new Error('Preview ZIP kedaluwarsa atau bukan milikmu. Upload ZIP lagi.');
    await uploadEmojiBatch(interaction, indexes.map((value) => items[value - 1]));
  } catch (error) {
    await reportEmojiError(interaction, error);
  }
}

export async function runEmojiList(interaction, page = 0) {
  if (!(await beginEmojiAction(interaction, assertEmojiManagerAccess))) return;
  try {
    const emojis = await listGuildEmojis(interaction.guild);
    await interaction.editReply(createEmojiListPayload(emojis, page));
  } catch (error) {
    await reportEmojiError(interaction, error);
  }
}

export async function runEmojiDelete(interaction, targets) {
  if (!(await beginEmojiAction(interaction, assertEmojiManagerAccess))) return;
  try {
    const results = await deleteGuildEmojis(interaction, targets);
    const success = results.filter((result) => result.success).length;
    const failures = results.filter((result) => result.error);
    const lines = [
      `🗑️ **Selesai:** ${success} berhasil, ${failures.length} gagal dari ${results.length} emoji.`,
      ...failures.slice(0, 12).map((failure) => `• **${failure.name}:** ${failure.error}`),
    ];
    await editActionResult(interaction, lines.join('\n'));
  } catch (error) {
    await reportEmojiError(interaction, error);
  }
}

export async function runEmojiRename(interaction, target, name) {
  if (!(await beginEmojiAction(interaction, assertEmojiManagerAccess))) return;
  try {
    const result = await renameGuildEmoji(interaction, target, name);
    await editActionResult(interaction, `✅ Emoji **${result.previousName}** berhasil diubah menjadi **${result.name}**.`);
  } catch (error) {
    await reportEmojiError(interaction, error);
  }
}

export async function runEmojiDashboard(interaction) {
  try {
    await assertEmojiManagerAccess(interaction);
    await interaction.reply(createDashboardPayload());
  } catch (error) {
    await reportEmojiError(interaction, error);
  }
}

export async function runEmojiCopyModal(interaction) {
  const source = interaction.fields.getTextInputValue('emoji_sources');
  const renameTo = interaction.fields.getTextInputValue('emoji_name') || null;
  return showEmojiCopyPreview(interaction, source, renameTo);
}

export async function runEmojiUploadModal(interaction) {
  const files = getUploadedModalFiles(interaction, 'emoji_files');
  return runEmojiUpload(interaction, [], files);
}

export async function runEmojiZipModal(interaction) {
  const files = getUploadedModalFiles(interaction, 'emoji_zip');
  return runEmojiZipUpload(interaction, files[0] || null);
}

export async function runEmojiZipSelectionModal(interaction, token) {
  return runEmojiZipSelection(
    interaction,
    token,
    interaction.fields.getTextInputValue('emoji_zip_indexes'),
  );
}

export async function runEmojiDeleteModal(interaction) {
  const targets = interaction.fields.getTextInputValue('emoji_targets');
  return runEmojiDelete(interaction, targets);
}

export async function runEmojiRenameModal(interaction) {
  const target = interaction.fields.getTextInputValue('emoji_target');
  const name = interaction.fields.getTextInputValue('emoji_new_name');
  return runEmojiRename(interaction, target, name);
}
