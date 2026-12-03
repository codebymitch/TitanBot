import { createEmojiCommandData } from '../../utils/emojiManagerUi.js';
import { runEmojiUpload } from '../../services/emojiManagerActions.js';

let data = createEmojiCommandData('emojiupload', 'Upload multiple emoji image files')
  .addStringOption((option) => option
    .setName('urls')
    .setDescription('Optional HTTPS image URLs separated by spaces or commas')
    .setMaxLength(1000)
    .setRequired(false));

for (let index = 1; index <= 10; index += 1) {
  data.addAttachmentOption((option) => option
    .setName(`file${index}`)
    .setDescription(`Image file ${index} (PNG, JPG, GIF, or WEBP)`)
    .setRequired(false));
}

export default {
  data,
  async execute(interaction) {
    await runEmojiUpload(
      interaction,
      Array.from({ length: 10 }, (_, index) => `file${index + 1}`),
    );
  },
};
