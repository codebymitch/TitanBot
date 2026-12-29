// giveawayButtons.js

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { logger } from '../utils/logger.js';
import { createGameEmbed } from '../commands/Fun/modules/gameUtils.js';
import { getGuildGiveaways, saveGiveaway, isGiveawayEnded } from '../utils/giveaways.js';
import { getUserLevelData } from '../services/leveling/leveling.js';
import {
  createGiveawayButtons,
  createGiveawayEmbed,
  deliverGiveawayRewards,
  endGiveaway,
  getParticipantEntryCount,
  getTotalEntryCount,
  getUserEntries,
  isUserRateLimited,
  recordUserInteraction,
  selectWinners,
} from '../services/giveawayService.js';

const PAGE_SIZE = 10;

function isGiveawayManager(member, giveaway) {
  if (!member) return false;
  if (giveaway?.hostId && member.id === giveaway.hostId) return true;
  return (
    member.permissions?.has(PermissionFlagsBits.Administrator) ||
    member.permissions?.has(PermissionFlagsBits.ManageGuild) ||
    member.permissions?.has(PermissionFlagsBits.ManageEvents)
  );
}

export function buildParticipantsPagePayload(giveaway, viewerId, member, requestedPage = 1) {
  const participants = Array.isArray(giveaway?.participants) ? giveaway.participants : [];
  const totalParticipants = participants.length;
  const totalPages = Math.max(1, Math.ceil(totalParticipants / PAGE_SIZE));
  const page = Math.min(Math.max(1, Number(requestedPage) || 1), totalPages);
  const startIdx = (page - 1) * PAGE_SIZE;
  const slice = participants.slice(startIdx, startIdx + PAGE_SIZE);

  const totalEntries = getTotalEntryCount(giveaway);
  const yourEntries = getUserEntries(giveaway, viewerId);
  const chancePct =
    totalEntries > 0 && yourEntries > 0
      ? ((yourEntries / totalEntries) * 100).toFixed(yourEntries === totalEntries ? 0 : 1)
      : '0';

  const listLines =
    slice.length > 0
      ? slice.map((uid, idx) => {
          const rank = startIdx + idx + 1;
          const entries = getUserEntries(giveaway, uid);
          const suffix = entries > 1 ? ` *(+${entries - 1} bonus • ${entries} entries)*` : '';
          return `**${rank}.** <@${uid}>${suffix}`;
        })
      : ['*No participants have joined yet.*'];

  const embed = createGameEmbed({
    title: `Giveaway Participants (Page ${page}/${totalPages})`,
    description: [
      `**Prize:** ${giveaway.prize}`,
      '',
      ...listLines,
      '',
      '━━━━━━━━━━━━━━━━━━━━',
      `**Total Participants:** ${totalParticipants}`,
      `**Total Entries:** ${totalEntries}`,
      `**Your Entries:** ${yourEntries}`,
      `**Your Chance of Winning:** ${chancePct}%`,
    ].join('\n'),
    color: 0x8b5cf6,
    footer: `Giveaway ID: ${giveaway.messageId}`,
  });

  const navRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`gw_part_prev:${giveaway.messageId}:${page}`)
      .setLabel('◀')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page <= 1),
    new ButtonBuilder()
      .setCustomId(`gw_part_goto:${giveaway.messageId}`)
      .setLabel('Go To Page')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(totalPages <= 1),
    new ButtonBuilder()
      .setCustomId(`gw_part_next:${giveaway.messageId}:${page}`)
      .setLabel('▶')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= totalPages),
  );

  const components = [navRow];

  if (isGiveawayManager(member, giveaway) && totalParticipants > 0 && !giveaway.ended && !giveaway.isEnded) {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`gw_part_remove:${giveaway.messageId}`)
          .setLabel('Remove A Participant')
          .setStyle(ButtonStyle.Danger),
      ),
    );
  }

  return { embeds: [embed], components };
}

async function refreshGiveawayMessage(guild, giveaway) {
  if (!guild || !giveaway?.channelId || !giveaway?.messageId) return;
  const channel =
    guild.channels.cache.get(giveaway.channelId) ||
    (await guild.channels.fetch(giveaway.channelId).catch(() => null));
  if (!channel?.isTextBased?.()) return;

  const message = await channel.messages.fetch(giveaway.messageId).catch(() => null);
  if (!message) return;

  const ended = Boolean(giveaway.ended || giveaway.isEnded || isGiveawayEnded(giveaway));
  const participantCount = Array.isArray(giveaway.participants) ? giveaway.participants.length : 0;

  await message
    .edit({
      embeds: [createGiveawayEmbed(giveaway, ended ? 'ended' : 'active', giveaway.winners || [])],
      components: [
        createGiveawayButtons(ended, participantCount, {
          guildId: guild.id,
          channelId: giveaway.channelId,
          messageId: giveaway.messageId,
        }),
      ],
    })
    .catch((err) => logger.debug(`Could not refresh giveaway message ${giveaway.messageId}: ${err?.message}`));
}

export const giveawayJoinHandler = {
  customId: 'giveaway_join',

  async execute(interaction, client) {
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const giveawayId = interaction.message.id;
      const userId = interaction.user.id;

      if (isUserRateLimited(userId, giveawayId)) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Slow Down',
              description: 'Please wait a moment before clicking again.',
              color: 0xf59e0b,
            }),
          ],
        });
      }
      await recordUserInteraction(userId, giveawayId);

      const giveaways = await getGuildGiveaways(client, interaction.guildId);
      const giveaway = giveaways.find((g) => g.messageId === giveawayId);

      if (!giveaway) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Giveaway Not Found',
              description: 'This giveaway is no longer active in the database.',
              color: 0xef4444,
            }),
          ],
        });
      }

      if (giveaway.ended || giveaway.isEnded || isGiveawayEnded(giveaway)) {
        if (!giveaway.ended && !giveaway.isEnded) {
          await endGiveaway(client, giveaway, interaction.guildId, 'auto');
        }
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Giveaway Already Ended',
              description: `The giveaway for **${giveaway.prize}** has already ended.`,
              color: 0xf59e0b,
            }),
          ],
        });
      }

      if (giveaway.requiredRoleId && !interaction.member?.roles?.cache?.has(giveaway.requiredRoleId)) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Role Requirement Not Met',
              description: `You need the <@&${giveaway.requiredRoleId}> role to enter **${giveaway.prize}**.`,
              color: 0xef4444,
            }),
          ],
        });
      }

      if (Number(giveaway.requiredLevel) > 0) {
        const levelData = await getUserLevelData(client, interaction.guildId, userId).catch(() => null);
        const currentLevel = Number(levelData?.level || 0);
        if (currentLevel < Number(giveaway.requiredLevel)) {
          return interaction.editReply({
            embeds: [
              createGameEmbed({
                title: 'Level Requirement Not Met',
                description: `You need to be at least **Level ${giveaway.requiredLevel}** to enter **${giveaway.prize}** (you are currently **Level ${currentLevel}**).`,
                color: 0xef4444,
              }),
            ],
          });
        }
      }

      if (!Array.isArray(giveaway.participants)) giveaway.participants = [];
      if (!giveaway.participantEntries || typeof giveaway.participantEntries !== 'object') {
        giveaway.participantEntries = {};
      }

      const leaveRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`gw_leave:${giveaway.messageId}`)
          .setLabel('Leave Giveaway')
          .setStyle(ButtonStyle.Danger),
      );

      if (giveaway.participants.includes(userId)) {
        const entries = getUserEntries(giveaway, userId);
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Already Entered',
              description: [
                `You are already entered in the giveaway for **${giveaway.prize}**.`,
                '',
                `**Your Entries:** ${entries}`,
              ].join('\n'),
              color: 0x10b981,
            }),
          ],
          components: [leaveRow],
        });
      }

      const entries = getParticipantEntryCount(giveaway, interaction.member);
      giveaway.participants.push(userId);
      giveaway.participantEntries[userId] = entries;

      const saved = await saveGiveaway(client, interaction.guildId, giveaway);
      if (!saved) {
        logger.error(`Failed to persist giveaway join for user ${userId} on giveaway ${giveaway.messageId}`);
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Database Error',
              description: 'Could not save your giveaway entry to the database. Please try again in a moment.',
              color: 0xef4444,
            }),
          ],
        });
      }
      await refreshGiveawayMessage(interaction.guild, giveaway);

      return interaction.editReply({
        embeds: [
          createGameEmbed({
            title: 'Entry Confirmed!',
            description: [
              `Your entry for the giveaway of **${giveaway.prize}** is confirmed!`,
              entries > 1 ? `\nBonus perk applied: you have **${entries} entries**.` : '',
            ]
              .filter(Boolean)
              .join('\n'),
            color: 0x10b981,
          }),
        ],
        components: [leaveRow],
      });
    } catch (error) {
      logger.error('Error in giveaway_join handler:', error);
      await interaction
        .editReply({
          embeds: [
            createGameEmbed({
              title: 'Error Joining Giveaway',
              description: 'Something went wrong while entering this giveaway. Please try again.',
              color: 0xef4444,
            }),
          ],
        })
        .catch(() => {});
    }
  },
};

export const giveawayLeaveHandler = {
  customId: 'gw_leave',

  async execute(interaction, client, args) {
    try {
      await interaction.deferUpdate();
      const messageId = args?.[0];
      if (!messageId) return;

      const giveaways = await getGuildGiveaways(client, interaction.guildId);
      const giveaway = giveaways.find((g) => g.messageId === messageId);
      if (!giveaway || giveaway.ended || giveaway.isEnded) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Giveaway Unavailable',
              description: 'This giveaway has already ended or was removed.',
              color: 0xf59e0b,
            }),
          ],
          components: [],
        });
      }

      giveaway.participants = (giveaway.participants || []).filter((id) => id !== interaction.user.id);
      if (giveaway.participantEntries) {
        delete giveaway.participantEntries[interaction.user.id];
      }

      const saved = await saveGiveaway(client, interaction.guildId, giveaway);
      if (!saved) {
        logger.error(`Failed to persist giveaway leave for user ${interaction.user.id} on giveaway ${giveaway.messageId}`);
      }
      await refreshGiveawayMessage(interaction.guild, giveaway);

      await interaction.editReply({
        embeds: [
          createGameEmbed({
            title: 'Entry Removed',
            description: `You have been removed from the giveaway for **${giveaway.prize}**.`,
            color: 0xf59e0b,
          }),
        ],
        components: [],
      });
    } catch (error) {
      logger.error('Error in gw_leave handler:', error);
    }
  },
};

export const giveawayParticipantsHandler = {
  customId: 'giveaway_participants',

  async execute(interaction, client) {
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const giveaways = await getGuildGiveaways(client, interaction.guildId);
      const giveaway = giveaways.find((g) => g.messageId === interaction.message.id);

      if (!giveaway) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Giveaway Not Found',
              description: 'Could not find participant data for this giveaway.',
              color: 0xef4444,
            }),
          ],
        });
      }

      const payload = buildParticipantsPagePayload(giveaway, interaction.user.id, interaction.member, 1);
      await interaction.editReply(payload);
    } catch (error) {
      logger.error('Error in giveaway_participants handler:', error);
    }
  },
};

export const giveawayParticipantsPrevHandler = {
  customId: 'gw_part_prev',

  async execute(interaction, client, args) {
    try {
      await interaction.deferUpdate();
      const [messageId, pageStr] = args || [];
      const currentPage = parseInt(pageStr || '1', 10) || 1;
      const giveaways = await getGuildGiveaways(client, interaction.guildId);
      const giveaway = giveaways.find((g) => g.messageId === messageId);
      if (!giveaway) return;

      await interaction.editReply(
        buildParticipantsPagePayload(giveaway, interaction.user.id, interaction.member, currentPage - 1),
      );
    } catch (error) {
      logger.error('Error in gw_part_prev handler:', error);
    }
  },
};

export const giveawayParticipantsNextHandler = {
  customId: 'gw_part_next',

  async execute(interaction, client, args) {
    try {
      await interaction.deferUpdate();
      const [messageId, pageStr] = args || [];
      const currentPage = parseInt(pageStr || '1', 10) || 1;
      const giveaways = await getGuildGiveaways(client, interaction.guildId);
      const giveaway = giveaways.find((g) => g.messageId === messageId);
      if (!giveaway) return;

      await interaction.editReply(
        buildParticipantsPagePayload(giveaway, interaction.user.id, interaction.member, currentPage + 1),
      );
    } catch (error) {
      logger.error('Error in gw_part_next handler:', error);
    }
  },
};

export const giveawayParticipantsGotoHandler = {
  customId: 'gw_part_goto',

  async execute(interaction, client, args) {
    try {
      const [messageId] = args || [];
      if (!messageId) return;

      const modal = new ModalBuilder()
        .setCustomId(`gw_part_goto_modal:${messageId}`)
        .setTitle('Go To Page')
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('page_number')
              .setLabel('Enter Page Number')
              .setPlaceholder('e.g. 2')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
              .setMaxLength(5),
          ),
        );

      await interaction.showModal(modal);
    } catch (error) {
      logger.error('Error in gw_part_goto handler:', error);
    }
  },
};

export const giveawayParticipantsRemoveHandler = {
  customId: 'gw_part_remove',

  async execute(interaction, client, args) {
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const [messageId] = args || [];
      const giveaways = await getGuildGiveaways(client, interaction.guildId);
      const giveaway = giveaways.find((g) => g.messageId === messageId);

      if (!giveaway) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Giveaway Not Found',
              description: 'That giveaway no longer exists.',
              color: 0xef4444,
            }),
          ],
        });
      }

      if (!isGiveawayManager(interaction.member, giveaway)) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Permission Required',
              description: 'Only the giveaway host or server staff can remove participants.',
              color: 0xef4444,
            }),
          ],
        });
      }

      const participants = Array.isArray(giveaway.participants) ? giveaway.participants : [];
      if (participants.length === 0) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'No Participants',
              description: 'There are currently no participants to remove.',
              color: 0xf59e0b,
            }),
          ],
        });
      }

      const sampleIds = participants.slice(0, 25);
      const options = await Promise.all(
        sampleIds.map(async (uid, index) => {
          const member =
            interaction.guild.members.cache.get(uid) ||
            (await interaction.guild.members.fetch(uid).catch(() => null));
          const label = member ? `${index + 1}. ${member.user.username}` : `${index + 1}. User ${uid}`;
          const entries = getUserEntries(giveaway, uid);
          return {
            label: label.slice(0, 100),
            description: `ID: ${uid} • ${entries} entry/entries`.slice(0, 100),
            value: uid,
          };
        }),
      );

      const selectRow = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`gw_part_remove_select:${messageId}`)
          .setPlaceholder('Select a participant to remove from this giveaway')
          .addOptions(options),
      );

      await interaction.editReply({
        embeds: [
          createGameEmbed({
            title: 'Remove A Participant',
            description: `Choose a participant below to remove them from **${giveaway.prize}**.`,
            color: 0xef4444,
          }),
        ],
        components: [selectRow],
      });
    } catch (error) {
      logger.error('Error in gw_part_remove handler:', error);
    }
  },
};

export const giveawayEndHandler = {
  customId: 'giveaway_end',

  async execute(interaction, client) {
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const giveaways = await getGuildGiveaways(client, interaction.guildId);
      const giveaway = giveaways.find((g) => g.messageId === interaction.message.id);
      if (!giveaway) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Giveaway Not Found',
              description: 'Could not find this giveaway.',
              color: 0xef4444,
            }),
          ],
        });
      }

      if (!isGiveawayManager(interaction.member, giveaway)) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Permission Required',
              description: 'Only the giveaway host or administrators can end this giveaway early.',
              color: 0xef4444,
            }),
          ],
        });
      }

      if (giveaway.ended || giveaway.isEnded) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Already Ended',
              description: 'This giveaway has already ended.',
              color: 0xf59e0b,
            }),
          ],
        });
      }

      const winners = await endGiveaway(client, giveaway, interaction.guildId, interaction.user.id);
      return interaction.editReply({
        embeds: [
          createGameEmbed({
            title: 'Giveaway Ended',
            description:
              winners.length > 0
                ? `Ended **${giveaway.prize}** early! Winner(s): ${winners.map((id) => `<@${id}>`).join(', ')}`
                : `Ended **${giveaway.prize}** early — no valid entries were recorded.`,
            color: 0x10b981,
          }),
        ],
      });
    } catch (error) {
      logger.error('Error in giveaway_end handler:', error);
    }
  },
};

export const giveawayRerollHandler = {
  customId: 'giveaway_reroll',

  async execute(interaction, client) {
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const giveaways = await getGuildGiveaways(client, interaction.guildId);
      const giveaway = giveaways.find((g) => g.messageId === interaction.message.id);
      if (!giveaway) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Giveaway Not Found',
              description: 'Could not find this giveaway.',
              color: 0xef4444,
            }),
          ],
        });
      }

      if (!isGiveawayManager(interaction.member, giveaway)) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Permission Required',
              description: 'Only the giveaway host or administrators can reroll winners.',
              color: 0xef4444,
            }),
          ],
        });
      }

      if (!giveaway.ended && !giveaway.isEnded && !isGiveawayEnded(giveaway)) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'Giveaway Still Active',
              description: 'Wait until the giveaway finishes (or end it first) before rerolling.',
              color: 0xf59e0b,
            }),
          ],
        });
      }

      const participants = Array.isArray(giveaway.participants) ? giveaway.participants : [];
      if (participants.length === 0) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: 'No Participants',
              description: 'There are no participants to reroll from.',
              color: 0xf59e0b,
            }),
          ],
        });
      }

      const newWinners = selectWinners(participants, giveaway.winnerCount || 1, giveaway.participantEntries);
      giveaway.winners = newWinners;
      giveaway.rerolledAt = Date.now();
      giveaway.rerolledBy = interaction.user.id;
      await saveGiveaway(client, interaction.guildId, giveaway);
      await refreshGiveawayMessage(interaction.guild, giveaway);

      await deliverGiveawayRewards({
        client,
        guild: interaction.guild,
        giveaway,
        winners: newWinners,
        sourceChannel: interaction.channel,
        isReroll: true,
      });

      return interaction.editReply({
        embeds: [
          createGameEmbed({
            title: 'Giveaway Rerolled',
            description: `New winner(s) for **${giveaway.prize}**: ${newWinners.map((id) => `<@${id}>`).join(', ')}`,
            color: 0x10b981,
          }),
        ],
      });
    } catch (error) {
      logger.error('Error in giveaway_reroll handler:', error);
    }
  },
};

export const giveawayViewHandler = {
  customId: 'giveaway_view',

  async execute(interaction, client) {
    return giveawayParticipantsHandler.execute(interaction, client);
  },
};