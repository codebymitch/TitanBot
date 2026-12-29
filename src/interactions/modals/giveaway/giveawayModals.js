import { MessageFlags } from 'discord.js';
import { getGuildGiveaways } from '../../../utils/giveaways.js';
import { buildParticipantsPagePayload } from '../../../handlers/giveawayButtons.js';
import { createGameEmbed } from '../../../commands/Fun/modules/gameUtils.js';

export default [
  {
    name: 'gw_part_goto_modal',
    async execute(interaction, client, args) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const messageId = args?.[0];
      const rawPage = interaction.fields.getTextInputValue('page_number')?.trim();
      const pageNum = parseInt(rawPage, 10);

      if (!Number.isInteger(pageNum) || pageNum < 1) {
        return interaction.editReply({
          embeds: [
            createGameEmbed({
              title: '❌ Invalid Page Number',
              description: 'Please enter a valid positive page number (e.g., `1`, `2`).',
              color: 0xef4444,
            }),
          ],
        });
      }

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
        });
      }

      const payload = buildParticipantsPagePayload(giveaway, interaction.user.id, interaction.member, pageNum);
      await interaction.editReply(payload);
    },
  },
];
