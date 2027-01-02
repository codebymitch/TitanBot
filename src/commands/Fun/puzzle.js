import {
  ActionRowBuilder,
  AttachmentBuilder,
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
import { generatePuzzleQuestion } from './modules/puzzleBank.js';
import { renderSectionBanner } from '../../utils/canvasCards.js';
import {
  getEconomyData,
  incrementEconomyStat,
  setEconomyData,
  toDiscordTimestamp,
} from '../../utils/economy.js';
import { evaluateAndAwardAchievements } from '../../services/progressionRoleService.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const PUZZLE_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes
const SOLO_TIME_MS = 45_000;
const DUEL_ACCEPT_MS = 35_000;
const DUEL_TIME_MS = 45_000;

const activeSoloUsers = new Set();

function getCooldownKey(guildId, userId) {
  return `puzzle_cd:${guildId}:${userId}`;
}

async function getPuzzleCooldownEnd(client, guildId, userId) {
  if (!client || !guildId || !userId) return 0;
  if (!(client.puzzleCooldowns instanceof Map)) {
    client.puzzleCooldowns = new Map();
  }
  const key = getCooldownKey(guildId, userId);
  const memEnd = Number(client.puzzleCooldowns.get(key) || 0);
  if (memEnd > Date.now()) return memEnd;

  const dbEnd = Number((await client.db?.get?.(key).catch(() => 0)) || 0);
  if (dbEnd > Date.now()) {
    client.puzzleCooldowns.set(key, dbEnd);
    return dbEnd;
  }
  return 0;
}

async function setPuzzleCooldown(client, guildId, userId) {
  const expiresAt = Date.now() + PUZZLE_COOLDOWN_MS;
  if (!client) return expiresAt;
  if (!(client.puzzleCooldowns instanceof Map)) {
    client.puzzleCooldowns = new Map();
  }
  const key = getCooldownKey(guildId, userId);
  client.puzzleCooldowns.set(key, expiresAt);
  await client.db?.set?.(key, expiresAt, Math.ceil(PUZZLE_COOLDOWN_MS / 1000)).catch(() => null);
  return expiresAt;
}

function buildPuzzleButtons(prefix, choices, { revealed = false, pickedIndex = null, correctIndex = null } = {}) {
  const row1 = new ActionRowBuilder();
  const row2 = new ActionRowBuilder();

  for (let i = 0; i < choices.length; i++) {
    let style = ButtonStyle.Primary;
    if (revealed) {
      if (i === correctIndex) {
        style = ButtonStyle.Success;
      } else if (i === pickedIndex) {
        style = ButtonStyle.Danger;
      } else {
        style = ButtonStyle.Secondary;
      }
    }
    const btn = new ButtonBuilder()
      .setCustomId(`${prefix}_${i}`)
      .setLabel(`${LETTERS[i]}. ${choices[i]}`.slice(0, 80))
      .setStyle(style)
      .setDisabled(revealed);

    if (i < 2) {
      row1.addComponents(btn);
    } else {
      row2.addComponents(btn);
    }
  }

  return [row1, row2];
}

async function buildWinBannerAttachment(title, subtitle, badge) {
  try {
    const buffer = await renderSectionBanner({
      title,
      subtitle,
      badge,
      accentColor: '#10B981',
      secondaryColor: '#8B5CF6',
    });
    return new AttachmentBuilder(buffer, { name: 'puzzle-win-banner.png' });
  } catch {
    return null;
  }
}

async function runSoloPuzzle(interaction, client) {
  const guildId = interaction.guildId;
  const userId = interaction.user.id;
  const lockKey = `${guildId}:${userId}`;

  const cooldownEnd = await getPuzzleCooldownEnd(client, guildId, userId);
  if (cooldownEnd > Date.now()) {
    await interaction.editReply({
      content: `⏳ Your brain needs a quick breather! Next **Solo Puzzle** reward unlocks ${toDiscordTimestamp(cooldownEnd, 'R')}.`,
    }).catch(() => null);
    return;
  }

  if (activeSoloUsers.has(lockKey)) {
    await interaction.editReply({
      content: '🧩 You already have an active **Solo Puzzle** open in this channel! Solve or let it expire first.',
    }).catch(() => null);
    return;
  }

  activeSoloUsers.add(lockKey);
  const puzzle = generatePuzzleQuestion();
  const endsAt = Date.now() + SOLO_TIME_MS;
  const initialRows = buildPuzzleButtons('game_puz_solo', puzzle.choices);

  const embed = createGameEmbed({
    title: `🧩 Solo Puzzle — ${puzzle.category} (${puzzle.difficulty})`,
    description: [
      puzzle.prompt,
      '',
      `💰 **Reward:** **${puzzle.rewardCoins.toLocaleString()} Coins**`,
      `⏱️ **Time Limit:** Ends ${toDiscordTimestamp(endsAt, 'R')}`,
    ].join('\n'),
    color: 0x8B5CF6,
    footer: `${interaction.user.username} · 1 attempt only · 5m cooldown after win`,
  });

  const message = await sendInitialGameMessage(interaction, {
    embeds: [embed],
    components: initialRows,
  });

  if (!message?.createMessageComponentCollector) {
    activeSoloUsers.delete(lockKey);
    return;
  }

  let finished = false;
  const collector = message.createMessageComponentCollector({
    filter: (i) => i.customId.startsWith('game_puz_solo_'),
    time: SOLO_TIME_MS,
  });

  collector.on('collect', async (i) => {
    try {
      if (i.user.id !== userId) {
        await i.reply({
          content: 'This Solo Puzzle belongs to someone else. Run `/puzzle` to play yours!',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      if (finished) {
        await i.deferUpdate().catch(() => null);
        return;
      }

      const picked = Number.parseInt(i.customId.slice('game_puz_solo_'.length), 10);
      if (!Number.isInteger(picked) || picked < 0 || picked >= puzzle.choices.length) return;

      finished = true;
      const isCorrect = picked === puzzle.correctIndex;
      const revealedRows = buildPuzzleButtons('game_puz_solo', puzzle.choices, {
        revealed: true,
        pickedIndex: picked,
        correctIndex: puzzle.correctIndex,
      });

      if (isCorrect) {
        const userData = await getEconomyData(client, guildId, userId);
        userData.wallet = (userData.wallet || 0) + puzzle.rewardCoins;
        incrementEconomyStat(userData, 'puzzlesWon', 1);
        await setEconomyData(client, guildId, userId, userData);
        await evaluateAndAwardAchievements(client, interaction.guild, interaction.member, userData, {
          channel: interaction.channel,
          announce: true,
        }).catch(() => {});

        let warLine = '';
        try {
          const { isMeZeroChannelForGuild, awardWarSkirmishPoints } = await import('../../services/realmService.js');
          if (await isMeZeroChannelForGuild(guildId, interaction.channelId)) {
            const warRes = await awardWarSkirmishPoints(client, guildId, { points: 10, reason: 'Me:Zero Puzzle Skirmish' });
            if (warRes?.pointsAwarded) {
              warLine = `\n⚔️ **Me:Zero Skirmish:** **+${warRes.pointsAwarded} War Points** to **${interaction.guild.name}**!`;
            }
          }
        } catch {}

        const nextUnlock = await setPuzzleCooldown(client, guildId, userId);
        const banner = await buildWinBannerAttachment(
          'PUZZLE SOLVED!',
          `${interaction.user.username} • +${puzzle.rewardCoins} Coins`,
          puzzle.category.toUpperCase(),
        );

        const winEmbed = createGameEmbed({
          title: `✅ Puzzle Solved! (+${puzzle.rewardCoins.toLocaleString()} Coins)`,
          description: [
            puzzle.prompt,
            '',
            `💡 **Solution:** ${puzzle.explanation}`,
            `🏦 **New Wallet Balance:** **${userData.wallet.toLocaleString()} Coins**`,
            `⏳ **Next Solo Puzzle:** ${toDiscordTimestamp(nextUnlock, 'R')}${warLine}`,
          ].join('\n'),
          color: 'success',
          footer: `Winner: ${interaction.user.username}`,
        });
        if (banner) winEmbed.setImage('attachment://puzzle-win-banner.png');

        await i.update({
          embeds: [winEmbed],
          components: revealedRows,
          ...(banner ? { files: [banner] } : {}),
        }).catch(() => null);
      } else {
        const correctLabel = `${LETTERS[puzzle.correctIndex]}. ${puzzle.choices[puzzle.correctIndex]}`;
        const loseEmbed = createGameEmbed({
          title: '❌ Incorrect Answer',
          description: [
            puzzle.prompt,
            '',
            `🎯 **Correct Answer:** **${correctLabel}**`,
            `💡 **Why:** ${puzzle.explanation}`,
          ].join('\n'),
          color: 'error',
          footer: 'No reward earned · Try another /puzzle!',
        });
        await i.update({
          embeds: [loseEmbed],
          components: revealedRows,
        }).catch(() => null);
      }

      collector.stop('answered');
    } catch {
      // Ignore transient interaction race errors
    }
  });

  collector.on('end', async (_collected, reason) => {
    activeSoloUsers.delete(lockKey);
    if (reason === 'answered' || finished) {
      collector.removeAllListeners();
      return;
    }

    const revealedRows = buildPuzzleButtons('game_puz_solo', puzzle.choices, {
      revealed: true,
      correctIndex: puzzle.correctIndex,
    });
    const correctLabel = `${LETTERS[puzzle.correctIndex]}. ${puzzle.choices[puzzle.correctIndex]}`;
    await safeCleanupEdit(message, interaction, {
      embeds: [
        createGameEmbed({
          title: '⏰ Time Expired',
          description: [
            puzzle.prompt,
            '',
            `🎯 **Correct Answer:** **${correctLabel}**`,
            `💡 **Explanation:** ${puzzle.explanation}`,
          ].join('\n'),
          color: 'warning',
          footer: 'No answer submitted in time',
        }),
      ],
      components: disableRows(revealedRows),
    });
    collector.removeAllListeners();
  });
}

async function runDuelPuzzle(interaction, client) {
  const guildId = interaction.guildId;
  const challenger = interaction.user;
  const opponent = interaction.options.getUser('opponent');
  const wager = Math.max(0, Math.min(50000, interaction.options.getInteger('wager') || 0));

  if (!opponent) {
    await interaction.editReply({
      embeds: [
        createGameEmbed({
          title: '⚔️ Opponent Required',
          description: 'Pick an opponent to challenge: `/puzzle mode:1v1 opponent:@user`.',
          color: 'warning',
        }),
      ],
    }).catch(() => null);
    return;
  }

  if (opponent.id === challenger.id || opponent.bot) {
    await interaction.editReply({
      embeds: [
        createGameEmbed({
          title: '❌ Invalid Opponent',
          description: 'You must challenge another human member in this server.',
          color: 'error',
        }),
      ],
    }).catch(() => null);
    return;
  }

  if (wager > 0) {
    const challengerData = await getEconomyData(client, guildId, challenger.id);
    const opponentData = await getEconomyData(client, guildId, opponent.id);
    if ((challengerData.wallet || 0) < wager) {
      await interaction.editReply({
        content: `💸 You need **${wager.toLocaleString()} Coins** in your wallet to wager that amount (you have **${(challengerData.wallet || 0).toLocaleString()}**).`,
      }).catch(() => null);
      return;
    }
    if ((opponentData.wallet || 0) < wager) {
      await interaction.editReply({
        content: `💸 **${opponent.username}** only has **${(opponentData.wallet || 0).toLocaleString()} Coins** in their wallet and cannot cover a **${wager.toLocaleString()} Coin** wager.`,
      }).catch(() => null);
      return;
    }
  }

  const challengeExpiresAt = Date.now() + DUEL_ACCEPT_MS;
  const challengeRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('game_puz_accept')
      .setLabel('Accept Duel')
      .setEmoji('⚔️')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('game_puz_decline')
      .setLabel('Decline')
      .setEmoji('✖️')
      .setStyle(ButtonStyle.Danger),
  );

  const challengeEmbed = createGameEmbed({
    title: '⚔️ 1v1 Puzzle Duel Challenge!',
    description: [
      `${challenger} challenges ${opponent} to a live **Puzzle Race**!`,
      '',
      wager > 0
        ? `🪙 **Wager:** **${wager.toLocaleString()} Coins** each (Winner takes **${(wager * 2).toLocaleString()} Coins**)`
        : '🏆 **Prize:** **150–400 Bonus Coins** to the fastest solver!',
      `⏱️ Challenge expires ${toDiscordTimestamp(challengeExpiresAt, 'R')}`,
    ].join('\n'),
    color: 0x06B6D4,
    footer: `Only ${opponent.username} can accept or decline`,
  });

  const message = await sendInitialGameMessage(interaction, {
    content: `${opponent}`,
    embeds: [challengeEmbed],
    components: [challengeRow],
  });

  if (!message?.createMessageComponentCollector) return;

  const acceptCollector = message.createMessageComponentCollector({
    filter: (i) => i.customId === 'game_puz_accept' || i.customId === 'game_puz_decline',
    time: DUEL_ACCEPT_MS,
  });

  let accepted = false;
  let declined = false;

  acceptCollector.on('collect', async (i) => {
    try {
      if (i.user.id !== opponent.id && !(i.customId === 'game_puz_decline' && i.user.id === challenger.id)) {
        await i.reply({
          content: `Only **${opponent.username}** can respond to this duel challenge!`,
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      if (i.customId === 'game_puz_decline') {
        declined = true;
        await i.update({
          content: '',
          embeds: [
            createGameEmbed({
              title: '❌ Duel Declined',
              description: `${opponent} declined the puzzle duel challenge.`,
              color: 'error',
            }),
          ],
          components: [],
        }).catch(() => null);
        acceptCollector.stop('declined');
        return;
      }

      if (wager > 0) {
        const cData = await getEconomyData(client, guildId, challenger.id);
        const oData = await getEconomyData(client, guildId, opponent.id);
        if ((cData.wallet || 0) < wager || (oData.wallet || 0) < wager) {
          declined = true;
          await i.update({
            content: '',
            embeds: [
              createGameEmbed({
                title: '❌ Insufficient Balance',
                description: 'One of the duelists no longer has enough Coins to cover the wager.',
                color: 'error',
              }),
            ],
            components: [],
          }).catch(() => null);
          acceptCollector.stop('insufficient');
          return;
        }
      }

      accepted = true;
      acceptCollector.stop('accepted');

      const puzzle = generatePuzzleQuestion();
      const duelEndsAt = Date.now() + DUEL_TIME_MS;
      const duelRows = buildPuzzleButtons('game_puz_duel', puzzle.choices);
      const wrongGuessers = new Set();

      const buildDuelEmbed = (statusNote = 'First player to press the **correct** answer wins!') =>
        createGameEmbed({
          title: `⚔️ 1v1 Puzzle Duel — ${puzzle.category} (${puzzle.difficulty})`,
          description: [
            `**Players:** ${challenger} vs ${opponent}`,
            wager > 0
              ? `🪙 **Pot:** **${(wager * 2).toLocaleString()} Coins**`
              : `💰 **Winner Reward:** **${puzzle.rewardCoins.toLocaleString()} Coins**`,
            `⏱️ **Ends:** ${toDiscordTimestamp(duelEndsAt, 'R')}`,
            '',
            puzzle.prompt,
            '',
            statusNote,
          ].join('\n'),
          color: 0xF59E0B,
          footer: 'One attempt per player — choose carefully!',
        });

      await i.update({
        content: '',
        embeds: [buildDuelEmbed()],
        components: duelRows,
      }).catch(() => null);

      const duelCollector = message.createMessageComponentCollector({
        filter: (btn) => btn.customId.startsWith('game_puz_duel_'),
        time: DUEL_TIME_MS,
      });

      let duelFinished = false;

      duelCollector.on('collect', async (btn) => {
        try {
          if (btn.user.id !== challenger.id && btn.user.id !== opponent.id) {
            await btn.reply({
              content: 'This 1v1 duel is locked to the two contenders. Start your own with `/puzzle mode:1v1`!',
              flags: MessageFlags.Ephemeral,
            }).catch(() => null);
            return;
          }

          if (duelFinished) {
            await btn.deferUpdate().catch(() => null);
            return;
          }

          if (wrongGuessers.has(btn.user.id)) {
            await btn.reply({
              content: '❌ You already used your one guess in this duel! Waiting on your opponent...',
              flags: MessageFlags.Ephemeral,
            }).catch(() => null);
            return;
          }

          const picked = Number.parseInt(btn.customId.slice('game_puz_duel_'.length), 10);
          if (!Number.isInteger(picked) || picked < 0 || picked >= puzzle.choices.length) return;

          if (picked === puzzle.correctIndex) {
            duelFinished = true;
            const winnerUser = btn.user;
            const loserUser = winnerUser.id === challenger.id ? opponent : challenger;

            const winnerData = await getEconomyData(client, guildId, winnerUser.id);
            const loserData = await getEconomyData(client, guildId, loserUser.id);

            let prizeSummary;
            if (wager > 0) {
              const actualLoss = Math.min(loserData.wallet || 0, wager);
              loserData.wallet = Math.max(0, (loserData.wallet || 0) - actualLoss);
              winnerData.wallet = (winnerData.wallet || 0) + actualLoss;
              await setEconomyData(client, guildId, loserUser.id, loserData);
              prizeSummary = `+${actualLoss.toLocaleString()} Coins won from ${loserUser.username}!`;
            } else {
              winnerData.wallet = (winnerData.wallet || 0) + puzzle.rewardCoins;
              prizeSummary = `+${puzzle.rewardCoins.toLocaleString()} Bonus Coins!`;
            }
            incrementEconomyStat(winnerData, 'puzzlesWon', 1);
            await setEconomyData(client, guildId, winnerUser.id, winnerData);
            const winnerMember = await interaction.guild?.members?.fetch(winnerUser.id).catch(() => null);
            if (winnerMember) {
              await evaluateAndAwardAchievements(client, interaction.guild, winnerMember, winnerData, {
                channel: interaction.channel,
                announce: true,
              }).catch(() => {});
            }

            const revealed = buildPuzzleButtons('game_puz_duel', puzzle.choices, {
              revealed: true,
              pickedIndex: picked,
              correctIndex: puzzle.correctIndex,
            });
            const winBanner = await buildWinBannerAttachment(
              '1v1 DUEL CHAMPION!',
              `${winnerUser.username} defeated ${loserUser.username} • ${prizeSummary}`,
              wager > 0 ? `${(wager * 2).toLocaleString()} POT` : 'DUEL VICTORY',
            );

            const winEmbed = createGameEmbed({
              title: `🏆 ${winnerUser.username} Wins the Puzzle Duel!`,
              description: [
                `${winnerUser} solved it first and defeated ${loserUser}!`,
                '',
                `💰 **Payout:** **${prizeSummary}**`,
                `💡 **Solution:** ${puzzle.explanation}`,
              ].join('\n'),
              color: 'success',
              thumbnail: winnerUser.displayAvatarURL({ extension: 'png', size: 128 }),
              footer: `Winner Wallet: ${winnerData.wallet.toLocaleString()} Coins`,
            });
            if (winBanner) winEmbed.setImage('attachment://puzzle-win-banner.png');

            await btn.update({
              embeds: [winEmbed],
              components: revealed,
              ...(winBanner ? { files: [winBanner] } : {}),
            }).catch(() => null);

            duelCollector.stop('won');
            return;
          }

          // Wrong answer locks this contender out; if both contenders missed, end as draw
          wrongGuessers.add(btn.user.id);
          if (wrongGuessers.size >= 2) {
            duelFinished = true;
            const revealed = buildPuzzleButtons('game_puz_duel', puzzle.choices, {
              revealed: true,
              correctIndex: puzzle.correctIndex,
            });
            const correctLabel = `${LETTERS[puzzle.correctIndex]}. ${puzzle.choices[puzzle.correctIndex]}`;
            await btn.update({
              embeds: [
                createGameEmbed({
                  title: '🤝 Duel Draw — Both Missed!',
                  description: [
                    puzzle.prompt,
                    '',
                    `🎯 **Correct Answer:** **${correctLabel}**`,
                    `💡 **Explanation:** ${puzzle.explanation}`,
                    wager > 0 ? '🪙 Wagers were untouched.' : '',
                  ].filter(Boolean).join('\n'),
                  color: 'warning',
                }),
              ],
              components: revealed,
            }).catch(() => null);
            duelCollector.stop('draw');
            return;
          }

          const remainingUser = btn.user.id === challenger.id ? opponent : challenger;
          await btn.update({
            embeds: [
              buildDuelEmbed(
                `❌ **${btn.user.username}** guessed wrong! ${remainingUser} has the floor to win!`,
              ),
            ],
            components: duelRows,
          }).catch(() => null);
        } catch {
          // Ignore transient race errors
        }
      });

      duelCollector.on('end', async (_c, reason) => {
        if (duelFinished || reason === 'won' || reason === 'draw') {
          duelCollector.removeAllListeners();
          return;
        }
        const revealed = buildPuzzleButtons('game_puz_duel', puzzle.choices, {
          revealed: true,
          correctIndex: puzzle.correctIndex,
        });
        const correctLabel = `${LETTERS[puzzle.correctIndex]}. ${puzzle.choices[puzzle.correctIndex]}`;
        await safeCleanupEdit(message, interaction, {
          embeds: [
            createGameEmbed({
              title: '⏰ 1v1 Duel Timed Out',
              description: [
                puzzle.prompt,
                '',
                `🎯 **Correct Answer:** **${correctLabel}**`,
                `💡 **Explanation:** ${puzzle.explanation}`,
                wager > 0 ? '🪙 Wagers were untouched.' : '',
              ].filter(Boolean).join('\n'),
              color: 'secondary',
            }),
          ],
          components: disableRows(revealed),
        });
        duelCollector.removeAllListeners();
      });
    } catch {
      // Ignore transient challenge interaction errors
    }
  });

  acceptCollector.on('end', async () => {
    if (!accepted && !declined) {
      await safeCleanupEdit(message, interaction, {
        content: '',
        embeds: [
          createGameEmbed({
            title: '⏰ Challenge Expired',
            description: `${opponent} did not respond in time.`,
            color: 'secondary',
          }),
        ],
        components: disableRows([challengeRow]),
      });
    }
    acceptCollector.removeAllListeners();
  });
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('puzzle')
    .setDescription('Solve timed puzzles for Coins or race another member in a 1v1 duel!')
    .addStringOption((opt) =>
      opt
        .setName('mode')
        .setDescription('Choose Solo timed puzzle or 1v1 live duel (default: Solo)')
        .setRequired(false)
        .addChoices(
          { name: 'Solo (150–400 Coins · 5m Cooldown)', value: 'solo' },
          { name: '1v1 Duel (Race Opponent)', value: '1v1' },
        ),
    )
    .addUserOption((opt) =>
      opt
        .setName('opponent')
        .setDescription('Member to challenge (required for 1v1 mode)')
        .setRequired(false),
    )
    .addIntegerOption((opt) =>
      opt
        .setName('wager')
        .setDescription('Optional Coins wager for 1v1 Duel (0 = free bonus prize)')
        .setRequired(false)
        .setMinValue(0)
        .setMaxValue(50000),
    ),
  category: 'Fun',

  async execute(interaction, _config, client) {
    if (!interaction.guildId) {
      await interaction.reply({
        content: 'Run `/puzzle` inside a server to earn Coins and challenge friends!',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }

    const mode = interaction.options.getString('mode') || 'solo';
    if (mode === '1v1') {
      await runDuelPuzzle(interaction, client);
    } else {
      await runSoloPuzzle(interaction, client);
    }
  },
};
