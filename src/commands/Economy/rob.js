import { SlashCommandBuilder } from 'discord.js';
import { successEmbed, warningEmbed, buildUserErrorEmbed } from '../../utils/embeds.js';
import {
  assertNotJailed,
  getEconomyData,
  incrementEconomyStat,
  setEconomyData,
  toDiscordTimestamp,
} from '../../utils/economy.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { BotConfig } from '../../config/bot.js';

const ROB_COOLDOWN = BotConfig.economy?.cooldowns?.rob ?? 4 * 60 * 60 * 1000;
const BASE_ROB_SUCCESS_CHANCE = BotConfig.economy?.robSuccessRate ?? 0.4;
const ROB_PERCENTAGE = 0.2;
const FINE_PERCENTAGE = 0.15;

export default {
  data: new SlashCommandBuilder()
    .setName('rob')
    .setDescription('Attempt to rob another user (very risky)')
    .setDMPermission(false)
    .addUserOption((option) =>
      option.setName('user').setDescription('User to rob').setRequired(true),
    ),

  execute: withErrorHandling(
    async (interaction, config, client) => {
      const deferred = await InteractionHelper.safeDefer(interaction);
      if (!deferred) return;

      const robberId = interaction.user.id;
      const victimUser = interaction.options.getUser('user', true);
      const guildId = interaction.guildId;
      const now = Date.now();

      if (robberId === victimUser.id) {
        throw createError(
          'Cannot rob self',
          ErrorTypes.VALIDATION,
          'You cannot rob yourself.',
          { robberId, victimId: victimUser.id },
        );
      }

      if (victimUser.bot) {
        throw createError(
          'Cannot rob bot',
          ErrorTypes.VALIDATION,
          'You cannot rob a bot.',
          { victimId: victimUser.id, isBot: true },
        );
      }

      const [robberData, victimData] = await Promise.all([
        getEconomyData(client, guildId, robberId),
        getEconomyData(client, guildId, victimUser.id),
      ]);

      if (!robberData || !victimData) {
        throw createError(
          'Failed to load economy data',
          ErrorTypes.DATABASE,
          'Failed to load economy data. Please try again later.',
          { robberId: !!robberData, victimId: !!victimData, guildId },
        );
      }

      assertNotJailed(robberData, 'rob anyone', now);

      const lastRob = Math.max(Number(robberData.lastRob) || 0, Number(robberData.cooldowns?.rob) || 0);
      if (now < lastRob + ROB_COOLDOWN) {
        const nextRobAt = lastRob + ROB_COOLDOWN;
        throw createError(
          'Robbery cooldown active',
          ErrorTypes.RATE_LIMIT,
          `You need to lay low. You can attempt another robbery ${toDiscordTimestamp(nextRobAt, 'R')}.`,
          { remaining: nextRobAt - now, cooldownType: 'rob' },
        );
      }

      if ((victimData.wallet || 0) < 500) {
        throw createError(
          'Victim too poor',
          ErrorTypes.VALIDATION,
          `${victimUser.username} is too poor. They need at least $500 cash in their wallet to be worth robbing.`,
          { victimWallet: victimData.wallet, required: 500 },
        );
      }

      const nextRobAt = now + ROB_COOLDOWN;
      const hasSafe = (victimData.inventory || {}).personal_safe || 0;

      if (hasSafe > 0) {
        robberData.lastRob = now;
        robberData.cooldowns = robberData.cooldowns || {};
        robberData.cooldowns.rob = now;
        incrementEconomyStat(robberData, 'robFail', 1);
        await setEconomyData(client, guildId, robberId, robberData);

        const safeEmbed = warningEmbed(
          'Robbery Blocked',
          `${victimUser.username} was prepared! Your attempt failed because they own a **Personal Safe**.`,
        ).addFields(
          { name: 'Your Wallet', value: `$${(robberData.wallet || 0).toLocaleString()}`, inline: true },
          { name: 'Next Robbery', value: toDiscordTimestamp(nextRobAt, 'R'), inline: true },
        );

        return await InteractionHelper.safeEditReply(interaction, { embeds: [safeEmbed] });
      }

      const isSuccessful = Math.random() < BASE_ROB_SUCCESS_CHANCE;
      let resultEmbed;

      if (isSuccessful) {
        const amountStolen = Math.max(1, Math.min(victimData.wallet, Math.floor(victimData.wallet * ROB_PERCENTAGE)));

        robberData.wallet = Math.max(0, Math.floor((robberData.wallet || 0) + amountStolen));
        victimData.wallet = Math.max(0, Math.floor((victimData.wallet || 0) - amountStolen));
        incrementEconomyStat(robberData, 'robSuccess', 1);
        incrementEconomyStat(robberData, 'robStolen', amountStolen);

        resultEmbed = successEmbed(
          'Robbery Successful',
          `You successfully stole **$${amountStolen.toLocaleString()}** from **${victimUser.username}**!`,
        ).addFields({
          name: 'Coins Stolen',
          value: `+$${amountStolen.toLocaleString()}`,
          inline: true,
        });
      } else {
        const currentWallet = Math.max(0, Math.floor(robberData.wallet || 0));
        const fineAmount = Math.min(currentWallet, Math.max(100, Math.floor(currentWallet * FINE_PERCENTAGE)));

        robberData.wallet = Math.max(0, currentWallet - fineAmount);
        incrementEconomyStat(robberData, 'robFail', 1);
        incrementEconomyStat(robberData, 'robFined', fineAmount);

        resultEmbed = buildUserErrorEmbed(
          'unknown',
          `You failed the robbery and were caught! You paid a **$${fineAmount.toLocaleString()}** fine.`,
          { titleOverride: 'Robbery Failed' },
        ).addFields({
          name: 'Fine Paid',
          value: `-$${fineAmount.toLocaleString()}`,
          inline: true,
        });
      }

      robberData.lastRob = now;
      robberData.cooldowns = robberData.cooldowns || {};
      robberData.cooldowns.rob = now;

      await Promise.all([
        setEconomyData(client, guildId, robberId, robberData),
        setEconomyData(client, guildId, victimUser.id, victimData),
      ]);

      resultEmbed.addFields(
        {
          name: `Your Wallet (${interaction.user.username})`,
          value: `$${robberData.wallet.toLocaleString()}`,
          inline: true,
        },
        {
          name: `${victimUser.username}'s Wallet`,
          value: `$${victimData.wallet.toLocaleString()}`,
          inline: true,
        },
        {
          name: 'Next Robbery',
          value: toDiscordTimestamp(nextRobAt, 'R'),
          inline: true,
        },
      );

      await InteractionHelper.safeEditReply(interaction, { embeds: [resultEmbed] });
    },
    { command: 'rob' },
  ),
};