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
import { getEconomyData, incrementEconomyStat, setEconomyData, toDiscordTimestamp } from '../../utils/economy.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const QUESTION_TIMEOUT_MS = 30_000;
const MAX_SESSION_MS = 5 * 60_000;
const PARTY_LOBBY_WAIT_MS = 20_000;
const PARTY_ROUND_TIME_MS = 15_000;
const PARTY_TOTAL_ROUNDS = 5;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

function buildOptionRows(question, { prefix = 'game_triv', selectedIndex = null, showNext = false, revealOnly = false } = {}) {
  const answerRow = new ActionRowBuilder();
  const revealed = revealOnly || selectedIndex !== null;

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
        .setCustomId(`${prefix}_${i}`)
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

function formatScoreboardLines(playersMap) {
  const sorted = [...playersMap.values()].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.correct - a.correct;
  });

  if (sorted.length === 0) return 'No players joined.';
  const medals = ['🥇', '🥈', '🥉'];
  return sorted
    .slice(0, 10)
    .map((p, idx) => `${medals[idx] || `\`#${idx + 1}\``} **${p.username}** — **${p.score} pts** (${p.correct} ✅)`)
    .join('\n');
}

async function runSoloTrivia(interaction, category) {
  const usedIndices = new Set();
  let currentQuestion = pickQuestion(category, usedIndices);
  let answered = false;
  let correctCount = 0;
  let totalCount = 0;
  let streak = 0;
  let lastRows = buildOptionRows(currentQuestion);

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
        lastRows = buildOptionRows(currentQuestion);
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
      lastRows = buildOptionRows(currentQuestion, { selectedIndex: picked, showNext: true });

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
          title: '🧠 Trivia — Session Ended',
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
}

async function runPartyLobbyTrivia(interaction, client, category) {
  const players = new Map([
    [
      interaction.user.id,
      { id: interaction.user.id, username: interaction.user.username, score: 0, correct: 0 },
    ],
  ]);

  const lobbyEndsAt = Date.now() + PARTY_LOBBY_WAIT_MS;

  const buildLobbyRow = () =>
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('game_triv_join')
        .setLabel(`Join Lobby (${players.size})`)
        .setEmoji('🎟️')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId('game_triv_start')
        .setLabel('Start Now')
        .setEmoji('🚀')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId('game_triv_cancel')
        .setLabel('Cancel')
        .setStyle(ButtonStyle.Danger),
    );

  const buildLobbyEmbed = () => {
    const roster = [...players.values()].map((p) => `• **${p.username}**`).join('\n');
    return createGameEmbed({
      title: `🎲 Party Trivia Lobby — ${category}`,
      description: [
        `Hosted by ${interaction.user} · **${PARTY_TOTAL_ROUNDS} rapid-fire timed rounds!**`,
        `Auto-starts ${toDiscordTimestamp(lobbyEndsAt, 'R')} (or click **Start Now**).`,
        '',
        `**Players (${players.size})**`,
        roster,
      ].join('\n'),
      color: 0x8B5CF6,
      footer: 'Click Join Lobby below to enter before Round 1 begins!',
    });
  };

  const message = await sendInitialGameMessage(interaction, {
    embeds: [buildLobbyEmbed()],
    components: [buildLobbyRow()],
  });

  if (!message?.createMessageComponentCollector) return;

  const lobbyDecision = await new Promise((resolve) => {
    const lobbyCollector = message.createMessageComponentCollector({
      filter: (i) =>
        i.customId === 'game_triv_join' ||
        i.customId === 'game_triv_start' ||
        i.customId === 'game_triv_cancel',
      time: PARTY_LOBBY_WAIT_MS,
    });

    lobbyCollector.on('collect', async (i) => {
      try {
        if (i.customId === 'game_triv_join') {
          if (players.has(i.user.id)) {
            await i.reply({
              content: 'You are already in this Trivia Party lobby!',
              flags: MessageFlags.Ephemeral,
            }).catch(() => null);
            return;
          }
          players.set(i.user.id, {
            id: i.user.id,
            username: i.user.username,
            score: 0,
            correct: 0,
          });
          await i.update({
            embeds: [buildLobbyEmbed()],
            components: [buildLobbyRow()],
          }).catch(() => null);
          return;
        }

        if (i.user.id !== interaction.user.id) {
          await i.reply({
            content: `Only the host (**${interaction.user.username}**) can start or cancel early.`,
            flags: MessageFlags.Ephemeral,
          }).catch(() => null);
          return;
        }

        if (i.customId === 'game_triv_cancel') {
          await i.update({
            embeds: [
              createGameEmbed({
                title: '❌ Party Trivia Cancelled',
                description: 'The host cancelled the lobby before Round 1.',
                color: 'error',
              }),
            ],
            components: [],
          }).catch(() => null);
          lobbyCollector.stop('cancelled');
          return;
        }

        if (i.customId === 'game_triv_start') {
          await i.deferUpdate().catch(() => null);
          lobbyCollector.stop('start');
        }
      } catch {
        // Ignore transient errors
      }
    });

    lobbyCollector.on('end', (_c, reason) => {
      lobbyCollector.removeAllListeners();
      resolve(reason);
    });
  });

  if (lobbyDecision === 'cancelled') return;

  const usedIndices = new Set();

  for (let round = 1; round <= PARTY_TOTAL_ROUNDS; round++) {
    const question = pickQuestion(category, usedIndices);
    const roundPrefix = `game_triv_r${round}`;
    const roundEndsAt = Date.now() + PARTY_ROUND_TIME_MS;
    const roundStartMs = Date.now();
    const answers = new Map(); // userId -> { picked, elapsedMs }
    const rows = buildOptionRows(question, { prefix: roundPrefix });

    const buildRoundEmbed = () =>
      createGameEmbed({
        title: `🎲 Party Trivia — Round ${round}/${PARTY_TOTAL_ROUNDS} (${question.category})`,
        description: [
          `**${question.q}**`,
          '',
          `⏱️ **Time:** ${toDiscordTimestamp(roundEndsAt, 'R')} · **Locked In:** ${answers.size}/${players.size}`,
        ].join('\n'),
        fields: [
          {
            name: '📊 Live Scoreboard',
            value: formatScoreboardLines(players),
            inline: false,
          },
        ],
        color: 0x06B6D4,
        footer: 'Faster correct answers earn bonus speed points!',
      });

    await safeCleanupEdit(message, interaction, {
      embeds: [buildRoundEmbed()],
      components: rows,
    });

    await new Promise((resolve) => {
      const roundCollector = message.createMessageComponentCollector({
        filter: (i) => i.customId.startsWith(`${roundPrefix}_`),
        time: PARTY_ROUND_TIME_MS,
      });

      roundCollector.on('collect', async (i) => {
        try {
          if (!players.has(i.user.id)) {
            await i.reply({
              content: 'You were not in the lobby for this match. Join the next `/trivia` party!',
              flags: MessageFlags.Ephemeral,
            }).catch(() => null);
            return;
          }

          if (answers.has(i.user.id)) {
            await i.reply({
              content: 'Your answer is already locked in for this round!',
              flags: MessageFlags.Ephemeral,
            }).catch(() => null);
            return;
          }

          const picked = Number.parseInt(i.customId.slice(`${roundPrefix}_`.length), 10);
          if (!Number.isInteger(picked) || picked < 0 || picked >= question.options.length) return;

          answers.set(i.user.id, { picked, elapsedMs: Date.now() - roundStartMs });

          await i.update({
            embeds: [buildRoundEmbed()],
            components: rows,
          }).catch(() => null);

          if (answers.size >= players.size) {
            roundCollector.stop('all_answered');
          }
        } catch {
          // Ignore transient errors
        }
      });

      roundCollector.on('end', () => {
        roundCollector.removeAllListeners();
        resolve();
      });
    });

    // Score this round
    const roundWinners = [];
    for (const [uid, ans] of answers.entries()) {
      if (ans.picked === question.answer) {
        const player = players.get(uid);
        const speedBonus = Math.max(10, Math.round(((PARTY_ROUND_TIME_MS - ans.elapsedMs) / PARTY_ROUND_TIME_MS) * 50));
        const pts = 100 + speedBonus;
        player.score += pts;
        player.correct += 1;
        roundWinners.push(`**${player.username}** (+${pts})`);
      }
    }

    const correctLabel = `${LETTERS[question.answer]}. ${question.options[question.answer]}`;
    const revealedRows = buildOptionRows(question, { prefix: roundPrefix, revealOnly: true });

    await safeCleanupEdit(message, interaction, {
      embeds: [
        createGameEmbed({
          title: `📝 Round ${round}/${PARTY_TOTAL_ROUNDS} Results`,
          description: [
            `**${question.q}**`,
            `✅ **Correct Answer:** **${correctLabel}**`,
            roundWinners.length > 0
              ? `🎯 **Points Earned:** ${roundWinners.join(' · ')}`
              : '😅 Nobody got this one!',
          ].join('\n'),
          fields: [
            {
              name: round < PARTY_TOTAL_ROUNDS ? '📊 Live Scoreboard (Next round in 3s...)' : '📊 Final Scoreboard',
              value: formatScoreboardLines(players),
              inline: false,
            },
          ],
          color: roundWinners.length > 0 ? 'success' : 'warning',
        }),
      ],
      components: disableRows(revealedRows),
    });

    if (round < PARTY_TOTAL_ROUNDS) {
      await sleep(3200);
    }
  }

  // Final Podium & optional champion coin reward
  const standings = [...players.values()].sort((a, b) => b.score - a.score || b.correct - a.correct);
  const champion = standings[0];
  let coinNote = '';
  if (interaction.guildId && champion && champion.score > 0 && players.size >= 2) {
    try {
      const winnerData = await getEconomyData(client, interaction.guildId, champion.id);
      winnerData.wallet = (winnerData.wallet || 0) + 200;
      incrementEconomyStat(winnerData, 'triviaWins', 1);
      await setEconomyData(client, interaction.guildId, champion.id, winnerData);
      coinNote = `\n🏆 **Party Champion Bonus:** **${champion.username}** earned **+200 Coins**!`;
    } catch {
      // Ignore DB bonus error
    }
  }

  await safeCleanupEdit(message, interaction, {
    embeds: [
      createGameEmbed({
        title: '🏆 Party Trivia Complete — Final Podium',
        description: [
          champion && champion.score > 0
            ? `🎉 Congratulations to **${champion.username}** with **${champion.score} points**!`
            : 'Match complete! Run `/trivia` to start another party lobby.',
          coinNote,
        ].filter(Boolean).join('\n'),
        fields: [
          {
            name: '🏅 Final Standings',
            value: formatScoreboardLines(players),
            inline: false,
          },
        ],
        color: 0x10B981,
        footer: `${PARTY_TOTAL_ROUNDS} Rounds Finished · Thanks for playing!`,
      }),
    ],
    components: [],
  });
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('trivia')
    .setDescription('Host a 5-round live Party Trivia lobby or play solo trivia!')
    .addStringOption((option) =>
      option
        .setName('mode')
        .setDescription('Play a multi-player Party Lobby or Solo practice (default: Party Lobby)')
        .setRequired(false)
        .addChoices(
          { name: 'Party Lobby (5 Timed Rounds + Scoreboard)', value: 'party' },
          { name: 'Solo Practice (Endless)', value: 'solo' },
        ),
    )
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

  async execute(interaction, _config, client) {
    const mode = interaction.options.getString('mode') || 'party';
    const category = interaction.options.getString('category') || 'All';

    if (mode === 'solo') {
      await runSoloTrivia(interaction, category);
    } else {
      await runPartyLobbyTrivia(interaction, client, category);
    }
  },
};
