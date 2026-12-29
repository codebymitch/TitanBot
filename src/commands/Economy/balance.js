import { SlashCommandBuilder } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { getEconomyData, getJailStatus, getMaxBankCapacity } from '../../utils/economy.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
  data: new SlashCommandBuilder()
    .setName('balance')
    .setDescription("Check your or someone else's balance")
    .setDMPermission(false)
    .addUserOption((option) =>
      option.setName('user').setDescription('User to check balance for').setRequired(false),
    ),

  execute: withErrorHandling(
    async (interaction, config, client) => {
      const deferred = await InteractionHelper.safeDefer(interaction);
      if (!deferred) return;

      const userOption = interaction.options.getUser('user');
      const targetUser = userOption || interaction.user;
      const guildId = interaction.guildId;

      logger.debug(`[ECONOMY] Balance check for ${targetUser.id}`, { userId: targetUser.id, guildId });

      if (targetUser.bot) {
        throw createError(
          'Bot user queried for balance',
          ErrorTypes.VALIDATION,
          "Bots don't have an economy balance.",
        );
      }

      const userData = await getEconomyData(client, guildId, targetUser.id);
      if (!userData) {
        throw createError(
          'Failed to load economy data',
          ErrorTypes.DATABASE,
          'Failed to load economy data. Please try again later.',
          { userId: targetUser.id, guildId },
        );
      }

      const maxBank = getMaxBankCapacity(userData);
      const wallet = typeof userData.wallet === 'number' ? userData.wallet : 0;
      const bank = typeof userData.bank === 'number' ? userData.bank : 0;
      const jail = getJailStatus(userData);

      const fields = [
        { name: 'Cash', value: `$${wallet.toLocaleString()}`, inline: true },
        { name: 'Bank', value: `$${bank.toLocaleString()} / $${maxBank.toLocaleString()}`, inline: true },
        { name: 'Net Worth', value: `$${(wallet + bank).toLocaleString()}`, inline: true },
        { name: 'Daily Streak', value: `${userData.dailyStreak || 0} day(s)`, inline: true },
        {
          name: 'Status',
          value: jail.isJailed ? `Jailed (release ${jail.releaseTimestamp})` : 'Free',
          inline: true,
        },
      ];

      const crimeWins = userData.stats?.crimeSuccess || 0;
      const crimeFails = userData.stats?.crimeFail || 0;
      if (crimeWins > 0 || crimeFails > 0) {
        fields.push({ name: 'Crime Record', value: `${crimeWins}W / ${crimeFails}L`, inline: true });
      }

      const embed = createEmbed({
        title: `${targetUser.username}'s Balance`,
        description: `Financial status and economy profile for **${targetUser.username}**.`,
        thumbnail: targetUser.displayAvatarURL({ size: 256 }),
      }).addFields(fields);

      await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    },
    { command: 'balance' },
  ),
};