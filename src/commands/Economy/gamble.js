import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { createGameEmbed } from '../Fun/modules/gameUtils.js';
import {
  getEconomyData,
  incrementEconomyStat,
  setEconomyData,
  toDiscordTimestamp,
} from '../../utils/economy.js';
import { handleBetAutocomplete, postCasinoWinShowcase, resolveCasinoWager } from '../../services/casinoService.js';
import { evaluateAndAwardAchievements } from '../../services/progressionRoleService.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const BASE_WIN_CHANCE = 0.4;
const CLOVER_WIN_BONUS = 0.1;
const CHARM_WIN_BONUS = 0.08;
const PAYOUT_MULTIPLIER = 2.0;
const GAMBLE_COOLDOWN = 5 * 60 * 1000;

export default {
  deferEphemeral: true,
  data: new SlashCommandBuilder()
    .setName('gamble')
    .setDescription('Gamble cash privately for 2x — wins are showcased in #🎰・casino!')
    .setDMPermission(false)
    .addIntegerOption((option) =>
      option
        .setName('amount')
        .setDescription('Cash wager (defaults to $100 or free starter stake)')
        .setRequired(false)
        .setAutocomplete(true)
        .setMinValue(0),
    ),

  async autocomplete(interaction, client) {
    return await handleBetAutocomplete(interaction, client);
  },

  execute: withErrorHandling(
    async (interaction, config, client) => {
      const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferred) return;

      const userId = interaction.user.id;
      const guildId = interaction.guildId;
      const requestedAmount = interaction.options.getInteger('amount');
      const now = Date.now();

      const userData = await getEconomyData(client, guildId, userId);
      if (!userData) {
        throw createError('Failed to load economy data for gamble', ErrorTypes.DATABASE, 'Failed to load your economy data. Please try again later.', { userId, guildId });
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

      const wager = await resolveCasinoWager(client, guildId, userId, requestedAmount, { minBet: 1 });
      if (!wager.ok) {
        throw createError(
          'Insufficient cash for gamble',
          ErrorTypes.VALIDATION,
          wager.message,
          { required: requestedAmount, current: userData.wallet || 0 },
        );
      }

      const betAmount = wager.bet;
      userData.wallet = wager.walletAfterBet;

      let winChance = BASE_WIN_CHANCE;
      let perkNote = '';

      if (cloverCount > 0) {
        winChance += CLOVER_WIN_BONUS;
        inventory.lucky_clover = cloverCount - 1;
        perkNote = `\n🍀 Lucky Clover consumed (${inventory.lucky_clover} left, +${Math.round(CLOVER_WIN_BONUS * 100)}% win chance).`;
      } else if (charmCount > 0) {
        winChance += CHARM_WIN_BONUS;
        inventory.lucky_charm = charmCount - 1;
        perkNote = `\n🍀 Lucky Charm used (${inventory.lucky_charm} uses left, +${Math.round(CHARM_WIN_BONUS * 100)}% win chance).`;
      }

      const win = Math.random() < winChance;
      let netGain;
      let payout = 0;

      if (win) {
        payout = Math.floor(betAmount * PAYOUT_MULTIPLIER);
        netGain = wager.isStarterStake ? payout : payout - betAmount;
        userData.wallet = Math.max(0, Math.floor((userData.wallet || 0) + payout));
        incrementEconomyStat(userData, 'gambleWins', 1);
        incrementEconomyStat(userData, 'gambleWon', Math.max(0, netGain));
      } else {
        netGain = wager.isStarterStake ? 0 : -betAmount;
        incrementEconomyStat(userData, 'gambleLosses', 1);
        if (!wager.isStarterStake) {
          incrementEconomyStat(userData, 'gambleLost', betAmount);
        }
      }
      incrementEconomyStat(userData, 'gambleWagered', betAmount);

      userData.lastGamble = now;
      userData.cooldowns = userData.cooldowns || {};
      userData.cooldowns.gamble = now;

      await setEconomyData(client, guildId, userId, userData);
      await evaluateAndAwardAchievements(client, interaction.guild, interaction.member, userData, {
        channel: interaction.channel,
        announce: true,
      }).catch(() => {});

      if (win && payout > 0) {
        await postCasinoWinShowcase({
          client,
          guild: interaction.guild,
          fallbackChannel: interaction.channel,
          user: interaction.user,
          gameName: 'High-Low Gamble',
          betAmount,
          payout,
          multiplierText: `${PAYOUT_MULTIPLIER}x`,
          isStarterStake: wager.isStarterStake,
        });
      }

      const wins = userData.stats?.gambleWins || 0;
      const losses = userData.stats?.gambleLosses || 0;
      const nextGambleAt = now + GAMBLE_COOLDOWN;

      const resultEmbed = createGameEmbed({
        title: win ? '🎰 Gamble — You Won!' : '🎰 Gamble — You Lost',
        description: win
          ? `You bet **$${betAmount.toLocaleString()}**${wager.isStarterStake ? ' *(Starter Stake)*' : ''} and won **$${payout.toLocaleString()}**!${perkNote}`
          : (wager.isStarterStake
            ? `The roll went against you — starter stake missed *(no coins deducted)*.${perkNote}`
            : `The roll went against you and you lost **$${betAmount.toLocaleString()}** *(kept private)*.${perkNote}`),
        color: win ? 0x10B981 : 0xEF4444,
        fields: [
          {
            name: win ? 'Net Gain' : 'Net Loss',
            value: `${win ? '+' : (netGain === 0 ? '' : '-')}$${Math.abs(netGain).toLocaleString()}`,
            inline: true,
          },
          { name: 'Updated Wallet', value: `$${userData.wallet.toLocaleString()}`, inline: true },
          { name: 'Record', value: `${wins}W / ${losses}L (${Math.round(winChance * 100)}% odds)`, inline: true },
          { name: 'Next Gamble', value: toDiscordTimestamp(nextGambleAt, 'R'), inline: true },
        ],
      });

      await InteractionHelper.safeEditReply(interaction, { embeds: [resultEmbed] });
    },
    { command: 'gamble' },
  ),
};