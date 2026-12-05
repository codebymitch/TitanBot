// commands/notify/status.js
//
// /notify status — health + configuration overview for the notification system.

import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';

import { getNotifyConfig, getNotifySources } from '../../database/database.js';
import { areEmojisAvailable } from '../../config/emojis.js';
import {
  EVENT_KEYS,
  EVENT_META,
  buildMentionString,
  getTikTokPollIntervalSec,
  hasTikTokSignApiKey,
  isTikTokProviderConfigured,
} from '../../config/notify.js';
import { createEmbed } from '../../utils/embeds.js';
import { getProviderHealth } from '../../platforms/tiktok/api.js';
import { guardNotify, defer, replyEmbed, boolBadge } from '../../utils/notifyCommands.js';

export default {
  data: new SlashCommandBuilder()
    .setName('status')
    .setDescription('Show the monitoring status and configuration.')
    .setDMPermission(false),

  async execute(interaction, guildConfig, client) {
    if (!(await guardNotify(interaction, client))) return;
    await defer(interaction);

    const [config, sources] = await Promise.all([
      getNotifyConfig(client, interaction.guildId),
      getNotifySources(client, interaction.guildId),
    ]);

    const emoji = areEmojisAvailable(client);
    const dbStatus = client.db?.getStatus?.() || { isDegraded: true, connectionType: 'none' };
    const running = Boolean(client.notifyMonitorTimer);
    const external = isTikTokProviderConfigured();

    const eventsSummary = EVENT_KEYS
      .map((key) => `${EVENT_META[key].label}: ${boolBadge(config.events[key])}`)
      .join('\n');

    const mentionSummary = EVENT_KEYS
      .map((key) => {
        const label = buildMentionString(
          config.mention[key],
          config.mentionRoles[key],
          config.mentionUsers[key],
        );
        return `${EVENT_META[key].label}: ${label || 'None'}`;
      })
      .join('\n');

    // @everyone/@here only ping when the bot itself has the permission.
    const usesEveryone = EVENT_KEYS.some((key) => config.mention[key] === 'everyone' || config.mention[key] === 'here');
    const botCanMentionEveryone = interaction.guild?.members?.me?.permissions?.has(
      PermissionFlagsBits.MentionEveryone,
    );
    const mentionPermissionNote =
      usesEveryone && botCanMentionEveryone === false
        ? '\n⚠️ Bot lacks **Mention @everyone/@here** — those pings will not reach anyone.'
        : '';

    const health = getProviderHealth();
    const healthLine = health?.at
      ? `${boolBadge(health.ok)} ${health.ok
          ? (health.isLive ? 'Live detected' : 'Reachable, no live')
          : `Failed — ${String(health.error || 'unknown').slice(0, 80)}`} (<t:${Math.floor(health.at / 1000)}:R>)`
      : 'No check has run yet';

    const providerSummary = [
      `Mode: ${external ? 'External provider' : 'Built-in connector'}`,
      `External URL: ${boolBadge(external)}`,
      `Signing key: ${boolBadge(hasTikTokSignApiKey())}`,
      `Poll interval: ${getTikTokPollIntervalSec()}s`,
      `New-video alerts: ${boolBadge(external)}`,
      `Last check: ${healthLine}`,
    ].join('\n');

    const embed = createEmbed({
      title: 'Notification System Status',
      color: running ? 'success' : 'warning',
      fields: [
        {
          name: 'Overview',
          value: [
            `Scheduler: ${boolBadge(running)}`,
            `System: ${boolBadge(config.enabled)}`,
            `Channel: ${config.channelId ? `<#${config.channelId}>` : 'Not set'}`,
            `Interval: every ${config.intervalSec}s`,
          ].join('\n'),
          inline: true,
        },
        {
          name: 'Sources',
          value: `TikTok ${boolBadge(config.platforms.tiktok)}: ${sources.tiktok.length} account(s)`,
          inline: true,
        },
        { name: 'Events', value: eventsSummary, inline: false },
        { name: 'Mentions', value: mentionSummary + mentionPermissionNote, inline: false },
        { name: 'Provider', value: providerSummary, inline: false },
        {
          name: 'Custom emoji',
          value: emoji.available
            ? 'All emoji available'
            : `Missing: ${emoji.missing.map((name) => `\`${name}\``).join(', ')}`,
          inline: true,
        },
        {
          name: 'Storage',
          value: dbStatus.isDegraded
            ? 'In-memory (DEGRADED) — state resets on restart'
            : `Persistent (${dbStatus.connectionType})`,
          inline: false,
        },
      ],
    });

    await replyEmbed(interaction, embed);
  },
};
