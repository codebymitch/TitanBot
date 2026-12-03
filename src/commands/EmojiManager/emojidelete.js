import { createEmojiCommandData } from '../../utils/emojiManagerUi.js';
import { runEmojiDelete } from '../../services/emojiManagerActions.js';

export default {
  data: createEmojiCommandData('emojidelete', 'Delete one or more custom emojis')
    .addStringOption((option) => option
      .setName('emojis')
      .setDescription('Emoji names, IDs, or mentions separated by spaces or commas')
      .setMaxLength(1000)
      .setRequired(true)),

  async execute(interaction) {
    await runEmojiDelete(interaction, interaction.options.getString('emojis'));
  },
};
