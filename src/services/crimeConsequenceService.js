import { PermissionFlagsBits } from 'discord.js';
import { createGameEmbed } from '../commands/Fun/modules/gameUtils.js';
import { getEconomyData, setEconomyData, toDiscordTimestamp } from '../utils/economy.js';
import { getGuildChannelLocks } from './channelLockService.js';
import { refreshMostWantedBoard } from './channelSetupService.js';
import { logger } from '../utils/logger.js';

export const CRIMINAL_ROLE_NAME = 'Criminal';
export const CRIMINAL_ROLE_COLOR = '#DC2626';
export const EXILE_FELONY_THRESHOLD = 15;
const MAX_DISCORD_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1000;

export async function ensureCriminalRole(guild) {
  if (!guild) return null;
  const botMember = guild.members?.me;
  if (!botMember?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return null;
  }

  await guild.roles.fetch().catch(() => {});
  let role = guild.roles.cache.find((r) => r.name.toLowerCase() === CRIMINAL_ROLE_NAME.toLowerCase()) || null;

  if (!role) {
    try {
      role = await guild.roles.create({
        name: CRIMINAL_ROLE_NAME,
        colors: { primaryColor: CRIMINAL_ROLE_COLOR },
        hoist: false,
        mentionable: false,
        reason: 'FallenAngel Crime System — Assigned when busted committing a crime',
      });
    } catch (error) {
      logger.warn(`Could not create @Criminal role in guild ${guild.id}:`, error?.message || error);
      return null;
    }
  }

  if (role && role.position >= botMember.roles.highest.position) {
    return null;
  }
  return role;
}

async function resolveCrimeFeedChannel(guild, client, fallbackChannel = null) {
  const locks = await getGuildChannelLocks(client, guild.id).catch(() => null);
  const crimeChannelId = locks?.crimeChannelId || locks?.createdIds?.channels?.crimeChannelId;
  if (crimeChannelId) {
    const ch = guild.channels.cache.get(crimeChannelId) || await guild.channels.fetch(crimeChannelId).catch(() => null);
    if (ch?.isSendable?.()) return ch;
  }
  return fallbackChannel?.isSendable?.() ? fallbackChannel : null;
}

export async function applyCrimeBustConsequences({
  client,
  guild,
  member,
  user,
  fallbackChannel = null,
  scenarioName = 'Crime',
  stolenValueAttempted = 1000,
  fine = 0,
  jailDurationMs = 60 * 60 * 1000,
  detailLine = 'Caught red-handed!',
} = {}) {
  const now = Date.now();
  const safeDurationMs = Math.min(Math.max(60_000, Number(jailDurationMs) || 3600_000), MAX_DISCORD_TIMEOUT_MS);
  const jailedUntil = now + safeDurationMs;

  const userData = await getEconomyData(client, guild.id, user.id);
  const strikes = Math.max(0, Number(userData.criminalRecord) || 0) + 1;
  const baseBail = Math.max(2500, Math.floor((Number(stolenValueAttempted) || 1000) * 1.5));
  const multiplier = 1 + (strikes - 1) * 0.75;
  const bailAmount = Math.floor(baseBail * multiplier);

  userData.jailedUntil = jailedUntil;
  userData.criminalRecord = strikes;
  userData.bailAmount = bailAmount;
  userData.lastCrimeType = scenarioName;
  userData.lastBustedAt = now;
  await setEconomyData(client, guild.id, user.id, userData);

  const fetchedMember = member || await guild.members.fetch(user.id).catch(() => null);
  const criminalRole = await ensureCriminalRole(guild);

  if (fetchedMember && criminalRole && !fetchedMember.roles.cache.has(criminalRole.id)) {
    await fetchedMember.roles.add(criminalRole, `Busted committing ${scenarioName}`).catch(() => null);
  }

  let timeoutApplied = false;
  let timeoutSkippedReason = null;

  const isOwnerOrAdmin = Boolean(
    fetchedMember && (
      fetchedMember.id === guild.ownerId ||
      fetchedMember.permissions?.has(PermissionFlagsBits.Administrator)
    )
  );

  if (fetchedMember) {
    if (isOwnerOrAdmin) {
      timeoutSkippedReason = 'Server Owner / Administrator (Discord timeout exempt; bot jail lock active)';
    } else if (guild.members.me?.permissions?.has(PermissionFlagsBits.ModerateMembers) && fetchedMember.moderatable) {
      try {
        await fetchedMember.timeout(safeDurationMs, `Busted committing ${scenarioName} (Strike #${strikes})`);
        timeoutApplied = true;
      } catch (err) {
        timeoutSkippedReason = err?.message || 'Missing Permissions';
      }
    } else {
      timeoutSkippedReason = 'Bot lacks Moderate Members or role hierarchy is higher';
    }
  }

  const feedChannel = await resolveCrimeFeedChannel(guild, client, fallbackChannel);
  const releaseTs = toDiscordTimestamp(jailedUntil, 'R');

  let warningNote = '';
  if (strikes >= 13 && strikes < EXILE_FELONY_THRESHOLD) {
    warningNote = `\n\n🚨 **FINAL WARNING:** **${strikes}/${EXILE_FELONY_THRESHOLD}** felonies — ${EXILE_FELONY_THRESHOLD - strikes} more bust(s) and you will be **exiled from ${guild.name}**!`;
  } else if (strikes >= 10 && strikes < EXILE_FELONY_THRESHOLD) {
    warningNote = `\n\n⚠️ **High Criminal Record:** **${strikes}/${EXILE_FELONY_THRESHOLD}** felonies. Reaching **${EXILE_FELONY_THRESHOLD}** triggers automatic exile.`;
  }

  if (feedChannel) {
    const arrestEmbed = createGameEmbed({
      title: `🚔 BUSTED — ${scenarioName}`,
      description: `<@${user.id}> tried to pull off **${scenarioName}** and got caught!\n\n> ${detailLine}${warningNote}`,
      color: 0xEF4444,
      fields: [
        { name: '💸 Fine Paid', value: `$${Number(fine || 0).toLocaleString()}`, inline: true },
        { name: '⚖️ Heavy Bail Cost', value: `**$${bailAmount.toLocaleString()}**`, inline: true },
        { name: '📁 Criminal Record', value: `**${strikes} / ${EXILE_FELONY_THRESHOLD}** felonies`, inline: true },
        {
          name: '⛓️ Jail / Discord Timeout',
          value: timeoutApplied
            ? `🔇 Muted server-wide until ${releaseTs}`
            : `🔒 Bot Jail Lock until ${releaseTs}\n*(${timeoutSkippedReason || 'Timeout unavailable'})*`,
          inline: false,
        },
        {
          name: '🤝 Post Bail',
          value: `Friends can free <@${user.id}> immediately with \`/bail user:@${user.username}\``,
          inline: false,
        },
      ],
      thumbnail: user.displayAvatarURL({ extension: 'png', size: 128 }),
      footer: 'Fallen Angel Crime Enforcement • Stealth breaks on failure',
    });

    await feedChannel.send({ embeds: [arrestEmbed] }).catch(() => null);
  }

  let exiled = false;
  if (strikes >= EXILE_FELONY_THRESHOLD && fetchedMember) {
    if (!isOwnerOrAdmin && fetchedMember.kickable) {
      if (feedChannel) {
        const exileEmbed = createGameEmbed({
          title: '⚖️ EXILED — Extreme Criminal Record',
          description: `<@${user.id}> reached **${strikes} busted felonies** and has been **exiled** from **${guild.name}**!`,
          color: 0xEF4444,
          thumbnail: user.displayAvatarURL({ extension: 'png', size: 128 }),
          footer: 'Maximum criminal threshold (15 felonies) reached',
        });
        await feedChannel.send({ embeds: [exileEmbed] }).catch(() => null);
      }

      await user.send({
        embeds: [
          createGameEmbed({
            title: `⚖️ Exiled from ${guild.name}`,
            description: `You reached **${strikes} busted felonies** in **${guild.name}** and were kicked due to an extreme criminal record.`,
            color: 0xEF4444,
          }),
        ],
      }).catch(() => null);

      const kicked = await fetchedMember.kick(`Exiled due to an extreme criminal record (${strikes} busted felonies)`)
        .then(() => true)
        .catch(() => false);
      exiled = kicked;
    }
  }

  await refreshMostWantedBoard(guild, client).catch(() => null);

  return {
    strikes,
    bailAmount,
    jailedUntil,
    timeoutApplied,
    timeoutSkippedReason,
    exiled,
  };
}

export async function releaseCriminalOnBail({
  client,
  guild,
  targetMember,
  targetUser,
  payerUser,
  bailPaid,
  fallbackChannel = null,
} = {}) {
  const userData = await getEconomyData(client, guild.id, targetUser.id);
  userData.jailedUntil = 0;
  userData.bailAmount = 0;
  await setEconomyData(client, guild.id, targetUser.id, userData);

  const fetchedMember = targetMember || await guild.members.fetch(targetUser.id).catch(() => null);
  let timeoutLifted = false;

  if (fetchedMember) {
    if (fetchedMember.isCommunicationDisabled?.() && fetchedMember.moderatable) {
      timeoutLifted = await fetchedMember.timeout(null, `Bailed out by ${payerUser.tag}`)
        .then(() => true)
        .catch(() => false);
    }

    const criminalRole = guild.roles.cache.find((r) => r.name.toLowerCase() === CRIMINAL_ROLE_NAME.toLowerCase());
    if (criminalRole && fetchedMember.roles.cache.has(criminalRole.id)) {
      const botHighest = guild.members.me?.roles?.highest;
      if (botHighest && criminalRole.position < botHighest.position) {
        await fetchedMember.roles.remove(criminalRole, `Bailed out by ${payerUser.tag}`).catch(() => null);
      }
    }
  }

  const feedChannel = await resolveCrimeFeedChannel(guild, client, fallbackChannel);
  if (feedChannel) {
    const bailEmbed = createGameEmbed({
      title: '💸 Bail Posted — Prisoner Released!',
      description: `<@${payerUser.id}> paid **$${Number(bailPaid || 0).toLocaleString()}** in bail to free <@${targetUser.id}>!`,
      color: 0x10B981,
      fields: [
        { name: '🆓 Prisoner', value: `<@${targetUser.id}>`, inline: true },
        { name: '💰 Bail Paid', value: `$${Number(bailPaid || 0).toLocaleString()}`, inline: true },
        {
          name: '🔓 Status',
          value: timeoutLifted ? 'Discord timeout lifted & jail cleared' : 'Jail lock & `@Criminal` role cleared',
          inline: true,
        },
      ],
      footer: `Record remains ${userData.criminalRecord || 0} / ${EXILE_FELONY_THRESHOLD} felonies`,
    });
    await feedChannel.send({ embeds: [bailEmbed] }).catch(() => null);
  }

  await refreshMostWantedBoard(guild, client).catch(() => null);
  return { timeoutLifted, criminalRecord: userData.criminalRecord || 0 };
}
