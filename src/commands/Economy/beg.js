import { SlashCommandBuilder } from 'discord.js';
import { successEmbed, warningEmbed } from '../../utils/embeds.js';
import {
  getEconomyData,
  incrementEconomyStat,
  setEconomyData,
  toDiscordTimestamp,
} from '../../utils/economy.js';
import { botConfig } from '../../config/bot.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { applyGuildCoinBoost } from '../../services/premiumService.js';

const COOLDOWN = 30 * 60 * 1000;
const MIN_WIN = Number(botConfig?.economy?.begMin) || 50;
const MAX_WIN = Number(botConfig?.economy?.begMax) || 200;
const SUCCESS_CHANCE = 0.7;

export default {
  data: new SlashCommandBuilder()
    .setName('beg')
    .setDescription('Beg for a small amount of money')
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
          'Failed to load economy data',
          ErrorTypes.DATABASE,
          'Failed to load your economy data. Please try again later.',
          { userId, guildId },
        );
      }

      const lastBeg = Math.max(Number(userData.lastBeg) || 0, Number(userData.cooldowns?.beg) || 0);
      if (now < lastBeg + COOLDOWN) {
        const nextBegAt = lastBeg + COOLDOWN;
        throw createError(
          'Beg cooldown active',
          ErrorTypes.RATE_LIMIT,
          `You are tired from begging! Try again ${toDiscordTimestamp(nextBegAt, 'R')}.`,
          { remainingTime: nextBegAt - now, cooldownType: 'beg' },
        );
      }

      const success = Math.random() < SUCCESS_CHANCE;
      let earned = 0;
      let replyEmbed;

      if (success) {
        const baseWin = Math.floor(Math.random() * (MAX_WIN - MIN_WIN + 1)) + MIN_WIN;
        const boostRes = await applyGuildCoinBoost(client, guildId, baseWin);
        earned = boostRes.amount;
        userData.wallet = Math.max(0, Math.floor((userData.wallet || 0) + earned));
        incrementEconomyStat(userData, 'begSuccess', 1);
        incrementEconomyStat(userData, 'begEarned', earned);

        const successMessages = [
          `A kind stranger drops **$${earned.toLocaleString()}** into your cup.`,
          `You spotted an unattended wallet and pocketed **$${earned.toLocaleString()}**.`,
          `Someone took pity on you and gave you **$${earned.toLocaleString()}**!`,
          `You found **$${earned.toLocaleString()}** under a park bench.`,
        ];

        replyEmbed = successEmbed(
          'Begging Successful',
          `${successMessages[Math.floor(Math.random() * successMessages.length)]}${boostRes.boosted ? '\n⚡ Server Pro Boost: **2× Coins**' : ''}`,
        );
      } else {
        incrementEconomyStat(userData, 'begFail', 1);

        const failMessages = [
          'Security chased you off the block. You got nothing.',
          "Someone yelled, 'Get a job!' and walked right past.",
          'A stray crow flew off with your tip jar.',
          'Nobody spared a single coin this time.',
        ];

        replyEmbed = warningEmbed(
          'Begging Failed',
          failMessages[Math.floor(Math.random() * failMessages.length)],
        );
      }

      userData.lastBeg = now;
      userData.cooldowns = userData.cooldowns || {};
      userData.cooldowns.beg = now;

      await setEconomyData(client, guildId, userId, userData);

      replyEmbed.addFields(
        { name: 'Coins Gained', value: earned > 0 ? `+$${earned.toLocaleString()}` : '$0', inline: true },
        { name: 'Updated Wallet', value: `$${(userData.wallet || 0).toLocaleString()}`, inline: true },
        { name: 'Next Beg', value: toDiscordTimestamp(now + COOLDOWN, 'R'), inline: true },
      );

      await InteractionHelper.safeEditReply(interaction, { embeds: [replyEmbed] });
    },
    { command: 'beg' },
  ),
};