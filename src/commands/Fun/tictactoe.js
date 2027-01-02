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

const EMPTY = null;
const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];
const INACTIVITY_MS = 60_000;
const MAX_GAME_MS = 5 * 60_000;

function checkWinner(board) {
  for (const [a, b, c] of WIN_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line: [a, b, c] };
    }
  }
  return null;
}

function isDraw(board) {
  return board.every((cell) => cell !== EMPTY);
}

function pickAiMove(board) {
  // 1. Win if possible
  for (let i = 0; i < 9; i++) {
    if (board[i] === EMPTY) {
      board[i] = 'O';
      if (checkWinner(board)?.winner === 'O') {
        board[i] = EMPTY;
        return i;
      }
      board[i] = EMPTY;
    }
  }
  // 2. Block player win
  for (let i = 0; i < 9; i++) {
    if (board[i] === EMPTY) {
      board[i] = 'X';
      if (checkWinner(board)?.winner === 'X') {
        board[i] = EMPTY;
        return i;
      }
      board[i] = EMPTY;
    }
  }
  // 3. Center, then corners, then edges
  const preference = [4, 0, 2, 6, 8, 1, 3, 5, 7].filter((idx) => board[idx] === EMPTY);
  return preference[0] ?? -1;
}

function buildBoardRows(board, winningLine = [], disabled = false) {
  const winSet = new Set(winningLine);
  const rows = [];
  for (let r = 0; r < 3; r++) {
    const row = new ActionRowBuilder();
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c;
      const cell = board[idx];
      let style = ButtonStyle.Secondary;
      let emoji = '⬜';
      if (cell === 'X') {
        style = winSet.has(idx) ? ButtonStyle.Success : ButtonStyle.Primary;
        emoji = '❌';
      } else if (cell === 'O') {
        style = winSet.has(idx) ? ButtonStyle.Success : ButtonStyle.Danger;
        emoji = '⭕';
      }

      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`game_ttt_${idx}`)
          .setEmoji(emoji)
          .setStyle(style)
          .setDisabled(disabled || cell !== EMPTY),
      );
    }
    rows.push(row);
  }
  return rows;
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('tictactoe')
    .setDescription('Play Tic-Tac-Toe solo against Fallen Angel or against another user.')
    .addUserOption((option) =>
      option
        .setName('opponent')
        .setDescription('Optional user to challenge (omit to play against Fallen Angel).')
        .setRequired(false),
    ),
  category: 'Fun',

  async execute(interaction) {
    const challenger = interaction.user;
    const opponent = interaction.options.getUser('opponent');

    if (opponent) {
      if (opponent.id === challenger.id) {
        return await interaction.reply({
          embeds: [
            createGameEmbed({
              title: '❌⭕ Tic-Tac-Toe — Invalid Challenge',
              description: `**${challenger.username}**, you cannot challenge yourself! Omit \`opponent\` to play solo against Fallen Angel.`,
              color: 'warning',
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }
      if (opponent.bot) {
        return await interaction.reply({
          embeds: [
            createGameEmbed({
              title: '❌⭕ Tic-Tac-Toe — Invalid Opponent',
              description: 'You cannot challenge a bot! Omit `opponent` to play against Fallen Angel.',
              color: 'warning',
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }
    }

    const vsAi = !opponent;
    let board = Array(9).fill(EMPTY);
    let currentMark = 'X';
    let finished = false;
    let lastRows = buildBoardRows(board);

    const p1Label = `❌ **${challenger.username}**`;
    const p2Label = vsAi ? '⭕ **Fallen Angel (AI)**' : `⭕ **${opponent.username}**`;

    const buildEmbed = (statusLine, color = 'primary', footer = 'Click a tile to play · 60s inactivity timeout') =>
      createGameEmbed({
        title: '❌⭕ Tic-Tac-Toe',
        description: `${p1Label} vs ${p2Label}\n\n${statusLine}`,
        color,
        footer,
      });

    const message = await sendInitialGameMessage(interaction, {
      embeds: [buildEmbed(`Turn: ❌ <@${challenger.id}>`)],
      components: lastRows,
    });

    if (!message?.createMessageComponentCollector) {
      board = null;
      return;
    }

    const collector = message.createMessageComponentCollector({
      filter: (i) => i.customId.startsWith('game_ttt_'),
      idle: INACTIVITY_MS,
      time: MAX_GAME_MS,
    });

    collector.on('collect', async (i) => {
      try {
        if (finished || !board) return;

        if (i.user.id !== challenger.id && (vsAi || i.user.id !== opponent.id)) {
          await i.reply({
            content: 'This Tic-Tac-Toe board belongs to other players! Start your own with `/tictactoe`.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const expectedUserId = currentMark === 'X' ? challenger.id : opponent?.id;
        if (i.user.id !== expectedUserId) {
          await i.reply({
            content: `Wait for your turn! It is **${currentMark === 'X' ? challenger.username : opponent.username}**'s move.`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const idx = Number.parseInt(i.customId.slice('game_ttt_'.length), 10);
        if (!Number.isInteger(idx) || idx < 0 || idx >= 9 || board[idx] !== EMPTY) {
          await i.deferUpdate().catch(() => {});
          return;
        }

        board[idx] = currentMark;

        const winResult = checkWinner(board);
        if (winResult) {
          finished = true;
          lastRows = buildBoardRows(board, winResult.line, true);
          const winnerName = currentMark === 'X' ? challenger.username : opponent.username;
          await i.update({
            embeds: [buildEmbed(`🏆 ${currentMark === 'X' ? '❌' : '⭕'} **${winnerName}** wins!`, 'success', 'Game Over')],
            components: lastRows,
          });
          collector.stop('win');
          return;
        }

        if (isDraw(board)) {
          finished = true;
          lastRows = buildBoardRows(board, [], true);
          await i.update({
            embeds: [buildEmbed('🤝 **Draw!** Nobody got 3 in a row.', 'warning', 'Game Over')],
            components: lastRows,
          });
          collector.stop('draw');
          return;
        }

        if (vsAi) {
          const aiIdx = pickAiMove(board);
          if (aiIdx !== -1) {
            board[aiIdx] = 'O';
          }

          const aiWin = checkWinner(board);
          if (aiWin) {
            finished = true;
            lastRows = buildBoardRows(board, aiWin.line, true);
            await i.update({
              embeds: [buildEmbed('💀 ⭕ **Fallen Angel** wins!', 'error', 'Game Over')],
              components: lastRows,
            });
            collector.stop('ai_win');
            return;
          }

          if (isDraw(board)) {
            finished = true;
            lastRows = buildBoardRows(board, [], true);
            await i.update({
              embeds: [buildEmbed('🤝 **Draw!** Well played.', 'warning', 'Game Over')],
              components: lastRows,
            });
            collector.stop('draw');
            return;
          }

          lastRows = buildBoardRows(board);
          await i.update({
            embeds: [buildEmbed(`Your turn: ❌ <@${challenger.id}>`)],
            components: lastRows,
          });
          return;
        }

        currentMark = currentMark === 'X' ? 'O' : 'X';
        const nextId = currentMark === 'X' ? challenger.id : opponent.id;
        lastRows = buildBoardRows(board);
        await i.update({
          embeds: [buildEmbed(`Turn: ${currentMark === 'X' ? '❌' : '⭕'} <@${nextId}>`)],
          components: lastRows,
        });
      } catch {
        // Ignore transient interaction race errors
      }
    });

    collector.on('end', async () => {
      if (!finished && board) {
        await safeCleanupEdit(message, interaction, {
          embeds: [buildEmbed('⏱️ Game ended due to inactivity.', 'secondary', 'Game Closed')],
          components: disableRows(lastRows),
        });
      }
      collector.removeAllListeners();
      board = null;
      lastRows = null;
    });
  },
};
