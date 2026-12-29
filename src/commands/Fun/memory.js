import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  SlashCommandBuilder,
} from 'discord.js';
import {
  createGameEmbed,
  safeCleanupEdit,
  sendInitialGameMessage,
} from './modules/gameUtils.js';

const TILE_EMOJIS = ['🍎', '🍇', '🍋', '🍉', '🍒', '🥝', '🍑', '🍍'];
const GRID_SIZE = 4;
const TOTAL_TILES = GRID_SIZE * GRID_SIZE;
const GAME_TIMEOUT_MS = 90_000;
const MISMATCH_DELAY_MS = 1000;

function createShuffledBoard() {
  const deck = [...TILE_EMOJIS, ...TILE_EMOJIS];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function buildGridRows(board, matched, revealed, forceDisable = false) {
  const rows = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    const row = new ActionRowBuilder();
    for (let c = 0; c < GRID_SIZE; c++) {
      const idx = r * GRID_SIZE + c;
      const isMatched = matched.has(idx);
      const isRevealed = revealed.includes(idx);

      let style = ButtonStyle.Secondary;
      let emoji = '❓';
      let disabled = forceDisable;

      if (isMatched) {
        style = ButtonStyle.Success;
        emoji = board[idx];
        disabled = true;
      } else if (isRevealed) {
        style = ButtonStyle.Primary;
        emoji = board[idx];
        disabled = true;
      }

      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`game_mem_tile_${idx}`)
          .setEmoji(emoji)
          .setStyle(style)
          .setDisabled(disabled),
      );
    }
    rows.push(row);
  }
  return rows;
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('memory')
    .setDescription('Play a solo 4x4 emoji pair-matching memory game.'),
  category: 'Fun',

  async execute(interaction) {
    let board = createShuffledBoard();
    let matched = new Set();
    let revealed = [];
    let moves = 0;
    let locked = false;
    let finished = false;
    let flipTimer = null;
    const startTime = Date.now();

    const formatElapsed = () => `${Math.max(1, Math.round((Date.now() - startTime) / 1000))}s`;

    const buildEmbed = (statusLine, color = 'primary', footerText = 'Match all 8 pairs within 90s!') =>
      createGameEmbed({
        title: '🧠 Memory Match (4×4)',
        description: `${statusLine}\n\n**Pairs Found:** ${matched.size / 2}/${TILE_EMOJIS.length} · **Moves:** ${moves} · **Time:** ${formatElapsed()}`,
        color,
        footer: footerText,
      });

    const message = await sendInitialGameMessage(interaction, {
      embeds: [buildEmbed('Click two tiles to reveal and match pairs!')],
      components: buildGridRows(board, matched, revealed),
    });

    if (!message?.createMessageComponentCollector) {
      board = null;
      matched = null;
      return;
    }

    const collector = message.createMessageComponentCollector({
      filter: (i) => i.customId.startsWith('game_mem_tile_'),
      time: GAME_TIMEOUT_MS,
    });

    collector.on('collect', async (i) => {
      try {
        if (finished || !board) return;

        if (i.user.id !== interaction.user.id) {
          await i.reply({
            content: 'This is a solo Memory game! Run `/memory` to start your own board.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (locked) {
          await i.deferUpdate().catch(() => {});
          return;
        }

        const idx = Number.parseInt(i.customId.slice('game_mem_tile_'.length), 10);
        if (!Number.isInteger(idx) || idx < 0 || idx >= TOTAL_TILES) return;
        if (matched.has(idx) || revealed.includes(idx)) {
          await i.deferUpdate().catch(() => {});
          return;
        }

        revealed.push(idx);

        if (revealed.length === 1) {
          await i.update({
            embeds: [buildEmbed('Pick a second tile to find its match!')],
            components: buildGridRows(board, matched, revealed),
          });
          return;
        }

        // Two tiles revealed
        moves += 1;
        const [firstIdx, secondIdx] = revealed;

        if (board[firstIdx] === board[secondIdx]) {
          matched.add(firstIdx);
          matched.add(secondIdx);
          revealed = [];

          if (matched.size === TOTAL_TILES) {
            finished = true;
            await i.update({
              embeds: [
                buildEmbed(
                  `🎉 **Board Cleared!** You matched every pair in **${moves}** moves (${formatElapsed()})!`,
                  'success',
                  'Game Complete',
                ),
              ],
              components: buildGridRows(board, matched, revealed, true),
            });
            collector.stop('won');
            return;
          }

          await i.update({
            embeds: [buildEmbed(`✅ Matched ${board[firstIdx]}! Keep going!`, 'info')],
            components: buildGridRows(board, matched, revealed),
          });
          return;
        }

        // Mismatch: temporarily show both, then flip back
        locked = true;
        await i.update({
          embeds: [buildEmbed(`❌ ${board[firstIdx]} and ${board[secondIdx]} do not match — flipping back...`, 'warning')],
          components: buildGridRows(board, matched, revealed, true),
        });

        flipTimer = setTimeout(async () => {
          flipTimer = null;
          if (finished || !board) return;
          revealed = [];
          locked = false;
          await safeCleanupEdit(message, interaction, {
            embeds: [buildEmbed('Click two tiles to reveal and match pairs!')],
            components: buildGridRows(board, matched, revealed),
          });
        }, MISMATCH_DELAY_MS);
      } catch {
        locked = false;
      }
    });

    collector.on('end', async () => {
      if (flipTimer) {
        clearTimeout(flipTimer);
        flipTimer = null;
      }

      if (!finished && board) {
        await safeCleanupEdit(message, interaction, {
          embeds: [
            buildEmbed(
              `⏱️ **Time's up!** You found **${matched.size / 2}/${TILE_EMOJIS.length}** pairs in **${moves}** moves.`,
              'secondary',
              'Game Closed',
            ),
          ],
          components: buildGridRows(board, matched, [], true),
        });
      }

      collector.removeAllListeners();
      board = null;
      matched = null;
      revealed = null;
    });
  },
};
