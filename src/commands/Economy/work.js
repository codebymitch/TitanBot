import { SlashCommandBuilder } from 'discord.js';
import { successEmbed } from '../../utils/embeds.js';
import {
  assertNotJailed,
  getEconomyData,
  incrementEconomyStat,
  setEconomyData,
  toDiscordTimestamp,
} from '../../utils/economy.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { botConfig } from '../../config/bot.js';
import { evaluateAndAwardAchievements } from '../../services/progressionRoleService.js';
import { applyGuildCoinBoost } from '../../services/premiumService.js';

const WORK_COOLDOWN = botConfig.economy?.cooldowns?.work ?? 30 * 60 * 1000;
const MIN_WORK_AMOUNT = botConfig.economy?.workMin ?? 50;
const MAX_WORK_AMOUNT = botConfig.economy?.workMax ?? 200;
const LAPTOP_MULTIPLIER = 1.5;
const WORK_JOBS = [
  'Software Developer',
  'Barista',
  'Janitor',
  'YouTuber',
  'Discord Bot Developer',
  'Cashier',
  'Pizza Delivery Driver',
  'Librarian',
  'Gardener',
  'Data Analyst',
];

export default {
  data: new SlashCommandBuilder()
    .setName('work')
    .setDescription('Work to earn some money')
    .setDMPermission(false),

  execute: withErrorHandling(
    async (interaction, config, client) => {
      const deferred = await InteractionHelper.safeDefer(interaction);
      if (!deferred) return;

      const userId = interaction.user.id;
      const guildId = interaction.guildId;
      const now = Date.now();

      const userData = await getEconomyData(client, guildId, userId);
      if (!userData) {
        throw createError(
          'Failed to load economy data for work',
          ErrorTypes.DATABASE,
          'Failed to load your economy data. Please try again later.',
          { userId, guildId },
        );
      }

      assertNotJailed(userData, 'work', now);

      logger.debug(`[ECONOMY] Work command started for ${userId}`, { userId, guildId });

      const lastWork = Math.max(Number(userData.lastWork) || 0, Number(userData.cooldowns?.work) || 0);
      const inventory = userData.inventory || (userData.inventory = {});
      const extraWorkShifts = inventory.extra_work || 0;
      const hasLaptop = inventory.laptop || 0;

      const cooldownActive = now < lastWork + WORK_COOLDOWN;
      let usedConsumable = false;

      if (cooldownActive) {
        if (extraWorkShifts > 0) {
          inventory.extra_work = extraWorkShifts - 1;
          usedConsumable = true;
        } else {
          const nextWorkAt = lastWork + WORK_COOLDOWN;
          throw createError(
            'Work cooldown active',
            ErrorTypes.RATE_LIMIT,
            `You're working too fast! You can work again ${toDiscordTimestamp(nextWorkAt, 'R')}.`,
            { timeRemaining: nextWorkAt - now, cooldownType: 'work' },
          );
        }
      }

      let earned = Math.floor(Math.random() * (MAX_WORK_AMOUNT - MIN_WORK_AMOUNT + 1)) + MIN_WORK_AMOUNT;
      const job = WORK_JOBS[Math.floor(Math.random() * WORK_JOBS.length)];

      const bonuses = [];
      if (hasLaptop > 0) {
        earned = Math.floor(earned * LAPTOP_MULTIPLIER);
        bonuses.push('Laptop Bonus (+50%)');
      }
      const boostRes = await applyGuildCoinBoost(client, guildId, earned);
      earned = boostRes.amount;
      if (boostRes.boosted) {
        bonuses.push('⚡ Server Pro (2× Coins)');
      }
      if (usedConsumable) {
        bonuses.push(`Extra Work Shift used (${inventory.extra_work} left)`);
      }

      userData.wallet = Math.max(0, Math.floor((userData.wallet || 0) + earned));
      userData.lastWork = now;
      userData.cooldowns = userData.cooldowns || {};
      userData.cooldowns.work = now;
      incrementEconomyStat(userData, 'workCount', 1);
      incrementEconomyStat(userData, 'workEarned', earned);

      await setEconomyData(client, guildId, userId, userData);
      await evaluateAndAwardAchievements(client, interaction.guild, interaction.member, userData, {
        channel: interaction.channel,
        announce: true,
      }).catch(() => {});

      logger.info('[ECONOMY_TRANSACTION] Work completed', {
        userId,
        guildId,
        amount: earned,
        job,
        usedConsumable,
        hasLaptop: hasLaptop > 0,
        newWallet: userData.wallet,
        timestamp: new Date().toISOString(),
      });

      const bonusText = bonuses.length > 0 ? `\nActive Perks: **${bonuses.join(' · ')}**` : '';
      const embed = successEmbed(
        'Work Complete',
        `You worked as a **${job}** and earned **$${earned.toLocaleString()}**!${bonusText}`,
      ).addFields(
        { name: 'Coins Earned', value: `+$${earned.toLocaleString()}`, inline: true },
        { name: 'Updated Wallet', value: `$${userData.wallet.toLocaleString()}`, inline: true },
        { name: 'Shifts Completed', value: String(userData.stats?.workCount || 1), inline: true },
        { name: 'Next Shift', value: toDiscordTimestamp(now + WORK_COOLDOWN, 'R'), inline: true },
      );

      await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    },
    { command: 'work' },
  ),
};