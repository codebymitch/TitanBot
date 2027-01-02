import { SlashCommandBuilder } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import {
  getEconomyData,
  incrementEconomyStat,
  setEconomyData,
  toDiscordTimestamp,
} from '../../utils/economy.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { applyGuildCoinBoost } from '../../services/premiumService.js';

const FISH_COOLDOWN = 45 * 60 * 1000;
const BASE_MIN_REWARD = 300;
const BASE_MAX_REWARD = 900;
const FISHING_ROD_MULTIPLIER = 1.5;

const FISH_TYPES = [
  { name: 'Bass', rarity: 'common' },
  { name: 'Salmon', rarity: 'common' },
  { name: 'Trout', rarity: 'common' },
  { name: 'Tuna', rarity: 'uncommon' },
  { name: 'Swordfish', rarity: 'uncommon' },
  { name: 'Octopus', rarity: 'rare' },
  { name: 'Lobster', rarity: 'rare' },
  { name: 'Shark', rarity: 'epic' },
  { name: 'Whale', rarity: 'legendary' },
];

const CATCH_MESSAGES = [
  'You cast your line into the crystal clear waters...',
  'You wait patiently as your bobber floats...',
  'After a few minutes of waiting, you feel a tug...',
  'The water ripples as something takes your bait...',
  'You reel in your catch with expert precision...',
];

export default {
  data: new SlashCommandBuilder()
    .setName('fish')
    .setDescription('Go fishing to catch fish and earn money')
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
          'Failed to load economy data for fish',
          ErrorTypes.DATABASE,
          'Failed to load your economy data. Please try again later.',
          { userId, guildId },
        );
      }

      const lastFish = Math.max(Number(userData.lastFish) || 0, Number(userData.cooldowns?.fish) || 0);
      const hasFishingRod = (userData.inventory || {}).fishing_rod || 0;

      if (now < lastFish + FISH_COOLDOWN) {
        const nextFishAt = lastFish + FISH_COOLDOWN;
        throw createError(
          'Fishing cooldown active',
          ErrorTypes.RATE_LIMIT,
          `You're too tired to fish right now. Cast again ${toDiscordTimestamp(nextFishAt, 'R')}.`,
          { remaining: nextFishAt - now, cooldownType: 'fish' },
        );
      }

      const rand = Math.random();
      let fishCaught;
      if (rand < 0.5) {
        const pool = FISH_TYPES.filter((f) => f.rarity === 'common');
        fishCaught = pool[Math.floor(Math.random() * pool.length)];
      } else if (rand < 0.75) {
        const pool = FISH_TYPES.filter((f) => f.rarity === 'uncommon');
        fishCaught = pool[Math.floor(Math.random() * pool.length)];
      } else if (rand < 0.9) {
        const pool = FISH_TYPES.filter((f) => f.rarity === 'rare');
        fishCaught = pool[Math.floor(Math.random() * pool.length)];
      } else if (rand < 0.98) {
        fishCaught = FISH_TYPES.find((f) => f.rarity === 'epic');
      } else {
        fishCaught = FISH_TYPES.find((f) => f.rarity === 'legendary');
      }

      const baseEarned =
        Math.floor(Math.random() * (BASE_MAX_REWARD - BASE_MIN_REWARD + 1)) + BASE_MIN_REWARD;
      let finalEarned = baseEarned;
      let multiplierMessage = '';

      if (hasFishingRod > 0) {
        finalEarned = Math.floor(baseEarned * FISHING_ROD_MULTIPLIER);
        multiplierMessage = '\nFishing Rod Bonus: **+50%**';
      }
      const boostRes = await applyGuildCoinBoost(client, guildId, finalEarned);
      finalEarned = boostRes.amount;
      if (boostRes.boosted) {
        multiplierMessage += '\n⚡ Server Pro Boost: **2× Coins**';
      }

      const catchMessage = CATCH_MESSAGES[Math.floor(Math.random() * CATCH_MESSAGES.length)];

      userData.wallet = Math.max(0, Math.floor((userData.wallet || 0) + finalEarned));
      userData.lastFish = now;
      userData.cooldowns = userData.cooldowns || {};
      userData.cooldowns.fish = now;
      incrementEconomyStat(userData, 'fishCaught', 1);
      incrementEconomyStat(userData, 'fishEarned', finalEarned);

      await setEconomyData(client, guildId, userId, userData);

      const rarityColors = {
        common: '#95A5A6',
        uncommon: '#2ECC71',
        rare: '#3498DB',
        epic: '#9B59B6',
        legendary: '#F1C40F',
      };

      const embed = createEmbed({
        title: 'Fishing Success',
        description: `${catchMessage}\n\nYou caught a **${fishCaught.name}** (${fishCaught.rarity.toUpperCase()}) and sold it for **$${finalEarned.toLocaleString()}**!${multiplierMessage}`,
        color: rarityColors[fishCaught.rarity],
      }).addFields(
        { name: 'Coins Gained', value: `+$${finalEarned.toLocaleString()}`, inline: true },
        { name: 'Updated Wallet', value: `$${userData.wallet.toLocaleString()}`, inline: true },
        { name: 'Total Caught', value: String(userData.stats?.fishCaught || 1), inline: true },
        { name: 'Next Cast', value: toDiscordTimestamp(now + FISH_COOLDOWN, 'R'), inline: true },
      );

      await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    },
    { command: 'fish' },
  ),
};