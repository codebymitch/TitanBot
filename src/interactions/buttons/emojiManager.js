import {
  ActionRowBuilder,
  FileUploadBuilder,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import {
  assertEmojiManagerAccess,
  cancelPendingCopy,
  cancelPendingBatch,
  consumePendingCopy,
  listGuildEmojis,
  uploadEmojiBatch,
} from '../../services/emojiManagerService.js';
import {
  runEmojiList,
  runEmojiZipAll,
} from '../../services/emojiManagerActions.js';
import {
  createEmojiListPayload,
  reportEmojiError,
} from '../../utils/emojiManagerUi.js';

function textField(customId, label, placeholder, { required = true, style = TextInputStyle.Short, maxLength = 1000 } = {}) {
  return new ActionRowBuilder().addComponents(
    new TextInputBuilder()
      .setCustomId(customId)
      .setLabel(label)
      .setStyle(style)
      .setRequired(required)
      .setMaxLength(maxLength)
      .setPlaceholder(placeholder),
  );
}

function makeModal(action) {
  if (action === 'copy') {
    return new ModalBuilder()
      .setCustomId('emoji_copy_modal')
      .setTitle('Copy Emoji')
      .addComponents(
        textField('emoji_sources', 'Emoji mention, ID, atau URL', '<:nama:id> atau HTTPS image URL', {
          style: TextInputStyle.Paragraph,
          maxLength: 1000,
        }),
        textField('emoji_name', 'Nama baru (opsional, satu emoji)', 'Kosongkan untuk memakai nama sumber', {
          required: false,
          maxLength: 32,
        }),
      );
  }

  if (action === 'delete') {
    return new ModalBuilder()
      .setCustomId('emoji_delete_modal')
      .setTitle('Delete Emoji')
      .addComponents(textField('emoji_targets', 'Nama, ID, atau mention emoji', 'Contoh: wave <:cat:id>', {
        style: TextInputStyle.Paragraph,
        maxLength: 1000,
      }));
  }

  if (action === 'rename') {
    return new ModalBuilder()
      .setCustomId('emoji_rename_modal')
      .setTitle('Rename Emoji')
      .addComponents(
        textField('emoji_target', 'Nama, ID, atau mention', 'Contoh: wave atau <:wave:id>'),
        textField('emoji_new_name', 'Nama baru', '2-32 huruf, angka, atau underscore', { maxLength: 32 }),
      );
  }

  if (action.startsWith('zipselect:')) {
    const token = action.slice('zipselect:'.length);
    return new ModalBuilder()
      .setCustomId(`emoji_zip_selection_modal:${token}`)
      .setTitle('Pilih Emoji dari ZIP')
      .addComponents(textField(
        'emoji_zip_indexes',
        'Nomor file yang diunggah',
        'Contoh: 1, 3, 5',
        { style: TextInputStyle.Paragraph, maxLength: 500 },
      ));
  }

  const upload = new FileUploadBuilder()
    .setCustomId(action === 'zip' ? 'emoji_zip' : 'emoji_files')
    .setMinValues(1)
    .setMaxValues(action === 'zip' ? 1 : 10)
    .setRequired(true);
  const uploadLabel = new LabelBuilder()
    .setLabel(action === 'zip' ? 'File ZIP' : 'File emoji')
    .setDescription(action === 'zip'
      ? 'ZIP maksimal 16 MB, berisi PNG, JPG, GIF, atau WEBP.'
      : 'Pilih 1-10 file gambar, masing-masing maksimal 256 KB.')
    .setFileUploadComponent(upload);
  return new ModalBuilder()
    .setCustomId(action === 'zip' ? 'emoji_zip_modal' : 'emoji_upload_modal')
    .setTitle(action === 'zip' ? 'Upload ZIP' : 'Upload Emoji')
    .addLabelComponents(uploadLabel);
}

function createCancelPayload() {
  return {
    content: 'Copy emoji dibatalkan.',
    embeds: [],
    components: [],
    files: [],
  };
}

const handlers = [
  {
    name: 'emoji_manager',
    async execute(interaction, _client, args) {
      try {
        await assertEmojiManagerAccess(interaction);
        const action = args[0];
        if (action === 'list') return runEmojiList(interaction);
        if (!['copy', 'upload', 'zip', 'delete', 'rename'].includes(action)) {
          throw new Error('Tombol Emoji Manager tidak dikenal.');
        }
        await interaction.showModal(makeModal(action));
      } catch (error) {
        await reportEmojiError(interaction, error);
      }
    },
  },
  {
    name: 'emoji_copy_upload',
    async execute(interaction, _client, args) {
      try {
        await assertEmojiManagerAccess(interaction);
        const items = consumePendingCopy(args[0], interaction.guildId, interaction.user.id);
        if (!items) throw new Error('Preview sudah kedaluwarsa atau bukan milikmu. Jalankan copy lagi.');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await interaction.message.edit({ components: [] }).catch(() => {});
        await uploadEmojiBatch(interaction, items);
      } catch (error) {
        await reportEmojiError(interaction, error);
      }
    },
  },
  {
    name: 'emoji_copy_cancel',
    async execute(interaction, _client, args) {
      if (!cancelPendingCopy(args[0], interaction.guildId, interaction.user.id)) {
        return interaction.reply({
          content: 'Preview ini bukan milikmu atau sudah kedaluwarsa.',
          flags: MessageFlags.Ephemeral,
        });
      }
      await interaction.update(createCancelPayload());
    },
  },
  {
    name: 'emoji_zip_upload',
    async execute(interaction, _client, args) {
      return runEmojiZipAll(interaction, args[0]);
    },
  },
  {
    name: 'emoji_zip_select',
    async execute(interaction, _client, args) {
      try {
        await assertEmojiManagerAccess(interaction);
        await interaction.showModal(makeModal(`zipselect:${args[0]}`));
      } catch (error) {
        await reportEmojiError(interaction, error);
      }
    },
  },
  {
    name: 'emoji_zip_cancel',
    async execute(interaction, _client, args) {
      if (!cancelPendingBatch(args[0], interaction.guildId, interaction.user.id)) {
        return interaction.reply({
          content: 'Preview ZIP ini bukan milikmu atau sudah kedaluwarsa.',
          flags: MessageFlags.Ephemeral,
        });
      }
      await interaction.update(createCancelPayload());
    },
  },
  {
    name: 'emoji_list_page',
    async execute(interaction, _client, args) {
      try {
        await assertEmojiManagerAccess(interaction);
        const emojis = await listGuildEmojis(interaction.guild);
        const { flags: _flags, ...payload } = createEmojiListPayload(emojis, Number(args[0]) || 0);
        await interaction.update(payload);
      } catch (error) {
        await reportEmojiError(interaction, error);
      }
    },
  },
];

export default handlers;
