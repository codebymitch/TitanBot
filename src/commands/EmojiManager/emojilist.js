import { createEmojiCommandData } from '../../utils/emojiManagerUi.js';
import { runEmojiList } from '../../services/emojiManagerActions.js';

export default {
  data: createEmojiCommandData('emojilist', 'Show custom emojis in this server'),
  async execute(interaction) {
    await runEmojiList(interaction);
  },
};
