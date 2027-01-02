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

const ROWS = 6;
const COLS = 7;
const EMPTY = '⚫';
const PLAYER_ONE_DISC = '🔴';
const PLAYER_TWO_DISC = '🟡';
const INACTIVITY_MS = 60_000;
const MAX_GAME_MS = 10 * 60_000;
const COLUMN_HEADERS = '1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣';

function createBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(EMPTY));
}

function findDropRow(board, col) {
  for (let row = ROWS - 1; row >= 0; row--) {
    if (board[row][col] === EMPTY) {
      return row;
    }
  }
  return -1;
}

function isBoardFull(board) {
  return board[0].every((cell) => cell !== EMPTY);
}

function checkWin(board, row, col, disc) {
  const directions = [
    [0, 1],  // horizontal
    [1, 0],  // vertical
    [1, 1],  // diagonal down-right
    [1, -1], // diagonal down-left
  ];

  for (const [dr, dc] of directions) {
    let count = 1;

    for (let step = 1; step < 4; step++) {
      const r = row + dr * step;
      const c = col + dc * step;
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS || board[r][c] !== disc) break;
      count++;
    }

    for (let step = 1; step < 4; step++) {
      const r = row - dr * step;
      const c = col - dc * step;
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS || board[r][c] !== disc) break;
      count++;
    }

    if (count >= 4) {
      return true;
    }
  }

  return false;
}

function renderBoard(board) {
  const rowsText = board.map((row) => row.join('')).join('\n');
  return `${COLUMN_HEADERS}\n${rowsText}`;
}

function buildColumnRows(board, disabled = false) {
  const row1 = new ActionRowBuilder();
  const row2 = new ActionRowBuilder();

  for (let col = 0; col < COLS; col++) {
    const isFull = board ? board[0][col] !== EMPTY : true;
    const btn = new ButtonBuilder()
      .setCustomId(`game_c4_col_${col}`)
      .setLabel(String(col + 1))
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled || isFull);

    if (col < 4) {
      row1.addComponents(btn);
    } else {
      row2.addComponents(btn);
    }
  }

  return [row1, row2];
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('connect4')
    .setDescription('Play an interactive game of Connect 4 against another user.')
    .addUserOption((option) =>
      option
        .setName('opponent')
        .setDescription('The user you want to challenge.')
        .setRequired(true),
    ),
  category: 'Fun',

  async execute(interaction) {
    const challenger = interaction.user;
    const opponent = interaction.options.getUser('opponent');

    if (!opponent) {
      return await interaction.reply({
        embeds: [
          createGameEmbed({
            title: '🔴 Connect 4 — Missing Opponent',
            description: 'Please choose an opponent to challenge.',
            color: 'warning',
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (opponent.id === challenger.id) {
      return await interaction.reply({
        embeds: [
          createGameEmbed({
            title: '🔴 Connect 4 — Invalid Challenge',
            description: `**${challenger.username}**, you cannot challenge yourself! Pick another player.`,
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
            title: '🔴 Connect 4 — Invalid Opponent',
            description: 'You cannot challenge a bot! Challenge a human player instead.',
            color: 'warning',
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    let board = createBoard();
    const players = [
      { user: challenger, disc: PLAYER_ONE_DISC },
      { user: opponent, disc: PLAYER_TWO_DISC },
    ];
    let turnIndex = 0;
    let finished = false;
    let lastRows = buildColumnRows(board);

    const buildStatusEmbed = (statusLine, color = 'primary', footerText = 'Buttons disable after 60s of inactivity.') =>
      createGameEmbed({
        title: '🔴🟡 Connect 4',
        description: `${PLAYER_ONE_DISC} **${challenger.username}** vs ${PLAYER_TWO_DISC} **${opponent.username}**\n\n${statusLine}\n\n${renderBoard(board)}`,
        color,
        footer: footerText,
      });

    const message = await sendInitialGameMessage(interaction, {
      embeds: [buildStatusEmbed(`Turn: ${players[0].disc} <@${players[0].user.id}>`)],
      components: lastRows,
    });

    if (!message?.createMessageComponentCollector) {
      board = null;
      return;
    }

    const collector = message.createMessageComponentCollector({
      filter: (i) => i.customId.startsWith('game_c4_col_'),
      idle: INACTIVITY_MS,
      time: MAX_GAME_MS,
    });

    collector.on('collect', async (i) => {
      try {
        if (finished || !board) return;

        if (i.user.id !== challenger.id && i.user.id !== opponent.id) {
          await i.reply({
            content: 'This Connect 4 match is between other players!',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const activePlayer = players[turnIndex];
        if (i.user.id !== activePlayer.user.id) {
          await i.reply({
            content: `It is currently ${activePlayer.disc} **${activePlayer.user.username}**'s turn!`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const col = Number.parseInt(i.customId.slice('game_c4_col_'.length), 10);
        if (!Number.isInteger(col) || col < 0 || col >= COLS) return;

        const row = findDropRow(board, col);
        if (row === -1) {
          await i.reply({
            content: `Column **${col + 1}** is already full! Pick another column.`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        board[row][col] = activePlayer.disc;

        if (checkWin(board, row, col, activePlayer.disc)) {
          finished = true;
          lastRows = buildColumnRows(board, true);
          await i.update({
            embeds: [
              buildStatusEmbed(
                `🏆 ${activePlayer.disc} **${activePlayer.user.username}** wins!`,
                'success',
                'Game Over',
              ),
            ],
            components: lastRows,
          });
          collector.stop('win');
          return;
        }

        if (isBoardFull(board)) {
          finished = true;
          lastRows = buildColumnRows(board, true);
          await i.update({
            embeds: [
              buildStatusEmbed('🤝 **Draw!** The board is completely full.', 'warning', 'Game Over'),
            ],
            components: lastRows,
          });
          collector.stop('draw');
          return;
        }

        turnIndex = 1 - turnIndex;
        const nextPlayer = players[turnIndex];
        lastRows = buildColumnRows(board, false);

        await i.update({
          embeds: [buildStatusEmbed(`Turn: ${nextPlayer.disc} <@${nextPlayer.user.id}>`)],
          components: lastRows,
        });
      } catch {
        // Ignore transient interaction race errors
      }
    });

    collector.on('end', async (_collected, reason) => {
      if (!finished && board) {
        const disabledRows = disableRows(lastRows);
        const timeoutNote =
          reason === 'idle' || reason === 'time'
            ? '⏱️ Game ended due to inactivity.'
            : 'Game ended.';
        await safeCleanupEdit(message, interaction, {
          embeds: [buildStatusEmbed(timeoutNote, 'secondary', 'Game Closed')],
          components: disabledRows,
        });
      }

      collector.removeAllListeners();
      board = null;
      lastRows = null;
    });
  },
};
