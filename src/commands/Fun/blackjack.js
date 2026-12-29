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
  data: new SlashCommandBuilder()
    .setName('blackjack')
    .setDescription('Play a solo game of Blackjack against Fallen Angel.'),
  category: 'Fun',

  async execute(interaction) {
    let deck = createShuffledDeck();
    let playerHand = [deck.pop(), deck.pop()];
    let dealerHand = [deck.pop(), deck.pop()];
    let finished = false;
    let actionRow = buildActionRow(false);

    const buildEmbed = ({ revealDealer = false, status = 'Choose **Hit** to draw or **Stand** to hold.', color = 'primary', footer = 'Game times out after 45s of inactivity.' } = {}) => {
      const playerTotal = calculateHandValue(playerHand);
      const dealerUpValue = calculateHandValue([dealerHand[0]]);
      const dealerTotal = revealDealer ? calculateHandValue(dealerHand) : `${dealerUpValue} + ?`;

      return createGameEmbed({
        title: '🃏 Blackjack — vs Fallen Angel',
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
        resultText = '🤝 **Push!** Both you and Fallen Angel hit natural Blackjack (21)!';
        color = 'warning';
      } else if (playerInitial === 21) {
        resultText = '🎉 **Blackjack!** You hit 21 on the deal and beat Fallen Angel!';
        color = 'success';
      } else {
        resultText = '💀 **Fallen Angel wins!** Dealer revealed a natural Blackjack (21).';
        color = 'error';
      }

      const disabledRow = buildActionRow(true);
      await sendInitialGameMessage(interaction, {
        embeds: [buildEmbed({ revealDealer: true, status: resultText, color, footer: 'Game Over' })],
        components: [disabledRow],
      });
      deck = null;
      playerHand = null;
      dealerHand = null;
      return;
    }

    const message = await sendInitialGameMessage(interaction, {
      embeds: [buildEmbed()],
      components: [actionRow],
    });

    if (!message?.createMessageComponentCollector) {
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

        if (i.customId === 'game_bj_hit') {
          playerHand.push(deck.pop());
          const playerTotal = calculateHandValue(playerHand);

          if (playerTotal > 21) {
            finished = true;
            actionRow = buildActionRow(true);
            await i.update({
              embeds: [
                buildEmbed({
                  revealDealer: true,
                  status: `💥 **Bust!** You went over 21 (${playerTotal}). Fallen Angel wins!`,
                  color: 'error',
                  footer: 'Game Over',
                }),
              ],
              components: [actionRow],
            });
            collector.stop('bust');
            return;
          }

          if (playerTotal === 21) {
            // Auto-stand on 21 and resolve dealer
            while (calculateHandValue(dealerHand) < 17 && deck.length > 0) {
              dealerHand.push(deck.pop());
            }
            const dealerTotal = calculateHandValue(dealerHand);
            finished = true;
            actionRow = buildActionRow(true);

            let status;
            let color;
            if (dealerTotal > 21) {
              status = `🎉 **You win!** You hit 21 and Fallen Angel busted with ${dealerTotal}!`;
              color = 'success';
            } else if (dealerTotal === 21) {
              status = '🤝 **Push!** Both you and Fallen Angel finished at 21.';
              color = 'warning';
            } else {
              status = `🎉 **You win!** Your 21 beats Fallen Angel's ${dealerTotal}!`;
              color = 'success';
            }

            await i.update({
              embeds: [buildEmbed({ revealDealer: true, status, color, footer: 'Game Over' })],
              components: [actionRow],
            });
            collector.stop('resolved');
            return;
          }

          await i.update({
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
            status = `🎉 **You win!** Fallen Angel busted with ${dealerTotal}!`;
            color = 'success';
          } else if (playerTotal > dealerTotal) {
            status = `🎉 **You win!** Your ${playerTotal} beats Fallen Angel's ${dealerTotal}!`;
            color = 'success';
          } else if (playerTotal < dealerTotal) {
            status = `💀 **Fallen Angel wins!** Dealer's ${dealerTotal} beats your ${playerTotal}.`;
            color = 'error';
          } else {
            status = `🤝 **Push!** You both tied at ${playerTotal}.`;
            color = 'warning';
          }

          await i.update({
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
        const disabledRows = disableRows([actionRow]);
        await safeCleanupEdit(message, interaction, {
          embeds: [
            buildEmbed({
              revealDealer: true,
              status: '⏱️ Blackjack timed out due to inactivity.',
              color: 'secondary',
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
