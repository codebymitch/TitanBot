import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { getGuildGiveaways, saveGiveaway, isGiveawayEnded } from '../../../utils/giveaways.js';
import { createGiveawayButtons, createGiveawayEmbed } from '../../../services/giveawayService.js';
import { createGameEmbed } from '../../../commands/Fun/modules/gameUtils.js';

export default [
  {
    name: 'gw_part_remove_select',
    async execute(interaction, client, args) {
      await interaction.deferUpdate();

      const messageId = args?.[0];
      const targetUserId = interaction.values?.[0];
      if (!messageId || !targetUserId) return;

      const giveaways = await getGuildGiveaways(client, interaction.guildId);
      const giveaway = giveaways.find((g) => g.messageId === messageId);
      if (!giveaway) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: '❌ Giveaway Not Found',
              description: 'Could not locate that giveaway anymore.',
              color: 0xef4444,
            }),
          ],
          components: [],
        });
      }

      const isManager =
        interaction.user.id === giveaway.hostId ||
        interaction.member?.permissions?.has(PermissionFlagsBits.Administrator) ||
        interaction.member?.permissions?.has(PermissionFlagsBits.ManageGuild) ||
        interaction.member?.permissions?.has(PermissionFlagsBits.ManageEvents);

      if (!isManager) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: '⛔ Permission Required',
              description: 'Only the giveaway host or server staff can remove participants.',
              color: 0xef4444,
            }),
          ],
          components: [],
        });
      }

      giveaway.participants = (giveaway.participants || []).filter((id) => id !== targetUserId);
      if (giveaway.participantEntries) {
        delete giveaway.participantEntries[targetUserId];
      }

      await saveGiveaway(client, interaction.guildId, giveaway);

      const channel =
        interaction.guild.channels.cache.get(giveaway.channelId) ||
        (await interaction.guild.channels.fetch(giveaway.channelId).catch(() => null));
      if (channel?.isTextBased?.()) {
        const msg = await channel.messages.fetch(giveaway.messageId).catch(() => null);
        if (msg) {
          const ended = Boolean(giveaway.ended || giveaway.isEnded || isGiveawayEnded(giveaway));
          await msg
            .edit({
              embeds: [createGiveawayEmbed(giveaway, ended ? 'ended' : 'active', giveaway.winners || [])],
              components: [
                createGiveawayButtons(ended, giveaway.participants.length, {
                  guildId: interaction.guildId,
                  channelId: giveaway.channelId,
                  messageId: giveaway.messageId,
                }),
              ],
            })
            .catch(() => {});
        }
      }

      await interaction.editReply({
        embeds: [
          createGameEmbed({
            title: '🗑️ Participant Removed',
            description: `Removed <@${targetUserId}> from the giveaway for **${giveaway.prize}**.`,
            color: 0x10b981,
          }),
        ],
        components: [],
      });
    },
  },
];
