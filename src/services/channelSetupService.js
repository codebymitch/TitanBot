import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
} from 'discord.js';
import { createGameEmbed, disableRows } from '../commands/Fun/modules/gameUtils.js';
import { logger } from '../utils/logger.js';
import { getGuildConfig, updateGuildConfig } from './config/guildConfig.js';
import { updateWelcomeConfig } from '../utils/database.js';
import {
  clearGuildChannelLocks,
  getGuildChannelLocks,
  saveGuildChannelLocks,
} from './channelLockService.js';

export const SETUP_MODULES = {
  activity: {
    key: 'activity',
    label: 'Activity & Mini-Games',
    emoji: '🎯',
    categoryName: '🎯 | Activity Hub',
    summary: '🕹️・Mini-games & 🎲・party-&-trivia',
    privateToStaff: false,
    channels: [
      {
        field: 'gamesChannelId',
        name: '🕹️・Mini-games',
        topic: 'Interactive mini-games: /tictactoe, /connect4, /blackjack, /wordle, /memory, /rps, /guessnumber, /coinflip',
      },
      {
        field: 'partyChannelId',
        name: '🎲・party-&-trivia',
        topic: 'Party & trivia fun: /trivia, /fight, /roll',
      },
    ],
  },
  economy: {
    key: 'economy',
    label: 'Economy & Crime',
    emoji: '💸',
    categoryName: '💸 | Economy',
    summary: '🏦・Bank & 🦹・Crime',
    privateToStaff: false,
    channels: [
      {
        field: 'economyChannelId',
        name: '🏦・Bank',
        topic: 'Economy & Banking: /balance, /work, /daily, /deposit, /withdraw, /shop, /buy, /pay, /fish, /mine, /beg',
      },
      {
        field: 'crimeChannelId',
        name: '🦹・Crime',
        topic: 'Crime & High-Risk: /crime, /rob, /gamble, /slut',
      },
    ],
  },
  events: {
    key: 'events',
    label: 'Events & Giveaways',
    emoji: '🎉',
    categoryName: '🎉 | Events',
    summary: '📣・events & ✨・giveaways',
    privateToStaff: false,
    channels: [
      {
        field: 'eventsChannelId',
        name: '📣・events',
        topic: 'Community events, polls & timers: /poll, /countdown',
      },
      {
        field: 'giveawaysChannelId',
        name: '✨・giveaways',
        topic: 'Server giveaways: /gcreate, /gend, /gdelete, /greroll',
      },
    ],
  },
  tickets: {
    key: 'tickets',
    label: 'Moderation & Tickets',
    emoji: '🎫',
    categoryName: '🎫 | Tickets',
    summary: '🎫・support_ticket & 🔨・commands (staff-only)',
    privateToStaff: false,
    channels: [
      {
        field: 'ticketChannelId',
        name: '🎫・support_ticket',
        topic: 'Support ticket panel & help requests (/ticket setup)',
        staffOnly: false,
      },
      {
        field: 'staffChannelId',
        name: '🔨・commands',
        topic: 'Private staff & moderation command room + Fallen Angel Quick-Start Guide',
        staffOnly: true,
      },
    ],
  },
  logs: {
    key: 'logs',
    label: 'Audit Logs (Private)',
    emoji: '📜',
    categoryName: '📜 | Server Logs',
    summary: '📋・mod-logs & 📥・member-logs (admin/mod only)',
    privateToStaff: true,
    channels: [
      {
        field: 'modLogsChannelId',
        name: '📋・mod-logs',
        topic: 'Private moderation & audit logs',
        staffOnly: true,
      },
      {
        field: 'memberLogsChannelId',
        name: '📥・member-logs',
        topic: 'Private member join & leave logs',
        staffOnly: true,
      },
    ],
  },
};

export const ALL_MODULE_KEYS = Object.keys(SETUP_MODULES);

function hasManageChannelsPermission(guild) {
  const botMember = guild?.members?.me;
  if (!botMember) return false;
  return botMember.permissions.has(PermissionFlagsBits.ManageChannels);
}

function buildStaffPermissionOverwrites(guild, guildConfig, clientId) {
  const overwrites = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionFlagsBits.ViewChannel],
    },
  ];

  const botId = clientId || guild.members.me?.id;
  if (botId) {
    overwrites.push({
      id: botId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    });
  }

  const staffRoleIds = new Set();
  if (guildConfig?.modRole) staffRoleIds.add(guildConfig.modRole);
  if (guildConfig?.adminRole) staffRoleIds.add(guildConfig.adminRole);

  for (const role of guild.roles.cache.values()) {
    if (role.id === guild.roles.everyone.id) continue;
    if (
      role.permissions.has(PermissionFlagsBits.Administrator) ||
      role.permissions.has(PermissionFlagsBits.ManageGuild)
    ) {
      staffRoleIds.add(role.id);
    }
  }

  for (const roleId of staffRoleIds) {
    if (guild.roles.cache.has(roleId)) {
      overwrites.push({
        id: roleId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      });
    }
  }

  return overwrites;
}

async function resolveExistingChannel(guild, channelId) {
  if (!channelId || !guild) return null;
  const cached = guild.channels.cache.get(channelId);
  if (cached) return cached;
  return await guild.channels.fetch(channelId).catch(() => null);
}

async function safeDeleteChannel(channel, reason) {
  if (!channel || typeof channel.delete !== 'function') return false;
  try {
    await channel.delete(reason);
    return true;
  } catch (error) {
    logger.debug(`Could not delete channel ${channel.id}: ${error?.message || error}`);
    return false;
  }
}

export async function buildSelectedModules(guild, client, selectedKeys = ALL_MODULE_KEYS) {
  if (!guild) {
    return { success: false, reason: 'no_guild', message: 'This command must be run inside a server.' };
  }

  if (!hasManageChannelsPermission(guild)) {
    return {
      success: false,
      reason: 'missing_permissions',
      message: 'I need the **Manage Channels** permission to create categories and channels.',
    };
  }

  const validKeys = selectedKeys.filter((k) => Boolean(SETUP_MODULES[k]));
  if (validKeys.length === 0) {
    return {
      success: false,
      reason: 'empty_selection',
      message: 'Please select at least one setup module before building.',
    };
  }

  const existingLocks = (await getGuildChannelLocks(client, guild.id)) || {};
  const guildConfig = await getGuildConfig(client, guild.id);
  const staffOverwrites = buildStaffPermissionOverwrites(guild, guildConfig, client?.user?.id);

  const createdIds = {
    categories: { ...(existingLocks.createdIds?.categories || {}) },
    channels: { ...(existingLocks.createdIds?.channels || {}) },
  };

  const nextLocks = {
    categoryId: existingLocks.categoryId || null,
    economyChannelId: existingLocks.economyChannelId || null,
    crimeChannelId: existingLocks.crimeChannelId || null,
    gamesChannelId: existingLocks.gamesChannelId || null,
    partyChannelId: existingLocks.partyChannelId || null,
    eventsChannelId: existingLocks.eventsChannelId || null,
    giveawaysChannelId: existingLocks.giveawaysChannelId || null,
    ticketChannelId: existingLocks.ticketChannelId || null,
    staffChannelId: existingLocks.staffChannelId || null,
    modLogsChannelId: existingLocks.modLogsChannelId || null,
    memberLogsChannelId: existingLocks.memberLogsChannelId || null,
    createdIds,
    enforceChannels: existingLocks.enforceChannels ?? true,
  };

  const builtModules = [];

  for (const key of validKeys) {
    const mod = SETUP_MODULES[key];
    let category = await resolveExistingChannel(guild, createdIds.categories[key]);

    if (!category || category.type !== ChannelType.GuildCategory) {
      category =
        guild.channels.cache.find(
          (ch) => ch.type === ChannelType.GuildCategory && ch.name === mod.categoryName,
        ) ||
        (await guild.channels.create({
          name: mod.categoryName,
          type: ChannelType.GuildCategory,
          permissionOverwrites: mod.privateToStaff ? staffOverwrites : undefined,
          reason: `FallenAngel Modular Setup (${mod.label})`,
        }));
    }

    createdIds.categories[key] = category.id;
    if (key === 'activity') {
      nextLocks.categoryId = category.id;
    }

    const moduleChannels = [];

    for (const chDef of mod.channels) {
      let channel = await resolveExistingChannel(guild, nextLocks[chDef.field]);
      if (!channel) {
        channel = await guild.channels.create({
          name: chDef.name,
          type: ChannelType.GuildText,
          parent: category.id,
          topic: chDef.topic,
          permissionOverwrites: chDef.staffOnly || mod.privateToStaff ? staffOverwrites : undefined,
          reason: `FallenAngel Modular Setup (${mod.label})`,
        });
      }

      nextLocks[chDef.field] = channel.id;
      createdIds.channels[chDef.field] = channel.id;
      moduleChannels.push(channel.id);
    }

    builtModules.push({ key, label: mod.label, categoryId: category.id, channelIds: moduleChannels });
  }

  // Wire Audit & Member Logs automatically if logs module was built
  if (validKeys.includes('logs') && nextLocks.modLogsChannelId) {
    try {
      await updateGuildConfig(client, guild.id, {
        logging: {
          enabled: true,
          channels: {
            audit: nextLocks.modLogsChannelId,
          },
        },
      });
    } catch (error) {
      logger.warn(`Failed to wire audit log channel for guild ${guild.id}:`, error?.message || error);
    }

    if (nextLocks.memberLogsChannelId) {
      try {
        await updateWelcomeConfig(client, guild.id, {
          joinLogs: { enabled: true, channelId: nextLocks.memberLogsChannelId },
          leaveLogs: { enabled: true, channelId: nextLocks.memberLogsChannelId },
        });
      } catch (error) {
        logger.warn(`Failed to wire member log channel for guild ${guild.id}:`, error?.message || error);
      }
    }
  }

  const savedLocks = await saveGuildChannelLocks(client, guild.id, nextLocks);

  return {
    success: true,
    locks: savedLocks,
    builtModules,
  };
}

export async function removeGuildSetup(guild, client, { deleteChannels = false } = {}) {
  const existing = await getGuildChannelLocks(client, guild.id);
  let deletedCount = 0;

  if (deleteChannels && existing) {
    if (!hasManageChannelsPermission(guild)) {
      return {
        success: false,
        reason: 'missing_permissions',
        message: 'I need the **Manage Channels** permission to delete generated channels.',
      };
    }

    const reason = 'FallenAngel /setup remove cleanup';
    const channelIds = new Set([
      existing.economyChannelId,
      existing.crimeChannelId,
      existing.gamesChannelId,
      existing.partyChannelId,
      existing.eventsChannelId,
      existing.giveawaysChannelId,
      existing.ticketChannelId,
      existing.staffChannelId,
      existing.modLogsChannelId,
      existing.memberLogsChannelId,
      ...Object.values(existing.createdIds?.channels || {}),
    ].filter(Boolean));

    for (const channelId of channelIds) {
      const ch = await resolveExistingChannel(guild, channelId);
      if (ch && (await safeDeleteChannel(ch, reason))) {
        deletedCount += 1;
      }
    }

    const categoryIds = new Set([
      existing.categoryId,
      ...Object.values(existing.createdIds?.categories || {}),
    ].filter(Boolean));

    for (const categoryId of categoryIds) {
      const cat = await resolveExistingChannel(guild, categoryId);
      if (cat && cat.type === ChannelType.GuildCategory) {
        const refreshed = guild.channels.cache.filter((ch) => ch.parentId === cat.id);
        if (refreshed.size === 0 && (await safeDeleteChannel(cat, reason))) {
          deletedCount += 1;
        }
      }
    }
  }

  await clearGuildChannelLocks(client, guild.id);

  return {
    success: true,
    hadConfig: Boolean(existing),
    deletedCount,
    deletedChannels: deleteChannels,
  };
}

export function buildQuickStartGuideEmbed(locks) {
  const fields = [];

  if (locks.gamesChannelId || locks.partyChannelId) {
    const lines = [];
    if (locks.gamesChannelId) {
      lines.push(
        `<#${locks.gamesChannelId}> — \`/tictactoe\`, \`/connect4\`, \`/blackjack\`, \`/wordle\`, \`/memory\`, \`/rps\`, \`/guessnumber\`, \`/coinflip\``,
      );
    }
    if (locks.partyChannelId) {
      lines.push(`<#${locks.partyChannelId}> — \`/trivia\`, \`/fight\`, \`/roll\``);
    }
    fields.push({ name: '🎯 Activity & Mini-Games', value: lines.join('\n'), inline: false });
  }

  if (locks.economyChannelId || locks.crimeChannelId) {
    const lines = [];
    if (locks.economyChannelId) {
      lines.push(
        `<#${locks.economyChannelId}> — \`/balance\`, \`/work\`, \`/daily\`, \`/deposit\`, \`/withdraw\`, \`/shop\`, \`/buy\`, \`/pay\`, \`/fish\`, \`/mine\`, \`/beg\``,
      );
    }
    if (locks.crimeChannelId) {
      lines.push(`<#${locks.crimeChannelId}> — \`/crime\`, \`/rob\`, \`/gamble\`, \`/slut\``);
    }
    fields.push({ name: '💸 Economy & Crime', value: lines.join('\n'), inline: false });
  }

  if (locks.eventsChannelId || locks.giveawaysChannelId) {
    const lines = [];
    if (locks.eventsChannelId) lines.push(`<#${locks.eventsChannelId}> — \`/poll\`, \`/countdown\``);
    if (locks.giveawaysChannelId) {
      lines.push(`<#${locks.giveawaysChannelId}> — \`/gcreate\`, \`/gend\`, \`/gdelete\`, \`/greroll\``);
    }
    fields.push({ name: '🎉 Events & Giveaways', value: lines.join('\n'), inline: false });
  }

  if (locks.ticketChannelId || locks.staffChannelId || locks.modLogsChannelId || locks.memberLogsChannelId) {
    const lines = [];
    if (locks.ticketChannelId) lines.push(`<#${locks.ticketChannelId}> — Run \`/ticket setup\` here to post your ticket panel.`);
    if (locks.staffChannelId) lines.push(`<#${locks.staffChannelId}> — Private staff/mod commands room.`);
    if (locks.modLogsChannelId) lines.push(`<#${locks.modLogsChannelId}> — Automatic moderation & audit logs.`);
    if (locks.memberLogsChannelId) lines.push(`<#${locks.memberLogsChannelId}> — Automatic member join & leave logs.`);
    fields.push({ name: '🛡️ Moderation, Tickets & Logs', value: lines.join('\n'), inline: false });
  }

  fields.push(
    {
      name: '🔒 Channel Locks',
      value: [
        'Channel locks keep commands inside their matching channels (users get a private message redirecting them if they use the wrong channel).',
        'Toggle anytime with `/setup locks enabled:false` or `/setup locks enabled:true`.',
      ].join('\n'),
      inline: false,
    },
    {
      name: '🎭 Roles, Permissions & Auto-Role',
      value: [
        '• `/role create` — Create roles with hex color, hoist, and presets (`Administrator`, `Moderator`, `Event Host`, `Member`).',
        '• `/role permissions` — Grant or revoke permissions on any existing role.',
        '• `/role give` & `/role remove` — Assign or remove roles on members.',
        '• `/role autorole` — Auto-assign a starter role to new members (or bots) on join.',
      ].join('\n'),
      inline: false,
    },
    {
      name: '✨ Keeping It Simple for Members',
      value: 'Members only see the channels for playing & economy, can run `/help` to browse commands, and admins can hide/disable unused modules anytime via `/commands dashboard`.',
      inline: false,
    },
  );

  return createGameEmbed({
    title: '📖 Fallen Angel — Admin Quick-Start Guide',
    description: 'Your server setup is complete! Here is a quick overview of where commands live and how to manage your server.',
    color: 'primary',
    fields,
    footer: 'Need to clean up or change modules? Run /setup wizard or /setup remove.',
  });
}

export async function postQuickStartGuide(guild, locks) {
  if (!guild || !locks) return null;
  const botMember = guild.members?.me;
  if (!botMember) return null;

  const candidates = [
    locks.staffChannelId ? await resolveExistingChannel(guild, locks.staffChannelId) : null,
    guild.systemChannel,
  ].filter(Boolean);

  for (const ch of candidates) {
    if (!ch.isTextBased?.()) continue;
    const perms = ch.permissionsFor(botMember);
    if (perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      try {
        await ch.send({ embeds: [buildQuickStartGuideEmbed(locks)] });
        return ch.id;
      } catch (error) {
        logger.debug(`Could not post Quick-Start Guide in ${ch.id}:`, error?.message || error);
      }
    }
  }
  return null;
}

function buildWizardEmbed(guild, selectedKeys) {
  const selectedSet = new Set(selectedKeys);
  const fields = ALL_MODULE_KEYS.map((key) => {
    const mod = SETUP_MODULES[key];
    const active = selectedSet.has(key);
    return {
      name: `${active ? '✅' : '⬜'} ${mod.emoji} ${mod.label}`,
      value: `Category: **${mod.categoryName}**\nChannels: ${mod.summary}`,
      inline: false,
    };
  });

  return createGameEmbed({
    title: `🛠️ Fallen Angel Setup Wizard — ${guild.name}`,
    description: [
      'Choose which categories and channels Fallen Angel should create for your server.',
      '**Already have some channels?** Uncheck those modules in the menu below before clicking **Build Selected Setup**.',
    ].join('\n\n'),
    color: 'primary',
    fields,
    footer: 'Wizard expires after 5 minutes of inactivity.',
  });
}

function buildWizardComponents(selectedKeys, disabled = false) {
  const selectedSet = new Set(selectedKeys);

  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId('setup_wizard_select')
    .setPlaceholder('Toggle modules to include in your server setup...')
    .setMinValues(1)
    .setMaxValues(ALL_MODULE_KEYS.length)
    .setDisabled(disabled)
    .addOptions(
      ALL_MODULE_KEYS.map((key) => {
        const mod = SETUP_MODULES[key];
        return {
          label: mod.label,
          description: mod.summary.slice(0, 100),
          value: key,
          emoji: mod.emoji,
          default: selectedSet.has(key),
        };
      }),
    );

  const buttonRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('setup_wizard_build')
      .setLabel(`Build Selected Setup (${selectedKeys.length})`)
      .setEmoji('🚀')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled || selectedKeys.length === 0),
    new ButtonBuilder()
      .setCustomId('setup_wizard_all')
      .setLabel('Select All')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled || selectedKeys.length === ALL_MODULE_KEYS.length),
    new ButtonBuilder()
      .setCustomId('setup_wizard_cancel')
      .setLabel('Cancel')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
  );

  return [new ActionRowBuilder().addComponents(selectMenu), buttonRow];
}

export async function runInteractiveSetupWizard({ guild, client, interaction = null, messageTarget = null }) {
  if (!hasManageChannelsPermission(guild)) {
    const missingMsg = {
      embeds: [
        createGameEmbed({
          title: '⚠️ Missing Permissions',
          description: 'I need the **Manage Channels** permission to create categories and channels.',
          color: 'warning',
        }),
      ],
    };
    if (interaction) {
      await interaction.editReply(missingMsg);
    } else if (messageTarget) {
      await messageTarget.send(missingMsg).catch(() => {});
    }
    return;
  }

  let selectedKeys = [...ALL_MODULE_KEYS];
  let finished = false;
  let wizardMessage = null;

  const initialPayload = {
    embeds: [buildWizardEmbed(guild, selectedKeys)],
    components: buildWizardComponents(selectedKeys, false),
  };

  if (interaction) {
    wizardMessage = await interaction.editReply(initialPayload);
    if (!wizardMessage?.createMessageComponentCollector && typeof interaction.fetchReply === 'function') {
      wizardMessage = await interaction.fetchReply().catch(() => null);
    }
  } else if (messageTarget) {
    wizardMessage = await messageTarget.send(initialPayload).catch(() => null);
  }

  if (!wizardMessage?.createMessageComponentCollector) {
    return;
  }

  const collector = wizardMessage.createMessageComponentCollector({
    filter: (i) => i.customId.startsWith('setup_wizard_'),
    idle: 300_000,
    time: 600_000,
  });

  collector.on('collect', async (i) => {
    try {
      if (finished) return;

      // Verify admin permissions inside the guild (works even if wizard was sent to owner DM)
      const member = await guild.members.fetch(i.user.id).catch(() => null);
      const isAdmin =
        i.user.id === guild.ownerId ||
        Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator)) ||
        Boolean(member?.permissions?.has(PermissionFlagsBits.ManageGuild));

      if (!isAdmin) {
        await i.reply({
          content: 'Only server administrators can configure the Fallen Angel setup wizard.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (i.customId === 'setup_wizard_select') {
        selectedKeys = ALL_MODULE_KEYS.filter((k) => i.values.includes(k));
        await i.update({
          embeds: [buildWizardEmbed(guild, selectedKeys)],
          components: buildWizardComponents(selectedKeys, false),
        });
        return;
      }

      if (i.customId === 'setup_wizard_all') {
        selectedKeys = [...ALL_MODULE_KEYS];
        await i.update({
          embeds: [buildWizardEmbed(guild, selectedKeys)],
          components: buildWizardComponents(selectedKeys, false),
        });
        return;
      }

      if (i.customId === 'setup_wizard_cancel') {
        finished = true;
        await i.update({
          embeds: [
            createGameEmbed({
              title: 'Setup Wizard Cancelled',
              description: 'No categories or channels were created. Run `/setup wizard` anytime to start again.',
              color: 'secondary',
            }),
          ],
          components: disableRows(buildWizardComponents(selectedKeys, true)),
        });
        collector.stop('cancelled');
        return;
      }

      if (i.customId === 'setup_wizard_build') {
        finished = true;
        await i.deferUpdate();

        const buildResult = await buildSelectedModules(guild, client, selectedKeys);
        if (!buildResult.success) {
          await i.editReply({
            embeds: [
              createGameEmbed({
                title: '❌ Setup Failed',
                description: buildResult.message || 'Could not complete server setup.',
                color: 'error',
              }),
            ],
            components: disableRows(buildWizardComponents(selectedKeys, true)),
          });
          collector.stop('failed');
          return;
        }

        const guideChannelId = await postQuickStartGuide(guild, buildResult.locks);
        const summaryFields = buildResult.builtModules.map((mod) => ({
          name: `✅ ${mod.label}`,
          value: mod.channelIds.map((id) => `<#${id}>`).join(' · '),
          inline: false,
        }));

        if (guideChannelId) {
          summaryFields.push({
            name: '📖 Admin Quick-Start Guide',
            value: `Posted in <#${guideChannelId}>!`,
            inline: false,
          });
        }

        await i.editReply({
          embeds: [
            createGameEmbed({
              title: '✅ Server Setup Complete',
              description: 'Selected categories and channels have been created and saved to PostgreSQL with channel locks enabled.',
              color: 'success',
              fields: summaryFields,
            }),
          ],
          components: disableRows(buildWizardComponents(selectedKeys, true)),
        });

        // If staff channel was not created (tickets module skipped), also attach the Quick-Start Guide as an ephemeral follow-up
        if (!guideChannelId) {
          await i.followUp({
            embeds: [buildQuickStartGuideEmbed(buildResult.locks)],
            flags: MessageFlags.Ephemeral,
          }).catch(() => {});
        }

        collector.stop('built');
      }
    } catch (error) {
      logger.error('Error in setup wizard collector:', error);
    }
  });

  collector.on('end', async () => {
    if (!finished) {
      try {
        await wizardMessage.edit({
          components: disableRows(buildWizardComponents(selectedKeys, true)),
        });
      } catch {
        // Ignore if message was deleted or interaction expired
      }
    }
    collector.removeAllListeners();
  });
}

export async function findGuildWizardDestination(guild) {
  if (!guild) return null;
  const botMember = guild.members?.me;

  if (botMember) {
    const candidates = [
      guild.systemChannel,
      ...guild.channels.cache
        .filter((ch) => ch.type === ChannelType.GuildText)
        .values(),
    ].filter(Boolean);

    for (const ch of candidates) {
      const perms = ch.permissionsFor(botMember);
      if (perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        return ch;
      }
    }
  }

  try {
    const owner = await guild.fetchOwner();
    return owner || null;
  } catch {
    return null;
  }
}
