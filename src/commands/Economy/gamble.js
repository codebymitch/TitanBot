import { SlashCommandBuilder } from 'discord.js';
import { successEmbed, warningEmbed } from '../../utils/embeds.js';
import {
  getEconomyData,
  incrementEconomyStat,
  setEconomyData,
  toDiscordTimestamp,
} from '../../utils/economy.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const BASE_WIN_CHANCE = 0.4;
const CLOVER_WIN_BONUS = 0.1;
const CHARM_WIN_BONUS = 0.08;
const PAYOUT_MULTIPLIER = 2.0;
const GAMBLE_COOLDOWN = 5 * 60 * 1000;

export default {
  data: new SlashCommandBuilder()
    .setName('gamble')
    .setDescription('Gamble your money for a chance to double it')
    .setDMPermission(false)
    .addIntegerOption((option) =>
      option
        .setName('amount')
        .setDescription('Amount of cash to gamble')
        .setRequired(true)
        .setMinValue(1),
    ),

  execute: withErrorHandling(
    async (interaction, config, client) => {
      const deferred = await InteractionHelper.safeDefer(interaction);
      if (!deferred) return;

      const userId = interaction.user.id;
      const guildId = interaction.guildId;
      const betAmount = interaction.options.getInteger('amount', true);
      const now = Date.now();

      const userData = await getEconomyData(client, guildId, userId);
      if (!userData) {
        throw createError(
          'Failed to load economy data for gamble',
          ErrorTypes.DATABASE,
          'Failed to load your economy data. Please try again later.',
          { userId, guildId },
        );
      }

      const lastGamble = Math.max(Number(userData.lastGamble) || 0, Number(userData.cooldowns?.gamble) || 0);
      const inventory = userData.inventory || (userData.inventory = {});
      const cloverCount = inventory.lucky_clover || 0;
      const charmCount = inventory.lucky_charm || 0;

      if (now < lastGamble + GAMBLE_COOLDOWN) {
        const nextGambleAt = lastGamble + GAMBLE_COOLDOWN;
        throw createError(
          'Gamble cooldown active',
          ErrorTypes.RATE_LIMIT,
          `You need to cool down before gambling again. Try again ${toDiscordTimestamp(nextGambleAt, 'R')}.`,
          { remaining: nextGambleAt - now, cooldownType: 'gamble' },
        );
      }

      if ((userData.wallet || 0) < betAmount) {
        throw createError(
          'Insufficient cash for gamble',
          ErrorTypes.VALIDATION,
          `You only have **$${(userData.wallet || 0).toLocaleString()}** cash, but you tried to bet **$${betAmount.toLocaleString()}**.`,
          { required: betAmount, current: userData.wallet || 0 },
        );
      }

      let winChance = BASE_WIN_CHANCE;
      let perkNote = '';

      if (cloverCount > 0) {
        winChance += CLOVER_WIN_BONUS;
        inventory.lucky_clover = cloverCount - 1;
        perkNote = `\nLucky Clover consumed (${inventory.lucky_clover} left, +${Math.round(CLOVER_WIN_BONUS * 100)}% win chance).`;
      } else if (charmCount > 0) {
        winChance += CHARM_WIN_BONUS;
        inventory.lucky_charm = charmCount - 1;
        perkNote = `\nLucky Charm used (${inventory.lucky_charm} uses left, +${Math.round(CHARM_WIN_BONUS * 100)}% win chance).`;
      }

      const win = Math.random() < winChance;
      let cashChange;

      if (win) {
        const amountWon = Math.floor(betAmount * PAYOUT_MULTIPLIER);
        cashChange = amountWon - betAmount;
        incrementEconomyStat(userData, 'gambleWins', 1);
        incrementEconomyStat(userData, 'gambleWon', cashChange);
      } else {
        cashChange = -betAmount;
        incrementEconomyStat(userData, 'gambleLosses', 1);
        incrementEconomyStat(userData, 'gambleLost', betAmount);
      }
      incrementEconomyStat(userData, 'gambleWagered', betAmount);

      userData.wallet = Math.max(0, Math.floor((userData.wallet || 0) + cashChange));
      userData.lastGamble = now;
      userData.cooldowns = userData.cooldowns || {};
      userData.cooldowns.gamble = now;

      await setEconomyData(client, guildId, userId, userData);

      const wins = userData.stats?.gambleWins || 0;
      const losses = userData.stats?.gambleLosses || 0;
      const nextGambleAt = now + GAMBLE_COOLDOWN;

      const resultEmbed = win
        ? successEmbed(
            'You Won',
            `You bet **$${betAmount.toLocaleString()}** and won **$${(betAmount + cashChange).toLocaleString()}**!${perkNote}`,
          )
        : warningEmbed(
            'You Lost',
            `The roll went against you and you lost your **$${betAmount.toLocaleString()}** bet.${perkNote}`,
          );

      resultEmbed.addFields(
        {
          name: win ? 'Net Gain' : 'Net Loss',
          value: `${win ? '+' : '-'}$${Math.abs(cashChange).toLocaleString()}`,
          inline: true,
        },
        { name: 'Updated Wallet', value: `$${userData.wallet.toLocaleString()}`, inline: true },
        { name: 'Record', value: `${wins}W / ${losses}L (${Math.round(winChance * 100)}% odds)`, inline: true },
        { name: 'Next Gamble', value: toDiscordTimestamp(nextGambleAt, 'R'), inline: true },
      );

      await InteractionHelper.safeEditReply(interaction, { embeds: [resultEmbed] });
    },
    { command: 'gamble' },
  ),
};