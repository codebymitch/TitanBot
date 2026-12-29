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
  handleBetAutocomplete,
  postCasinoWinShowcase,
  resolveCasinoWager,
} from '../../services/casinoService.js';

const SUITS = ['♠️', '♥️', '♦️', '♣️'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const INACTIVITY_MS = 45_000;
const MAX_GAME_MS = 5 * 60_000;

function createShuffledDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ rank, suit });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function calculateHandValue(hand) {
  let total = 0;
  let aces = 0;

  for (const card of hand) {
    if (card.rank === 'A') {
      aces += 1;
      total += 11;
    } else if (card.rank === 'K' || card.rank === 'Q' || card.rank === 'J') {
      total += 10;
    } else {
      total += Number.parseInt(card.rank, 10);
    }
  }

  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }

  return total;
}

function formatHand(hand, hideHoleCard = false) {
  if (hideHoleCard && hand.length >= 2) {
    return `\`${hand[0].rank}${hand[0].suit}\` \`🂠 Hidden\``;
  }
  return hand.map((card) => `\`${card.rank}${card.suit}\``).join(' ');
}

function buildActionRow(disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('game_bj_hit')
      .setLabel('Hit')
      .setEmoji('🃏')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId('game_bj_stand')
      .setLabel('Stand')
      .setEmoji('🛑')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
  );
}

export default {
  slashOnly: true,
  deferEphemeral: true,
  data: new SlashCommandBuilder()
    .setName('blackjack')
    .setDescription('Play Blackjack privately against Fallen Angel (wins showcased in #🎰・casino).')
    .addIntegerOption((opt) =>
      opt
        .setName('bet')
        .setDescription('Cash wager (defaults to $100 or free starter stake)')
        .setMinValue(0)
        .setAutocomplete(true)
        .setRequired(false),
    ),
  category: 'Fun',

  async autocomplete(interaction, client) {
    return await handleBetAutocomplete(interaction, client);
  },

  async execute(interaction, _config, client) {
    const requestedBet = interaction.options.getInteger('bet');
    let wager = { ok: true, bet: Math.max(0, requestedBet || 0), deducted: 0, isStarterStake: false };
    if (interaction.guildId) {
      wager = await resolveCasinoWager(client, interaction.guildId, interaction.user.id, requestedBet);
      if (!wager.ok) {
        return await sendInitialGameMessage(interaction, {
          embeds: [
            createGameEmbed({
              title: '🃏 Blackjack — Insufficient Cash',
              description: wager.message,
              color: 0xEF4444,
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }
    }
    const bet = wager.bet;

    let deck = createShuffledDeck();
    let playerHand = [deck.pop(), deck.pop()];
    let dealerHand = [deck.pop(), deck.pop()];
    let finished = false;
    let actionRow = buildActionRow(false);

    const settleWager = async (outcome, multiplier = 2) => {
      if (bet <= 0 || !interaction.guildId) return '';
      if (outcome === 'win') {
        const payout = Math.floor(bet * multiplier);
        const net = wager.isStarterStake ? payout : payout - bet;
        const updated = await creditCasinoPayout(client, interaction.guildId, interaction.user.id, payout, Math.max(0, net));
        await postCasinoWinShowcase({
          client,
          guild: interaction.guild,
          fallbackChannel: interaction.channel,
          user: interaction.user,
          gameName: 'Blackjack',
          betAmount: bet,
          payout,
          multiplierText: `${multiplier}x`,
          isStarterStake: wager.isStarterStake,
        });
        return `\n💰 Won **$${payout.toLocaleString()}**${wager.isStarterStake ? ' *(House Starter Stake!)*' : ''} (Wallet: $${(updated.wallet || 0).toLocaleString()})`;
      }
      if (outcome === 'push') {
        if (wager.deducted > 0) {
          const updated = await creditCasinoPayout(client, interaction.guildId, interaction.user.id, wager.deducted, 0);
          return `\n🤝 Wager refunded (Wallet: $${(updated.wallet || 0).toLocaleString()})`;
        }
        return '\n🤝 Starter stake returned to the house.';
      }
      await creditCasinoPayout(client, interaction.guildId, interaction.user.id, 0, 0);
      return wager.isStarterStake
        ? '\n💨 Starter stake lost *(no coins deducted from your wallet)*.'
        : `\n💸 Lost **$${bet.toLocaleString()}** wager *(kept private)*.`;
    };

    const buildEmbed = ({ revealDealer = false, status = 'Choose **Hit** to draw or **Stand** to hold.', color = 0x8B5CF6, footer = 'Game times out after 45s of inactivity.' } = {}) => {
      const playerTotal = calculateHandValue(playerHand);
      const dealerUpValue = calculateHandValue([dealerHand[0]]);
      const dealerTotal = revealDealer ? calculateHandValue(dealerHand) : `${dealerUpValue} + ?`;

      return createGameEmbed({
        title: bet > 0 ? `🃏 Blackjack — Wager $${bet.toLocaleString()}${wager.isStarterStake ? ' (Starter)' : ''}` : '🃏 Blackjack — vs Fallen Angel',
        description: status,
        color,
        fields: [
          {
            name: `Your Hand (${playerTotal})`,
            value: formatHand(playerHand, false),
            inline: true,
          },
          {
            name: `Fallen Angel (${dealerTotal})`,
            value: formatHand(dealerHand, !revealDealer),
            inline: true,
          },
        ],
        footer,
      });
    };

    const playerInitial = calculateHandValue(playerHand);
    const dealerInitial = calculateHandValue(dealerHand);

    if (playerInitial === 21 || dealerInitial === 21) {
      let resultText;
      let color;
      if (playerInitial === 21 && dealerInitial === 21) {
        const note = await settleWager('push');
        resultText = `🤝 **Push!** Both you and Fallen Angel hit natural Blackjack (21)!${note}`;
        color = 0xF59E0B;
      } else if (playerInitial === 21) {
        const note = await settleWager('win', 2.5);
        resultText = `🎉 **Natural Blackjack!** You hit 21 on the deal and beat Fallen Angel!${note}`;
        color = 0x10B981;
      } else {
        const note = await settleWager('loss');
        resultText = `💀 **Fallen Angel wins!** Dealer revealed a natural Blackjack (21).${note}`;
        color = 0xEF4444;
      }

      const disabledRow = buildActionRow(true);
      await sendInitialGameMessage(interaction, {
        embeds: [buildEmbed({ revealDealer: true, status: resultText, color, footer: 'Game Over' })],
        components: [disabledRow],
        flags: MessageFlags.Ephemeral,
      });
      deck = null;
      playerHand = null;
      dealerHand = null;
      return;
    }

    const message = await sendInitialGameMessage(interaction, {
      embeds: [buildEmbed()],
      components: [actionRow],
      flags: MessageFlags.Ephemeral,
    });

    if (!message?.createMessageComponentCollector) {
      if (wager.deducted > 0 && interaction.guildId) {
        await creditCasinoPayout(client, interaction.guildId, interaction.user.id, wager.deducted, 0);
      }
      deck = null;
      playerHand = null;
      dealerHand = null;
      return;
    }

    const collector = message.createMessageComponentCollector({
      filter: (i) => i.customId === 'game_bj_hit' || i.customId === 'game_bj_stand',
      idle: INACTIVITY_MS,
      time: MAX_GAME_MS,
    });

    collector.on('collect', async (i) => {
      try {
        if (finished || !deck) return;

        if (i.user.id !== interaction.user.id) {
          await i.reply({
            content: 'Only the player who started this Blackjack hand can play it! Run `/blackjack` for your own hand.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        await i.deferUpdate();

        if (i.customId === 'game_bj_hit') {
          playerHand.push(deck.pop());
          const playerTotal = calculateHandValue(playerHand);

          if (playerTotal > 21) {
            finished = true;
            actionRow = buildActionRow(true);
            const note = await settleWager('loss');
            await i.editReply({
              embeds: [
                buildEmbed({
                  revealDealer: true,
                  status: `💥 **Bust!** You went over 21 (${playerTotal}). Fallen Angel wins!${note}`,
                  color: 0xEF4444,
                  footer: 'Game Over',
                }),
              ],
              components: [actionRow],
            });
            collector.stop('bust');
            return;
          }

          if (playerTotal === 21) {
            while (calculateHandValue(dealerHand) < 17 && deck.length > 0) {
              dealerHand.push(deck.pop());
            }
            const dealerTotal = calculateHandValue(dealerHand);
            finished = true;
            actionRow = buildActionRow(true);

            let status;
            let color;
            if (dealerTotal > 21) {
              const note = await settleWager('win', 2);
              status = `🎉 **You win!** You hit 21 and Fallen Angel busted with ${dealerTotal}!${note}`;
              color = 0x10B981;
            } else if (dealerTotal === 21) {
              const note = await settleWager('push');
              status = `🤝 **Push!** Both you and Fallen Angel finished at 21.${note}`;
              color = 0xF59E0B;
            } else {
              const note = await settleWager('win', 2);
              status = `🎉 **You win!** Your 21 beats Fallen Angel's ${dealerTotal}!${note}`;
              color = 0x10B981;
            }

            await i.editReply({
              embeds: [buildEmbed({ revealDealer: true, status, color, footer: 'Game Over' })],
              components: [actionRow],
            });
            collector.stop('resolved');
            return;
          }

          await i.editReply({
            embeds: [buildEmbed()],
            components: [actionRow],
          });
          return;
        }

        if (i.customId === 'game_bj_stand') {
          while (calculateHandValue(dealerHand) < 17 && deck.length > 0) {
            dealerHand.push(deck.pop());
          }

          const playerTotal = calculateHandValue(playerHand);
          const dealerTotal = calculateHandValue(dealerHand);
          finished = true;
          actionRow = buildActionRow(true);

          let status;
          let color;
          if (dealerTotal > 21) {
            const note = await settleWager('win', 2);
            status = `🎉 **You win!** Fallen Angel busted with ${dealerTotal}!${note}`;
            color = 0x10B981;
          } else if (playerTotal > dealerTotal) {
            const note = await settleWager('win', 2);
            status = `🎉 **You win!** Your ${playerTotal} beats Fallen Angel's ${dealerTotal}!${note}`;
            color = 0x10B981;
          } else if (playerTotal < dealerTotal) {
            const note = await settleWager('loss');
            status = `💀 **Fallen Angel wins!** Dealer's ${dealerTotal} beats your ${playerTotal}.${note}`;
            color = 0xEF4444;
          } else {
            const note = await settleWager('push');
            status = `🤝 **Push!** You both tied at ${playerTotal}.${note}`;
            color = 0xF59E0B;
          }

          await i.editReply({
            embeds: [buildEmbed({ revealDealer: true, status, color, footer: 'Game Over' })],
            components: [actionRow],
          });
          collector.stop('stand');
        }
      } catch {
        // Ignore transient interaction errors
      }
    });

    collector.on('end', async () => {
      if (!finished && deck) {
        if (wager.deducted > 0 && interaction.guildId) {
          await creditCasinoPayout(client, interaction.guildId, interaction.user.id, wager.deducted, 0).catch(() => null);
        }
        const disabledRows = disableRows([actionRow]);
        await safeCleanupEdit(message, interaction, {
          embeds: [
            buildEmbed({
              revealDealer: true,
              status: `⏱️ Blackjack timed out due to inactivity.${wager.deducted > 0 ? ' Wager refunded.' : ''}`,
              color: 0x06B6D4,
              footer: 'Game Closed',
            }),
          ],
          components: disabledRows,
        });
      }

      collector.removeAllListeners();
      deck = null;
      playerHand = null;
      dealerHand = null;
      actionRow = null;
    });
  },
};

