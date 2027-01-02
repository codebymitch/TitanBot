import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { createGameEmbed } from '../Fun/modules/gameUtils.js';
import {
  assertNotJailed,
  getEconomyData,
  incrementEconomyStat,
  setEconomyData,
  toDiscordTimestamp,
} from '../../utils/economy.js';
import { applyCrimeBustConsequences } from '../../services/crimeConsequenceService.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { BotConfig } from '../../config/bot.js';

const ROB_COOLDOWN = BotConfig.economy?.cooldowns?.rob ?? 4 * 60 * 60 * 1000;
const BASE_ROB_SUCCESS_CHANCE = BotConfig.economy?.robSuccessRate ?? 0.4;
const ROB_PERCENTAGE = 0.2;
const FINE_PERCENTAGE = 0.15;
const ROB_JAIL_MS = 60 * 60 * 1000; // 1 hour timeout/jail on busted rob

export default {
  deferEphemeral: true,
  data: new SlashCommandBuilder()
    .setName('rob')
    .setDescription('Stealthily rob another user — secret if you succeed, real jail & bail if busted!')
    .setDMPermission(false)
    .addUserOption((option) =>
      option.setName('user').setDescription('User to rob').setRequired(true),
    ),

  execute: withErrorHandling(
    async (interaction, config, client) => {
      const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferred) return;

      const robberId = interaction.user.id;
      const victimUser = interaction.options.getUser('user', true);
      const guildId = interaction.guildId;
      const now = Date.now();

      if (robberId === victimUser.id) {
        throw createError('Cannot rob self', ErrorTypes.VALIDATION, 'You cannot rob yourself.');
      }

      if (victimUser.bot) {
        throw createError('Cannot rob bot', ErrorTypes.VALIDATION, 'You cannot rob a bot.');
      }

      const [robberData, victimData] = await Promise.all([
        getEconomyData(client, guildId, robberId),
        getEconomyData(client, guildId, victimUser.id),
      ]);

      if (!robberData || !victimData) {
        throw createError('Failed to load economy data', ErrorTypes.DATABASE, 'Failed to load economy data. Please try again later.');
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
          `${victimUser.username} only has $${(victimData.wallet || 0).toLocaleString()} cash. They need at least $500 in cash to rob.`,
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

        const bust = await applyCrimeBustConsequences({
          client,
          guild: interaction.guild,
          member: interaction.member,
          user: interaction.user,
          fallbackChannel: interaction.channel,
          scenarioName: `Robbery (${victimUser.username}'s Safe)`,
          stolenValueAttempted: Math.floor((victimData.wallet || 0) * ROB_PERCENTAGE),
          fine: 0,
          jailDurationMs: ROB_JAIL_MS,
          detailLine: `${victimUser.username}'s Personal Safe tripped a silent alarm during the attempt!`,
        });

        const safeEmbed = createGameEmbed({
          title: '🔒 Robbery Blocked & Busted!',
          description: `${victimUser.username} owns a **Personal Safe** that locked down on your hand!\n\nA public arrest alert was posted and you are locked up until ${toDiscordTimestamp(bust.jailedUntil, 'R')}.`,
          color: 0xEF4444,
          fields: [
            { name: 'Heavy Bail Cost', value: `$${bust.bailAmount.toLocaleString()}`, inline: true },
            { name: 'Felony Record', value: `${bust.strikes} / 15`, inline: true },
            { name: 'Next Robbery', value: toDiscordTimestamp(nextRobAt, 'R'), inline: true },
          ],
        });

        return await InteractionHelper.safeEditReply(interaction, { embeds: [safeEmbed] });
      }

      const isSuccessful = Math.random() < BASE_ROB_SUCCESS_CHANCE;
      const attemptedStolen = Math.max(1, Math.min(victimData.wallet, Math.floor(victimData.wallet * ROB_PERCENTAGE)));
      let resultEmbed;

      if (isSuccessful) {
        robberData.wallet = Math.max(0, Math.floor((robberData.wallet || 0) + attemptedStolen));
        victimData.wallet = Math.max(0, Math.floor((victimData.wallet || 0) - attemptedStolen));
        incrementEconomyStat(robberData, 'robSuccess', 1);
        incrementEconomyStat(robberData, 'robStolen', attemptedStolen);

        robberData.lastRob = now;
        robberData.cooldowns = robberData.cooldowns || {};
        robberData.cooldowns.rob = now;

        await Promise.all([
          setEconomyData(client, guildId, robberId, robberData),
          setEconomyData(client, guildId, victimUser.id, victimData),
        ]);

        let warLine = '';
        try {
          const { isMeZeroChannelForGuild, awardWarSkirmishPoints } = await import('../../services/realmService.js');
          if (await isMeZeroChannelForGuild(guildId, interaction.channelId)) {
            const warRes = await awardWarSkirmishPoints(client, guildId, { points: 10, reason: 'Me:Zero Rob Skirmish' });
            if (warRes?.pointsAwarded) {
              warLine = `\n\n⚔️ **Me:Zero Skirmish:** **+${warRes.pointsAwarded} War Points** to **${interaction.guild.name}**!`;
            }
          }
        } catch {}

        resultEmbed = createGameEmbed({
          title: '🕶️ Stealth Robbery Successful!',
          description: `You slipped away with **$${attemptedStolen.toLocaleString()}** from **${victimUser.username}**!\n\n*100% stealth — nothing was posted publicly.*${warLine}`,
          color: 0x10B981,
          fields: [
            { name: 'Coins Stolen', value: `+$${attemptedStolen.toLocaleString()}`, inline: true },
            { name: 'Your Wallet', value: `$${robberData.wallet.toLocaleString()}`, inline: true },
            { name: 'Next Robbery', value: toDiscordTimestamp(nextRobAt, 'R'), inline: true },
          ],
        });
      } else {
        const currentWallet = Math.max(0, Math.floor(robberData.wallet || 0));
        const fineAmount = Math.min(currentWallet, Math.max(100, Math.floor(currentWallet * FINE_PERCENTAGE)));

        robberData.wallet = Math.max(0, currentWallet - fineAmount);
        robberData.lastRob = now;
        robberData.cooldowns = robberData.cooldowns || {};
        robberData.cooldowns.rob = now;
        incrementEconomyStat(robberData, 'robFail', 1);
        incrementEconomyStat(robberData, 'robFined', fineAmount);

        await setEconomyData(client, guildId, robberId, robberData);

        const bust = await applyCrimeBustConsequences({
          client,
          guild: interaction.guild,
          member: interaction.member,
          user: interaction.user,
          fallbackChannel: interaction.channel,
          scenarioName: `Robbery against ${victimUser.username}`,
          stolenValueAttempted: attemptedStolen,
          fine: fineAmount,
          jailDurationMs: ROB_JAIL_MS,
          detailLine: `Got caught trying to pickpocket ${victimUser.username}!`,
        });

        resultEmbed = createGameEmbed({
          title: '🚔 Robbery Failed — BUSTED!',
          description: `You got caught trying to rob **${victimUser.username}**!\n\nA public arrest alert was posted and you are locked up until ${toDiscordTimestamp(bust.jailedUntil, 'R')}.`,
          color: 0xEF4444,
          fields: [
            { name: 'Fine Paid', value: `-$${fineAmount.toLocaleString()}`, inline: true },
            { name: 'Heavy Bail Cost', value: `$${bust.bailAmount.toLocaleString()}`, inline: true },
            { name: 'Felony Record', value: `${bust.strikes} / 15`, inline: true },
            { name: 'Your Wallet', value: `$${robberData.wallet.toLocaleString()}`, inline: true },
          ],
        });
      }

      await InteractionHelper.safeEditReply(interaction, { embeds: [resultEmbed] });
    },
    { command: 'rob' },
  ),
};