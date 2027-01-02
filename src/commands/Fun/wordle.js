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
import { WORDLE_WORDS, evaluateWordleGuess } from './modules/wordleWords.js';
import { getEconomyData, incrementEconomyStat, setEconomyData } from '../../utils/economy.js';
import { evaluateAndAwardAchievements } from '../../services/progressionRoleService.js';

const MAX_ATTEMPTS = 6;
const INACTIVITY_MS = 90_000;
const MAX_GAME_MS = 10 * 60_000;

function buildGiveUpRow(disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('game_wd_giveup')
      .setLabel('Give Up')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
  );
}

function renderBoard(guesses) {
  const lines = [];
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    if (i < guesses.length) {
      lines.push(`${guesses[i].tiles}  \`${guesses[i].word}\``);
    } else {
      lines.push('⬜⬜⬜⬜⬜  `-----`');
    }
  }
  return lines.join('\n');
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('wordle')
    .setDescription('Play a solo 5-letter Wordle guessing game in chat (6 attempts).'),
  category: 'Fun',

  async execute(interaction, _config, client) {
    if (!interaction.channel?.createMessageCollector) {
      return await interaction.reply({
        embeds: [
          createGameEmbed({
            title: '🟩 Wordle',
            description: 'This command requires a text channel where chat guesses can be read.',
            color: 'warning',
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    const target = WORDLE_WORDS[Math.floor(Math.random() * WORDLE_WORDS.length)];
    let guesses = [];
    let finished = false;
    let actionRow = buildGiveUpRow(false);

    const buildEmbed = (statusLine, color = 'primary', footerText = 'Type a 5-letter word in chat · 90s inactivity timeout') =>
      createGameEmbed({
        title: '🟩🟨⬛ Wordle',
        description: `${statusLine}\n\n${renderBoard(guesses)}\n\n**Attempts:** ${guesses.length}/${MAX_ATTEMPTS}`,
        color,
        footer: footerText,
      });

    const message = await sendInitialGameMessage(interaction, {
      embeds: [buildEmbed('Send any **5-letter English word** in this channel to guess!')],
      components: [actionRow],
    });

    if (!message?.createMessageComponentCollector) {
      guesses = null;
      return;
    }

    const buttonCollector = message.createMessageComponentCollector({
      filter: (i) => i.customId === 'game_wd_giveup',
      idle: INACTIVITY_MS,
      time: MAX_GAME_MS,
    });

    const messageCollector = interaction.channel.createMessageCollector({
      filter: (m) => !m.author.bot && m.author.id === interaction.user.id && /^[a-zA-Z]{5}$/.test(m.content.trim()),
      idle: INACTIVITY_MS,
      time: MAX_GAME_MS,
    });

    const stopBoth = (reason) => {
      if (!buttonCollector.ended) buttonCollector.stop(reason);
      if (!messageCollector.ended) messageCollector.stop(reason);
    };

    messageCollector.on('collect', async (m) => {
      try {
        if (finished || !guesses) return;

        const word = m.content.trim().toUpperCase();
        const tiles = evaluateWordleGuess(word, target);
        guesses.push({ word, tiles });
        buttonCollector.resetTimer?.({ idle: INACTIVITY_MS });

        if (word === target) {
          finished = true;
          actionRow = buildGiveUpRow(true);
          await safeCleanupEdit(message, interaction, {
            embeds: [
              buildEmbed(
                `🎉 **Solved!** You found **${target}** in **${guesses.length}/${MAX_ATTEMPTS}** ${guesses.length === 1 ? 'try' : 'tries'}!`,
                'success',
                'Game Complete',
              ),
            ],
            components: [actionRow],
          });
          if (interaction.guildId && interaction.member) {
            const botClient = client || interaction.client;
            const userData = await getEconomyData(botClient, interaction.guildId, interaction.user.id).catch(() => null);
            if (userData) {
              incrementEconomyStat(userData, 'wordleWins', 1);
              await setEconomyData(botClient, interaction.guildId, interaction.user.id, userData).catch(() => {});
              await evaluateAndAwardAchievements(botClient, interaction.guild, interaction.member, userData, {
                channel: interaction.channel,
                announce: true,
              }).catch(() => {});
            }
          }
          stopBoth('won');
          return;
        }

        if (guesses.length >= MAX_ATTEMPTS) {
          finished = true;
          actionRow = buildGiveUpRow(true);
          await safeCleanupEdit(message, interaction, {
            embeds: [
              buildEmbed(
                `💀 **Out of attempts!** The word was **${target}**.`,
                'error',
                'Game Over',
              ),
            ],
            components: [actionRow],
          });
          stopBoth('lost');
          return;
        }

        await safeCleanupEdit(message, interaction, {
          embeds: [buildEmbed(`Last guess: **${word}** — keep going!`)],
          components: [actionRow],
        });
      } catch {
        // Ignore transient message edit errors
      }
    });

    buttonCollector.on('collect', async (i) => {
      try {
        if (finished || !guesses) return;

        if (i.user.id !== interaction.user.id) {
          await i.reply({
            content: 'This is a solo Wordle board! Run `/wordle` to play your own game.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        finished = true;
        actionRow = buildGiveUpRow(true);
        await i.update({
          embeds: [
            buildEmbed(`🏳️ **Gave up!** The word was **${target}**.`, 'error', 'Game Over'),
          ],
          components: [actionRow],
        });
        stopBoth('giveup');
      } catch {
        // Ignore transient interaction errors
      }
    });

    const handleTimeoutEnd = async (reason) => {
      if (finished || !guesses) return;
      finished = true;
      stopBoth(reason);
      const disabledRows = disableRows([actionRow]);
      await safeCleanupEdit(message, interaction, {
        embeds: [
          buildEmbed(`⏱️ **Timed out!** The word was **${target}**.`, 'secondary', 'Game Closed'),
        ],
        components: disabledRows,
      });
    };

    buttonCollector.on('end', async (_collected, reason) => {
      if (!finished) {
        await handleTimeoutEnd(reason);
      }
      buttonCollector.removeAllListeners();
      guesses = null;
      actionRow = null;
    });

    messageCollector.on('end', async (_collected, reason) => {
      if (!finished) {
        await handleTimeoutEnd(reason);
      }
      messageCollector.removeAllListeners();
    });
  },
};
