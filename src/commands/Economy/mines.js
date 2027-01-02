import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  SlashCommandBuilder,
} from 'discord.js';
import { createGameEmbed, disableRows, safeCleanupEdit, sendInitialGameMessage } from '../Fun/modules/gameUtils.js';
import {
  creditCasinoPayout,
  handleBetAutocomplete,
  postCasinoWinShowcase,
  resolveCasinoWager,
} from '../../services/casinoService.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const GRID_SIZE = 16; // 4x4 grid (rows 0..3) + row 4 Cash Out
const IDLE_MS = 60_000;
const MAX_MS = 5 * 60_000;

function computeMinesMultiplier(safeRevealed, minesCount) {
  if (safeRevealed <= 0) return 1.0;
  let prob = 1;
  for (let i = 0; i < safeRevealed; i++) {
    prob *= (GRID_SIZE - minesCount - i) / (GRID_SIZE - i);
  }
  const raw = (0.97 / Math.max(prob, 0.0001));
  return Math.max(1.05, Math.round(raw * 100) / 100);
}

function createBombSet(minesCount) {
  const indices = Array.from({ length: GRID_SIZE }, (_, idx) => idx);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return new Set(indices.slice(0, minesCount));
}

function buildMinesComponents(revealed, bombs, gameOver, currentCashout, canCashout) {
  const rows = [];
  for (let r = 0; r < 4; r++) {
    const row = new ActionRowBuilder();
    for (let c = 0; c < 4; c++) {
      const idx = r * 4 + c;
      const isRevealed = revealed.has(idx);
      const isBomb = bombs.has(idx);

      let emoji = '❓';
      let style = ButtonStyle.Secondary;
      let disabled = gameOver || isRevealed;

      if (isRevealed && !isBomb) {
        emoji = '💎';
        style = ButtonStyle.Success;
      } else if (gameOver && isBomb) {
        emoji = isRevealed ? '💥' : '💣';
        style = ButtonStyle.Danger;
      } else if (gameOver) {
        emoji = '▫️';
      }

      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`game_mines_${idx}`)
          .setEmoji(emoji)
          .setStyle(style)
          .setDisabled(disabled),
      );
    }
    rows.push(row);
  }

  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('game_mines_cashout')
        .setLabel(canCashout ? `Cash Out ($${currentCashout.toLocaleString()})` : 'Pick a safe tile first')
        .setEmoji('💰')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(gameOver || !canCashout),
    ),
  );

  return rows;
}

export default {
  slashOnly: true,
  deferEphemeral: true,
  category: 'Economy',
  data: new SlashCommandBuilder()
    .setName('mines')
    .setDescription('Uncover gems and cash out before hitting a bomb — wins showcase in #🎰・casino!')
    .setDMPermission(false)
    .addIntegerOption((opt) =>
      opt
        .setName('bet')
        .setDescription('Cash wager (defaults to $100 or free starter stake)')
        .setMinValue(0)
        .setAutocomplete(true)
        .setRequired(false),
    )
    .addIntegerOption((opt) =>
      opt
        .setName('mines_count')
        .setDescription('Number of hidden bombs (default: 5)')
        .setRequired(false)
        .addChoices(
          { name: '3 Mines (Low Risk)', value: 3 },
          { name: '5 Mines (Balanced)', value: 5 },
          { name: '8 Mines (High Risk)', value: 8 },
          { name: '12 Mines (Extreme)', value: 12 },
        ),
    ),

  async autocomplete(interaction, client) {
    return await handleBetAutocomplete(interaction, client);
  },

  async execute(interaction, _config, client) {
    const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
    if (!deferred) return;

    const requestedBet = interaction.options.getInteger('bet');
    const minesCount = interaction.options.getInteger('mines_count') || 5;

    const wager = await resolveCasinoWager(client, interaction.guildId, interaction.user.id, requestedBet);
    if (!wager.ok) {
      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: '💣 Mines — Insufficient Cash',
            description: wager.message,
            color: 0xEF4444,
          }),
        ],
      });
    }

    const bet = wager.bet;
    let bombs = createBombSet(minesCount);
    const revealed = new Set();
    let ended = false;

    const getStatusEmbed = (title, description, color = 0x06B6D4) => {
      const safeCount = revealed.size;
      const mult = computeMinesMultiplier(safeCount, minesCount);
      const nextMult = computeMinesMultiplier(safeCount + 1, minesCount);
      const currentValue = safeCount > 0 ? Math.floor(bet * mult) : bet;

      return createGameEmbed({
        title,
        description,
        color,
        fields: [
          { name: 'Wager', value: `$${bet.toLocaleString()}${wager.isStarterStake ? ' (Starter)' : ''}`, inline: true },
          { name: 'Bombs', value: `💣 ${minesCount}`, inline: true },
          { name: 'Current Payout', value: `**$${currentValue.toLocaleString()}** (${mult}x)`, inline: true },
          ...(ended ? [] : [{ name: 'Next Gem Multiplier', value: `${nextMult}x`, inline: true }]),
        ],
        footer: 'Private Mines • Cash out anytime to lock in your winnings',
      });
    };

    const initialComponents = buildMinesComponents(revealed, bombs, false, bet, false);
    const message = await sendInitialGameMessage(interaction, {
      embeds: [getStatusEmbed('💣 Casino Mines — Active Game', 'Tap `❓` tiles to uncover `💎` gems. Hit **Cash Out** before you strike a bomb!')],
      components: initialComponents,
    });

    if (!message?.createMessageComponentCollector) {
      if (wager.deducted > 0) {
        await creditCasinoPayout(client, interaction.guildId, interaction.user.id, wager.deducted, 0);
      }
      return;
    }

    const collector = message.createMessageComponentCollector({
      filter: (i) => i.user.id === interaction.user.id && i.customId.startsWith('game_mines_'),
      idle: IDLE_MS,
      time: MAX_MS,
    });

    const cashOutNow = async (btn = null) => {
      ended = true;
      const mult = computeMinesMultiplier(revealed.size, minesCount);
      const payout = Math.floor(bet * mult);
      const netProfit = wager.isStarterStake ? payout : Math.max(0, payout - bet);
      const updated = await creditCasinoPayout(client, interaction.guildId, interaction.user.id, payout, netProfit);

      await postCasinoWinShowcase({
        client,
        guild: interaction.guild,
        fallbackChannel: interaction.channel,
        user: interaction.user,
        gameName: 'Mines',
        betAmount: bet,
        payout,
        multiplierText: `${mult}x (${revealed.size} gems, ${minesCount} mines)`,
        isStarterStake: wager.isStarterStake,
      });

      const embed = getStatusEmbed(
        '💰 Mines — Cashed Out!',
        `You escaped with **$${payout.toLocaleString()}** (**+$${netProfit.toLocaleString()}** profit) at **${mult}x**${wager.isStarterStake ? ' *(House Starter Stake!)*' : ''}!\n\nUpdated Wallet: **$${(updated.wallet || 0).toLocaleString()}**`,
        0x10B981,
      );
      const finalRows = buildMinesComponents(revealed, bombs, true, payout, false);

      if (btn) {
        await btn.editReply({ embeds: [embed], components: finalRows }).catch(() => null);
      } else {
        await safeCleanupEdit(message, interaction, { embeds: [embed], components: finalRows });
      }
      collector.stop('cashed_out');
    };

    collector.on('collect', async (btn) => {
      try {
        await btn.deferUpdate().catch(() => null);
        if (ended) return;

        if (btn.customId === 'game_mines_cashout') {
          if (revealed.size === 0) {
            return;
          }
          await cashOutNow(btn);
          return;
        }

        const idx = Number.parseInt(btn.customId.replace('game_mines_', ''), 10);
        if (!Number.isInteger(idx) || idx < 0 || idx >= GRID_SIZE || revealed.has(idx)) {
          return;
        }

        revealed.add(idx);

        if (bombs.has(idx)) {
          ended = true;
          const updated = await creditCasinoPayout(client, interaction.guildId, interaction.user.id, 0, 0);
          const embed = getStatusEmbed(
            '💥 BOOM — Hit a Mine!',
            wager.isStarterStake
              ? `You struck a hidden bomb and lost your starter stake *(no coins deducted from your wallet)*.\n\nUpdated Wallet: **$${(updated.wallet || 0).toLocaleString()}**`
              : `You struck a hidden bomb and lost your **$${bet.toLocaleString()}** wager *(kept private)*.\n\nUpdated Wallet: **$${(updated.wallet || 0).toLocaleString()}**`,
            0xEF4444,
          );
          const finalRows = buildMinesComponents(revealed, bombs, true, 0, false);
          await btn.editReply({ embeds: [embed], components: finalRows }).catch(() => null);
          collector.stop('busted');
          return;
        }

        // Auto-cashout if all safe tiles were uncovered
        if (revealed.size >= GRID_SIZE - minesCount) {
          await cashOutNow(btn);
          return;
        }

        const mult = computeMinesMultiplier(revealed.size, minesCount);
        const currentValue = Math.floor(bet * mult);
        const rows = buildMinesComponents(revealed, bombs, false, currentValue, true);
        await btn.editReply({
          embeds: [
            getStatusEmbed(
              '💎 Safe Gem Found!',
              `Multiplier climbed to **${mult}x** (**$${currentValue.toLocaleString()}**). Keep digging or **Cash Out**!`,
              0x06B6D4,
            ),
          ],
          components: rows,
        }).catch(() => null);
      } catch {
        // Ignore transient errors
      }
    });

    collector.on('end', async (_collected, reason) => {
      if (!ended) {
        if (revealed.size > 0) {
          await cashOutNow(null).catch(() => null);
        } else {
          ended = true;
          if (wager.deducted > 0) {
            await creditCasinoPayout(client, interaction.guildId, interaction.user.id, wager.deducted, 0).catch(() => null);
          }
          await safeCleanupEdit(message, interaction, {
            embeds: [
              getStatusEmbed(
                '⏱️ Mines Timed Out',
                wager.deducted > 0
                  ? `Session closed and your **$${wager.deducted.toLocaleString()}** wager was refunded.`
                  : 'Session closed due to inactivity.',
                0xF59E0B,
              ),
            ],
            components: disableRows(initialComponents),
          });
        }
      }
      collector.removeAllListeners();
      bombs = null;
    });
  },
};
