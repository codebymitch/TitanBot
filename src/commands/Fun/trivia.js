import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  SlashCommandBuilder,
} from 'discord.js';
import {
  createGameEmbed,
  disableRows,
  safeCleanupEdit,
  sendInitialGameMessage,
} from './modules/gameUtils.js';
import { TRIVIA_QUESTIONS } from './modules/triviaQuestions.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const QUESTION_TIMEOUT_MS = 30_000;
const MAX_SESSION_MS = 5 * 60_000;

function pickQuestion(category, usedIndices) {
  const candidates = TRIVIA_QUESTIONS
    .map((item, idx) => ({ item, idx }))
    .filter(({ item, idx }) => {
      if (category && category !== 'All' && item.category !== category) return false;
      return !usedIndices.has(idx);
    });

  const pool =
    candidates.length > 0
      ? candidates
      : TRIVIA_QUESTIONS.map((item, idx) => ({ item, idx })).filter(
          ({ item }) => !category || category === 'All' || item.category === category,
        );

  if (candidates.length === 0) {
    usedIndices.clear();
  }

  const chosen = pool[Math.floor(Math.random() * pool.length)];
  usedIndices.add(chosen.idx);
  return chosen.item;
}

function buildOptionRows(question, selectedIndex = null, showNext = false) {
  const answerRow = new ActionRowBuilder();
  const revealed = selectedIndex !== null;

  for (let i = 0; i < question.options.length; i++) {
    let style = ButtonStyle.Primary;
    if (revealed) {
      if (i === question.answer) {
        style = ButtonStyle.Success;
      } else if (i === selectedIndex) {
        style = ButtonStyle.Danger;
      } else {
        style = ButtonStyle.Secondary;
      }
    }

    answerRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`game_triv_${i}`)
        .setLabel(`${LETTERS[i]}. ${question.options[i]}`.slice(0, 80))
        .setStyle(style)
        .setDisabled(revealed),
    );
  }

  if (!showNext) {
    return [answerRow];
  }

  const nextRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('game_triv_next')
      .setLabel('Next Question')
      .setEmoji('➡️')
      .setStyle(ButtonStyle.Primary),
  );
  return [answerRow, nextRow];
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('trivia')
    .setDescription('Test your knowledge with interactive multiple-choice trivia questions.')
    .addStringOption((option) =>
      option
        .setName('category')
        .setDescription('Choose a trivia category (default: All)')
        .setRequired(false)
        .addChoices(
          { name: 'All Categories', value: 'All' },
          { name: 'General Knowledge', value: 'General' },
          { name: 'Science', value: 'Science' },
          { name: 'Gaming', value: 'Gaming' },
          { name: 'History', value: 'History' },
          { name: 'Geography', value: 'Geography' },
        ),
    ),
  category: 'Fun',

  async execute(interaction) {
    const category = interaction.options.getString('category') || 'All';
    const usedIndices = new Set();
    let currentQuestion = pickQuestion(category, usedIndices);
    let answered = false;
    let correctCount = 0;
    let totalCount = 0;
    let streak = 0;
    let lastRows = buildOptionRows(currentQuestion, null, false);

    const buildQuestionEmbed = (statusText = 'Pick the correct answer below!', color = 'primary') =>
      createGameEmbed({
        title: `🧠 Trivia — ${currentQuestion.category}`,
        description: `**${currentQuestion.q}**\n\n${statusText}\n\n**Score:** ${correctCount}/${totalCount} · **Streak:** ${streak}`,
        color,
        footer: '30s inactivity timeout',
      });

    const message = await sendInitialGameMessage(interaction, {
      embeds: [buildQuestionEmbed()],
      components: lastRows,
    });

    if (!message?.createMessageComponentCollector) {
      return;
    }

    const collector = message.createMessageComponentCollector({
      filter: (i) => i.customId.startsWith('game_triv_'),
      idle: QUESTION_TIMEOUT_MS,
      time: MAX_SESSION_MS,
    });

    collector.on('collect', async (i) => {
      try {
        if (i.user.id !== interaction.user.id) {
          await i.reply({
            content: 'Run `/trivia` to start your own trivia session!',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (i.customId === 'game_triv_next') {
          currentQuestion = pickQuestion(category, usedIndices);
          answered = false;
          lastRows = buildOptionRows(currentQuestion, null, false);
          await i.update({
            embeds: [buildQuestionEmbed()],
            components: lastRows,
          });
          return;
        }

        if (answered) {
          await i.deferUpdate().catch(() => {});
          return;
        }

        const picked = Number.parseInt(i.customId.slice('game_triv_'.length), 10);
        if (!Number.isInteger(picked) || picked < 0 || picked >= currentQuestion.options.length) {
          return;
        }

        answered = true;
        totalCount += 1;
        const isCorrect = picked === currentQuestion.answer;
        if (isCorrect) {
          correctCount += 1;
          streak += 1;
        } else {
          streak = 0;
        }

        const correctLabel = `${LETTERS[currentQuestion.answer]}. ${currentQuestion.options[currentQuestion.answer]}`;
        lastRows = buildOptionRows(currentQuestion, picked, true);

        await i.update({
          embeds: [
            buildQuestionEmbed(
              isCorrect
                ? `✅ **Correct!** (${correctLabel})`
                : `❌ **Incorrect!** The right answer was **${correctLabel}**.`,
              isCorrect ? 'success' : 'error',
            ),
          ],
          components: lastRows,
        });
      } catch {
        // Ignore transient interaction race errors
      }
    });

    collector.on('end', async () => {
      await safeCleanupEdit(message, interaction, {
        embeds: [
          createGameEmbed({
            title: `🧠 Trivia — Session Ended`,
            description: `Final Score: **${correctCount}/${totalCount}**`,
            color: 'secondary',
            footer: 'Session Closed',
          }),
        ],
        components: disableRows(lastRows),
      });
      collector.removeAllListeners();
      usedIndices.clear();
      lastRows = null;
    });
  },
};
