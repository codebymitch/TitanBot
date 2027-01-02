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

const REEL_SYMBOLS = [
  { emoji: '🍒', weight: 28, threeMult: 3, name: 'Cherries' },
  { emoji: '🍋', weight: 24, threeMult: 4, name: 'Lemons' },
  { emoji: '🍇', weight: 20, threeMult: 5, name: 'Grapes' },
  { emoji: '🔔', weight: 14, threeMult: 8, name: 'Bells' },
  { emoji: '💎', weight: 9, threeMult: 12, name: 'Diamonds' },
  { emoji: '7️⃣', weight: 5, threeMult: 20, name: 'Lucky Sevens' },
];

const TOTAL_WEIGHT = REEL_SYMBOLS.reduce((sum, s) => sum + s.weight, 0);
const IDLE_MS = 45_000;
const MAX_MS = 5 * 60_000;

function pickSymbol() {
  let r = Math.random() * TOTAL_WEIGHT;
  for (const sym of REEL_SYMBOLS) {
    if (r < sym.weight) return sym;
    r -= sym.weight;
  }
  return REEL_SYMBOLS[0];
}

function buildSpinRow(bet, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('game_sl_spin')
      .setLabel(`Spin Again ($${bet.toLocaleString()})`)
      .setEmoji('🎰')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
  );
}

export default {
  slashOnly: true,
  deferEphemeral: true,
  category: 'Economy',
  data: new SlashCommandBuilder()
    .setName('slots')
    .setDescription('Spin the 3-reel slot machine privately — jackpots & wins shine in #🎰・casino!')
    .setDMPermission(false)
    .addIntegerOption((opt) =>
      opt
        .setName('bet')
        .setDescription('Cash wager (defaults to $100 or free starter stake)')
        .setMinValue(0)
        .setAutocomplete(true)
        .setRequired(false),
    ),

  async autocomplete(interaction, client) {
    return await handleBetAutocomplete(interaction, client);
  },

  async execute(interaction, _config, client) {
    const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
    if (!deferred) return;

    const requestedBet = interaction.options.getInteger('bet');
    let ended = false;
    let spinning = false;
    let controlRow = buildSpinRow(Math.max(10, requestedBet || 100), false);

    const spinOnce = async (targetInteraction = null) => {
      spinning = true;
      const wager = await resolveCasinoWager(client, interaction.guildId, interaction.user.id, requestedBet);
      if (!wager.ok) {
        const failEmbed = createGameEmbed({
          title: '🎰 Slots — Insufficient Cash',
          description: wager.message,
          color: 0xEF4444,
        });
        if (targetInteraction) {
          await targetInteraction.editReply({ embeds: [failEmbed], components: disableRows([controlRow]) }).catch(() => null);
        } else {
          await InteractionHelper.safeEditReply(interaction, { embeds: [failEmbed], components: [] });
        }
        spinning = false;
        return null;
      }

      const bet = wager.bet;
      const [r1, r2, r3] = [pickSymbol(), pickSymbol(), pickSymbol()];
      let multiplier = 0;
      let headline = 'No match — better luck next spin!';

      if (r1.emoji === r2.emoji && r2.emoji === r3.emoji) {
        multiplier = r1.threeMult;
        headline = `TRIPLE ${r1.name.toUpperCase()}! (${multiplier}x)`;
      } else if (r1.emoji === r2.emoji || r2.emoji === r3.emoji || r1.emoji === r3.emoji) {
        multiplier = 1.5;
        headline = 'Double Match! (1.5x)';
      }

      const payout = multiplier > 0 ? Math.floor(bet * multiplier) : 0;
      const netProfit = payout > 0
        ? (wager.isStarterStake ? payout : payout - bet)
        : (wager.isStarterStake ? 0 : -bet);
      const updated = await creditCasinoPayout(client, interaction.guildId, interaction.user.id, payout, Math.max(0, netProfit));

      if (payout > 0) {
        await postCasinoWinShowcase({
          client,
          guild: interaction.guild,
          fallbackChannel: interaction.channel,
          user: interaction.user,
          gameName: 'Slots',
          betAmount: bet,
          payout,
          multiplierText: `${multiplier}x (${r1.emoji} ${r2.emoji} ${r3.emoji})`,
          isStarterStake: wager.isStarterStake,
        });
      }

      controlRow = buildSpinRow(bet, false);
      const won = payout > 0;
      const reelDisplay = `╔═════════════╗\n║  ${r1.emoji}  │  ${r2.emoji}  │  ${r3.emoji}  ║\n╚═════════════╝`;

      const embed = createGameEmbed({
        title: won ? `🎰 Slots — ${headline}` : '🎰 Slots — Spin Result',
        description: [
          `\`\`\`\n${reelDisplay}\n\`\`\``,
          won
            ? `🎉 Won **$${payout.toLocaleString()}** (**+$${netProfit.toLocaleString()}** profit)${wager.isStarterStake ? ' *(House Starter Stake!)*' : ''}!`
            : (wager.isStarterStake
              ? '💨 Starter stake missed *(no coins deducted from your wallet)*.'
              : `💨 Lost **$${bet.toLocaleString()}** *(kept private)*.`),
        ].join('\n'),
        color: won ? 0x10B981 : 0xEF4444,
        fields: [
          { name: 'Wager', value: `$${bet.toLocaleString()}${wager.isStarterStake ? ' (Starter)' : ''}`, inline: true },
          { name: 'Updated Wallet', value: `$${(updated.wallet || 0).toLocaleString()}`, inline: true },
        ],
        footer: '7️⃣=20x · 💎=12x · 🔔=8x · 🍇=5x · 🍋=4x · 🍒=3x · 2-Match=1.5x',
      });

      spinning = false;
      if (targetInteraction) {
        await targetInteraction.editReply({ embeds: [embed], components: [controlRow] }).catch(() => null);
        return true;
      }
      return await sendInitialGameMessage(interaction, { embeds: [embed], components: [controlRow] });
    };

    const message = await spinOnce(null);
    if (!message || !message.createMessageComponentCollector) return;

    const collector = message.createMessageComponentCollector({
      filter: (i) => i.user.id === interaction.user.id && i.customId === 'game_sl_spin',
      idle: IDLE_MS,
      time: MAX_MS,
    });

    collector.on('collect', async (btn) => {
      await btn.deferUpdate().catch(() => null);
      if (ended || spinning) {
        return;
      }
      const ok = await spinOnce(btn);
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
