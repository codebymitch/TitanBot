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

const RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18,
  19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

const BET_TYPES = {
  red: { label: '🔴 Red (2x)', multiplier: 2, check: (n) => n > 0 && RED_NUMBERS.has(n) },
  black: { label: '⚫ Black (2x)', multiplier: 2, check: (n) => n > 0 && !RED_NUMBERS.has(n) },
  green: { label: '🟢 Green 0 (14x)', multiplier: 14, check: (n) => n === 0 },
  even: { label: 'Even (2x)', multiplier: 2, check: (n) => n > 0 && n % 2 === 0 },
  odd: { label: 'Odd (2x)', multiplier: 2, check: (n) => n > 0 && n % 2 === 1 },
  low: { label: '1–18 Low (2x)', multiplier: 2, check: (n) => n >= 1 && n <= 18 },
  high: { label: '19–36 High (2x)', multiplier: 2, check: (n) => n >= 19 && n <= 36 },
  exact: { label: 'Exact Number (36x)', multiplier: 36 },
};

const SPIN_IDLE_MS = 45_000;
const MAX_SESSION_MS = 5 * 60_000;

function getColorEmoji(num) {
  if (num === 0) return '🟢';
  return RED_NUMBERS.has(num) ? '🔴' : '⚫';
}

function buildControls(bet, betType, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('game_rl_spin')
      .setLabel(`Spin Again ($${bet.toLocaleString()})`)
      .setEmoji('🎡')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId('game_rl_red')
      .setLabel('Switch Red')
      .setEmoji('🔴')
      .setStyle(betType === 'red' ? ButtonStyle.Success : ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId('game_rl_black')
      .setLabel('Switch Black')
      .setEmoji('⚫')
      .setStyle(betType === 'black' ? ButtonStyle.Success : ButtonStyle.Secondary)
      .setDisabled(disabled),
  );
}

export default {
  slashOnly: true,
  deferEphemeral: true,
  category: 'Economy',
  data: new SlashCommandBuilder()
    .setName('roulette')
    .setDescription('Spin the roulette wheel privately — big wins are showcased in #🎰・casino!')
    .setDMPermission(false)
    .addIntegerOption((opt) =>
      opt
        .setName('bet')
        .setDescription('Cash wager (defaults to $100 or free starter stake)')
        .setMinValue(0)
        .setAutocomplete(true)
        .setRequired(false),
    )
    .addStringOption((opt) =>
      opt
        .setName('bet_type')
        .setDescription('Pick your roulette bet (defaults to Red)')
        .setRequired(false)
        .addChoices(
          { name: '🔴 Red (2x)', value: 'red' },
          { name: '⚫ Black (2x)', value: 'black' },
          { name: '🟢 Green 0 (14x)', value: 'green' },
          { name: 'Even Numbers (2x)', value: 'even' },
          { name: 'Odd Numbers (2x)', value: 'odd' },
          { name: '1–18 Low (2x)', value: 'low' },
          { name: '19–36 High (2x)', value: 'high' },
          { name: 'Exact Number 0–36 (36x)', value: 'exact' },
        ),
    )
    .addIntegerOption((opt) =>
      opt
        .setName('number')
        .setDescription('Required if choosing Exact Number (0–36)')
        .setMinValue(0)
        .setMaxValue(36)
        .setRequired(false),
    ),

  async autocomplete(interaction, client) {
    return await handleBetAutocomplete(interaction, client);
  },

  async execute(interaction, _config, client) {
    const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
    if (!deferred) return;

    const requestedBet = interaction.options.getInteger('bet');
    let betType = interaction.options.getString('bet_type') || 'red';
    const exactNum = interaction.options.getInteger('number');

    if (betType === 'exact' && exactNum === null) {
      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: '🎡 Roulette — Pick a Number',
            description: 'Please provide the `number` option (`0`–`36`) when betting on **Exact Number**.',
            color: 0xF59E0B,
          }),
        ],
      });
    }

    let ended = false;
    let spinning = false;
    let controlRow = buildControls(Math.max(10, requestedBet || 100), betType, true);

    const runSpin = async (targetInteraction = null) => {
      spinning = true;
      const wager = await resolveCasinoWager(client, interaction.guildId, interaction.user.id, requestedBet);
      if (!wager.ok) {
        const failEmbed = createGameEmbed({
          title: '🎡 Roulette — Insufficient Cash',
          description: wager.message,
          color: 0xEF4444,
        });
        if (targetInteraction) {
          await targetInteraction.editReply({ embeds: [failEmbed], components: disableRows([controlRow]) }).catch(() => null);
        } else {
          await InteractionHelper.safeEditReply(interaction, { embeds: [failEmbed], components: [] });
        }
        spinning = false;
        return false;
      }

      const bet = wager.bet;
      const landed = Math.floor(Math.random() * 37);
      const colorEmoji = getColorEmoji(landed);
      const betInfo = BET_TYPES[betType];
      const won = betType === 'exact' ? landed === exactNum : betInfo.check(landed);
      const payout = won ? Math.floor(bet * betInfo.multiplier) : 0;
      const netProfit = won
        ? (wager.isStarterStake ? payout : payout - bet)
        : (wager.isStarterStake ? 0 : -bet);

      const updatedData = await creditCasinoPayout(client, interaction.guildId, interaction.user.id, payout, Math.max(0, netProfit));

      if (won && payout > 0) {
        await postCasinoWinShowcase({
          client,
          guild: interaction.guild,
          fallbackChannel: interaction.channel,
          user: interaction.user,
          gameName: 'Roulette',
          betAmount: bet,
          payout,
          multiplierText: `${betInfo.multiplier}x (${betType === 'exact' ? `#${exactNum}` : betInfo.label})`,
          isStarterStake: wager.isStarterStake,
        });
      }

      controlRow = buildControls(bet, betType, false);
      const betLabel = betType === 'exact' ? `Exact #${exactNum} (36x)` : betInfo.label;

      const resultEmbed = createGameEmbed({
        title: won ? '🎡 Roulette — Winner!' : '🎡 Roulette — No Luck',
        description: [
          `The ball landed on **${colorEmoji} ${landed}**!`,
          '',
          `**Your Bet:** ${betLabel} • **Wager:** $${bet.toLocaleString()}${wager.isStarterStake ? ' *(Starter)*' : ''}`,
          won
            ? `🎉 You won **$${payout.toLocaleString()}** (**+$${netProfit.toLocaleString()}** net)!`
            : (wager.isStarterStake
              ? '💨 Starter stake missed *(no coins deducted from your wallet)*.'
              : `💨 You lost **$${bet.toLocaleString()}** *(kept private)*.`),
        ].join('\n'),
        color: won ? 0x10B981 : 0xEF4444,
        fields: [
          { name: 'Updated Wallet', value: `$${(updatedData.wallet || 0).toLocaleString()}`, inline: true },
          { name: 'Result', value: `${colorEmoji} ${landed}`, inline: true },
        ],
        footer: 'Private play • Wins are showcased in #🎰・casino',
      });

      spinning = false;
      if (targetInteraction) {
        await targetInteraction.editReply({ embeds: [resultEmbed], components: [controlRow] }).catch(() => null);
      } else {
        return await sendInitialGameMessage(interaction, { embeds: [resultEmbed], components: [controlRow] });
      }
      return true;
    };

    const message = await runSpin(null);
    if (!message || !message.createMessageComponentCollector) return;

    const collector = message.createMessageComponentCollector({
      filter: (i) => i.user.id === interaction.user.id && i.customId.startsWith('game_rl_'),
      idle: SPIN_IDLE_MS,
      time: MAX_SESSION_MS,
    });

    collector.on('collect', async (btn) => {
      await btn.deferUpdate().catch(() => null);
      if (ended || spinning) {
        return;
      }
      if (btn.customId === 'game_rl_red') betType = 'red';
      if (btn.customId === 'game_rl_black') betType = 'black';
      const ok = await runSpin(btn);
      if (!ok) {
        ended = true;
        collector.stop('out_of_funds');
      }
    });

    collector.on('end', async () => {
      ended = true;
      await safeCleanupEdit(message, interaction, { components: disableRows([controlRow]) });
      collector.removeAllListeners();
    });
  },
};
