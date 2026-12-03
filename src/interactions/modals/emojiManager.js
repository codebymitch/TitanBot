import {
  runEmojiCopyModal,
  runEmojiDeleteModal,
  runEmojiRenameModal,
  runEmojiUploadModal,
  runEmojiZipModal,
  runEmojiZipSelectionModal,
} from '../../services/emojiManagerActions.js';

export default [
  { name: 'emoji_copy_modal', execute: runEmojiCopyModal },
  { name: 'emoji_upload_modal', execute: runEmojiUploadModal },
  { name: 'emoji_zip_modal', execute: runEmojiZipModal },
  {
    name: 'emoji_zip_selection_modal',
    execute(interaction, _client, args) {
      return runEmojiZipSelectionModal(interaction, args[0]);
    },
  },
  { name: 'emoji_delete_modal', execute: runEmojiDeleteModal },
  { name: 'emoji_rename_modal', execute: runEmojiRenameModal },
];
