import { createGameEmbed } from '../commands/Fun/modules/gameUtils.js';
import { getEconomyData, incrementEconomyStat, setEconomyData } from '../utils/economy.js';
import { getGuildChannelLocks } from './channelLockService.js';
import { evaluateAndAwardAchievements } from './progressionRoleService.js';

export const CASINO_BET_PRESETS = [100, 250, 500, 1000, 2500, 5000, 10000, 25000];
export const DEFAULT_CASINO_BET = 100;
export const MIN_CASINO_BET = 10;

export async function handleBetAutocomplete(interaction, client) {
  const focused = String(interaction.options.getFocused() || '').trim();
  const choices = [];

  let wallet = 0;
  if (interaction.guildId && interaction.user?.id) {
    const userData = await getEconomyData(client, interaction.guildId, interaction.user.id).catch(() => null);
    wallet = Math.max(0, Math.floor(Number(userData?.wallet) || 0));
  }

  if (wallet < MIN_CASINO_BET) {
    choices.push({ name: `Starter Stake ($${DEFAULT_CASINO_BET} house-sponsored)`, value: 0 });
  }

  for (const amount of CASINO_BET_PRESETS) {
    const affordable = wallet >= amount ? '✓' : 'locked';
    choices.push({
      name: `$${amount.toLocaleString()} coins (${affordable})`,
      value: amount,
    });
  }

  if (wallet > 0 && !CASINO_BET_PRESETS.includes(wallet)) {
    choices.push({
      name: `All-In Wallet ($${wallet.toLocaleString()})`,
      value: wallet,
    });
  }

  const parsedCustom = Number.parseInt(focused.replace(/[^0-9]/g, ''), 10);
  if (Number.isFinite(parsedCustom) && parsedCustom > 0 && !choices.some((c) => c.value === parsedCustom)) {
    choices.unshift({
      name: `Custom Bet: $${parsedCustom.toLocaleString()}`,
      value: parsedCustom,
    });
  }

  const filtered = focused
    ? choices.filter((c) => c.name.toLowerCase().includes(focused.toLowerCase()) || String(c.value).includes(focused))
    : choices;

  await interaction.respond(filtered.slice(0, 25)).catch(() => {});
}

export async function resolveCasinoWager(
  client,
  guildId,
  userId,
  requestedBet = null,
  { defaultBet = DEFAULT_CASINO_BET, minBet = MIN_CASINO_BET } = {},
) {
  const parsed = requestedBet === null || requestedBet === undefined
    ? 0
    : Math.max(0, Math.floor(Number(requestedBet) || 0));

  if (!guildId) {
    const bet = parsed > 0 ? parsed : defaultBet;
    return {
      ok: true,
      bet,
      deducted: 0,
      isStarterStake: true,
      walletAfterBet: 0,
      userData: null,
    };
  }

  const userData = await getEconomyData(client, guildId, userId);
  if (!userData) {
    return { ok: false, reason: 'db_error', message: 'Failed to load your economy wallet.' };
  }

  const wallet = Math.max(0, Math.floor(Number(userData.wallet) || 0));

  // Explicit bet requested by user
  if (parsed > 0) {
    if (wallet < parsed) {
      return {
        ok: false,
        reason: 'insufficient_funds',
        wallet,
        message: `You need **$${parsed.toLocaleString()}** cash in your wallet, but you only have **$${wallet.toLocaleString()}**.`,
      };
    }
    userData.wallet = wallet - parsed;
    incrementEconomyStat(userData, 'gambleWagered', parsed);
    incrementEconomyStat(userData, 'casinoRounds', 1);
    await setEconomyData(client, guildId, userId, userData);
    return {
      ok: true,
      bet: parsed,
      deducted: parsed,
      isStarterStake: false,
      userData,
      walletAfterBet: userData.wallet,
    };
  }

  // Omitted or 0 bet: default to smart minimum (100 coins from wallet, remaining wallet >= minBet, or house starter stake if broke)
  if (wallet >= minBet) {
    const bet = wallet >= defaultBet ? defaultBet : wallet;
    userData.wallet = wallet - bet;
    incrementEconomyStat(userData, 'gambleWagered', bet);
    incrementEconomyStat(userData, 'casinoRounds', 1);
    await setEconomyData(client, guildId, userId, userData);
    return {
      ok: true,
      bet,
      deducted: bet,
      isStarterStake: false,
      userData,
      walletAfterBet: userData.wallet,
    };
  }

  // New / $0 balance user: free house-sponsored starter stake so they can play & win real coins immediately
  incrementEconomyStat(userData, 'casinoRounds', 1);
  await setEconomyData(client, guildId, userId, userData);
  return {
    ok: true,
    bet: defaultBet,
    deducted: 0,
    isStarterStake: true,
    userData,
    walletAfterBet: wallet,
  };
}

export async function deductCasinoWager(client, guildId, userId, betAmount) {
  return await resolveCasinoWager(client, guildId, userId, betAmount);
}

export async function creditCasinoPayout(client, guildId, userId, payoutAmount, netProfit = 0) {
  const payout = Math.max(0, Math.floor(Number(payoutAmount) || 0));
  const userData = await getEconomyData(client, guildId, userId);
  userData.wallet = Math.max(0, Math.floor((Number(userData.wallet) || 0) + payout));
  if (payout > 0) {
    incrementEconomyStat(userData, 'gambleWins', 1);
    if (netProfit > 0) {
      incrementEconomyStat(userData, 'gambleWon', netProfit);
    }
  } else {
    incrementEconomyStat(userData, 'gambleLosses', 1);
  }
  await setEconomyData(client, guildId, userId, userData);

  if (guildId && userId) {
    const guild = client?.guilds?.cache?.get(guildId);
    if (guild) {
      const member = await guild.members.fetch(userId).catch(() => null);
      const locks = await getGuildChannelLocks(client, guildId).catch(() => null);
      const ch = locks?.casinoChannelId ? guild.channels.cache.get(locks.casinoChannelId) : null;
      if (member) {
        await evaluateAndAwardAchievements(client, guild, member, userData, {
          channel: ch || null,
          announce: true,
        }).catch(() => {});
      }
    }
  }

  return userData;
}

export async function postCasinoWinShowcase({
  client,
  guild,
  fallbackChannel = null,
  user,
  gameName,
  betAmount = 0,
  payout = 0,
  multiplierText = null,
  isStarterStake = false,
} = {}) {
  if (!guild?.id || !user || payout <= 0) return null;

  const locks = await getGuildChannelLocks(client, guild.id).catch(() => null);
  const casinoChannelId = locks?.casinoChannelId || locks?.createdIds?.channels?.casinoChannelId;

  let targetChannel = casinoChannelId
    ? (guild.channels.cache.get(casinoChannelId) || await guild.channels.fetch(casinoChannelId).catch(() => null))
    : null;

  if (!targetChannel?.isSendable?.()) {
    targetChannel = fallbackChannel?.isSendable?.() ? fallbackChannel : null;
  }
  if (!targetChannel) return null;

  const netProfit = isStarterStake ? payout : Math.max(0, payout - betAmount);
  const embed = createGameEmbed({
    title: `🏆 Casino Winner — ${gameName}`,
    description: `<@${user.id}> won **${payout.toLocaleString()} coins** in **${gameName}**!`,
    color: 0x10B981,
    fields: [
      {
        name: isStarterStake ? '🎁 Starter Stake' : '💵 Wager',
        value: `$${betAmount.toLocaleString()}`,
        inline: true,
      },
      { name: '💰 Payout', value: `**$${payout.toLocaleString()}**`, inline: true },
      {
        name: multiplierText ? '✨ Multiplier' : '📈 Net Profit',
        value: multiplierText || `+$${netProfit.toLocaleString()}`,
        inline: true,
      },
    ],
    thumbnail: user.displayAvatarURL({ extension: 'png', size: 128 }),
    footer: 'Fallen Angel Casino Floor • Play privately, celebrate wins publicly!',
  });

  return await targetChannel.send({ embeds: [embed] }).catch(() => null);
}
