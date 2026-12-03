import { createEmojiCommandData } from '../../utils/emojiManagerUi.js';
import { showEmojiCopyPreview } from '../../services/emojiManagerActions.js';

export default {
  data: createEmojiCommandData('emojicopy', 'Preview and copy one or more custom emojis')
    .addStringOption((option) => option
      .setName('sources')
      .setDescription('Emoji mention, ID, or HTTPS image URL; separate multiple sources with spaces')
      .setMaxLength(1000)
      .setRequired(true))
    .addStringOption((option) => option
      .setName('name')
      .setDescription('Optional new name for a single copied emoji')
      .setMaxLength(32)
      .setRequired(false)),

  async execute(interaction) {
    await showEmojiCopyPreview(
      interaction,
      interaction.options.getString('sources'),
      interaction.options.getString('name'),
    );
  },
};
