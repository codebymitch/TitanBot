// autoModService.js — balanced Medium-Mode Auto-Moderation synced with guilds.config.automod & PostgreSQL strikes

import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { pgDb } from '../../utils/postgresDatabase.js';
import { WarningService } from './warningService.js';
import { logModerationAction } from '../../utils/moderation.js';
import { getGuildChannelLocks } from '../channelLockService.js';
import { logEvent, resolveLogChannel, EVENT_TYPES } from '../loggingService.js';

const spamTracker = new Map();
const raidJoinTracker = new Map();
const fallbackStrikeTracker = new Map();
const MAX_TRACKED_KEYS = 10_000;

const MOD_ROLE_NAME_PATTERN = /^(?:moderator|mod|admin|administrator|staff|head\s*mod|sr\.?\s*mod)$/i;

export const DEFAULT_MEDIUM_BAD_WORDS = [
  'fuck',
  'fucking',
  'fucker',
  'fucked',
  'fucks',
  'motherfucker',
  'shit',
  'shitty',
  'bullshit',
  'bitch',
  'bitches',
  'asshole',
  'cunt',
  'dick',
  'dickhead',
  'cock',
  'pussy',
  'whore',
  'slut',
  'bastard',
  'nigger',
  'nigga',
  'faggot',
  'fag',
  'retard',
  'retarded',
  'kys',
];

export function clearAutoModTrackers(guildId) {
  if (!guildId) return;
  raidJoinTracker.delete(guildId);
  const prefix = `${guildId}:`;
  for (const key of spamTracker.keys()) {
    if (key.startsWith(prefix)) {
      spamTracker.delete(key);
    }
  }
  for (const key of fallbackStrikeTracker.keys()) {
    if (key.startsWith(prefix)) {
      fallbackStrikeTracker.delete(key);
    }
  }
}

export function resolveEffectiveAutoModConfig(guildConfig) {
  const raw = guildConfig?.automod;
  if (raw?.mode === 'off') {
    return { ...raw, enabled: false };
  }

  const isLegacyUnconfigured =
    raw?.enabled === false
    && !raw?.configuredInDashboard
    && raw?.mode !== 'custom'
    && !raw?.spamEnabled
    && !raw?.badWordsEnabled
    && !raw?.mentionsEnabled
    && !raw?.linksEnabled
    && !raw?.invitesBlocked
    && !raw?.capsEnabled;

  if (!raw || isLegacyUnconfigured) {
    return {
      ...(raw || {}),
      enabled: true,
      mode: 'medium',
      spamEnabled: true,
      spamThreshold: raw?.spamThreshold || 6,
      spamWindowSec: raw?.spamWindowSec || 5,
      repeatSpamThreshold: raw?.repeatSpamThreshold || 4,
      repeatSpamWindowSec: raw?.repeatSpamWindowSec || 8,
      badWordsEnabled: true,
      badWords: Array.isArray(raw?.badWords) ? raw.badWords : [],
      punishment: raw?.punishment && raw.punishment !== 'delete' ? raw.punishment : 'escalate',
    };
  }

  return {
    ...raw,
    enabled: raw.enabled !== false,
    mode: raw.mode || 'medium',
    spamEnabled: raw.spamEnabled ?? true,
    spamThreshold: Math.max(2, Number(raw.spamThreshold) || 6),
    spamWindowSec: Math.max(2, Number(raw.spamWindowSec) || 5),
    repeatSpamThreshold: Math.max(2, Number(raw.repeatSpamThreshold) || 4),
    repeatSpamWindowSec: Math.max(2, Number(raw.repeatSpamWindowSec) || 8),
    badWordsEnabled: raw.badWordsEnabled ?? true,
    badWords: Array.isArray(raw.badWords) ? raw.badWords : [],
    punishment: raw.punishment || 'escalate',
  };
}

export function isExemptMember(member, channelId, automod) {
  if (!member || member.user?.bot) return true;
  if (member.guild?.ownerId === member.id) return true;
  if (
    member.permissions?.has(PermissionFlagsBits.Administrator)
    || member.permissions?.has(PermissionFlagsBits.ManageGuild)
    || member.permissions?.has(PermissionFlagsBits.ModerateMembers)
  ) {
    return true;
  }
  if (member.roles?.cache?.some((role) => MOD_ROLE_NAME_PATTERN.test(String(role.name || '').trim()))) {
    return true;
  }
  if (channelId && Array.isArray(automod?.ignoredChannelIds) && automod.ignoredChannelIds.includes(channelId)) {
    return true;
  }
  if (Array.isArray(automod?.ignoredRoleIds) && automod.ignoredRoleIds.length > 0) {
    if (member.roles?.cache?.some((r) => automod.ignoredRoleIds.includes(r.id))) {
      return true;
    }
  }
  return false;
}

export function normalizeTextForMatch(text) {
  return String(text || '').slice(0, 2000).normalize('NFKC').toLowerCase();
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function detectBadWord(content, customBadWords = []) {
  const combined = [...DEFAULT_MEDIUM_BAD_WORDS, ...(Array.isArray(customBadWords) ? customBadWords : [])];
  if (combined.length === 0) return null;

  const normalized = normalizeTextForMatch(content);
  if (!normalized.trim()) return null;

  for (const rawWord of combined) {
    const word = normalizeTextForMatch(rawWord).trim();
    if (!word || word.length > 64) continue;

    // Whole-word / boundary matching only — avoids false positives on substrings like "class" or "hello"
    const boundaryPattern = new RegExp(`(?:^|[^\\p{L}\\p{N}_])${escapeRegex(word)}(?=$|[^\\p{L}\\p{N}_])`, 'u');
    if (boundaryPattern.test(normalized)) {
      return word;
    }
  }
  return null;
}

function extractDomains(content) {
  const domains = [];
  const matches = String(content || '').slice(0, 2000).match(/https?:\/\/[^\s<>()]+/gi) || [];
  for (const rawUrl of matches) {
    try {
      const parsed = new URL(rawUrl);
      domains.push(parsed.hostname.toLowerCase().replace(/^www\./, ''));
    } catch {
      // ignore malformed URL
    }
  }
  return domains;
}

function hasDiscordInvite(content) {
  const text = normalizeTextForMatch(content);
  return (
    text.includes('discord.gg/')
    || text.includes('discord.com/invite/')
    || text.includes('discordapp.com/invite/')
  );
}

function detectLinkViolation(content, automod) {
  if (automod.invitesBlocked && hasDiscordInvite(content)) {
    return {
      category: 'Discord Invite',
      reason: 'Discord invite link detected',
      offendingMessageIds: [],
    };
  }
  if (!automod.linksEnabled) return null;

  const domains = extractDomains(content);
  if (domains.length === 0) return null;

  const allowSet = new Set(
    (automod.allowedDomains || [])
      .map((d) => String(d).trim().toLowerCase().replace(/^www\./, ''))
      .filter(Boolean)
  );

  for (const domain of domains) {
    const allowed = [...allowSet].some(
      (allow) => domain === allow || domain.endsWith(`.${allow}`)
    );
    if (!allowed) {
      return {
        category: 'External Link',
        reason: `Blocked external link (${domain})`,
        offendingMessageIds: [],
      };
    }
  }
  return null;
}

export function detectSpamViolation(guildId, userId, channelId, messageId, content, automod, now = Date.now()) {
  if (!automod.spamEnabled) return null;

  const floodThreshold = Math.max(2, Number(automod.spamThreshold) || 6);
  const floodWindowMs = Math.max(2, Number(automod.spamWindowSec) || 5) * 1000;
  const repeatThreshold = Math.max(2, Number(automod.repeatSpamThreshold) || 4);
  const repeatWindowMs = Math.max(2, Number(automod.repeatSpamWindowSec) || 8) * 1000;
  const maxWindowMs = Math.max(floodWindowMs, repeatWindowMs);

  const key = `${guildId}:${userId}`;
  if (spamTracker.size > MAX_TRACKED_KEYS && !spamTracker.has(key)) {
    const first = spamTracker.keys().next().value;
    if (first) spamTracker.delete(first);
  }

  const normContent = normalizeTextForMatch(content).replace(/\s+/g, ' ').trim();
  const entries = (spamTracker.get(key) || []).filter((entry) => now - entry.ts <= maxWindowMs);
  entries.push({
    id: messageId,
    channelId,
    norm: normContent,
    ts: now,
  });
  if (entries.length > 30) {
    entries.splice(0, entries.length - 30);
  }
  spamTracker.set(key, entries);

  if (normContent.length > 0) {
    const repeatMatches = entries.filter(
      (entry) => now - entry.ts <= repeatWindowMs && entry.norm === normContent
    );
    if (repeatMatches.length >= repeatThreshold) {
      const remaining = entries.filter((entry) => entry.norm !== normContent);
      spamTracker.set(key, remaining);
      return {
        category: 'Spam',
        reason: `Repeated message spam (${repeatMatches.length}x in ${Math.round(repeatWindowMs / 1000)}s)`,
        offendingMessageIds: repeatMatches.filter((e) => e.channelId === channelId).map((e) => e.id).filter(Boolean),
      };
    }
  }

  const floodMatches = entries.filter((entry) => now - entry.ts <= floodWindowMs);
  if (floodMatches.length >= floodThreshold) {
    spamTracker.set(key, []);
    return {
      category: 'Spam',
      reason: `Message flood (${floodMatches.length} messages in ${Math.round(floodWindowMs / 1000)}s)`,
      offendingMessageIds: floodMatches.filter((e) => e.channelId === channelId).map((e) => e.id).filter(Boolean),
    };
  }

  return null;
}

function detectMentionViolation(message, automod) {
  if (!automod.mentionsEnabled) return null;
  const maxMentions = Math.max(1, Number(automod.maxMentions) || 5);
  const userMentions = message.mentions?.users?.size || 0;
  const roleMentions = message.mentions?.roles?.size || 0;
  const everyonePenalty = message.mentions?.everyone ? 5 : 0;
  const total = userMentions + roleMentions + everyonePenalty;
  if (total > maxMentions) {
    return {
      category: 'Mass Mentions',
      reason: `Mass mentions (${total} > ${maxMentions})`,
      offendingMessageIds: [],
    };
  }
  return null;
}

function detectCapsViolation(content, automod) {
  if (!automod.capsEnabled) return null;
  const letters = String(content || '').replace(/[^a-zA-Z]/g, '');
  if (letters.length < 10) return null;
  const upper = letters.replace(/[^A-Z]/g, '').length;
  const ratio = Math.round((upper / letters.length) * 100);
  if (ratio >= (Number(automod.capsPercent) || 80)) {
    return {
      category: 'Excessive Caps',
      reason: `Excessive caps (${ratio}%)`,
      offendingMessageIds: [],
    };
  }
  return null;
}

async function recordAutomodStrike(guildId, userId, reason) {
  if (pgDb.isAvailable()) {
    try {
      return await pgDb.incrementAutomodStrike(guildId, userId, reason);
    } catch (err) {
      logger.warn('AutoMod strike PG write failed, using memory fallback:', err?.message || err);
    }
  }

  const key = `${guildId}:${userId}`;
  const current = fallbackStrikeTracker.get(key) || { strikes: 0, lastStrikeAt: null, lastReason: null };
  const next = {
    strikes: (current.strikes || 0) + 1,
    lastStrikeAt: new Date().toISOString(),
    lastReason: reason,
  };
  fallbackStrikeTracker.set(key, next);
  return next;
}

async function resetAutomodStrikeCounter(guildId, userId) {
  fallbackStrikeTracker.delete(`${guildId}:${userId}`);
  if (pgDb.isAvailable()) {
    await pgDb.resetAutomodStrikes(guildId, userId).catch(() => false);
  }
}

async function sendAutoModDmNotice(member, guild, { strikeCount, category, actionLabel, extraNote }) {
  try {
    const embed = new EmbedBuilder()
      .setColor(strikeCount >= 3 ? 0xEF4444 : 0xF59E0B)
      .setTitle(`🛡️ Auto-Mod Notice — ${guild.name}`)
      .setDescription(
        [
          `Your recent message was removed under **${category}**.`,
          '',
          `**Action Taken:** ${actionLabel}`,
          `**Strike Count:** #${strikeCount} of 4`,
          extraNote,
        ].filter(Boolean).join('\n')
      )
      .setTimestamp();
    await member.user.send({ embeds: [embed] });
    return true;
  } catch {
    return false;
  }
}

async function sendAutoModServerLog(guild, client, guildConfig, { member, channel, category, detail, strikeCount, actionTaken }) {
  try {
    const configuredAuditId = resolveLogChannel(guildConfig, 'audit');
    const locks = await getGuildChannelLocks(client, guild.id).catch(() => null);
    const modLogsId = locks?.modLogsChannelId || configuredAuditId;

    let logChannel = modLogsId ? (guild.channels.cache.get(modLogsId) || await guild.channels.fetch(modLogsId).catch(() => null)) : null;
    if (!logChannel) {
      logChannel = guild.channels.cache.find((ch) => ch.isTextBased?.() && /server-?logs/i.test(ch.name || '')) || null;
    }
    if (!logChannel?.isTextBased?.()) return;

    const embed = new EmbedBuilder()
      .setColor(strikeCount >= 4 ? 0xDC2626 : (strikeCount >= 2 ? 0xF97316 : 0xF59E0B))
      .setTitle(`🛡️ Auto-Mod Action • Strike #${strikeCount}`)
      .addFields(
        { name: 'Member', value: `<@${member.id}> (\`${member.user?.tag || member.id}\`)`, inline: true },
        { name: 'Channel', value: channel ? `<#${channel.id}>` : 'Unknown', inline: true },
        { name: 'Offense', value: `${category}\n${detail}`, inline: false },
        { name: 'Escalation Action', value: actionTaken, inline: false },
      )
      .setTimestamp();

    await logChannel.send({ embeds: [embed] });
  } catch (err) {
    logger.debug('Failed to send Auto-Mod log to #server-logs:', err?.message || err);
  }
}

async function deleteOffendingMessages(message, offendingMessageIds = []) {
  const uniqueIds = [...new Set([message.id, ...offendingMessageIds].filter(Boolean))];
  if (uniqueIds.length <= 1) {
    await message.delete().catch(() => {});
    return;
  }

  try {
    if (message.channel?.bulkDelete) {
      await message.channel.bulkDelete(uniqueIds, true);
      return;
    }
  } catch {
    // Fall back to individual deletion below
  }

  await message.delete().catch(() => {});
  for (const id of uniqueIds) {
    if (id === message.id) continue;
    await message.channel?.messages?.delete?.(id).catch(() => {});
  }
}

async function applyAutoModPunishment(message, client, guildConfig, automod, violation) {
  const guild = message.guild;
  const member = message.member;
  const reason = violation.detail || violation.reason || 'Rule violation';
  const category = violation.category || 'Rule Violation';

  await deleteOffendingMessages(message, violation.offendingMessageIds);

  const punishment = automod.punishment || 'escalate';
  const botId = client.user?.id || 'automod';
  const botTag = client.user?.tag || 'FallenAngel Auto-Mod';

  if (punishment === 'escalate') {
    const strikeData = await recordAutomodStrike(guild.id, message.author.id, `${category}: ${reason}`);
    const strikeCount = Math.max(1, Number(strikeData?.strikes) || 1);

    let actionLabel = 'Message Deleted + Polite DM Warning (1st Offense)';
    let extraNote = 'Please avoid spam and keep language appropriate. Repeated violations lead to timeouts or removal.';

    if (strikeCount === 1) {
      await WarningService.addWarning({
        guildId: guild.id,
        userId: message.author.id,
        moderatorId: botId,
        reason: `[Auto-Mod Strike #1] ${category}: ${reason}`,
        timestamp: Date.now(),
      }).catch(() => {});
      await sendAutoModDmNotice(member, guild, { strikeCount, category, actionLabel, extraNote });
    } else if (strikeCount === 2) {
      actionLabel = '5-Minute Timeout + DM Warning (2nd Offense)';
      extraNote = 'Further violations will trigger a 30-minute timeout and then a kick from the server.';
      if (member?.moderatable) {
        await member.timeout(5 * 60_000, `[Auto-Mod Strike #2] ${category}: ${reason}`).catch(() => {});
      }
      await sendAutoModDmNotice(member, guild, { strikeCount, category, actionLabel, extraNote });
    } else if (strikeCount === 3) {
      actionLabel = '30-Minute Timeout + Final DM Warning (3rd Offense)';
      extraNote = '**Final Warning:** A 4th violation will result in an automatic kick from the server.';
      if (member?.moderatable) {
        await member.timeout(30 * 60_000, `[Auto-Mod Strike #3] ${category}: ${reason}`).catch(() => {});
      }
      await sendAutoModDmNotice(member, guild, { strikeCount, category, actionLabel, extraNote });
    } else {
      actionLabel = 'Kicked from Server (4th Offense)';
      extraNote = 'You reached 4 Auto-Mod strikes for repeated spam or inappropriate language violations.';
      await sendAutoModDmNotice(member, guild, { strikeCount, category, actionLabel, extraNote });
      if (member?.kickable) {
        await member.kick('Auto-Mod: Repeated spam/language violations').catch(() => {});
        await resetAutomodStrikeCounter(guild.id, message.author.id);
      }
    }

    const notice = await message.channel
      .send({
        content: `🛡️ <@${message.author.id}>, your message was removed for **${category}** (**Strike #${strikeCount}/4** — ${actionLabel}).`,
      })
      .catch(() => null);
    if (notice) {
      setTimeout(() => notice.delete().catch(() => {}), 5000).unref?.();
    }

    await sendAutoModServerLog(guild, client, guildConfig, {
      member,
      channel: message.channel,
      category,
      detail: reason,
      strikeCount,
      actionTaken: actionLabel,
    });
    return;
  }

  // Legacy / custom non-escalating modes
  const notice = await message.channel
    .send({ content: `⚠️ <@${message.author.id}>, your message was removed by Auto-Mod (${reason}).` })
    .catch(() => null);
  if (notice) {
    setTimeout(() => notice.delete().catch(() => {}), 5000).unref?.();
  }

  if (punishment === 'warn' || punishment === 'timeout') {
    try {
      const { totalCount } = await WarningService.addWarning({
        guildId: guild.id,
        userId: message.author.id,
        moderatorId: botId,
        reason: `[Auto-Mod] ${reason}`,
        timestamp: Date.now(),
      });

      await logModerationAction({
        client,
        guild,
        event: {
          action: 'User Warned',
          target: `${message.author.tag} (${message.author.id})`,
          executor: `${botTag} (${botId})`,
          reason: `[Auto-Mod] ${reason}`,
          metadata: {
            userId: message.author.id,
            moderatorId: botId,
            automod: true,
            totalWarns: totalCount,
          },
        },
      });
    } catch (error) {
      logger.debug('Auto-mod warn error:', error?.message);
    }
  }

  if (punishment === 'timeout' && member) {
    const minutes = Math.max(1, Number(automod.timeoutMinutes) || 5);
    if (member.moderatable) {
      await member.timeout(minutes * 60 * 1000, `[Auto-Mod] ${reason}`).catch(() => {});
    }
  }

  await sendAutoModServerLog(guild, client, guildConfig, {
    member,
    channel: message.channel,
    category,
    detail: reason,
    strikeCount: 1,
    actionTaken: punishment,
  });
}

const PHISHING_PATTERNS = [
  /(?:free|claim|gift|airdrop).{0,24}(?:nitro|steam|crypto|usdt|eth|btc|robux|vbucks)/i,
  /(?:connect\s+wallet|seed\s+phrase|recovery\s+phrase|12\s*words|metamask\s+verify)/i,
  /(?:dlscord|discorcl|disc0rd|steamcornmunity|stearncommunity)\.[a-z]{2,}/i,
  /\[https?:\/\/[^\]]+\]\(https?:\/\/[^)]+\)/i,
];

const SEVERE_TOXIC_PATTERNS = [
  /\b(?:kill\s+your\s*self|kys|go\s+die|hang\s+yourself|hope\s+you\s+die)\b/i,
  /\b(?:doxx?\s+you|swat\s+you|leak\s+your\s+(?:ip|address|dox))\b/i,
];

function normalizeObfuscation(text) {
  return String(text || '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/@/g, 'a');
}

async function detectAiSmartViolation(message, automod, client, guildConfig) {
  const aiEnabled = Boolean(automod?.aiSmartEnabled || guildConfig?.proFeatures?.aiAutoModEnabled);
  if (!aiEnabled) return null;

  const text = String(message?.content || '').trim();
  if (!text || text.length < 4) return null;

  const { getGuildEntitlement } = await import('../premiumService.js');
  const entitlement = await getGuildEntitlement(client, message.guild.id).catch(() => null);
  if (!entitlement?.isPro) return null;

  const normalized = normalizeObfuscation(text);
  let riskScore = 0;
  const matchedReasons = [];

  for (const re of PHISHING_PATTERNS) {
    if (re.test(text) || re.test(normalized)) {
      riskScore += 75;
      matchedReasons.push('suspected phishing / scam bait');
      break;
    }
  }

  for (const re of SEVERE_TOXIC_PATTERNS) {
    if (re.test(text) || re.test(normalized)) {
      riskScore += 70;
      matchedReasons.push('severe toxic harassment / self-harm threat');
      break;
    }
  }

  if (/@everyone|@here/i.test(text) && /https?:\/\//i.test(text)) {
    riskScore += 30;
    matchedReasons.push('mass-ping with external link');
  }

  // Optional OpenAI moderation enrichment if OPENAI_API_KEY is configured in environment
  const openAiKey = (process.env.OPENAI_API_KEY || '').trim();
  if (openAiKey && riskScore < 65 && text.length >= 12) {
    try {
      const res = await fetch('https://api.openai.com/v1/moderations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openAiKey}`,
        },
        body: JSON.stringify({ model: 'omni-moderation-latest', input: text.slice(0, 1200) }),
        signal: AbortSignal.timeout(2200),
      });
      if (res.ok) {
        const modJson = await res.json();
        const flagged = Boolean(modJson?.results?.[0]?.flagged);
        if (flagged) {
          riskScore += 80;
          matchedReasons.push('AI moderation safety threshold exceeded');
        }
      }
    } catch {
      // Non-blocking fallback to deterministic AI scoring
    }
  }

  const sensitivity = automod?.aiSensitivity || 'balanced';
  const threshold = sensitivity === 'strict' ? 45 : sensitivity === 'relaxed' ? 85 : 65;

  if (riskScore >= threshold) {
    return {
      category: 'AI Smart Shield',
      detail: `Blocked by Pro AI Auto-Mod (${matchedReasons.join(', ') || 'context safety score'})`,
      offendingMessageIds: [],
    };
  }
  return null;
}

export async function evaluateMessageAutoMod(message, client, guildConfig) {
  try {
    if (!message?.guild || !message?.author) return false;
    const automod = resolveEffectiveAutoModConfig(guildConfig);
    if (!automod.enabled) return false;
    if (isExemptMember(message.member, message.channel.id, automod)) return false;

    const spamViolation = detectSpamViolation(
      message.guild.id,
      message.author.id,
      message.channel.id,
      message.id,
      message.content,
      automod,
    );

    const badWordMatch = automod.badWordsEnabled
      ? detectBadWord(message.content, automod.badWords)
      : null;

    const violation =
      spamViolation
      || (badWordMatch
        ? {
            category: 'Inappropriate Language',
            detail: 'Severe profanity / prohibited word matched',
            offendingMessageIds: [],
          }
        : null)
      || detectMentionViolation(message, automod)
      || detectLinkViolation(message.content, automod)
      || detectCapsViolation(message.content, automod)
      || (await detectAiSmartViolation(message, automod, client, guildConfig));

    if (!violation) return false;

    await applyAutoModPunishment(message, client, guildConfig, automod, violation);
    return true;
  } catch (error) {
    logger.error('Error in evaluateMessageAutoMod:', error);
    return false;
  }
}

export async function evaluateMemberJoinAutoMod(member, client, guildConfig) {
  try {
    const automod = guildConfig?.automod;
    if (!automod?.enabled || !automod?.raidEnabled) return false;
    if (member.user?.bot) return false;

    const guild = member.guild;
    const threshold = Math.max(3, Number(automod.raidThreshold) || 10);
    const windowMs = Math.max(3, Number(automod.raidWindowSec) || 10) * 1000;
    const now = Date.now();

    const joins = (raidJoinTracker.get(guild.id) || []).filter((ts) => now - ts <= windowMs);
    joins.push(now);
    raidJoinTracker.set(guild.id, joins);

    if (joins.length < threshold) return false;

    const action = automod.raidAction || 'timeout';
    const reason = `[Anti-Raid] High join velocity (${joins.length} joins in ${Math.round(windowMs / 1000)}s)`;

    if (action === 'kick' && member.kickable) {
      await member.kick(reason).catch(() => {});
    } else if (action === 'timeout' && member.moderatable) {
      await member.timeout(15 * 60 * 1000, reason).catch(() => {});
    }

    await logEvent({
      client,
      guildId: guild.id,
      eventType: EVENT_TYPES.MODERATION_CONFIG,
      data: {
        title: 'Anti-Raid Triggered',
        lines: [
          `**Member:** ${member.user.tag} (\`${member.id}\`)`,
          `**Action:** ${action}`,
          `**Velocity:** ${joins.length} joins / ${Math.round(windowMs / 1000)}s`,
        ],
        userId: member.id,
      },
    }).catch(() => {});

    return true;
  } catch (error) {
    logger.error('Error in evaluateMemberJoinAutoMod:', error);
    return false;
  }
}
