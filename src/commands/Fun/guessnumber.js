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

const INACTIVITY_MS = 45_000;
const MAX_GAME_MS = 5 * 60_000;

function buildControlRow(low, high, hintsUsed, disabled = false) {
  const midpoint = Math.floor((low + high) / 2);
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('game_gn_midpoint')
      .setLabel(`Guess ${midpoint}`)
      .setEmoji('🎯')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId('game_gn_hint')
      .setLabel(`Range Hint (${Math.max(0, 2 - hintsUsed)} left)`)
      .setEmoji('💡')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled || hintsUsed >= 2 || low >= high),
    new ButtonBuilder()
      .setCustomId('game_gn_giveup')
      .setLabel('Give Up')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
  );
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('guessnumber')
    .setDescription('Guess the secret number with Higher/Lower feedback and range hints.')
    .addIntegerOption((option) =>
      option
        .setName('max')
        .setDescription('Maximum number in the range (default: 100)')
        .setRequired(false)
        .addChoices(
          { name: '50 (1 - 50)', value: 50 },
          { name: '100 (1 - 100)', value: 100 },
          { name: '500 (1 - 500)', value: 500 },
        ),
    ),
  category: 'Fun',

  async execute(interaction) {
    if (!interaction.channel?.createMessageCollector) {
      return await interaction.reply({
        embeds: [
          createGameEmbed({
            title: '🔢 Guess the Number',
            description: 'This command requires a text channel where chat messages can be read.',
            color: 'warning',
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    const max = interaction.options.getInteger('max') ?? 100;
    const secret = Math.floor(Math.random() * max) + 1;
    let low = 1;
    let high = max;
    let attempts = 0;
    let hintsUsed = 0;
    let history = [];
    let finished = false;

    const buildEmbed = (statusLine, color = 'primary', footerText = 'Type a number in chat or use the buttons · 45s timeout') => {
      const historyText = history.length > 0 ? history.slice(-6).join('\n') : 'No guesses yet.';
      return createGameEmbed({
        title: `🔢 Guess the Number (1–${max})`,
        description: `${statusLine}\n\n**Current Range:** \`${low} – ${high}\` · **Attempts:** \`${attempts}\``,
        color,
        fields: [{ name: 'Recent Guesses', value: historyText, inline: false }],
        footer: footerText,
      });
    };

    let currentRow = buildControlRow(low, high, hintsUsed, false);
    const message = await sendInitialGameMessage(interaction, {
      embeds: [buildEmbed('Type a number in chat or click a button below to start guessing!')],
      components: [currentRow],
    });

    if (!message?.createMessageComponentCollector) {
      return;
    }

    const componentCollector = message.createMessageComponentCollector({
      filter: (i) => i.customId.startsWith('game_gn_'),
      idle: INACTIVITY_MS,
      time: MAX_GAME_MS,
    });

    const messageCollector = interaction.channel.createMessageCollector({
      filter: (m) => !m.author.bot && m.author.id === interaction.user.id && /^\d+$/.test(m.content.trim()),
      idle: INACTIVITY_MS,
      time: MAX_GAME_MS,
    });

    const stopBoth = (reason) => {
      if (!componentCollector.ended) componentCollector.stop(reason);
      if (!messageCollector.ended) messageCollector.stop(reason);
    };

    const processGuess = async (guess) => {
      attempts += 1;

      if (guess < 1 || guess > max) {
        history.push(`\`${guess}\` — Out of range (1–${max})`);
        return {
          won: false,
          status: `⚠️ Pick a number between **1** and **${max}**.`,
          color: 'warning',
        };
      }

      if (guess === secret) {
        history.push(`✅ \`${guess}\` — Exact match!`);
        finished = true;
        return {
          won: true,
          status: `🎉 **Correct!** You guessed **${secret}** in **${attempts}** ${attempts === 1 ? 'attempt' : 'attempts'}!`,
          color: 'success',
        };
      }

      if (guess < secret) {
        if (guess + 1 > low) low = guess + 1;
        history.push(`⬆️ \`${guess}\` — Too low (Higher)`);
        return {
          won: false,
          status: `⬆️ **Higher!** The secret number is greater than **${guess}**.`,
          color: 'info',
        };
      }

      if (guess - 1 < high) high = guess - 1;
      history.push(`⬇️ \`${guess}\` — Too high (Lower)`);
      return {
        won: false,
        status: `⬇️ **Lower!** The secret number is less than **${guess}**.`,
        color: 'info',
      };
    };

    messageCollector.on('collect', async (m) => {
      try {
        if (finished) return;
        const guess = Number.parseInt(m.content.trim(), 10);
        const outcome = await processGuess(guess);

        if (!finished) {
          componentCollector.resetTimer?.({ idle: INACTIVITY_MS });
          currentRow = buildControlRow(low, high, hintsUsed, false);
          await safeCleanupEdit(message, interaction, {
            embeds: [buildEmbed(outcome.status, outcome.color)],
            components: [currentRow],
          });
        } else {
          currentRow = buildControlRow(low, high, hintsUsed, true);
          await safeCleanupEdit(message, interaction, {
            embeds: [buildEmbed(outcome.status, outcome.color, 'Game Over')],
            components: [currentRow],
          });
          stopBoth('won');
        }
      } catch {
        // Ignore transient edit errors
      }
    });

    componentCollector.on('collect', async (i) => {
      try {
        if (finished) return;

        if (i.user.id !== interaction.user.id) {
          await i.reply({
            content: 'This is a solo game! Run `/guessnumber` to start your own.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        messageCollector.resetTimer?.({ idle: INACTIVITY_MS });

        if (i.customId === 'game_gn_giveup') {
          finished = true;
          currentRow = buildControlRow(low, high, hintsUsed, true);
          await i.update({
            embeds: [
              buildEmbed(`🏳️ **Gave up!** The secret number was **${secret}**.`, 'error', 'Game Over'),
            ],
            components: [currentRow],
          });
          stopBoth('giveup');
          return;
        }

        if (i.customId === 'game_gn_hint') {
          if (hintsUsed >= 2 || low >= high) {
            await i.deferUpdate().catch(() => {});
            return;
          }
          hintsUsed += 1;
          const mid = Math.floor((low + high) / 2);
          let hintText;
          if (secret <= mid) {
            high = mid;
            hintText = `💡 **Hint:** The number is in the lower half (**${low}–${high}**)!`;
          } else {
            low = mid + 1;
            hintText = `💡 **Hint:** The number is in the upper half (**${low}–${high}**)!`;
          }
          if (hintsUsed === 2) {
            hintText += ` Also, it is **${secret % 2 === 0 ? 'Even' : 'Odd'}**.`;
          }

          currentRow = buildControlRow(low, high, hintsUsed, false);
          await i.update({
            embeds: [buildEmbed(hintText, 'warning')],
            components: [currentRow],
          });
          return;
        }

        if (i.customId === 'game_gn_midpoint') {
          const midGuess = Math.floor((low + high) / 2);
          const outcome = await processGuess(midGuess);
          currentRow = buildControlRow(low, high, hintsUsed, outcome.won);
          await i.update({
            embeds: [
              buildEmbed(
                outcome.status,
                outcome.color,
                outcome.won ? 'Game Over' : undefined,
              ),
            ],
            components: [currentRow],
          });
          if (outcome.won) {
            stopBoth('won');
          }
        }
      } catch {
        // Ignore transient interaction errors
      }
    });

    const handleEnd = async (reason) => {
      if (finished) return;
      finished = true;
      stopBoth(reason);
      const disabledRows = disableRows([currentRow]);
      await safeCleanupEdit(message, interaction, {
        embeds: [
          buildEmbed(
            `⏱️ **Time's up!** The secret number was **${secret}**.`,
            'secondary',
            'Game Closed',
          ),
        ],
        components: disabledRows,
      });
    };

    componentCollector.on('end', async (_collected, reason) => {
      if (!finished) {
        await handleEnd(reason);
      }
      componentCollector.removeAllListeners();
      history = null;
      currentRow = null;
    });

    messageCollector.on('end', async (_collected, reason) => {
      if (!finished) {
        await handleEnd(reason);
      }
      messageCollector.removeAllListeners();
    });
  },
};
