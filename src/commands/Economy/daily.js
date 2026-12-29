import { SlashCommandBuilder } from 'discord.js';
import { successEmbed } from '../../utils/embeds.js';
import {
  getEconomyData,
  incrementEconomyStat,
  setEconomyData,
  toDiscordTimestamp,
} from '../../utils/economy.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { botConfig } from '../../config/bot.js';

const DAILY_COOLDOWN = 24 * 60 * 60 * 1000;
const STREAK_GRACE_WINDOW = 48 * 60 * 60 * 1000;
const DAILY_AMOUNT = Math.max(100, Number(botConfig.economy?.dailyAmount) || 500);
const PREMIUM_BONUS_PERCENTAGE = 0.1;

export default {
  data: new SlashCommandBuilder()
    .setName('daily')
    .setDescription('Claim your daily cash reward and build your streak')
    .setDMPermission(false),

  execute: withErrorHandling(
    async (interaction, config, client) => {
      const deferred = await InteractionHelper.safeDefer(interaction);
      if (!deferred) return;

      const userId = interaction.user.id;
      const guildId = interaction.guildId;
      const now = Date.now();

      logger.debug(`[ECONOMY] Daily claimed started for ${userId}`, { userId, guildId });

      const userData = await getEconomyData(client, guildId, userId);
      if (!userData) {
        throw createError(
          'Failed to load economy data for daily',
          ErrorTypes.DATABASE,
          'Failed to load your economy data. Please try again later.',
          { userId, guildId },
        );
      }

      const lastDaily = Math.max(Number(userData.lastDaily) || 0, Number(userData.cooldowns?.daily) || 0);

      if (now < lastDaily + DAILY_COOLDOWN) {
        const nextClaimAt = lastDaily + DAILY_COOLDOWN;
        throw createError(
          'Daily cooldown active',
          ErrorTypes.RATE_LIMIT,
          `You already claimed your daily reward! Come back ${toDiscordTimestamp(nextClaimAt, 'R')}.`,
          { timeRemaining: nextClaimAt - now, cooldownType: 'daily' },
        );
      }

      const streakContinues = lastDaily > 0 && now - lastDaily <= STREAK_GRACE_WINDOW;
      const nextStreak = streakContinues ? (Number(userData.dailyStreak) || 0) + 1 : 1;
      const streakBonusRate = Math.min(1.0, Math.max(0, (nextStreak - 1) * 0.1));
      const streakBonus = Math.floor(DAILY_AMOUNT * streakBonusRate);

      const guildConfig = await getGuildConfig(client, guildId);
      const premiumRoleId = guildConfig?.premiumRoleId;
      const hasPremiumRole = Boolean(
        premiumRoleId && interaction.member?.roles?.cache?.has(premiumRoleId),
      );
      const premiumBonus = hasPremiumRole ? Math.floor(DAILY_AMOUNT * PREMIUM_BONUS_PERCENTAGE) : 0;

      const earned = DAILY_AMOUNT + streakBonus + premiumBonus;

      userData.wallet = Math.max(0, Math.floor((userData.wallet || 0) + earned));
      userData.lastDaily = now;
      userData.dailyStreak = nextStreak;
      userData.cooldowns = userData.cooldowns || {};
      userData.cooldowns.daily = now;
      incrementEconomyStat(userData, 'dailyClaimed', 1);
      incrementEconomyStat(userData, 'dailyEarned', earned);

      await setEconomyData(client, guildId, userId, userData);

      logger.info('[ECONOMY_TRANSACTION] Daily claimed', {
        userId,
        guildId,
        amount: earned,
        streak: nextStreak,
        newWallet: userData.wallet,
        hasPremium: hasPremiumRole,
        timestamp: new Date().toISOString(),
      });

      const breakdown = [`Base: **$${DAILY_AMOUNT.toLocaleString()}**`];
      if (streakBonus > 0) breakdown.push(`Streak Bonus: **+$${streakBonus.toLocaleString()}**`);
      if (premiumBonus > 0) breakdown.push(`Premium Bonus: **+$${premiumBonus.toLocaleString()}**`);

      const embed = successEmbed(
        'Daily Claimed',
        `You claimed **$${earned.toLocaleString()}**!\n${breakdown.join(' · ')}`,
      ).addFields(
        { name: 'Coins Gained', value: `+$${earned.toLocaleString()}`, inline: true },
        { name: 'Updated Wallet', value: `$${userData.wallet.toLocaleString()}`, inline: true },
        { name: 'Daily Streak', value: `${nextStreak} day${nextStreak === 1 ? '' : 's'}`, inline: true },
        { name: 'Next Claim', value: toDiscordTimestamp(now + DAILY_COOLDOWN, 'R'), inline: true },
      );

      await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    },
    { command: 'daily' },
  ),
};