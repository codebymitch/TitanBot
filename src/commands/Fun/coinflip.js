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

const FLIP_ANIMATION_MS = 650;
const REPLAY_IDLE_MS = 45_000;
const MAX_SESSION_MS = 5 * 60_000;

function buildFlipRow(pickedSide, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('game_cf_again')
      .setLabel(`Flip Again (${pickedSide})`)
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
  data: new SlashCommandBuilder()
    .setName('coinflip')
    .setDescription('Call Heads or Tails and flip a coin with instant replay.')
    .addStringOption((option) =>
      option
        .setName('side')
        .setDescription('Choose Heads or Tails')
        .setRequired(true)
        .addChoices(
          { name: 'Heads', value: 'Heads' },
          { name: 'Tails', value: 'Tails' },
        ),
    ),
  category: 'Fun',

  async execute(interaction) {
    const pickedSide = interaction.options.getString('side', true);
    let wins = 0;
    let losses = 0;
    let streak = 0;
    let flipTimer = null;
    let isFlipping = true;
    let ended = false;
    let controlRow = buildFlipRow(pickedSide, true);

    const buildSpinEmbed = () =>
      createGameEmbed({
        title: '🪙 Coinflip — Tossing...',
        description: `**Your Call:** ${pickedSide}\n\n✨ *The coin spins through the air...*`,
        color: 'info',
      });

    const buildResultEmbed = (result, footerText = 'Click Flip Again to replay · 45s timeout') => {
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
            ? `🎉 Nice call! **Streak:** \`${streak}\``
            : `💨 Better luck next toss!`,
        ].join('\n'),
        color: won ? 'success' : 'error',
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

      isFlipping = true;
      controlRow = buildFlipRow(pickedSide, true);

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
        if (result === pickedSide) {
          wins += 1;
          streak += 1;
        } else {
          losses += 1;
          streak = 0;
        }

        isFlipping = false;
        controlRow = buildFlipRow(pickedSide, false);
        await safeCleanupEdit(message, interaction, {
          embeds: [buildResultEmbed(result)],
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
