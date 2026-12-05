import { createEmojiCommandData } from '../../utils/emojiManagerUi.js';
import { runEmojiDashboard } from '../../services/emojiManagerActions.js';

export default {
  data: createEmojiCommandData('emojimanager', 'Open the interactive Emoji Manager dashboard'),
  async execute(interaction) {
    await runEmojiDashboard(interaction);
  },
};
