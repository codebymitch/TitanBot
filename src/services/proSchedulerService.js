// src/services/proSchedulerService.js — Pro Voice XP, Scheduled Embeds & Social Feeds cron runner

import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { getGuildConfig, updateGuildConfig } from './config/guildConfig.js';
import { getGuildEntitlement } from './premiumService.js';
import { addXp } from './leveling/xpSystem.js';
import { logger } from '../utils/logger.js';

let runningTick = false;
let lastSocialCheckAt = 0;

function hexColorToInt(hex, fallback = 0x2563eb) {
  if (typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(clean) ? parseInt(clean, 16) : fallback;
}

async function resolveYoutubeChannelId(handleOrId) {
  const clean = String(handleOrId || '').trim();
  if (!clean) return null;
  if (/^UC[A-Za-z0-9_-]{20,}$/.test(clean)) return clean;

  const targetUrl = clean.startsWith('@')
    ? `https://www.youtube.com/${encodeURIComponent(clean)}`
    : `https://www.youtube.com/@${encodeURIComponent(clean)}`;

  const res = await fetch(targetUrl, { signal: AbortSignal.timeout(5000) }).catch(() => null);
  if (!res?.ok) return null;
  const html = await res.text().catch(() => '');
  const match = html.match(/https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{20,})/);
  return match ? match[1] : null;
}

async function checkYoutubeLatest(handleOrId) {
  const channelId = await resolveYoutubeChannelId(handleOrId);
  if (!channelId) return null;
  const rssRes = await fetch(
    `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`,
    { signal: AbortSignal.timeout(5000) }
  ).catch(() => null);
  if (!rssRes?.ok) return null;
  const xml = await rssRes.text().catch(() => '');
  const vidMatch = xml.match(/<yt:videoId>([^<]+)<\/yt:videoId>/);
  const titleMatch = xml.match(/<entry>[\s\S]*?<title>([^<]+)<\/title>/);
  if (!vidMatch) return null;
  const videoId = vidMatch[1].trim();
  return {
    id: videoId,
    title: titleMatch ? titleMatch[1].trim() : 'New YouTube Upload!',
    url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
  };
}

async function checkTwitchLive(handle) {
  const user = String(handle || '').trim().replace(/^@/, '');
  if (!user) return null;
  const res = await fetch(`https://decapi.me/twitch/uptime/${encodeURIComponent(user)}`, {
    signal: AbortSignal.timeout(4500),
  }).catch(() => null);
  if (!res?.ok) return null;
  const text = (await res.text().catch(() => '')).trim();
  if (!text || /offline|error|not found/i.test(text)) {
    return { live: false };
  }
  return {
    live: true,
    uptime: text,
    url: `https://www.twitch.tv/${encodeURIComponent(user)}`,
  };
}

async function processGuildVoiceXp(client, guild, guildConfig, entitlement) {
  const voiceEnabled = Boolean(
    guildConfig?.leveling?.voiceXpEnabled || guildConfig?.proFeatures?.voiceXpEnabled
  );
  if (!voiceEnabled || guildConfig?.leveling?.enabled === false) return;

  const baseRate = Math.max(
    1,
    Math.min(
      120,
      Number(guildConfig?.leveling?.voiceXpPerMinute || guildConfig?.proFeatures?.voiceXpPerMinute || 12)
    )
  );
  const useProMult =
    guildConfig?.proFeatures?.proMultiplierEnabled !== false && entitlement?.xpMultiplier > 1;
  const configMult = Number(guildConfig?.leveling?.xpMultiplier || 1);
  const awardAmount = Math.max(
    1,
    Math.floor(baseRate * (configMult > 0 ? configMult : 1) * (useProMult ? entitlement.xpMultiplier : 1))
  );

  for (const [, channel] of guild.channels.cache) {
    if (!channel?.isVoiceBased?.() || channel.id === guild.afkChannelId) continue;
    const activeHumans = [];
    for (const [, member] of channel.members) {
      if (member.user?.bot) continue;
      const vs = member.voice;
      if (!vs || vs.mute || vs.selfMute || vs.deaf || vs.selfDeaf) continue;
      activeHumans.push(member);
    }
    if (activeHumans.length < 2) continue;

    for (const member of activeHumans) {
      await addXp(client, guild, member, awardAmount).catch(() => {});
    }
  }
}

export async function runProSchedulersTick(client) {
  if (!client?.isReady?.() || runningTick) return;
  runningTick = true;
  const now = Date.now();
  const shouldPollSocial = now - lastSocialCheckAt >= 5 * 60_000;
  if (shouldPollSocial) {
    lastSocialCheckAt = now;
  }

  try {
    for (const [guildId, guild] of client.guilds.cache) {
      try {
        const entitlement = await getGuildEntitlement(client, guildId).catch(() => null);
        if (!entitlement?.isPro) continue;

        const guildConfig = await getGuildConfig(client, guildId).catch(() => null);
        if (!guildConfig) continue;

        // 1. Voice Channel XP
        await processGuildVoiceXp(client, guild, guildConfig, entitlement);

        const pro = guildConfig.proFeatures || {};
        let proDirty = false;
        const nextScheduled = Array.isArray(pro.scheduledEmbeds) ? [...pro.scheduledEmbeds] : [];
        const nextFeeds = Array.isArray(pro.socialFeeds) ? [...pro.socialFeeds] : [];

        // 2. Scheduled Timed Embeds
        for (let i = 0; i < nextScheduled.length; i++) {
          const item = nextScheduled[i];
          if (!item?.enabled || !item.channelId || !item.title || !item.description) continue;
          const intervalMs = Math.max(15, Number(item.intervalMinutes) || 60) * 60_000;
          if (item.lastSentAt && now - Number(item.lastSentAt) < intervalMs) continue;

          const ch =
            guild.channels.cache.get(item.channelId) ||
            (await guild.channels.fetch(item.channelId).catch(() => null));
          const me = guild.members.me;
          const perms = ch?.isTextBased?.() && me ? ch.permissionsFor(me) : null;
          if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
            continue;
          }

          const embed = new EmbedBuilder()
            .setTitle(String(item.title).slice(0, 256))
            .setDescription(String(item.description).slice(0, 3500))
            .setColor(hexColorToInt(item.color, 0x2563eb))
            .setFooter({ text: 'Scheduled Announcement • FallenAngel Pro' })
            .setTimestamp();

          await ch.send({ embeds: [embed] }).catch(() => {});
          nextScheduled[i] = { ...item, lastSentAt: now };
          proDirty = true;
        }

        // 3. Social Feeds (YouTube & Twitch live polling every 5 minutes)
        if (shouldPollSocial && nextFeeds.length > 0) {
          for (let i = 0; i < nextFeeds.length; i++) {
            const feed = nextFeeds[i];
            if (!feed?.enabled || !feed.channelId || !feed.handle) continue;

            const ch =
              guild.channels.cache.get(feed.channelId) ||
              (await guild.channels.fetch(feed.channelId).catch(() => null));
            const me = guild.members.me;
            const perms = ch?.isTextBased?.() && me ? ch.permissionsFor(me) : null;
            if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
              continue;
            }

            if (feed.platform === 'youtube') {
              const latest = await checkYoutubeLatest(feed.handle).catch(() => null);
              if (latest?.id && latest.id !== feed.lastItemId) {
                if (feed.lastItemId) {
                  await ch.send({
                    content: `${feed.customMessage || `📺 **${feed.handle}** just uploaded a new YouTube video:`}\n**${latest.title}**\n${latest.url}`,
                  }).catch(() => {});
                }
                nextFeeds[i] = { ...feed, lastItemId: latest.id };
                proDirty = true;
              }
            } else if (feed.platform === 'twitch') {
              const status = await checkTwitchLive(feed.handle).catch(() => null);
              if (status?.live && !String(feed.lastItemId || '').startsWith('live:')) {
                await ch.send({
                  content: `${feed.customMessage || `🟣 **${feed.handle}** is now LIVE on Twitch!`}\n${status.url}`,
                }).catch(() => {});
                nextFeeds[i] = { ...feed, lastItemId: `live:${now}` };
                proDirty = true;
              } else if (status && !status.live && String(feed.lastItemId || '').startsWith('live:')) {
                nextFeeds[i] = { ...feed, lastItemId: null };
                proDirty = true;
              }
            }
          }
        }

        if (proDirty) {
          await updateGuildConfig(client, guildId, {
            proFeatures: {
              ...pro,
              scheduledEmbeds: nextScheduled,
              socialFeeds: nextFeeds,
            },
          }).catch(() => {});
        }
      } catch (guildErr) {
        logger.debug(`Pro scheduler skipped guild ${guildId}:`, guildErr?.message || guildErr);
      }
    }
  } finally {
    runningTick = false;
  }
}
