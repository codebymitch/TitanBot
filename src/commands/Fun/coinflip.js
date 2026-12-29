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
import {
  creditCasinoPayout,
  deductCasinoWager,
  handleBetAutocomplete,
  postCasinoWinShowcase,
} from '../../services/casinoService.js';

const FLIP_ANIMATION_MS = 650;
const REPLAY_IDLE_MS = 45_000;
const MAX_SESSION_MS = 5 * 60_000;

function buildFlipRow(pickedSide, bet = 0, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('game_cf_again')
      .setLabel(bet > 0 ? `Flip Again (${pickedSide} · $${bet.toLocaleString()})` : `Flip Again (${pickedSide})`)
      .setEmoji('🪙')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
  );
}

function tossCoin() {
  return Math.random() < 0.5 ? 'Heads' : 'Tails';
}

export default {
  slashOnly: true,
  deferEphemeral: true,
  data: new SlashCommandBuilder()
    .setName('coinflip')
    .setDescription('Call Heads or Tails privately (optional wager showcased in #🎰・casino).')
    .addStringOption((option) =>
      option
        .setName('side')
        .setDescription('Choose Heads or Tails')
        .setRequired(true)
        .addChoices(
          { name: 'Heads', value: 'Heads' },
          { name: 'Tails', value: 'Tails' },
        ),
    )
    .addIntegerOption((option) =>
      option
        .setName('bet')
        .setDescription('Optional cash wager (default: 0 for free play)')
        .setMinValue(0)
        .setAutocomplete(true)
        .setRequired(false),
    ),
  category: 'Fun',

  async autocomplete(interaction, client) {
    return await handleBetAutocomplete(interaction, client, { includeZeroFreePlay: true });
  },

  async execute(interaction, _config, client) {
    const pickedSide = interaction.options.getString('side', true);
    const bet = Math.max(0, interaction.options.getInteger('bet') || 0);
    let wins = 0;
    let losses = 0;
    let streak = 0;
    let flipTimer = null;
    let isFlipping = true;
    let ended = false;
    let controlRow = buildFlipRow(pickedSide, bet, true);

    if (bet > 0 && interaction.guildId) {
      const initialWager = await deductCasinoWager(client, interaction.guildId, interaction.user.id, bet);
      if (!initialWager.ok) {
        return await sendInitialGameMessage(interaction, {
          embeds: [
            createGameEmbed({
              title: '🪙 Coinflip — Insufficient Cash',
              description: initialWager.message,
              color: 0xEF4444,
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }
    }

    const buildSpinEmbed = () =>
      createGameEmbed({
        title: bet > 0 ? `🪙 Coinflip ($${bet.toLocaleString()}) — Tossing...` : '🪙 Coinflip — Tossing...',
        description: `**Your Call:** ${pickedSide}\n\n✨ *The coin spins through the air...*`,
        color: 0x06B6D4,
      });

    const buildResultEmbed = (result, payoutNote = '', footerText = 'Click Flip Again to replay · 45s timeout') => {
      const won = result === pickedSide;
      const emoji = result === 'Heads' ? '🪙' : '🔮';
      const total = wins + losses;

      return createGameEmbed({
        title: won ? '🪙 Coinflip — You Won!' : '🪙 Coinflip — You Lost!',
        description: [
          `**Your Call:** ${pickedSide}`,
          `**Coin Landed On:** ${emoji} **${result}**`,
          '',
          won
            ? `🎉 Nice call! **Streak:** \`${streak}\`${payoutNote}`
            : `💨 Better luck next toss!${payoutNote}`,
        ].join('\n'),
        color: won ? 0x10B981 : 0xEF4444,
        fields: [
          { name: 'Wins', value: String(wins), inline: true },
          { name: 'Losses', value: String(losses), inline: true },
          { name: 'Flips', value: String(total), inline: true },
        ],
        footer: footerText,
      });
    };

    const message = await sendInitialGameMessage(interaction, {
      embeds: [buildSpinEmbed()],
      components: [controlRow],
      flags: MessageFlags.Ephemeral,
    });

    if (!message?.createMessageComponentCollector) {
      return;
    }

    const collector = message.createMessageComponentCollector({
      filter: (i) => i.customId === 'game_cf_again',
      idle: REPLAY_IDLE_MS,
      time: MAX_SESSION_MS,
    });

    const scheduleReveal = async (targetInteraction = null) => {
      if (flipTimer) {
        clearTimeout(flipTimer);
        flipTimer = null;
      }

      if (targetInteraction && bet > 0 && interaction.guildId) {
        const wager = await deductCasinoWager(client, interaction.guildId, interaction.user.id, bet);
        if (!wager.ok) {
          ended = true;
          await targetInteraction.update({
            embeds: [
              createGameEmbed({
                title: '🪙 Coinflip — Insufficient Cash',
                description: wager.message,
                color: 0xEF4444,
              }),
            ],
            components: disableRows([controlRow]),
          }).catch(() => null);
          collector.stop('out_of_funds');
          return;
        }
      }

      isFlipping = true;
      controlRow = buildFlipRow(pickedSide, bet, true);

      if (targetInteraction) {
        await targetInteraction.update({
          embeds: [buildSpinEmbed()],
          components: [controlRow],
        });
      }

      flipTimer = setTimeout(async () => {
        flipTimer = null;
        if (ended) return;

        const result = tossCoin();
        const won = result === pickedSide;
        let payoutNote = '';

        if (won) {
          wins += 1;
          streak += 1;
          if (bet > 0 && interaction.guildId) {
            const payout = bet * 2;
            const updated = await creditCasinoPayout(client, interaction.guildId, interaction.user.id, payout, bet);
            payoutNote = `\n💰 Won **$${payout.toLocaleString()}** (Wallet: $${(updated.wallet || 0).toLocaleString()})`;
            await postCasinoWinShowcase({
              client,
              guild: interaction.guild,
              fallbackChannel: interaction.channel,
              user: interaction.user,
              gameName: 'Coinflip',
              betAmount: bet,
              payout,
              multiplierText: `2x (${pickedSide})`,
            });
          }
        } else {
          losses += 1;
          streak = 0;
          if (bet > 0 && interaction.guildId) {
            await creditCasinoPayout(client, interaction.guildId, interaction.user.id, 0, 0);
            payoutNote = `\n💸 Lost **$${bet.toLocaleString()}** *(kept private)*`;
          }
        }

        isFlipping = false;
        controlRow = buildFlipRow(pickedSide, bet, false);
        await safeCleanupEdit(message, interaction, {
          embeds: [buildResultEmbed(result, payoutNote)],
          components: [controlRow],
        });
      }, FLIP_ANIMATION_MS);
    };

    await scheduleReveal(null);

    collector.on('collect', async (i) => {
      try {
        if (ended) return;

        if (i.user.id !== interaction.user.id) {
          await i.reply({
            content: 'Run `/coinflip` to flip your own coin!',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (isFlipping) {
          await i.deferUpdate().catch(() => {});
          return;
        }

        await scheduleReveal(i);
      } catch {
        isFlipping = false;
      }
    });

    collector.on('end', async () => {
      ended = true;
      if (flipTimer) {
        clearTimeout(flipTimer);
        flipTimer = null;
      }

      const disabledRows = disableRows([controlRow]);
      await safeCleanupEdit(message, interaction, {
        components: disabledRows,
      });

      collector.removeAllListeners();
      controlRow = null;
    });
  },
};

