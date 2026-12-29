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

const CHOICES = {
  rock: { label: 'Rock', emoji: '🪨', beats: 'scissors' },
  paper: { label: 'Paper', emoji: '📄', beats: 'rock' },
  scissors: { label: 'Scissors', emoji: '✂️', beats: 'paper' },
};
const CHOICE_KEYS = Object.keys(CHOICES);
const INACTIVITY_MS = 45_000;
const MAX_GAME_MS = 5 * 60_000;

function buildChoiceRow(disabled = false, includeReplay = false) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('game_rps_rock')
      .setLabel('Rock')
      .setEmoji('🪨')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId('game_rps_paper')
      .setLabel('Paper')
      .setEmoji('📄')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId('game_rps_scissors')
      .setLabel('Scissors')
      .setEmoji('✂️')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
  );
  if (includeReplay) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId('game_rps_again')
        .setLabel('Play Again')
        .setStyle(ButtonStyle.Success),
    );
  }
  return row;
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('rps')
    .setDescription('Play Rock Paper Scissors solo against Fallen Angel or vs a friend.')
    .addUserOption((option) =>
      option
        .setName('opponent')
        .setDescription('Optional user to challenge (omit to play against Fallen Angel).')
        .setRequired(false),
    ),
  category: 'Fun',

  async execute(interaction) {
    const challenger = interaction.user;
    const opponent = interaction.options.getUser('opponent');

    if (opponent) {
      if (opponent.id === challenger.id) {
        return await interaction.reply({
          embeds: [
            createGameEmbed({
              title: '🪨📄✂️ Rock Paper Scissors',
              description: 'You cannot challenge yourself! Omit `opponent` to play against Fallen Angel.',
              color: 'warning',
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }
      if (opponent.bot) {
        return await interaction.reply({
          embeds: [
            createGameEmbed({
              title: '🪨📄✂️ Rock Paper Scissors',
              description: 'You cannot challenge a bot! Omit `opponent` to play against Fallen Angel.',
              color: 'warning',
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }
    }

    const vsAi = !opponent;
    let wins = 0;
    let losses = 0;
    let ties = 0;
    const picks = new Map();
    let roundFinished = false;
    let controlRow = buildChoiceRow(false, false);

    const buildPromptEmbed = () =>
      createGameEmbed({
        title: '🪨📄✂️ Rock Paper Scissors',
        description: vsAi
          ? `Pick your move against **Fallen Angel**!\n\n**Session Score:** ${wins}W · ${losses}L · ${ties}T`
          : `**${challenger.username}** vs **${opponent.username}**\n\nBoth players: secretly click your move below!`,
        color: 'primary',
        footer: '45s inactivity timeout',
      });

    const message = await sendInitialGameMessage(interaction, {
      embeds: [buildPromptEmbed()],
      components: [controlRow],
    });

    if (!message?.createMessageComponentCollector) {
      return;
    }

    const collector = message.createMessageComponentCollector({
      filter: (i) => i.customId.startsWith('game_rps_'),
      idle: INACTIVITY_MS,
      time: MAX_GAME_MS,
    });

    collector.on('collect', async (i) => {
      try {
        if (i.user.id !== challenger.id && (vsAi || i.user.id !== opponent.id)) {
          await i.reply({
            content: 'This match belongs to other players! Run `/rps` to play your own.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (i.customId === 'game_rps_again' && vsAi) {
          roundFinished = false;
          controlRow = buildChoiceRow(false, false);
          await i.update({
            embeds: [buildPromptEmbed()],
            components: [controlRow],
          });
          return;
        }

        const moveKey = i.customId.slice('game_rps_'.length);
        if (!CHOICES[moveKey]) return;

        if (vsAi) {
          if (roundFinished) {
            await i.deferUpdate().catch(() => {});
            return;
          }
          const aiKey = CHOICE_KEYS[Math.floor(Math.random() * CHOICE_KEYS.length)];
          const userMove = CHOICES[moveKey];
          const aiMove = CHOICES[aiKey];

          let outcomeText;
          let color;
          if (moveKey === aiKey) {
            ties += 1;
            outcomeText = '🤝 **It is a tie!**';
            color = 'warning';
          } else if (userMove.beats === aiKey) {
            wins += 1;
            outcomeText = '🎉 **You win!**';
            color = 'success';
          } else {
            losses += 1;
            outcomeText = '💀 **Fallen Angel wins!**';
            color = 'error';
          }

          roundFinished = true;
          controlRow = buildChoiceRow(true, true);
          await i.update({
            embeds: [
              createGameEmbed({
                title: '🪨📄✂️ Rock Paper Scissors — Result',
                description: [
                  `**You picked:** ${userMove.emoji} ${userMove.label}`,
                  `**Fallen Angel picked:** ${aiMove.emoji} ${aiMove.label}`,
                  '',
                  outcomeText,
                  `**Session Score:** ${wins}W · ${losses}L · ${ties}T`,
                ].join('\n'),
                color,
                footer: 'Click Play Again for another round · 45s timeout',
              }),
            ],
            components: [controlRow],
          });
          return;
        }

        // 2-player mode
        if (roundFinished) {
          await i.deferUpdate().catch(() => {});
          return;
        }

        if (picks.has(i.user.id)) {
          await i.reply({
            content: `You already locked in **${CHOICES[picks.get(i.user.id)].label}**. Waiting for the other player!`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        picks.set(i.user.id, moveKey);

        if (picks.size < 2) {
          const waitingFor = picks.has(challenger.id) ? opponent : challenger;
          await i.update({
            embeds: [
              createGameEmbed({
                title: '🪨📄✂️ Rock Paper Scissors',
                description: `✅ **${i.user.username}** locked in their choice!\n\nWaiting for **${waitingFor.username}** (<@${waitingFor.id}>)...`,
                color: 'info',
                footer: '45s inactivity timeout',
              }),
            ],
            components: [controlRow],
          });
          return;
        }

        const p1Key = picks.get(challenger.id);
        const p2Key = picks.get(opponent.id);
        const p1Move = CHOICES[p1Key];
        const p2Move = CHOICES[p2Key];

        let resultLine;
        let color;
        if (p1Key === p2Key) {
          resultLine = '🤝 **Draw!** Both players chose the same move.';
          color = 'warning';
        } else if (p1Move.beats === p2Key) {
          resultLine = `🏆 **${challenger.username}** wins!`;
          color = 'success';
        } else {
          resultLine = `🏆 **${opponent.username}** wins!`;
          color = 'success';
        }

        roundFinished = true;
        controlRow = buildChoiceRow(true, false);
        await i.update({
          embeds: [
            createGameEmbed({
              title: '🪨📄✂️ Rock Paper Scissors — Result',
              description: [
                `**${challenger.username}:** ${p1Move.emoji} ${p1Move.label}`,
                `**${opponent.username}:** ${p2Move.emoji} ${p2Move.label}`,
                '',
                resultLine,
              ].join('\n'),
              color,
              footer: 'Game Over',
            }),
          ],
          components: [controlRow],
        });
        collector.stop('resolved');
      } catch {
        // Ignore transient interaction race errors
      }
    });

    collector.on('end', async () => {
      if (!roundFinished || vsAi) {
        await safeCleanupEdit(message, interaction, {
          components: disableRows([controlRow]),
        });
      }
      collector.removeAllListeners();
      picks.clear();
      controlRow = null;
    });
  },
};
