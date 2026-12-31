import { SlashCommandBuilder } from 'discord.js';
import { successEmbed } from '../../utils/embeds.js';
import {
  getEconomyData,
  incrementEconomyStat,
  setEconomyData,
  toDiscordTimestamp,
} from '../../utils/economy.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { evaluateAndAwardAchievements } from '../../services/progressionRoleService.js';
import { applyGuildCoinBoost } from '../../services/premiumService.js';

const MINE_COOLDOWN = 60 * 60 * 1000;
const BASE_MIN_REWARD = 400;
const BASE_MAX_REWARD = 1200;
const PICKAXE_MULTIPLIER = 1.2;
const DIAMOND_PICKAXE_MULTIPLIER = 2.0;

const MINE_LOCATIONS = [
  'abandoned gold mine',
  'dark, damp cave',
  'backyard rock quarry',
  'volcanic obsidian vent',
  'deep-sea mineral trench',
];

export default {
  data: new SlashCommandBuilder()
    .setName('mine')
    .setDescription('Go mining to earn money')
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
          'Failed to load economy data for mine',
          ErrorTypes.DATABASE,
          'Failed to load your economy data. Please try again later.',
          { userId, guildId },
        );
      }

      const lastMine = Math.max(Number(userData.lastMine) || 0, Number(userData.cooldowns?.mine) || 0);
      const inventory = userData.inventory || {};
      const hasDiamondPickaxe = inventory.diamond_pickaxe || 0;
      const hasPickaxe = inventory.pickaxe || 0;

      if (now < lastMine + MINE_COOLDOWN) {
        const nextMineAt = lastMine + MINE_COOLDOWN;
        throw createError(
          'Mining cooldown active',
          ErrorTypes.RATE_LIMIT,
          `Your pickaxe is cooling down. You can mine again ${toDiscordTimestamp(nextMineAt, 'R')}.`,
          { remaining: nextMineAt - now, cooldownType: 'mine' },
        );
      }

      const baseEarned =
        Math.floor(Math.random() * (BASE_MAX_REWARD - BASE_MIN_REWARD + 1)) + BASE_MIN_REWARD;

      let finalEarned = baseEarned;
      let multiplierMessage = '';

      if (hasDiamondPickaxe > 0) {
        finalEarned = Math.floor(baseEarned * DIAMOND_PICKAXE_MULTIPLIER);
        multiplierMessage = '\nDiamond Pickaxe Bonus: **+100%**';
      } else if (hasPickaxe > 0) {
        finalEarned = Math.floor(baseEarned * PICKAXE_MULTIPLIER);
        multiplierMessage = '\nPickaxe Bonus: **+20%**';
      }
      const boostRes = await applyGuildCoinBoost(client, guildId, finalEarned);
      finalEarned = boostRes.amount;
      if (boostRes.boosted) {
        multiplierMessage += '\n⚡ Server Pro Boost: **2× Coins**';
      }

      const location = MINE_LOCATIONS[Math.floor(Math.random() * MINE_LOCATIONS.length)];

      userData.wallet = Math.max(0, Math.floor((userData.wallet || 0) + finalEarned));
      userData.lastMine = now;
      userData.cooldowns = userData.cooldowns || {};
      userData.cooldowns.mine = now;
      incrementEconomyStat(userData, 'mineCount', 1);
      incrementEconomyStat(userData, 'mineEarned', finalEarned);

      await setEconomyData(client, guildId, userId, userData);
      await evaluateAndAwardAchievements(client, interaction.guild, interaction.member, userData, {
        channel: interaction.channel,
        announce: true,
      }).catch(() => {});

      const embed = successEmbed(
        'Mining Expedition Successful',
        `You explored a **${location}** and extracted minerals worth **$${finalEarned.toLocaleString()}**!${multiplierMessage}`,
      ).addFields(
        { name: 'Coins Gained', value: `+$${finalEarned.toLocaleString()}`, inline: true },
        { name: 'Updated Wallet', value: `$${userData.wallet.toLocaleString()}`, inline: true },
        { name: 'Expeditions', value: String(userData.stats?.mineCount || 1), inline: true },
        { name: 'Next Mine', value: toDiscordTimestamp(now + MINE_COOLDOWN, 'R'), inline: true },
      );

      await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    },
    { command: 'mine' },
  ),
};