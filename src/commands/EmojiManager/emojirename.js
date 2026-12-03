import { createEmojiCommandData } from '../../utils/emojiManagerUi.js';
import { runEmojiRename } from '../../services/emojiManagerActions.js';

export default {
  data: createEmojiCommandData('emojirename', 'Rename a custom emoji in this server')
    .addStringOption((option) => option
      .setName('emoji')
      .setDescription('Emoji name, ID, or mention')
      .setMaxLength(100)
      .setRequired(true))
    .addStringOption((option) => option
      .setName('name')
      .setDescription('New emoji name')
      .setMaxLength(32)
      .setRequired(true)),

  async execute(interaction) {
    await runEmojiRename(
      interaction,
      interaction.options.getString('emoji'),
      interaction.options.getString('name'),
    );
  },
};
