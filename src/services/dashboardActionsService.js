// dashboardActionsService.js — live Discord.js execution bridge for dashboard actions & metadata

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} from 'discord.js';
import crypto from 'node:crypto';
import { getColor } from '../config/bot.js';
import { logger } from '../utils/logger.js';
import { getGuildConfig, updateGuildConfig, patchGuildConfig } from './config/guildConfig.js';
import { guildConfigCache, invalidateGuildCache, setCachedEntry } from './config/guildConfigCache.js';
import { clearAutoModTrackers } from './moderation/autoModService.js';
import { ModerationService } from './moderation/moderationService.js';
import { WarningService } from './moderation/warningService.js';
import { logModerationAction } from '../utils/moderation.js';
import {
  getWelcomeConfig,
  saveWelcomeConfig,
  getJoinToCreateConfig,
  saveJoinToCreateConfig,
} from '../utils/database.js';
import { sendWelcomeMessageForMember } from '../events/guildMemberAdd.js';
import { formatWelcomeMessage } from '../utils/welcome.js';
import {
  createReactionRoleMessage,
  deleteReactionRoleMessage,
  getAllReactionRoleMessages,
  hasDangerousPermissions,
} from './reactionRoleService.js';
import {
  createGiveawayButtons,
  createGiveawayEmbed,
  endGiveaway,
  parseDuration,
  selectWinners,
  validatePrize,
  validateWinnerCount,
} from './giveawayService.js';
import { deleteGiveaway, getGuildGiveaways, saveGiveaway } from '../utils/giveaways.js';
import {
  formatCounterChannelName,
  getCounterCount,
  getServerCounters,
  saveServerCounters,
  updateCounter,
} from './serverstatsService.js';
import { closeTicket, deleteTicket } from './ticket.js';
import { getTicketPanelStatus, getVerificationPanelStatus } from '../utils/panelStatus.js';
import { applyLiveMusicConfig, destroyPlayerSession, getPlayer } from './music/musicActions.js';
import { getGuildMusicData } from './music/playerStore.js';
import { refreshPlayerMessage } from './music/playerHandler.js';
import { logEvent, EVENT_TYPES } from './loggingService.js';
import { createError, ErrorTypes } from '../utils/errorHandler.js';

function assertSnowflake(id, label = 'ID') {
  if (!id || typeof id !== 'string' || !/^\d{17,20}$/.test(id)) {
    throw createError(`Invalid ${label}`, ErrorTypes.VALIDATION, `Invalid ${label} format.`);
  }
}

async function resolveGuildAndActor(client, guildId, actorUserId) {
  assertSnowflake(guildId, 'guildId');
  const guild = client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) {
    throw createError('Guild not found', ErrorTypes.CONFIGURATION, 'FallenAngel is not in this server.');
  }

  let actorMember = null;
  if (actorUserId) {
    assertSnowflake(actorUserId, 'actorUserId');
    actorMember = guild.members.cache.get(actorUserId) || (await guild.members.fetch(actorUserId).catch(() => null));
  }

  return { guild, actorMember };
}

function assertActorCanManageGuild(guild, actorMember) {
  if (!actorMember) {
    throw createError('Member not found', ErrorTypes.PERMISSION, 'You are not a member of this server.');
  }
  if (guild.ownerId === actorMember.id) return;
  if (
    actorMember.permissions.has(PermissionFlagsBits.Administrator) ||
    actorMember.permissions.has(PermissionFlagsBits.ManageGuild)
  ) {
    return;
  }
  throw createError(
    'Insufficient permissions',
    ErrorTypes.PERMISSION,
    'You need Administrator or Manage Server permission in this Discord server.'
  );
}

export function assertRoleHierarchyForAssignment(guild, actorMember, roleId, { blockDangerous = true } = {}) {
  const role = guild.roles.cache.get(roleId);
  if (!role) {
    throw createError('Role not found', ErrorTypes.VALIDATION, 'Selected role does not exist in this server.');
  }
  if (role.managed || role.id === guild.id) {
    throw createError('Role not assignable', ErrorTypes.VALIDATION, `Role "${role.name}" cannot be assigned by a bot.`);
  }

  const botHighest = guild.members.me?.roles?.highest;
  if (!botHighest || role.position >= botHighest.position) {
    throw createError(
      'Bot role hierarchy violation',
      ErrorTypes.PERMISSION,
      `Bot role "${botHighest?.name || 'Bot'}" must be positioned above "${role.name}" in Server Settings -> Roles.`
    );
  }

  if (actorMember && guild.ownerId !== actorMember.id) {
    const actorHighest = actorMember.roles?.highest;
    if (!actorHighest || role.position >= actorHighest.position) {
      throw createError(
        'User role hierarchy violation',
        ErrorTypes.PERMISSION,
        `You cannot assign "${role.name}" because it is equal to or above your highest role.`
      );
    }
  }

  if (blockDangerous && hasDangerousPermissions(role)) {
    throw createError(
      'Dangerous role permissions',
      ErrorTypes.PERMISSION,
      `Role "${role.name}" has administrative/dangerous permissions and cannot be auto-assigned.`
    );
  }

  return role;
}

export async function getGuildMemberStatus(client, guildId, userId) {
  assertSnowflake(guildId, 'guildId');
  assertSnowflake(userId, 'userId');
  const guild = client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) {
    return { installed: false, inGuild: false, canManageGuild: false, isAdmin: false, isOwner: false };
  }

  const member = guild.members.cache.get(userId) || (await guild.members.fetch(userId).catch(() => null));
  if (!member) {
    return { installed: true, inGuild: false, canManageGuild: false, isAdmin: false, isOwner: false };
  }

  const isOwner = guild.ownerId === member.id;
  const isAdmin = isOwner || member.permissions.has(PermissionFlagsBits.Administrator);
  const canManageGuild = isAdmin || member.permissions.has(PermissionFlagsBits.ManageGuild);

  return {
    installed: true,
    inGuild: true,
    isOwner,
    isAdmin,
    canManageGuild,
    highestRolePosition: member.roles?.highest?.position ?? 0,
    botHighestRolePosition: guild.members.me?.roles?.highest?.position ?? 0,
    permissions: member.permissions.bitfield.toString(),
    displayName: member.displayName,
    avatar: member.user.avatar,
  };
}

export async function getGuildLiveMetadata(client, guildId, actorUserId = null) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);

  await guild.channels.fetch().catch(() => {});
  await guild.roles.fetch().catch(() => {});

  const me = guild.members.me;
  const botHighestPos = me?.roles?.highest?.position ?? 0;
  const isOwner = actorMember ? guild.ownerId === actorMember.id : false;
  const actorHighestPos = actorMember?.roles?.highest?.position ?? 0;

  const channels = [...guild.channels.cache.values()]
    .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0))
    .map((ch) => ({
      id: ch.id,
      name: ch.name,
      type: ch.type,
      parentId: ch.parentId || null,
      isText: ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement,
      isVoice: ch.type === ChannelType.GuildVoice || ch.type === ChannelType.GuildStageVoice,
      isCategory: ch.type === ChannelType.GuildCategory,
      botCanSend: Boolean(me && ch.isTextBased?.() && ch.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])),
    }));

  const roles = [...guild.roles.cache.values()]
    .filter((r) => r.id !== guild.id)
    .sort((a, b) => b.position - a.position)
    .map((r) => ({
      id: r.id,
      name: r.name,
      color: r.hexColor,
      position: r.position,
      managed: r.managed,
      isDangerous: hasDangerousPermissions(r),
      botAssignable: !r.managed && r.position < botHighestPos,
      actorAssignable: isOwner || r.position < actorHighestPos,
    }));

  const emojis = [...guild.emojis.cache.values()].slice(0, 200).map((e) => ({
    id: e.id,
    name: e.name,
    animated: Boolean(e.animated),
    url: e.imageURL(),
    identifier: e.animated ? `<a:${e.name}:${e.id}>` : `<:${e.name}:${e.id}>`,
  }));

  const guildConfig = await getGuildConfig(client, guildId);
  const ticketPanelStatus = await getTicketPanelStatus(client, guild, guildConfig).catch(() => null);
  const verificationPanelStatus = await getVerificationPanelStatus(client, guild, guildConfig.verification).catch(() => null);

  const player = getPlayer(client, guildId);
  const musicData = getGuildMusicData(guildId);

  return {
    guild: {
      id: guild.id,
      name: guild.name,
      icon: guild.icon,
      memberCount: guild.memberCount,
      botHighestRolePosition: botHighestPos,
      actorHighestRolePosition: actorHighestPos,
      isOwner,
    },
    channels,
    roles,
    emojis,
    panels: {
      ticket: ticketPanelStatus
        ? { exists: ticketPanelStatus.exists, reason: ticketPanelStatus.reason || null, messageUrl: ticketPanelStatus.message?.url || null }
        : { exists: false, reason: 'unknown' },
      verification: verificationPanelStatus
        ? { exists: verificationPanelStatus.exists, reason: verificationPanelStatus.reason || null, messageUrl: verificationPanelStatus.message?.url || null }
        : { exists: false, reason: 'unknown' },
    },
    musicState: {
      connected: Boolean(player),
      playing: Boolean(player?.playing),
      paused: Boolean(player?.paused),
      volume: musicData?.volume ?? guildConfig?.music?.defaultVolume ?? 75,
      loop: musicData?.loop ?? 'none',
      twentyFourSeven: Boolean(musicData?.twentyFourSeven),
      voiceChannelId: player?.voiceChannel || null,
      currentTrack: player?.current
        ? {
            title: player.current.info?.title || 'Unknown',
            author: player.current.info?.author || '',
            length: player.current.info?.length || 0,
            uri: player.current.info?.uri || null,
          }
        : null,
      queueLength: player?.queue?.length || 0,
    },
  };
}

export async function refreshGuildRuntimeState(client, guildId, domain = 'all', updatedConfig = null) {
  invalidateGuildCache(guildId, domain);
  let cfg = updatedConfig;
  if (cfg) {
    setCachedEntry(guildConfigCache, guildId, cfg);
  } else {
    cfg = await getGuildConfig(client, guildId, { bypassCache: true });
  }

  if (domain === 'all' || domain === 'automod') {
    clearAutoModTrackers(guildId);
  }
  if ((domain === 'all' || domain === 'music') && cfg?.music) {
    applyLiveMusicConfig(client, guildId, cfg.music);
  }
  return cfg;
}

export async function deployTicketPanelAction(client, guildId, actorUserId, payload = {}) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);
  assertActorCanManageGuild(guild, actorMember);

  const currentConfig = await getGuildConfig(client, guildId);
  const channelId = payload.channelId || currentConfig.ticketPanelChannelId;
  assertSnowflake(channelId, 'channelId');

  const channel = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
  if (!channel || !channel.isTextBased()) {
    throw createError('Invalid channel', ErrorTypes.VALIDATION, 'Selected ticket panel channel is not a text channel.');
  }

  const perms = channel.permissionsFor(guild.members.me);
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    throw createError('Missing bot permissions', ErrorTypes.PERMISSION, `Bot lacks SendMessages/EmbedLinks permission in #${channel.name}.`);
  }

  const panelTitle = String(payload.panelTitle || 'Support Tickets').normalize('NFKC').slice(0, 256);
  const panelMessage = String(payload.panelMessage || currentConfig.ticketPanelMessage || 'Click the button below to create a support ticket.').normalize('NFKC').slice(0, 2000);
  const buttonLabel = String(payload.buttonLabel || currentConfig.ticketButtonLabel || 'Create Ticket').normalize('NFKC').slice(0, 80);

  const embed = new EmbedBuilder()
    .setTitle(panelTitle)
    .setDescription(panelMessage)
    .setColor(getColor('info'));

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('create_ticket')
      .setLabel(buttonLabel)
      .setStyle(ButtonStyle.Primary)
      .setEmoji('📩')
  );

  let sentMessage = null;
  if (payload.updateExisting && currentConfig.ticketPanelMessageId && currentConfig.ticketPanelChannelId === channelId) {
    const existingMsg = await channel.messages.fetch(currentConfig.ticketPanelMessageId).catch(() => null);
    if (existingMsg) {
      sentMessage = await existingMsg.edit({ embeds: [embed], components: [row] });
    }
  }
  if (!sentMessage) {
    sentMessage = await channel.send({ embeds: [embed], components: [row] });
  }

  await updateGuildConfig(client, guildId, {
    ticketPanelChannelId: channel.id,
    ticketPanelMessageId: sentMessage.id,
    ticketPanelMessage: panelMessage,
    ticketButtonLabel: buttonLabel,
  });

  return {
    messageId: sentMessage.id,
    channelId: channel.id,
    channelName: channel.name,
    url: sentMessage.url,
  };
}

export async function deployReactionRoleAction(client, guildId, actorUserId, payload = {}) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);
  assertActorCanManageGuild(guild, actorMember);

  const { getGuildEntitlement } = await import('./premiumService.js');
  const [existingPanels, entitlement] = await Promise.all([
    getAllReactionRoleMessages(client, guildId),
    getGuildEntitlement(client, guildId).catch(() => ({ isPro: false })),
  ]);
  const isPro = Boolean(entitlement?.isPro);
  if (!isPro && existingPanels.length >= 5) {
    throw createError(
      'Limit reached',
      ErrorTypes.VALIDATION,
      'Free servers support up to 5 reaction role panels. Upgrade to Fallen Angel Pro for unlimited panels.'
    );
  }

  assertSnowflake(payload.channelId, 'channelId');
  const channel = guild.channels.cache.get(payload.channelId) || (await guild.channels.fetch(payload.channelId).catch(() => null));
  if (!channel || !channel.isTextBased()) {
    throw createError('Invalid channel', ErrorTypes.VALIDATION, 'Target channel must be a text channel.');
  }

  if (!guild.members.me?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    throw createError('Missing ManageRoles', ErrorTypes.PERMISSION, 'Bot needs Manage Roles permission.');
  }

  const perms = channel.permissionsFor(guild.members.me);
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    throw createError('Missing channel permissions', ErrorTypes.PERMISSION, `Bot cannot send embeds in #${channel.name}.`);
  }

  const roleIds = Array.isArray(payload.roleIds) ? [...new Set(payload.roleIds)] : [];
  const maxRoles = isPro ? 25 : 20;
  if (roleIds.length === 0 || roleIds.length > maxRoles) {
    throw createError(
      'Invalid roles',
      ErrorTypes.VALIDATION,
      isPro
        ? 'Select between 1 and 25 roles.'
        : 'Free servers support up to 20 roles per reaction role panel (25 on Pro).'
    );
  }

  const validatedRoles = roleIds.map((rid) => {
    assertSnowflake(rid, 'roleId');
    return assertRoleHierarchyForAssignment(guild, actorMember, rid, { blockDangerous: true });
  });

  const title = String(payload.title || 'Role Selection').normalize('NFKC').slice(0, 256);
  const description = String(payload.description || 'Select the roles you want below.').normalize('NFKC').slice(0, 2000);
  const color = /^#[0-9a-fA-F]{6}$/.test(payload.color || '') ? payload.color : getColor('primary');

  const embed = new EmbedBuilder()
    .setTitle(title)
    .setDescription(description)
    .setColor(color)
    .addFields({
      name: 'Available Roles',
      value: validatedRoles.map((r) => `• <@&${r.id}>`).join('\n').slice(0, 1024),
    });

  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId('reaction_roles')
    .setPlaceholder('Choose roles to toggle...')
    .setMinValues(0)
    .setMaxValues(validatedRoles.length)
    .addOptions(
      validatedRoles.map((role) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(role.name.slice(0, 100))
          .setValue(role.id)
          .setDescription(`Toggle the ${role.name} role`.slice(0, 100))
      )
    );

  const row = new ActionRowBuilder().addComponents(selectMenu);
  const sentMessage = await channel.send({ embeds: [embed], components: [row] });

  const saved = await createReactionRoleMessage(
    client,
    guildId,
    channel.id,
    sentMessage.id,
    validatedRoles.map((r) => r.id)
  );

  await logEvent({
    client,
    guildId,
    eventType: EVENT_TYPES.REACTION_ROLE_CREATE,
    data: {
      title: 'Reaction Role Panel Created',
      lines: [
        `**Channel:** <#${channel.id}>`,
        `**Roles:** ${validatedRoles.length}`,
        `**Actor:** <@${actorUserId}>`,
      ],
      channelId: channel.id,
      userId: actorUserId,
    },
  }).catch(() => {});

  return {
    ...saved,
    title,
    description,
    url: sentMessage.url,
  };
}

export async function deleteReactionRoleAction(client, guildId, actorUserId, messageId) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);
  assertActorCanManageGuild(guild, actorMember);
  assertSnowflake(messageId, 'messageId');

  const panels = await getAllReactionRoleMessages(client, guildId);
  const panel = panels.find((p) => p.messageId === messageId);
  if (panel?.channelId) {
    const ch = guild.channels.cache.get(panel.channelId) || (await guild.channels.fetch(panel.channelId).catch(() => null));
    if (ch?.isTextBased?.()) {
      const msg = await ch.messages.fetch(messageId).catch(() => null);
      if (msg) await msg.delete().catch(() => {});
    }
  }

  await deleteReactionRoleMessage(client, guildId, messageId);
  return { deleted: true, messageId };
}

export async function launchGiveawayAction(client, guildId, actorUserId, payload = {}) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);
  assertActorCanManageGuild(guild, actorMember);
  assertSnowflake(payload.channelId, 'channelId');

  const { getGuildEntitlement } = await import('./premiumService.js');
  const [existingGiveaways, entitlement] = await Promise.all([
    getGuildGiveaways(client, guildId).catch(() => []),
    getGuildEntitlement(client, guildId).catch(() => ({ isPro: false })),
  ]);
  const activeCount = (Array.isArray(existingGiveaways) ? existingGiveaways : []).filter((g) => !g.ended && !g.isEnded).length;
  if (!entitlement?.isPro && activeCount >= 3) {
    throw createError(
      'Giveaway limit reached',
      ErrorTypes.VALIDATION,
      'Free servers can run up to 3 concurrent active giveaways. Upgrade to Fallen Angel Pro for unlimited giveaways!'
    );
  }

  const channel = guild.channels.cache.get(payload.channelId) || (await guild.channels.fetch(payload.channelId).catch(() => null));
  if (!channel || !channel.isTextBased()) {
    throw createError('Invalid channel', ErrorTypes.VALIDATION, 'Giveaway channel must be a text channel.');
  }

  const perms = channel.permissionsFor(guild.members.me);
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    throw createError('Missing permissions', ErrorTypes.PERMISSION, `Bot cannot send embeds in #${channel.name}.`);
  }

  const durationMs = parseDuration(String(payload.duration || '1h'));
  const winnerCount = Number(payload.winners || 1);
  validateWinnerCount(winnerCount);
  const prizeName = validatePrize(String(payload.prize || '').normalize('NFKC'));

  const endTime = Date.now() + durationMs;
  const giveawayData = {
    messageId: 'placeholder',
    channelId: channel.id,
    guildId,
    prize: prizeName,
    hostId: actorUserId,
    endTime,
    endsAt: endTime,
    winnerCount,
    participants: [],
    isEnded: false,
    ended: false,
    createdAt: new Date().toISOString(),
  };

  const embed = createGiveawayEmbed(giveawayData, 'active');
  const row = createGiveawayButtons(false);
  const msg = await channel.send({
    content: '🎉 **NEW GIVEAWAY** 🎉',
    embeds: [embed],
    components: [row],
  });

  giveawayData.messageId = msg.id;
  await saveGiveaway(client, guildId, giveawayData);

  await logEvent({
    client,
    guildId,
    eventType: EVENT_TYPES.GIVEAWAY_CREATE,
    data: {
      description: `Giveaway created from dashboard: ${prizeName}`,
      channelId: channel.id,
      userId: actorUserId,
    },
  }).catch(() => {});

  return { ...giveawayData, url: msg.url };
}

export async function controlGiveawayAction(client, guildId, actorUserId, { action, messageId }) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);
  assertActorCanManageGuild(guild, actorMember);
  assertSnowflake(messageId, 'messageId');

  const giveaways = await getGuildGiveaways(client, guildId);
  const giveaway = giveaways.find((g) => g.messageId === messageId);
  if (!giveaway) {
    throw createError('Giveaway not found', ErrorTypes.USER_INPUT, 'Giveaway not found in this server.');
  }

  if (action === 'end') {
    const winners = await endGiveaway(client, giveaway);
    return { action: 'end', messageId, winners };
  }

  if (action === 'reroll') {
    const winners = selectWinners(giveaway.participants || [], giveaway.winnerCount || 1);
    giveaway.winners = winners;
    giveaway.ended = true;
    giveaway.isEnded = true;
    await saveGiveaway(client, guildId, giveaway);

    const ch = guild.channels.cache.get(giveaway.channelId) || (await guild.channels.fetch(giveaway.channelId).catch(() => null));
    if (ch?.isTextBased?.()) {
      const msg = await ch.messages.fetch(messageId).catch(() => null);
      if (msg) {
        await msg.edit({
          embeds: [createGiveawayEmbed(giveaway, 'reroll', winners)],
          components: [createGiveawayButtons(true)],
        }).catch(() => {});
      }
      if (winners.length > 0) {
        await ch.send(`🔄 Giveaway rerolled! New winner(s): ${winners.map((id) => `<@${id}>`).join(', ')} for **${giveaway.prize}**!`).catch(() => {});
      }
    }
    return { action: 'reroll', messageId, winners };
  }

  if (action === 'delete') {
    const ch = guild.channels.cache.get(giveaway.channelId) || (await guild.channels.fetch(giveaway.channelId).catch(() => null));
    if (ch?.isTextBased?.()) {
      const msg = await ch.messages.fetch(messageId).catch(() => null);
      if (msg) await msg.delete().catch(() => {});
    }
    await deleteGiveaway(client, guildId, messageId);
    return { action: 'delete', messageId };
  }

  throw createError('Invalid giveaway action', ErrorTypes.VALIDATION, 'Unsupported giveaway action.');
}

export async function sendTestGreetingAction(client, guildId, actorUserId, { type = 'welcome', channelId = null } = {}) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);
  assertActorCanManageGuild(guild, actorMember);

  const welcomeConfig = await getWelcomeConfig(client, guildId);
  const targetMember = actorMember || guild.members.me;

  if (type === 'goodbye') {
    const targetChannelId = channelId || welcomeConfig.goodbyeChannelId;
    if (!targetChannelId) {
      throw createError('Missing goodbye channel', ErrorTypes.VALIDATION, 'Configure a goodbye channel first.');
    }
    const ch = guild.channels.cache.get(targetChannelId) || (await guild.channels.fetch(targetChannelId).catch(() => null));
    const perms = ch?.isTextBased?.() ? ch.permissionsFor(guild.members.me) : null;
    if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
      throw createError('Missing permissions', ErrorTypes.PERMISSION, 'Bot cannot send messages in that channel.');
    }
    const formatData = { user: targetMember.user, guild, member: targetMember };
    const text = formatWelcomeMessage(welcomeConfig.leaveMessage || '{user.tag} has left the server.', formatData);
    const embed = new EmbedBuilder()
      .setTitle(`[Test] ${formatWelcomeMessage(welcomeConfig.leaveEmbed?.title || '👋 Goodbye', formatData)}`)
      .setDescription(text)
      .setColor(welcomeConfig.leaveEmbed?.color || getColor('error'))
      .setThumbnail(targetMember.user.displayAvatarURL())
      .setFooter({ text: formatWelcomeMessage(welcomeConfig.leaveEmbed?.footer || `Goodbye from ${guild.name}!`, formatData) })
      .setTimestamp();
    const msg = await ch.send({ content: welcomeConfig.goodbyePing ? `<@${targetMember.id}>` : undefined, embeds: [embed] });
    return { sent: true, type: 'goodbye', channelId: ch.id, messageId: msg.id };
  }

  const effectiveConfig = channelId ? { ...welcomeConfig, channelId } : welcomeConfig;
  const result = await sendWelcomeMessageForMember(targetMember, effectiveConfig, { isTest: true });
  if (!result.sent) {
    throw createError('Test welcome failed', ErrorTypes.CONFIGURATION, `Could not send test welcome (${result.reason}).`);
  }
  return { ...result, type: 'welcome' };
}

export async function executeModAction(client, guildId, actorUserId, payload = {}) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);
  assertActorCanManageGuild(guild, actorMember);

  const action = String(payload.action || '').toLowerCase();
  const targetUserId = String(payload.targetUserId || '');
  assertSnowflake(targetUserId, 'targetUserId');
  const reason = String(payload.reason || 'Dashboard moderation action').normalize('NFKC').slice(0, 500);

  if (targetUserId === actorUserId) {
    throw createError('Invalid target', ErrorTypes.VALIDATION, 'You cannot moderate yourself.');
  }
  if (targetUserId === guild.ownerId) {
    throw createError('Invalid target', ErrorTypes.PERMISSION, 'You cannot moderate the server owner.');
  }

  const targetUser = await client.users.fetch(targetUserId).catch(() => null);
  if (!targetUser) {
    throw createError('User not found', ErrorTypes.USER_INPUT, 'Target Discord user could not be found.');
  }
  const targetMember = await guild.members.fetch(targetUserId).catch(() => null);

  if (action === 'warn') {
    if (targetMember) {
      ModerationService.assertModerationHierarchy(actorMember, targetMember, 'warn');
    }
    const res = await WarningService.addWarning({
      guildId,
      userId: targetUserId,
      moderatorId: actorUserId,
      reason,
      timestamp: Date.now(),
    });
    const caseId = await logModerationAction({
      client,
      guild,
      event: {
        action: 'User Warned',
        target: `${targetUser.tag} (${targetUser.id})`,
        executor: `${actorMember.user.tag} (${actorMember.id})`,
        reason,
        metadata: { userId: targetUser.id, moderatorId: actorMember.id, warningId: res.id, totalWarns: res.totalCount },
      },
    });
    return { action, caseId, warningId: res.id, totalWarns: res.totalCount };
  }

  if (action === 'timeout') {
    if (!targetMember) {
      throw createError('Member not in server', ErrorTypes.USER_INPUT, 'User must be in the server to timeout.');
    }
    const minutes = Math.min(Math.max(1, Number(payload.durationMinutes) || 10), 40320);
    return await ModerationService.timeoutUser({
      guild,
      member: targetMember,
      moderator: actorMember,
      durationMs: minutes * 60 * 1000,
      reason,
    });
  }

  if (action === 'untimeout') {
    if (!targetMember) {
      throw createError('Member not in server', ErrorTypes.USER_INPUT, 'User must be in the server.');
    }
    return await ModerationService.removeTimeoutUser({
      guild,
      member: targetMember,
      moderator: actorMember,
      reason,
    });
  }

  if (action === 'kick') {
    if (!targetMember) {
      throw createError('Member not in server', ErrorTypes.USER_INPUT, 'User is not in the server.');
    }
    return await ModerationService.kickUser({
      guild,
      member: targetMember,
      moderator: actorMember,
      reason,
    });
  }

  if (action === 'ban') {
    return await ModerationService.banUser({
      guild,
      user: targetUser,
      moderator: actorMember,
      reason,
      deleteDays: Math.min(Math.max(0, Number(payload.deleteDays) || 0), 7),
    });
  }

  if (action === 'unban') {
    return await ModerationService.unbanUser({
      guild,
      userId: targetUserId,
      moderator: actorMember,
      reason,
    });
  }

  throw createError('Unknown moderation action', ErrorTypes.VALIDATION, 'Unsupported moderation action.');
}

export async function deployVerificationPanelAction(client, guildId, actorUserId, payload = {}) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);
  assertActorCanManageGuild(guild, actorMember);

  const currentConfig = await getGuildConfig(client, guildId);
  const channelId = payload.channelId || currentConfig.verification?.channelId;
  const roleId = payload.roleId || currentConfig.verification?.roleId;
  assertSnowflake(channelId, 'channelId');
  assertSnowflake(roleId, 'roleId');

  assertRoleHierarchyForAssignment(guild, actorMember, roleId, { blockDangerous: true });

  const channel = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
  if (!channel || !channel.isTextBased()) {
    throw createError('Invalid channel', ErrorTypes.VALIDATION, 'Verification channel must be a text channel.');
  }
  const perms = channel.permissionsFor(guild.members.me);
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    throw createError('Missing permissions', ErrorTypes.PERMISSION, `Bot cannot send embeds in #${channel.name}.`);
  }

  const messageText = String(payload.message || currentConfig.verification?.message || 'Click the button below to verify your account and gain access to the server.').normalize('NFKC').slice(0, 2000);
  const buttonText = String(payload.buttonText || currentConfig.verification?.buttonText || 'Verify').normalize('NFKC').slice(0, 80);

  const embed = new EmbedBuilder()
    .setTitle('✅ Server Verification')
    .setDescription(messageText)
    .setColor(getColor('success'));

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('verify_user')
      .setLabel(buttonText)
      .setStyle(ButtonStyle.Success)
      .setEmoji('✅')
  );

  const msg = await channel.send({ embeds: [embed], components: [row] });

  await patchGuildConfig(client, guildId, {
    verification: {
      ...(currentConfig.verification || {}),
      enabled: true,
      channelId: channel.id,
      messageId: msg.id,
      roleId,
      message: messageText,
      buttonText,
    },
  });

  return { messageId: msg.id, channelId: channel.id, roleId, url: msg.url };
}

export async function manageCounterAction(client, guildId, actorUserId, payload = {}) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);
  assertActorCanManageGuild(guild, actorMember);

  const action = String(payload.action || 'create');
  const counters = await getServerCounters(client, guildId);

  if (action === 'create') {
    const type = ['members', 'members_only', 'bots'].includes(payload.type) ? payload.type : 'members';
    const channelType = payload.channelType === 'text' ? ChannelType.GuildText : ChannelType.GuildVoice;
    let parentId = null;
    if (payload.categoryId) {
      assertSnowflake(payload.categoryId, 'categoryId');
      const cat = guild.channels.cache.get(payload.categoryId);
      if (cat?.type === ChannelType.GuildCategory) parentId = cat.id;
    }

    const count = await getCounterCount(guild, type);
    const channelName = formatCounterChannelName(type, count ?? guild.memberCount);
    const createdChannel = await guild.channels.create({
      name: channelName,
      type: channelType,
      parent: parentId,
      permissionOverwrites:
        channelType === ChannelType.GuildVoice
          ? [{ id: guild.id, deny: [PermissionFlagsBits.Connect] }]
          : [{ id: guild.id, deny: [PermissionFlagsBits.SendMessages] }],
    });

    const newCounter = {
      id: crypto.randomUUID(),
      type,
      channelId: createdChannel.id,
      guildId,
      createdAt: new Date().toISOString(),
      enabled: true,
    };
    const updated = [...counters, newCounter];
    await saveServerCounters(client, guildId, updated);
    return { counter: newCounter, counters: updated };
  }

  if (action === 'refresh') {
    for (const c of counters) {
      if (c.enabled !== false) await updateCounter(client, guild, c);
    }
    return { refreshed: true, count: counters.length };
  }

  if (action === 'delete') {
    const counterId = String(payload.counterId || '');
    const target = counters.find((c) => c.id === counterId);
    if (!target) {
      throw createError('Counter not found', ErrorTypes.USER_INPUT, 'Server stat counter not found.');
    }
    const ch = guild.channels.cache.get(target.channelId) || (await guild.channels.fetch(target.channelId).catch(() => null));
    if (ch) await ch.delete('Removed from FallenAngel dashboard').catch(() => {});
    const updated = counters.filter((c) => c.id !== counterId);
    await saveServerCounters(client, guildId, updated);
    return { deleted: true, counterId, counters: updated };
  }

  throw createError('Invalid counter action', ErrorTypes.VALIDATION, 'Unsupported counter action.');
}

export async function controlMusicAction(client, guildId, actorUserId, payload = {}) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);
  assertActorCanManageGuild(guild, actorMember);

  const player = getPlayer(client, guildId);
  const guildData = getGuildMusicData(guildId);
  const action = String(payload.action || '');

  if (action === 'volume') {
    const vol = Math.max(0, Math.min(100, Number(payload.volume ?? 75)));
    guildData.volume = vol;
    if (player) player.setVolume(vol);
    await refreshPlayerMessage(client, guildId).catch(() => {});
    return { volume: vol };
  }

  if (!player) {
    throw createError('No active player', ErrorTypes.USER_INPUT, 'No music is currently playing in this server.');
  }

  if (action === 'pause') {
    player.pause(true);
  } else if (action === 'resume') {
    player.pause(false);
  } else if (action === 'skip') {
    if (player.loop === 'track') player.setLoop('none');
    player.stop();
  } else if (action === 'stop') {
    await destroyPlayerSession(client, guildId, player, guildData, { forceDisconnect: true });
  } else if (action === 'shuffle') {
    player.queue.shuffle();
    guildData.shuffle = true;
  } else if (action === 'loop') {
    const next = ['none', 'track', 'queue'].includes(payload.mode) ? payload.mode : 'none';
    guildData.loop = next;
    player.setLoop(next);
  } else {
    throw createError('Invalid music action', ErrorTypes.VALIDATION, 'Unsupported music action.');
  }

  await refreshPlayerMessage(client, guildId).catch(() => {});
  return { ok: true, action };
}

export async function manageTicketFromDashboard(client, guildId, actorUserId, { channelId, action, reason = 'Closed from dashboard' }) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);
  assertActorCanManageGuild(guild, actorMember);
  assertSnowflake(channelId, 'channelId');

  const channel = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
  if (!channel) {
    throw createError('Ticket channel not found', ErrorTypes.USER_INPUT, 'Ticket channel no longer exists.');
  }

  if (action === 'close') {
    const res = await closeTicket(channel, actorMember.user, String(reason).slice(0, 300));
    return { closed: true, ticketData: res.ticketData };
  }
  if (action === 'delete') {
    const ticketData = await deleteTicket(channel, actorMember.user);
    return { deleted: true, ticketData };
  }

  throw createError('Invalid ticket action', ErrorTypes.VALIDATION, 'Action must be close or delete.');
}

export async function manageJtcFromDashboard(client, guildId, actorUserId, payload = {}) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);
  assertActorCanManageGuild(guild, actorMember);

  const current = await getJoinToCreateConfig(client, guildId);
  const updated = {
    ...current,
    enabled: typeof payload.enabled === 'boolean' ? payload.enabled : current.enabled,
    channelNameTemplate: payload.channelNameTemplate ? String(payload.channelNameTemplate).normalize('NFKC').slice(0, 100) : current.channelNameTemplate,
    userLimit: payload.userLimit !== undefined ? Math.max(0, Math.min(99, Number(payload.userLimit) || 0)) : current.userLimit,
    bitrate: payload.bitrate !== undefined ? Math.max(8000, Math.min(384000, Number(payload.bitrate) || 64000)) : current.bitrate,
  };
  if (Array.isArray(payload.triggerChannels)) {
    updated.triggerChannels = payload.triggerChannels.filter((id) => /^\d{17,20}$/.test(id));
  }
  await saveJoinToCreateConfig(client, guildId, updated);
  invalidateGuildCache(guildId, 'jointocreate');
  return updated;
}

export async function updateWelcomeFromDashboard(client, guildId, actorUserId, payload = {}) {
  const { guild, actorMember } = await resolveGuildAndActor(client, guildId, actorUserId);
  assertActorCanManageGuild(guild, actorMember);

  if (Array.isArray(payload.roleIds)) {
    for (const rid of payload.roleIds) {
      assertSnowflake(rid, 'roleId');
      assertRoleHierarchyForAssignment(guild, actorMember, rid, { blockDangerous: true });
    }
  }
  if (Array.isArray(payload.botRoleIds)) {
    for (const rid of payload.botRoleIds) {
      assertSnowflake(rid, 'botRoleId');
      assertRoleHierarchyForAssignment(guild, actorMember, rid, { blockDangerous: true });
    }
  }

  const saved = await saveWelcomeConfig(client, guildId, payload);
  if (!saved) {
    throw createError('Save failed', ErrorTypes.DATABASE, 'Could not save welcome configuration.');
  }
  invalidateGuildCache(guildId, 'welcome');
  return await getWelcomeConfig(client, guildId);
}
