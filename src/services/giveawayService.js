// giveawayService.js

import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { logger } from '../utils/logger.js';
import { TitanBotError, ErrorTypes } from '../utils/errorHandler.js';
import { botConfig } from '../config/bot.js';
import { createGameEmbed } from '../commands/Fun/modules/gameUtils.js';
import { getEndedGiveaways, markGiveawayEnded } from '../utils/database.js';
import { getGuildGiveaways, isGiveawayEnded, saveGiveaway } from '../utils/giveaways.js';
import { getEconomyData, setEconomyData, incrementEconomyStat } from '../utils/economy.js';
import { getGuildChannelLocks } from './channelLockService.js';
import { checkRateLimit, getRateLimitStatus } from '../utils/rateLimiter.js';
import { logEvent, EVENT_TYPES } from './loggingService.js';

const GIVEAWAY_CONFIG = botConfig.giveaways || {};
const GIVEAWAY_INTERACTION_COOLDOWN = 1000;
const MIN_DURATION_MS = 10 * 1000;
const MAX_DURATION_MS = Math.max(
  GIVEAWAY_CONFIG.maximumDuration ?? 30 * 24 * 60 * 60 * 1000,
  30 * 24 * 60 * 60 * 1000,
);

const shortTimerRegistry = new Set();

export const DURATION_AUTOCOMPLETE_PRESETS = [
  { name: '1 minute', value: '1 minute' },
  { name: '5 minutes', value: '5 minutes' },
  { name: '10 minutes', value: '10 minutes' },
  { name: '30 minutes', value: '30 minutes' },
  { name: '1 hour', value: '1 hour' },
  { name: '6 hours', value: '6 hours' },
  { name: '12 hours', value: '12 hours' },
  { name: '1 day', value: '1 day' },
  { name: '3 days', value: '3 days' },
  { name: '1 week', value: '1 week' },
  { name: '2 weeks', value: '2 weeks' },
  { name: '1 month (30 days)', value: '1 month' },
];

export const GIVEAWAY_COLOR_CHOICES = [
  { name: 'Electric Violet (Default)', value: '#8B5CF6' },
  { name: 'Emerald Green', value: '#10B981' },
  { name: 'Crimson Red', value: '#EF4444' },
  { name: 'Royal Gold', value: '#F59E0B' },
  { name: 'Neon Cyan', value: '#06B6D4' },
  { name: 'Coral Magenta', value: '#FF2E93' },
  { name: 'Sky Blue', value: '#38BDF8' },
  { name: 'Indigo Glow', value: '#6366F1' },
];

const COLOR_NAME_MAP = {
  violet: 0x8b5cf6,
  purple: 0x8b5cf6,
  emerald: 0x10b981,
  green: 0x10b981,
  crimson: 0xef4444,
  red: 0xef4444,
  gold: 0xf59e0b,
  amber: 0xf59e0b,
  cyan: 0x06b6d4,
  magenta: 0xff2e93,
  pink: 0xff2e93,
  blue: 0x38bdf8,
  indigo: 0x6366f1,
};

function getGiveawayInteractionKey(userId, giveawayId) {
  return `giveaway:${userId}:${giveawayId}`;
}

export function resolveGiveawayColor(colorInput, fallback = 0x8b5cf6) {
  if (typeof colorInput === 'number' && Number.isFinite(colorInput)) {
    return colorInput;
  }
  if (!colorInput || typeof colorInput !== 'string') {
    return fallback;
  }

  const trimmed = colorInput.trim().toLowerCase();
  if (COLOR_NAME_MAP[trimmed]) {
    return COLOR_NAME_MAP[trimmed];
  }

  const hexMatch = trimmed.match(/^#?([0-9a-f]{6})$/i);
  if (hexMatch) {
    return parseInt(hexMatch[1], 16);
  }
  return fallback;
}

export function parseDuration(durationString) {
  if (!durationString || typeof durationString !== 'string') {
    throw new TitanBotError(
      'Invalid duration format provided',
      ErrorTypes.VALIDATION,
      'Please provide a valid duration (e.g., `10 minutes`, `2h`, `3 days`, `1 week`, `1 month`).',
      { durationString },
    );
  }

  const normalized = durationString.trim().toLowerCase();
  const tokenRegex =
    /(\d+)\s*(months?|mos?|weeks?|wks?|w|days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/gi;

  const matches = [...normalized.matchAll(tokenRegex)];
  const consumed = normalized.replace(tokenRegex, '').replace(/[\s,and]+/gi, '');

  if (matches.length === 0 || consumed.length > 0) {
    throw new TitanBotError(
      `Invalid duration format: ${durationString}`,
      ErrorTypes.VALIDATION,
      'Invalid duration format. Examples: `10 minutes`, `1 hour`, `1 day`, `1 week`, `1 month`, `2h30m` (min: 10s, max: 30d).',
      { input: durationString },
    );
  }

  let totalMs = 0;
  for (const match of matches) {
    const amount = parseInt(match[1], 10);
    const unitRaw = match[2].toLowerCase();

    if (!Number.isFinite(amount) || amount <= 0 || amount > 9999) {
      throw new TitanBotError(
        `Duration amount out of range: ${amount}`,
        ErrorTypes.VALIDATION,
        'Duration amount must be between 1 and 9999.',
        { amount, unitRaw },
      );
    }

    if (unitRaw.startsWith('mo')) {
      totalMs += amount * 30 * 24 * 60 * 60 * 1000;
    } else if (unitRaw.startsWith('w')) {
      totalMs += amount * 7 * 24 * 60 * 60 * 1000;
    } else if (unitRaw.startsWith('d')) {
      totalMs += amount * 24 * 60 * 60 * 1000;
    } else if (unitRaw.startsWith('h')) {
      totalMs += amount * 60 * 60 * 1000;
    } else if (unitRaw.startsWith('m')) {
      totalMs += amount * 60 * 1000;
    } else if (unitRaw.startsWith('s')) {
      totalMs += amount * 1000;
    }
  }

  if (totalMs < MIN_DURATION_MS) {
    throw new TitanBotError(
      `Duration too short: ${totalMs}ms`,
      ErrorTypes.VALIDATION,
      'Duration must be at least **10 seconds**.',
      { totalMs },
    );
  }

  if (totalMs > MAX_DURATION_MS) {
    throw new TitanBotError(
      `Duration exceeds maximum: ${totalMs}ms > ${MAX_DURATION_MS}ms`,
      ErrorTypes.VALIDATION,
      'Duration cannot exceed **30 days** (`1 month`).',
      { totalMs, maxDuration: MAX_DURATION_MS },
    );
  }

  return totalMs;
}

export function formatDurationHuman(ms) {
  const totalSeconds = Math.max(1, Math.round(ms / 1000));
  if (totalSeconds >= 86400 && totalSeconds % 86400 === 0) {
    const days = totalSeconds / 86400;
    return days === 30 ? '1 month (30 days)' : days === 7 ? '1 week' : `${days} day${days === 1 ? '' : 's'}`;
  }
  if (totalSeconds >= 3600 && totalSeconds % 3600 === 0) {
    const hrs = totalSeconds / 3600;
    return `${hrs} hour${hrs === 1 ? '' : 's'}`;
  }
  if (totalSeconds >= 60 && totalSeconds % 60 === 0) {
    const mins = totalSeconds / 60;
    return `${mins} minute${mins === 1 ? '' : 's'}`;
  }
  return `${totalSeconds} second${totalSeconds === 1 ? '' : 's'}`;
}

export async function handleGiveawayDurationAutocomplete(interaction) {
  const focused = String(interaction.options.getFocused() || '').trim();
  const q = focused.toLowerCase();

  const matches = DURATION_AUTOCOMPLETE_PRESETS.filter(
    (c) => !q || c.name.toLowerCase().includes(q) || c.value.toLowerCase().includes(q),
  );

  const results = [...matches];
  if (focused) {
    try {
      const ms = parseDuration(focused);
      if (!results.some((r) => r.value.toLowerCase() === q)) {
        results.unshift({
          name: `Custom: ${focused} (${formatDurationHuman(ms)})`.slice(0, 100),
          value: focused,
        });
      }
    } catch {
      // Ignore invalid custom input while typing
    }
  }

  await interaction.respond(results.slice(0, 25));
}

export async function handleGiveawayMessageAutocomplete(
  interaction,
  client,
  { onlyActive = false, onlyEnded = false } = {},
) {
  try {
    const guildId = interaction.guildId;
    if (!guildId) {
      return interaction.respond([]);
    }
    const focused = String(interaction.options.getFocused() || '').trim().toLowerCase();
    const giveaways = await getGuildGiveaways(client, guildId);

    const filtered = giveaways
      .filter((g) => g && g.messageId && g.messageId !== 'placeholder')
      .filter((g) => {
        const ended = Boolean(g.ended || g.isEnded || isGiveawayEnded(g));
        if (onlyActive) return !ended;
        if (onlyEnded) return ended;
        return true;
      })
      .sort((a, b) => Number(b.endTime || 0) - Number(a.endTime || 0))
      .filter((g) => {
        if (!focused) return true;
        return (
          String(g.prize || '').toLowerCase().includes(focused) ||
          String(g.messageId || '').includes(focused)
        );
      })
      .slice(0, 25)
      .map((g) => {
        const ended = Boolean(g.ended || g.isEnded || isGiveawayEnded(g));
        const ch = interaction.guild?.channels?.cache?.get(g.channelId);
        const chLabel = ch ? `#${ch.name}` : '#channel';
        const prizeShort = String(g.prize || 'Giveaway').slice(0, 42);
        const prefix = ended ? '🏁' : '🎉';
        return {
          name: `${prefix} ${prizeShort} — ${chLabel} (${g.messageId})`.slice(0, 100),
          value: String(g.messageId),
        };
      });

    await interaction.respond(filtered);
  } catch (error) {
    logger.debug('Giveaway message autocomplete error:', error?.message);
    await interaction.respond([]).catch(() => {});
  }
}

export function validatePrize(prize) {
  if (!prize || typeof prize !== 'string') {
    throw new TitanBotError(
      'Invalid prize provided',
      ErrorTypes.VALIDATION,
      'Please specify a valid prize for the giveaway.',
      { prize },
    );
  }

  const trimmed = prize.trim();
  if (trimmed.length < 2) {
    throw new TitanBotError(
      'Prize too short',
      ErrorTypes.VALIDATION,
      'Prize must be at least 2 characters long.',
      { length: trimmed.length },
    );
  }

  if (trimmed.length > 150) {
    throw new TitanBotError(
      'Prize too long',
      ErrorTypes.VALIDATION,
      'Prize cannot exceed 150 characters.',
      { length: trimmed.length },
    );
  }

  return trimmed;
}

export function validateWinnerCount(winnerCount) {
  if (!Number.isInteger(winnerCount) || winnerCount < 1 || winnerCount > 50) {
    throw new TitanBotError(
      `Invalid winner count: ${winnerCount}`,
      ErrorTypes.VALIDATION,
      'Winner count must be a whole number between 1 and 50.',
      { winnerCount },
    );
  }

  return winnerCount;
}

export function isValidHttpUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function detectEconomyRewardAmount(giveaway) {
  const explicit = Number(giveaway?.economyAmount || 0);
  if (Number.isFinite(explicit) && explicit > 0) {
    return Math.floor(explicit);
  }

  const prize = String(giveaway?.prize || '').trim();
  if (!prize) return 0;

  // Exclude external/custom items so Robux, Nitro, roles, giftcards trigger staff fulfillment
  if (/(robux|rbx|nitro|discord|role|gift\s*card|steam|amazon|paypal|code|game\s*pass|skin|pet|item|vip)/i.test(prize)) {
    return 0;
  }

  const match =
    prize.match(/^\s*(?:\$|🪙|💰)?\s*([\d,]+)\s*(?:fallen\s*angel\s*)?(?:coins?|cash|bucks|dollars?|credits?|money)\s*$/i) ||
    prize.match(/^\s*(?:\$|🪙|💰)\s*([\d,]+)\s*$/i);

  if (!match) return 0;
  const parsed = parseInt(match[1].replace(/,/g, ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1_000_000_000) {
    return 0;
  }
  return parsed;
}

export function isEconomyPrize(giveaway) {
  return detectEconomyRewardAmount(giveaway) > 0;
}

export function getParticipantEntryCount(giveaway, member) {
  let entries = 1;
  if (giveaway?.extraEntriesRoleId && member?.roles?.cache?.has(giveaway.extraEntriesRoleId)) {
    entries += Number(giveaway.extraEntriesBonus || 1);
  }
  return Math.max(1, entries);
}

export function getUserEntries(giveaway, userId) {
  if (giveaway?.participantEntries && typeof giveaway.participantEntries[userId] === 'number') {
    return Math.max(1, giveaway.participantEntries[userId]);
  }
  return Array.isArray(giveaway?.participants) && giveaway.participants.includes(userId) ? 1 : 0;
}

export function getTotalEntryCount(giveaway) {
  const participants = Array.isArray(giveaway?.participants) ? giveaway.participants : [];
  if (!giveaway?.participantEntries) {
    return participants.length;
  }
  let total = 0;
  for (const uid of participants) {
    total += getUserEntries(giveaway, uid);
  }
  return total;
}

export function selectWinners(participants, winnerCount, participantEntries = null) {
  const uniqueParticipants = Array.from(new Set(Array.isArray(participants) ? participants : []));
  if (uniqueParticipants.length === 0) return [];

  const targetCount = Math.min(Math.max(1, Number(winnerCount) || 1), uniqueParticipants.length);

  if (!participantEntries || typeof participantEntries !== 'object') {
    const shuffled = [...uniqueParticipants];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled.slice(0, targetCount);
  }

  const remaining = uniqueParticipants.map((id) => ({
    id,
    weight: Math.max(1, Math.min(100, Number(participantEntries[id]) || 1)),
  }));

  const selected = [];
  for (let pick = 0; pick < targetCount && remaining.length > 0; pick++) {
    const totalWeight = remaining.reduce((sum, entry) => sum + entry.weight, 0);
    let roll = Math.random() * totalWeight;
    let chosenIdx = remaining.length - 1;

    for (let i = 0; i < remaining.length; i++) {
      roll -= remaining[i].weight;
      if (roll <= 0) {
        chosenIdx = i;
        break;
      }
    }

    selected.push(remaining[chosenIdx].id);
    remaining.splice(chosenIdx, 1);
  }

  return selected;
}

function buildRequirementLines(giveaway) {
  const reqs = [];
  if (giveaway.requiredRoleId) {
    reqs.push(`🎭 Required Role: <@&${giveaway.requiredRoleId}>`);
  }
  if (Number(giveaway.requiredLevel) > 0) {
    reqs.push(`🔥 Required Level: **Level ${giveaway.requiredLevel}**`);
  }
  if (giveaway.extraEntriesRoleId) {
    const bonus = Number(giveaway.extraEntriesBonus || 1);
    reqs.push(`✨ Bonus Entries: <@&${giveaway.extraEntriesRoleId}> (**+${bonus} extra**)`);
  }
  if (giveaway.winnerRoleId) {
    reqs.push(`👑 Winner Role: <@&${giveaway.winnerRoleId}>`);
  }
  if (giveaway.claimTimeMs > 0) {
    reqs.push(`⏱️ Claim Window: **${formatDurationHuman(giveaway.claimTimeMs)}**`);
  }
  return reqs;
}

export function createGiveawayEmbed(giveaway, status = 'active', winners = []) {
  const endSeconds = Math.floor(Number(giveaway.endTime || Date.now()) / 1000);
  const econAmount = detectEconomyRewardAmount(giveaway);
  const totalEntries = getTotalEntryCount(giveaway);
  const participantTotal = Array.isArray(giveaway.participants) ? giveaway.participants.length : 0;
  const reqLines = buildRequirementLines(giveaway);

  let color = resolveGiveawayColor(giveaway.color, 0x8b5cf6);
  const lines = [];

  if (status === 'active' || status === 'preview') {
    lines.push(
      status === 'preview'
        ? '👀 **Giveaway Preview** — review every detail below before starting.'
        : 'Click **🎉** below to enter this giveaway!',
    );
    lines.push('');
    lines.push(`⏳ **Ends:** <t:${endSeconds}:R> (<t:${endSeconds}:f>)`);
    lines.push(`👑 **Hosted by:** <@${giveaway.hostId}>`);
    lines.push(`🏆 **Winners:** **${giveaway.winnerCount || 1}**`);
    lines.push(`🎟️ **Entries:** **${participantTotal}** participant${participantTotal === 1 ? '' : 's'}${totalEntries !== participantTotal ? ` (${totalEntries} weighted entries)` : ''}`);
    if (econAmount > 0) {
      lines.push(`💰 **Reward Type:** **${econAmount.toLocaleString()} Coins** *(auto-deposited to Bank)*`);
    } else {
      lines.push('🎁 **Reward Type:** **Custom / Item Prize** *(staff-fulfilled on win)*');
    }
  } else {
    color = resolveGiveawayColor(
      giveaway.endColor,
      winners.length > 0 ? 0x10b981 : 0xf59e0b,
    );
    const endedAtSec = Math.floor(Number(giveaway.endedAt || Date.now()) / 1000);
    lines.push(status === 'reroll' ? '🎲 **Giveaway Rerolled!**' : '🏁 **This giveaway has ended!**');
    lines.push('');
    lines.push(`⏰ **Ended:** <t:${endedAtSec}:R> (<t:${endedAtSec}:f>)`);
    lines.push(`👑 **Hosted by:** <@${giveaway.hostId}>`);
    lines.push(
      `🏆 **Winner${(giveaway.winnerCount || 1) === 1 ? '' : 's'}:** ${
        winners.length > 0 ? winners.map((id) => `<@${id}>`).join(', ') : '*No valid entries*'
      }`,
    );
    lines.push(`🎟️ **Total Participants:** **${participantTotal}**`);
  }

  if (reqLines.length > 0) {
    lines.push('');
    lines.push('**📋 Requirements & Perks**');
    lines.push(...reqLines);
  }

  const embed = createGameEmbed({
    title: `🎁 ${giveaway.prize}`,
    description: lines.join('\n'),
    color,
    footer:
      giveaway.messageId && giveaway.messageId !== 'placeholder'
        ? `Giveaway ID: ${giveaway.messageId}`
        : 'Fallen Angel Giveaways • Preview',
  });

  if (isValidHttpUrl(giveaway.imageUrl)) {
    embed.setImage(giveaway.imageUrl.trim());
  }
  if (isValidHttpUrl(giveaway.thumbnailUrl)) {
    embed.setThumbnail(giveaway.thumbnailUrl.trim());
  }

  return embed;
}

export function createGiveawayPreviewButtons(sessionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`gw_preview_edit:${sessionId}`)
      .setLabel('Edit')
      .setEmoji('🔧')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`gw_preview_start:${sessionId}`)
      .setLabel('Start')
      .setEmoji('▶️')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`gw_preview_cancel:${sessionId}`)
      .setLabel('Cancel')
      .setEmoji('✖️')
      .setStyle(ButtonStyle.Danger),
  );
}

export function createGiveawayButtons(ended = false, participantCount = 0, options = {}) {
  const row = new ActionRowBuilder();

  if (ended) {
    if (options?.guildId && options?.channelId && options?.messageId && options.messageId !== 'placeholder') {
      row.addComponents(
        new ButtonBuilder()
          .setLabel('Giveaway Message')
          .setEmoji('🔗')
          .setStyle(ButtonStyle.Link)
          .setURL(`https://discord.com/channels/${options.guildId}/${options.channelId}/${options.messageId}`),
      );
    }
    row.addComponents(
      new ButtonBuilder()
        .setCustomId('giveaway_participants')
        .setLabel(`Participants (${participantCount})`)
        .setEmoji('👥')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('giveaway_reroll')
        .setLabel('Reroll')
        .setEmoji('🎲')
        .setStyle(ButtonStyle.Primary),
    );
  } else {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId('giveaway_join')
        .setLabel(`${participantCount}`)
        .setEmoji('🎉')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId('giveaway_participants')
        .setLabel('Participants')
        .setEmoji('👥')
        .setStyle(ButtonStyle.Secondary),
    );
  }

  return row;
}

export function createWinnerJumpRow(guildId, channelId, messageId) {
  if (!guildId || !channelId || !messageId) return [];
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel('Giveaway Message')
        .setEmoji('🎁')
        .setStyle(ButtonStyle.Link)
        .setURL(`https://discord.com/channels/${guildId}/${channelId}/${messageId}`),
    ),
  ];
}

export function isUserRateLimited(userId, giveawayId) {
  const key = getGiveawayInteractionKey(userId, giveawayId);
  const status = getRateLimitStatus(key, GIVEAWAY_INTERACTION_COOLDOWN);
  return status.limited;
}

export async function recordUserInteraction(userId, giveawayId) {
  const key = getGiveawayInteractionKey(userId, giveawayId);
  return checkRateLimit(key, 1, GIVEAWAY_INTERACTION_COOLDOWN);
}

export async function deliverGiveawayRewards({
  client,
  guild,
  giveaway,
  winners = [],
  sourceChannel = null,
  isReroll = false,
}) {
  if (!guild || !Array.isArray(winners) || winners.length === 0) return;

  const jumpUrl = `https://discord.com/channels/${guild.id}/${giveaway.channelId}/${giveaway.messageId}`;
  const winnerMentions = winners.map((id) => `<@${id}>`).join(', ');
  const jumpComponents = createWinnerJumpRow(guild.id, giveaway.channelId, giveaway.messageId);

  const targetChannel =
    sourceChannel ||
    guild.channels.cache.get(giveaway.channelId) ||
    (await guild.channels.fetch(giveaway.channelId).catch(() => null));

  if (targetChannel?.isTextBased?.()) {
    const congratsEmbed = createGameEmbed({
      title: isReroll ? 'Congratulations! 🎉 (Rerolled)' : 'Congratulations! 🎉',
      description: [
        `${winnerMentions} won the giveaway of **${giveaway.prize}**!`,
        '',
        `\`/giveaway reroll message-id:${giveaway.messageId}\``,
      ].join('\n'),
      color: 0x10b981,
      footer: `${guild.name} • Giveaway Winner Announcement`,
    });

    await targetChannel
      .send({
        content: winnerMentions,
        embeds: [congratsEmbed],
        components: jumpComponents,
      })
      .catch((err) => logger.warn(`Failed sending giveaway congrats message: ${err?.message}`));
  }

  // Optional Winner Role assignment
  if (giveaway.winnerRoleId) {
    const winnerRole =
      guild.roles.cache.get(giveaway.winnerRoleId) ||
      (await guild.roles.fetch(giveaway.winnerRoleId).catch(() => null));
    if (winnerRole) {
      for (const winnerId of winners) {
        const member = await guild.members.fetch(winnerId).catch(() => null);
        if (member && !member.roles.cache.has(winnerRole.id)) {
          await member.roles.add(winnerRole, `Won giveaway: ${giveaway.prize}`).catch(() => {});
        }
      }
    }
  }

  const locks = await getGuildChannelLocks(client, guild.id).catch(() => null);
  const economyAmount = detectEconomyRewardAmount(giveaway);

  if (economyAmount > 0) {
    // Economy Currency Auto-Deposit
    const bankChannel = locks?.economyChannelId
      ? guild.channels.cache.get(locks.economyChannelId) ||
        (await guild.channels.fetch(locks.economyChannelId).catch(() => null))
      : null;

    for (const winnerId of winners) {
      try {
        const econData = await getEconomyData(client, guild.id, winnerId);
        econData.bank = Math.max(0, Number(econData.bank || 0)) + economyAmount;
        econData.stats = incrementEconomyStat(econData.stats, 'giveawaysWon', 1);
        econData.stats = incrementEconomyStat(econData.stats, 'totalEarned', economyAmount);
        await setEconomyData(client, guild.id, winnerId, econData);

        const user = await client.users.fetch(winnerId).catch(() => null);
        if (user) {
          const dmEmbed = createGameEmbed({
            title: '💰 Giveaway Prize Deposited!',
            description: [
              `You won **${giveaway.prize}** in **${guild.name}**!`,
              '',
              `• **Deposited:** **+${economyAmount.toLocaleString()} coins**`,
              `• **New Bank Balance:** **${econData.bank.toLocaleString()} coins**`,
              `• **Jump to Giveaway:** [View Giveaway](${jumpUrl})`,
            ].join('\n'),
            color: 0x10b981,
            footer: `${guild.name} • Automatic Economy Payout`,
          });
          await user.send({ embeds: [dmEmbed] }).catch(() => {});
        }

        if (bankChannel?.isTextBased?.()) {
          const bankEmbed = createGameEmbed({
            title: '🏦 Giveaway Bank Deposit',
            description: [
              `<@${winnerId}> just received **+${economyAmount.toLocaleString()} coins** for winning **${giveaway.prize}**!`,
              '',
              `💳 **Updated Bank Balance:** **${econData.bank.toLocaleString()} coins**`,
            ].join('\n'),
            color: 0x10b981,
            footer: `Giveaway ID: ${giveaway.messageId}`,
          });
          await bankChannel
            .send({ content: `<@${winnerId}>`, embeds: [bankEmbed] })
            .catch(() => {});
        }
      } catch (err) {
        logger.error(`Failed economy payout for giveaway winner ${winnerId}:`, err);
      }
    }
    return;
  }

  // Item / Custom Prize Fulfillment
  const supportRoleId = locks?.supportRoleId || null;
  const supportMention = supportRoleId ? `<@&${supportRoleId}>` : 'Support Staff';
  const ticketMention = locks?.ticketChannelId ? `<#${locks.ticketChannelId}>` : 'our support ticket channel';

  for (const winnerId of winners) {
    const user = await client.users.fetch(winnerId).catch(() => null);
    if (user) {
      const claimEmbed = createGameEmbed({
        title: '🎁 You Won a Giveaway Prize!',
        description: [
          `Congratulations! You won **${giveaway.prize}** in **${guild.name}**!`,
          '',
          `📩 **How to Claim:**`,
          `Please contact ${supportMention} via DM or open a claim ticket in ${ticketMention} to receive your prize.`,
          giveaway.claimTimeMs > 0
            ? `⏱️ Please claim within **${formatDurationHuman(giveaway.claimTimeMs)}**.`
            : '',
          '',
          `🔗 [Jump to Giveaway](${jumpUrl})`,
        ]
          .filter(Boolean)
          .join('\n'),
        color: 0x8b5cf6,
        footer: `${guild.name} • Prize Claim Instructions`,
      });
      await user.send({ embeds: [claimEmbed] }).catch(() => {});
    }
  }

  const fulfillmentChannelId =
    locks?.staffChannelId || locks?.transcriptsChannelId || locks?.logsChannelId || null;

  if (fulfillmentChannelId) {
    const staffChannel =
      guild.channels.cache.get(fulfillmentChannelId) ||
      (await guild.channels.fetch(fulfillmentChannelId).catch(() => null));

    if (staffChannel?.isTextBased?.()) {
      const winnerDetails = await Promise.all(
        winners.map(async (uid) => {
          const u = await client.users.fetch(uid).catch(() => null);
          return u ? `<@${uid}> (\`${u.tag || u.username}\`)` : `<@${uid}>`;
        }),
      );

      const alertEmbed = createGameEmbed({
        title: '🎁 Giveaway Prize Fulfillment Alert',
        description: [
          `A custom/item giveaway just ${isReroll ? 'rerolled a new winner' : 'finished'} and needs staff delivery:`,
          '',
          `• **Winner(s):** ${winnerDetails.join(', ')}`,
          `• **Prize:** **${giveaway.prize}**`,
          `• **Hosted by:** <@${giveaway.hostId}>`,
          `• **Channel:** <#${giveaway.channelId}>`,
        ].join('\n'),
        color: 0xf59e0b,
        footer: `Giveaway ID: ${giveaway.messageId}`,
      });

      await staffChannel
        .send({
          content: supportMention,
          embeds: [alertEmbed],
          components: jumpComponents,
        })
        .catch(() => {});
    }
  }
}

export async function endGiveaway(client, giveaway, guildId = giveaway?.guildId, endedBy = null) {
  if (!giveaway) return [];
  const resolvedGuildId = guildId || giveaway.guildId;

  if (giveaway.ended || giveaway.isEnded) {
    return Array.isArray(giveaway.winners) ? giveaway.winners : [];
  }

  try {
    const guild =
      client.guilds.cache.get(resolvedGuildId) ||
      (await client.guilds.fetch(resolvedGuildId).catch(() => null));
    if (!guild) return [];

    const channel =
      guild.channels.cache.get(giveaway.channelId) ||
      (await guild.channels.fetch(giveaway.channelId).catch(() => null));

    const participants = Array.isArray(giveaway.participants) ? giveaway.participants : [];
    const winners = selectWinners(participants, giveaway.winnerCount || 1, giveaway.participantEntries);

    giveaway.ended = true;
    giveaway.isEnded = true;
    giveaway.endedAt = Date.now();
    giveaway.endedBy = endedBy || 'auto';
    giveaway.winners = winners;

    await saveGiveaway(client, resolvedGuildId, giveaway);
    await markGiveawayEnded(client, giveaway.messageId, giveaway).catch(() => {});

    if (channel?.isTextBased?.()) {
      const msg = await channel.messages.fetch(giveaway.messageId).catch(() => null);
      if (msg) {
        await msg
          .edit({
            embeds: [createGiveawayEmbed(giveaway, 'ended', winners)],
            components: [
              createGiveawayButtons(true, participants.length, {
                guildId: resolvedGuildId,
                channelId: giveaway.channelId,
                messageId: giveaway.messageId,
              }),
            ],
          })
          .catch((err) => logger.debug(`Could not edit ended giveaway message ${giveaway.messageId}: ${err?.message}`));
      }
    }

    if (winners.length > 0) {
      await deliverGiveawayRewards({
        client,
        guild,
        giveaway,
        winners,
        sourceChannel: channel,
        isReroll: false,
      });
    } else if (channel?.isTextBased?.()) {
      const noWinnersEmbed = createGameEmbed({
        title: '🏁 Giveaway Ended',
        description: `Nobody entered the giveaway for **${giveaway.prize}**, so no winner could be chosen.`,
        color: 0xf59e0b,
        footer: `Giveaway ID: ${giveaway.messageId}`,
      });
      await channel
        .send({
          embeds: [noWinnersEmbed],
          components: createWinnerJumpRow(resolvedGuildId, giveaway.channelId, giveaway.messageId),
        })
        .catch(() => {});
    }

    await logEvent({
      client,
      guildId: resolvedGuildId,
      eventType: EVENT_TYPES.GIVEAWAY_END,
      data: {
        description: `Giveaway ended: ${giveaway.prize}`,
        fields: [
          { name: '🏆 Prize', value: giveaway.prize, inline: true },
          {
            name: '🎉 Winners',
            value: winners.length > 0 ? winners.map((id) => `<@${id}>`).join(', ') : 'None',
            inline: true,
          },
          { name: '👥 Participants', value: String(participants.length), inline: true },
        ],
      },
    }).catch(() => {});

    return winners;
  } catch (error) {
    logger.error(`Error ending giveaway ${giveaway?.messageId}:`, error);
    return [];
  }
}

export async function checkGiveaways(client) {
  try {
    if (!client?.guilds?.cache) return;
    const endedMap = (await getEndedGiveaways(client).catch(() => ({}))) || {};
    const now = Date.now();

    for (const guild of client.guilds.cache.values()) {
      const giveaways = await getGuildGiveaways(client, guild.id).catch(() => []);
      for (const giveaway of giveaways) {
        if (!giveaway || !giveaway.messageId || giveaway.messageId === 'placeholder') continue;
        if (giveaway.ended || giveaway.isEnded || endedMap[giveaway.messageId]) continue;

        if (isGiveawayEnded(giveaway) || Number(giveaway.endTime || 0) <= now) {
          await endGiveaway(client, giveaway, guild.id, 'auto');
        } else if (Number(giveaway.endTime || 0) - now <= 65 * 1000) {
          scheduleShortGiveawayTimer(client, giveaway.endTime);
        }
      }
    }
  } catch (error) {
    logger.error('Error checking giveaways:', error);
  }
}

export function scheduleShortGiveawayTimer(client, endsAtMs) {
  const delay = Math.max(250, Number(endsAtMs) - Date.now());
  if (!Number.isFinite(delay) || delay > 90 * 1000) return;

  const bucketKey = String(Math.floor(Number(endsAtMs) / 1000));
  if (shortTimerRegistry.has(bucketKey)) return;
  shortTimerRegistry.add(bucketKey);

  setTimeout(() => {
    shortTimerRegistry.delete(bucketKey);
    checkGiveaways(client).catch((err) => logger.error('Short giveaway timer error:', err));
  }, delay + 150);
}