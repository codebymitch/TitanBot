// autoModService.js — live message & anti-raid protection synced with guilds.config.automod

import { PermissionFlagsBits } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { WarningService } from './warningService.js';
import { logModerationAction } from '../../utils/moderation.js';
import { logEvent, EVENT_TYPES } from '../loggingService.js';

const spamTracker = new Map();
const raidJoinTracker = new Map();
const MAX_TRACKED_KEYS = 10_000;

export function clearAutoModTrackers(guildId) {
  if (!guildId) return;
  raidJoinTracker.delete(guildId);
  const prefix = `${guildId}:`;
  for (const key of spamTracker.keys()) {
    if (key.startsWith(prefix)) {
      spamTracker.delete(key);
    }
  }
}

function isExemptMember(member, channelId, automod) {
  if (!member || member.user?.bot) return true;
  if (member.guild?.ownerId === member.id) return true;
  if (member.permissions?.has(PermissionFlagsBits.Administrator) || member.permissions?.has(PermissionFlagsBits.ManageGuild)) {
    return true;
  }
  if (channelId && Array.isArray(automod.ignoredChannelIds) && automod.ignoredChannelIds.includes(channelId)) {
    return true;
  }
  if (Array.isArray(automod.ignoredRoleIds) && automod.ignoredRoleIds.length > 0) {
    if (member.roles?.cache?.some((r) => automod.ignoredRoleIds.includes(r.id))) {
      return true;
    }
  }
  return false;
}

function normalizeTextForMatch(text) {
  return String(text || '').slice(0, 2000).normalize('NFKC').toLowerCase();
}

function detectBadWord(content, badWords = []) {
  if (!Array.isArray(badWords) || badWords.length === 0) return null;
  const normalized = normalizeTextForMatch(content);
  const tokens = normalized.split(/[\s.,!?;:'"()[\]{}<>/\\|`~@#$%^&*+=_-]+/).filter(Boolean);
  const tokenSet = new Set(tokens);

  for (const rawWord of badWords) {
    const word = normalizeTextForMatch(rawWord).trim();
    if (!word || word.length > 64) continue;
    if (word.includes(' ')) {
      if (normalized.includes(word)) return word;
    } else if (tokenSet.has(word)) {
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
    text.includes('discord.gg/') ||
    text.includes('discord.com/invite/') ||
    text.includes('discordapp.com/invite/')
  );
}

function detectLinkViolation(content, automod) {
  if (automod.invitesBlocked && hasDiscordInvite(content)) {
    return 'Discord invite link detected';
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
      return `Blocked external link (${domain})`;
    }
  }
  return null;
}

function detectSpamViolation(guildId, userId, automod) {
  if (!automod.spamEnabled) return null;
  const threshold = Math.max(2, Number(automod.spamThreshold) || 5);
  const windowMs = Math.max(2, Number(automod.spamWindowSec) || 5) * 1000;
  const key = `${guildId}:${userId}`;
  const now = Date.now();

  if (spamTracker.size > MAX_TRACKED_KEYS && !spamTracker.has(key)) {
    const first = spamTracker.keys().next().value;
    if (first) spamTracker.delete(first);
  }

  const timestamps = (spamTracker.get(key) || []).filter((ts) => now - ts <= windowMs);
  timestamps.push(now);
  spamTracker.set(key, timestamps);

  if (timestamps.length >= threshold) {
    spamTracker.set(key, []);
    return `Message spam (${timestamps.length} messages in ${Math.round(windowMs / 1000)}s)`;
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
    return `Mass mentions (${total} > ${maxMentions})`;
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
    return `Excessive caps (${ratio}%)`;
  }
  return null;
}

async function applyAutoModPunishment(message, client, guildConfig, reason) {
  const automod = guildConfig.automod || {};
  const guild = message.guild;
  const member = message.member;

  await message.delete().catch(() => {});

  const notice = await message.channel
    .send({ content: `⚠️ <@${message.author.id}>, your message was removed by Auto-Mod (${reason}).` })
    .catch(() => null);
  if (notice) {
    setTimeout(() => notice.delete().catch(() => {}), 5000).unref?.();
  }

  const punishment = automod.punishment || 'delete';
  const botId = client.user?.id || 'automod';
  const botTag = client.user?.tag || 'FallenAngel Auto-Mod';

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

      const esc = automod.warnEscalation;
      if (esc?.enabled && totalCount >= (esc.threshold || 3) && member?.moderatable) {
        if (esc.action === 'kick' && member.kickable) {
          await member.kick(`[Auto-Mod Escalation] Reached ${totalCount} warnings`).catch(() => {});
        } else if (esc.action === 'ban' && member.bannable) {
          await member.ban({ reason: `[Auto-Mod Escalation] Reached ${totalCount} warnings` }).catch(() => {});
        } else {
          const durationMs = Math.max(1, Number(esc.durationMinutes) || 30) * 60 * 1000;
          await member.timeout(durationMs, `[Auto-Mod Escalation] Reached ${totalCount} warnings`).catch(() => {});
        }
      }
    } catch (error) {
      logger.debug('Auto-mod warn error:', error?.message);
    }
  }

  if (punishment === 'timeout' && member) {
    const minutes = Math.max(1, Number(automod.timeoutMinutes) || 5);
    if (member.moderatable) {
      await member.timeout(minutes * 60 * 1000, `[Auto-Mod] ${reason}`).catch(() => {});
    } else if (automod.mutedRoleId) {
      const muteRole = guild.roles.cache.get(automod.mutedRoleId);
      const botHighest = guild.members.me?.roles?.highest;
      if (muteRole && botHighest && muteRole.position < botHighest.position) {
        await member.roles.add(muteRole, `[Auto-Mod] ${reason}`).catch(() => {});
      }
    }

    await logModerationAction({
      client,
      guild,
      event: {
        action: 'Member Timed Out',
        target: `${message.author.tag} (${message.author.id})`,
        executor: `${botTag} (${botId})`,
        reason: `[Auto-Mod] ${reason}`,
        duration: `${minutes}m`,
        metadata: { userId: message.author.id, moderatorId: botId, automod: true },
      },
    }).catch(() => {});
  }
}

export async function evaluateMessageAutoMod(message, client, guildConfig) {
  try {
    const automod = guildConfig?.automod;
    if (!automod?.enabled) return false;
    if (isExemptMember(message.member, message.channel.id, automod)) return false;

    const violation =
      detectSpamViolation(message.guild.id, message.author.id, automod) ||
      detectMentionViolation(message, automod) ||
      detectLinkViolation(message.content, automod) ||
      (() => {
        if (!automod.badWordsEnabled) return null;
        const word = detectBadWord(message.content, automod.badWords);
        return word ? 'Prohibited word/phrase' : null;
      })() ||
      detectCapsViolation(message.content, automod);

    if (!violation) return false;

    await applyAutoModPunishment(message, client, guildConfig, violation);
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
