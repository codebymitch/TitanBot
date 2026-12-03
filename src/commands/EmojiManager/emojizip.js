import { createEmojiCommandData } from '../../utils/emojiManagerUi.js';
import { runEmojiZipUpload } from '../../services/emojiManagerActions.js';

export default {
  data: createEmojiCommandData('emojizip', 'Upload emoji images from a ZIP archive')
    .addAttachmentOption((option) => option
      .setName('file')
      .setDescription('ZIP archive containing PNG, JPG, GIF, or WEBP files')
      .setRequired(false))
    .addStringOption((option) => option
      .setName('url')
      .setDescription('Optional HTTPS URL of the ZIP archive')
      .setMaxLength(1000)
      .setRequired(false)),

  async execute(interaction) {
    await runEmojiZipUpload(interaction);
  },
};
