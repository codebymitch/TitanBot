import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  SlashCommandBuilder,
} from 'discord.js';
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
import { logger } from '../../utils/logger.js';
import { applyGuildCoinBoost } from '../../services/premiumService.js';

const CRIME_COOLDOWN = 60 * 60 * 1000; // 1 hour
const STAGE_TIMEOUT_MS = 30_000;

const CRIME_SCENARIOS = {
  pickpocketing: {
    name: 'Pickpocketing',
    min: 150,
    max: 600,
    risk: 0.3,
    jailMs: 60 * 60 * 1000, // 1 hour
    stage1Prompt: 'You spot a distracted commuter near the metro station with a bulging coat pocket.',
    safeLabel: 'Quick Slip',
    riskyLabel: 'Take Watch Too',
    winLines: [
      'You lifted the wallet cleanly without drawing a single glance.',
      'Smooth sleight of hand netted you a thick stack of bills.',
    ],
    failLines: [
      'A transit officer spotted your hand mid-reach and tackled you at the turnstile!',
      'The commuter grabbed your wrist and flagged down nearby security!',
    ],
  },
  burglary: {
    name: 'Burglary',
    min: 400,
    max: 1400,
    risk: 0.42,
    jailMs: 75 * 60 * 1000, // 1h 15m
    stage1Prompt: 'You slipped past the side gate of a quiet manor, and a motion sensor flickers upstairs.',
    safeLabel: 'Sweep Ground Floor',
    riskyLabel: 'Break Upstairs Safe',
    winLines: [
      'You bypassed the alarm loop and vanished into the alley with the loot.',
      'You cracked the lockbox before the patrol car even turned the corner.',
    ],
    failLines: [
      'The silent alarm tripped and cruisers boxed off the street before you could climb out!',
      'A guard dog cornered you in the hallway until police arrived!',
    ],
  },
  'bank-heist': {
    name: 'Bank Heist',
    min: 1200,
    max: 4500,
    risk: 0.56,
    jailMs: 90 * 60 * 1000, // 1h 30m
    stage1Prompt: 'You are inside the vault lobby. The time-lock drops in 10 seconds while patrol sirens echo nearby.',
    safeLabel: 'Grab Teller Bags',
    riskyLabel: 'Crack Main Vault',
    winLines: [
      'You drilled the lockbox clean and escaped through the service tunnel!',
      'Your getaway driver timed the extraction to the second!',
    ],
    failLines: [
      'Laser shutters sealed the lobby and SWAT breached through the skylight!',
      'Dye packs burst in your duffel bag as tactical units swarmed the exit!',
    ],
  },
  'art-theft': {
    name: 'Art Theft',
    min: 2200,
    max: 8000,
    risk: 0.64,
    jailMs: 105 * 60 * 1000, // 1h 45m
    stage1Prompt: 'You are suspended above the gallery floor as security sweeps rotate every 45 seconds.',
    safeLabel: 'Snatch Sketch',
    riskyLabel: 'Swap Centerpiece',
    winLines: [
      'You swapped the canvas with a decoy and sold the original to an underground broker!',
      'No alarms tripped—your buyer wired the full payout immediately!',
    ],
    failLines: [
      'A pressure plate triggered under the pedestal and locked down every gallery exit!',
      'Night-vision guards caught your grappling line mid-descent!',
    ],
  },
  cybercrime: {
    name: 'Cybercrime',
    min: 4000,
    max: 14000,
    risk: 0.72,
    jailMs: 2 * 60 * 60 * 1000, // 2 hours
    stage1Prompt: 'You breached the offshore ledger, but an active intrusion-trace beacon just pinged your proxy.',
    safeLabel: 'Skim Small Accounts',
    riskyLabel: 'Drain Cold Wallet',
    winLines: [
      'You routed the transfer through seven relays and wiped every audit log!',
      'Your exploit drained the vault seconds before the firewall reset!',
    ],
    failLines: [
      'Federal cyber-trace locked onto your node and froze your assets at the door!',
      'A honeypot counter-exploit exposed your location to local authorities!',
    ],
  },
};

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function buildApproachRow(scenario, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('crime_safe')
      .setLabel(`${scenario.safeLabel} (Safer)`)
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId('crime_risky')
      .setLabel(`${scenario.riskyLabel} (High Risk / 1.75x)`)
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
  );
}

export default {
  slashOnly: true,
  deferEphemeral: true,
  data: new SlashCommandBuilder()
    .setName('crime')
    .setDescription('Attempt a stealth crime — getaways stay secret, busts trigger real timeout & bail!')
    .setDMPermission(false)
    .addStringOption((option) =>
      option
        .setName('type')
        .setDescription('Type of crime to commit')
        .setRequired(true)
        .addChoices(
          { name: 'Pickpocketing ($150–$600)', value: 'pickpocketing' },
          { name: 'Burglary ($400–$1,400)', value: 'burglary' },
          { name: 'Bank Heist ($1,200–$4,500)', value: 'bank-heist' },
          { name: 'Art Theft ($2,200–$8,000)', value: 'art-theft' },
          { name: 'Cybercrime ($4,000–$14,000)', value: 'cybercrime' },
        ),
    ),

  execute: withErrorHandling(
    async (interaction, config, client) => {
      const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferred) return;

      const userId = interaction.user.id;
      const guildId = interaction.guildId;
      const now = Date.now();

      const userData = await getEconomyData(client, guildId, userId);
      if (!userData) {
        throw createError(
          'Failed to load economy data for crime',
          ErrorTypes.DATABASE,
          'Failed to load your economy data. Please try again later.',
          { userId, guildId },
        );
      }

      assertNotJailed(userData, 'commit a crime', now);

      const lastCrime = Math.max(
        Number(userData.lastCrime) || 0,
        Number(userData.cooldowns?.crime) || 0,
      );

      if (now < lastCrime + CRIME_COOLDOWN) {
        const nextCrimeAt = lastCrime + CRIME_COOLDOWN;
        throw createError(
          'Crime cooldown active',
          ErrorTypes.RATE_LIMIT,
          `The heat is still on you! You can attempt another crime ${toDiscordTimestamp(nextCrimeAt, 'R')}.`,
          { remaining: nextCrimeAt - now, cooldownType: 'crime' },
        );
      }

      const crimeKey = interaction.options.getString('type', true).toLowerCase();
      const scenario = CRIME_SCENARIOS[crimeKey];
      if (!scenario) {
        throw createError(
          'Invalid crime type',
          ErrorTypes.VALIDATION,
          'Please select a valid crime type.',
          { crimeKey },
        );
      }

      // Lock cooldown immediately so concurrent /crime invocations cannot double-dip
      userData.lastCrime = now;
      userData.cooldowns = userData.cooldowns || {};
      userData.cooldowns.crime = now;
      await setEconomyData(client, guildId, userId, userData);

      const stage1Embed = createGameEmbed({
        title: `🕵️ Stealth Crime: ${scenario.name}`,
        description: `${scenario.stage1Prompt}\n\n*This attempt is completely private unless you get busted!*\nChoose your approach below within 30 seconds:`,
        color: 0xF59E0B,
        fields: [
          {
            name: 'Potential Haul',
            value: `$${scenario.min.toLocaleString()} – $${Math.floor(scenario.max * 1.75).toLocaleString()}`,
            inline: true,
          },
          {
            name: 'Current Wallet',
            value: `$${(userData.wallet || 0).toLocaleString()}`,
            inline: true,
          },
        ],
      });

      const activeRow = buildApproachRow(scenario, false);
      const replyMessage = await interaction.editReply({
        embeds: [stage1Embed],
        components: [activeRow],
      });

      const resolveCrime = async (mode, buttonInteraction = null) => {
        const latestData = await getEconomyData(client, guildId, userId);
        const resolveNow = Date.now();
        const isRisky = mode === 'risky';
        const effectiveRisk = Math.min(
          0.9,
          Math.max(0.15, isRisky ? scenario.risk + 0.1 : scenario.risk - 0.12),
        );
        const isSuccess = Math.random() > effectiveRisk;
        const nextCrimeAt = now + CRIME_COOLDOWN;

        latestData.lastCrime = now;
        latestData.cooldowns = latestData.cooldowns || {};
        latestData.cooldowns.crime = now;

        let resultEmbed;

        if (isSuccess) {
          const baseReward = randomInt(scenario.min, scenario.max);
          const preBoost = isRisky ? Math.floor(baseReward * 1.75) : baseReward;
          const boostRes = await applyGuildCoinBoost(client, guildId, preBoost);
          const earned = boostRes.amount;
          latestData.wallet = Math.max(0, Math.floor((latestData.wallet || 0) + earned));
          incrementEconomyStat(latestData, 'crimeSuccess', 1);
          incrementEconomyStat(latestData, 'crimeEarned', earned);

          await setEconomyData(client, guildId, userId, latestData);

          const line = scenario.winLines[Math.floor(Math.random() * scenario.winLines.length)];
          const wins = latestData.stats?.crimeSuccess || 0;
          const fails = latestData.stats?.crimeFail || 0;

          resultEmbed = createGameEmbed({
            title: `🕶️ ${scenario.name} — Clean Getaway!`,
            description: `${line}\n\nApproach: **${isRisky ? scenario.riskyLabel : scenario.safeLabel}**${boostRes.boosted ? '\n⚡ **Server Pro 2× Coin Boost Active**' : ''}\n*100% stealth — nobody saw a thing!*`,
            color: 0x10B981,
            fields: [
              { name: 'Coins Gained', value: `+$${earned.toLocaleString()}`, inline: true },
              { name: 'Updated Wallet', value: `$${latestData.wallet.toLocaleString()}`, inline: true },
              { name: 'Crime Record', value: `${wins}W / ${fails}L`, inline: true },
              { name: 'Next Crime', value: toDiscordTimestamp(nextCrimeAt, 'R'), inline: true },
            ],
          });
        } else {
          const currentWallet = Math.max(0, Math.floor(latestData.wallet || 0));
          const finePercent = isRisky ? 0.35 : 0.2;
          const baseFine = Math.max(
            Math.floor(((scenario.min + scenario.max) / 2) * finePercent),
            Math.floor(currentWallet * (isRisky ? 0.25 : 0.15)),
          );
          const fine = Math.min(currentWallet, baseFine);
          const jailDuration = isRisky
            ? Math.min(2 * 60 * 60 * 1000, Math.floor(scenario.jailMs * 1.2))
            : scenario.jailMs;

          latestData.wallet = Math.max(0, currentWallet - fine);
          incrementEconomyStat(latestData, 'crimeFail', 1);
          incrementEconomyStat(latestData, 'crimeFined', fine);

          await setEconomyData(client, guildId, userId, latestData);

          const line = scenario.failLines[Math.floor(Math.random() * scenario.failLines.length)];
          const stolenValueAttempted = isRisky ? Math.floor(scenario.max * 1.75) : scenario.max;

          const bust = await applyCrimeBustConsequences({
            client,
            guild: interaction.guild,
            member: interaction.member,
            user: interaction.user,
            fallbackChannel: interaction.channel,
            scenarioName: scenario.name,
            stolenValueAttempted,
            fine,
            jailDurationMs: jailDuration,
            detailLine: line,
          });

          resultEmbed = createGameEmbed({
            title: `🚔 ${scenario.name} — BUSTED!`,
            description: `${line}\n\nYour cover was blown — a public arrest alert was posted, **@Criminal** was assigned, and you are locked up until ${toDiscordTimestamp(bust.jailedUntil, 'R')}.`,
            color: 0xEF4444,
            fields: [
              { name: 'Fine Paid', value: `-$${fine.toLocaleString()}`, inline: true },
              { name: 'Heavy Bail Cost', value: `$${bust.bailAmount.toLocaleString()}`, inline: true },
              { name: 'Felony Record', value: `${bust.strikes} / 15`, inline: true },
              { name: 'Updated Wallet', value: `$${latestData.wallet.toLocaleString()}`, inline: true },
            ],
          });
        }

        logger.info('[ECONOMY_TRANSACTION] Crime resolved', {
          userId,
          guildId,
          crime: scenario.name,
          approach: mode,
          success: isSuccess,
          walletAfter: latestData.wallet,
          jailedUntil: latestData.jailedUntil || 0,
        });

        const disabledRow = buildApproachRow(scenario, true);
        const payload = { embeds: [resultEmbed], components: [disabledRow] };

        if (buttonInteraction) {
          await buttonInteraction.editReply(payload);
        } else {
          await InteractionHelper.safeEditReply(interaction, payload);
        }
      };

      if (!replyMessage?.createMessageComponentCollector) {
        await resolveCrime('safe', null);
        return;
      }

      let resolved = false;
      const collector = replyMessage.createMessageComponentCollector({
        filter: (i) => i.customId === 'crime_safe' || i.customId === 'crime_risky',
        time: STAGE_TIMEOUT_MS,
      });

      collector.on('collect', async (i) => {
        try {
          if (resolved) return;

          if (i.user.id !== userId) {
            await i.reply({
              content: 'This crime is already in progress for another player!',
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          resolved = true;
          await i.deferUpdate();
          const mode = i.customId === 'crime_risky' ? 'risky' : 'safe';
          await resolveCrime(mode, i);
          collector.stop('resolved');
        } catch (err) {
          logger.error('Error in crime stage collector:', err);
        }
      });

      collector.on('end', async () => {
        if (!resolved) {
          resolved = true;
          await resolveCrime('safe', null).catch(() => {});
        }
        collector.removeAllListeners();
      });
    },
    { command: 'crime' },
  ),
};