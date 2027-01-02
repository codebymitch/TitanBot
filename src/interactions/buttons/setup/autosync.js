import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { createGameEmbed } from '../../../commands/Fun/modules/gameUtils.js';
import {
  activeSetupLocks,
  ALL_CATEGORY_MODULE_KEYS,
  ALL_CUSTOMIZER_ROLE_KEYS,
  ALL_MODULE_KEYS,
  buildMinimalistOwnerCompletionEmbed,
  buildQuickStartGuideEmbed,
  buildRoleAnnouncementEmbed,
  buildSelectedModules,
  buildSetupBannerAttachment,
  buildSetupCustomizerPayload,
  buildWizardComponents,
  buildWizardEmbed,
  cleanupPreviousSetupMessage,
  CURRENT_SETUP_HASH,
  CURRENT_SETUP_VERSION,
  getDefaultSetupCustomizerState,
  getSetupCustomizerState,
  hasManageChannelsPermission,
  hydrateCustomizerStateFromMessage,
  parseWizardStateFromMessage,
  postSetupAnnouncements,
  removeGuildSetup,
  resolveGuildFromWizardInteraction,
  runInteractiveSetupWizard,
  setSetupCustomizerState,
  SETUP_MODULES,
  syncGuildSetup,
} from '../../../services/channelSetupService.js';
import { getGuildChannelLocks, saveGuildChannelLocks } from '../../../services/channelLockService.js';
import { logger } from '../../../utils/logger.js';

async function authorizeSetupInteraction(interaction, client, explicitGuildId = null) {
  const guild = await resolveGuildFromWizardInteraction(interaction, client, explicitGuildId);
  if (!guild) {
    return { ok: false, reason: 'no_guild', guild: null };
  }

  if (interaction.user.id === guild.ownerId) {
    return { ok: true, reason: 'ok', guild };
  }

  if (interaction.guildId === guild.id && interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return { ok: true, reason: 'ok', guild };
  }

  const member =
    guild.members.cache.get(interaction.user.id) ||
    (await guild.members.fetch(interaction.user.id).catch(() => null));
  const isAuthorized = Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));

  return { ok: isAuthorized, reason: isAuthorized ? 'ok' : 'forbidden', guild };
}

const customizeHandler = {
  name: 'autosync_customize',
  async execute(interaction, client, args) {
    try {
      await interaction.deferUpdate().catch(() => null);

      const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
      if (!auth.guild) {
        await interaction.followUp({
          content: 'Could not resolve that server. Please run `/setup wizard` directly inside your server.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      if (!auth.ok) {
        await interaction.followUp({
          content: 'Only the **Server Owner** or an **Administrator** can customize setup.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const owner = !interaction.guild ? interaction.user : null;
      const dmChannel = interaction.channel || (await interaction.user.createDM().catch(() => null));
      await interaction.message?.delete?.().catch(() => null);

      if (owner || dmChannel) {
        await runInteractiveSetupWizard({
          guild: auth.guild,
          client,
          owner: !interaction.guild ? owner : null,
          messageTarget: interaction.guild ? dmChannel : null,
          isOwnerDm: !interaction.guild,
        });
      }
    } catch (error) {
      logger.warn('Error in autosync_customize button:', error?.message || error);
    }
  },
};

const removeHandler = {
  name: 'autosync_remove',
  async execute(interaction, client, args) {
    try {
      await interaction.deferUpdate().catch(() => null);

      const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
      if (!auth.guild) {
        await interaction.followUp({
          content: 'Could not resolve that server. Run `/setup remove` inside the server.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      if (!auth.ok) {
        await interaction.followUp({
          content: 'Only the **Server Owner** or an **Administrator** can unlink setup.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const result = await removeGuildSetup(auth.guild, client, { deleteChannels: false, deleteRoles: false });
      await interaction.message?.delete?.().catch(() => null);

      if (interaction.channel) {
        const msg = await interaction.channel.send({
          embeds: [
            createGameEmbed({
              title: result?.success ? '🧹 Setup Unlinked' : '⚠️ Cleanup Incomplete',
              description: result?.success
                ? `Unlinked Fallen Angel setup for **${auth.guild.name}** in PostgreSQL. All Discord channels & roles were left intact.\n\nRun \`/setup wizard\` anytime to set up again.`
                : result?.message || 'Could not unlink setup.',
              color: result?.success ? 'info' : 'warning',
            }),
          ],
        }).catch(() => null);
        if (msg) {
          setTimeout(() => msg.delete().catch(() => null), 15_000).unref();
        }
      }
    } catch (error) {
      logger.warn('Error in autosync_remove button:', error?.message || error);
    }
  },
};

const dismissHandler = {
  name: 'autosync_dismiss',
  async execute(interaction, client, args) {
    try {
      await interaction.deferUpdate().catch(() => null);
      const guildId = args?.[0];
      if (guildId) {
        const locks = await getGuildChannelLocks(client, guildId).catch(() => null);
        if (locks) {
          await saveGuildChannelLocks(client, guildId, {
            ...locks,
            lastSetupDmId: null,
            lastSetupChannelId: null,
          }).catch(() => null);
        }
      }
      await interaction.message?.delete?.().catch(async () => {
        await interaction.deleteReply().catch(() => null);
      });
    } catch (error) {
      logger.debug('Error dismissing auto-sync DM:', error?.message || error);
    }
  },
};

const syncApplyHandler = {
  name: 'sync_apply',
  async execute(interaction, client, args) {
    try {
      await interaction.deferUpdate().catch(() => null);
      const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
      if (!auth.guild) {
        await interaction.followUp({
          content: 'Could not resolve that server. Please run `/setup sync` inside your server.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      if (!auth.ok) {
        await interaction.followUp({
          content: 'Only the **Server Owner** or an **Administrator** can apply server sync.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const guild = auth.guild;
      const {
        applySelectedSyncPlan,
        inspectGuildSyncDiff,
        loadPendingSyncPlan,
      } = await import('../../../services/channelSetupService.js');

      let plan = await loadPendingSyncPlan(client, guild.id);
      if (!plan) {
        const diff = await inspectGuildSyncDiff(guild, client);
        plan = {
          guildId: guild.id,
          selectedChannelKeys: diff.missingItems.map((i) => i.key),
          selectedPanelKeys: diff.panelItems.filter((p) => !p.posted).map((p) => p.key),
        };
      }

      const result = await applySelectedSyncPlan(guild, client, plan);
      if (!result?.success) {
        await interaction.followUp({
          embeds: [
            createGameEmbed({
              title: '❌ Sync Failed',
              description: result?.message || 'Could not apply selected sync changes.',
              color: 0xEF4444,
            }),
          ],
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      await saveGuildChannelLocks(client, guild.id, {
        ...(result.locks || {}),
        lastSyncedVersion: CURRENT_SETUP_VERSION,
        lastNotifiedSetupHash: CURRENT_SETUP_HASH,
        lastSetupDmId: null,
        lastSetupChannelId: null,
      }).catch(() => null);

      const isDmMessage = !interaction.guild;
      if (isDmMessage) {
        await postSetupAnnouncements(guild, result.locks, result.roleSetupResult, {
          communityResult: result.communityResult,
        }).catch(() => null);
      }

      const formatStatus = (st) => (st === 'unchanged' ? 'unchanged (skipped)' : st);
      const createdLines = (result.createdItems || []).length > 0
        ? result.createdItems.slice(0, 15).map((item) => `• ${item}`).join('\n')
        : '• All selected existing channels & categories were linked cleanly without duplicating anything.';

      const panelStatus = [];
      if (result.panelReport?.rules) panelStatus.push(`• **Server Rules:** ${formatStatus(result.panelReport.rules)}`);
      if (result.panelReport?.reactionRoles) panelStatus.push(`• **Reaction Roles:** ${formatStatus(result.panelReport.reactionRoles)}`);
      if (result.panelReport?.birthdayPanel) panelStatus.push(`• **Birthday Registry:** ${formatStatus(result.panelReport.birthdayPanel)}`);
      if (result.panelReport?.levelGuide) panelStatus.push(`• **Level Tiers Guide:** ${formatStatus(result.panelReport.levelGuide)}`);
      if (result.panelReport?.ticketPanel) panelStatus.push(`• **Ticket Panel:** ${formatStatus(result.panelReport.ticketPanel)}`);
      if (result.panelReport?.activityInfo) panelStatus.push(`• **Activity Info:** ${formatStatus(result.panelReport.activityInfo)}`);
      if (result.panelReport?.economyInfo) panelStatus.push(`• **Economy Info & Most Wanted:** ${formatStatus(result.panelReport.economyInfo)}`);

      const summaryEmbed = isDmMessage
        ? buildMinimalistOwnerCompletionEmbed(guild, result.locks)
        : createGameEmbed({
            title: `✅ Sync Applied — ${guild.name}`,
            description: `Approved channels and panels were synced cleanly to Setup **v${CURRENT_SETUP_VERSION}**.`,
            color: 0x10B981,
            fields: [
              { name: '📂 Channels & Roles', value: createdLines.slice(0, 1024), inline: false },
              ...(panelStatus.length > 0
                ? [{ name: '📌 Panels & Guides (Smart Diff)', value: panelStatus.join('\n').slice(0, 1024), inline: false }]
                : []),
            ],
          });

      const deleted = isDmMessage ? false : await interaction.message?.delete?.().then(() => true).catch(() => false);
      if (deleted && interaction.channel) {
        const sentSummary = await interaction.channel.send({ embeds: [summaryEmbed] }).catch(() => null);
        if (sentSummary && interaction.guild) {
          setTimeout(() => sentSummary.delete().catch(() => null), 15_000).unref();
        }
      } else {
        await interaction.editReply({ embeds: [summaryEmbed], components: [] }).catch(async () => {
          await interaction.followUp({ embeds: [summaryEmbed], flags: MessageFlags.Ephemeral }).catch(() => null);
        });
      }
    } catch (error) {
      logger.warn('Error in sync_apply button:', error?.message || error);
    }
  },
};

const syncSkipHandler = {
  name: 'sync_skip',
  async execute(interaction, client, args) {
    try {
      await interaction.deferUpdate().catch(() => null);
      const guildId = args?.[0] || interaction.guildId;
      if (guildId) {
        const locks = await getGuildChannelLocks(client, guildId).catch(() => null);
        if (locks) {
          await saveGuildChannelLocks(client, guildId, {
            ...locks,
            lastSyncedVersion: CURRENT_SETUP_VERSION,
            lastNotifiedSetupHash: CURRENT_SETUP_HASH,
            lastSetupDmId: null,
            lastSetupChannelId: null,
          }).catch(() => null);
        }
      }

      const deleted = await interaction.message?.delete?.().then(() => true).catch(() => false);
      if (!deleted) {
        await interaction.editReply({
          embeds: [
            createGameEmbed({
              title: '⏭️ Sync Skipped',
              description: 'Kept your current server layout unchanged. Run `/setup sync` anytime if you want to sync later.',
              color: 0x06B6D4,
            }),
          ],
          components: [],
        }).catch(() => null);
      }
    } catch (error) {
      logger.debug('Error in sync_skip button:', error?.message || error);
    }
  },
};

const syncCancelHandler = {
  name: 'sync_cancel',
  async execute(interaction, client, args) {
    try {
      await interaction.deferUpdate().catch(() => null);
      const guildId = args?.[0] || interaction.guildId;
      if (guildId) {
        const locks = await getGuildChannelLocks(client, guildId).catch(() => null);
        if (locks) {
          await saveGuildChannelLocks(client, guildId, {
            ...locks,
            lastSetupDmId: null,
            lastSetupChannelId: null,
          }).catch(() => null);
        }
      }
      const deleted = await interaction.message?.delete?.().then(() => true).catch(() => false);
      if (!deleted) {
        await interaction.deleteReply().catch(async () => {
          await interaction.editReply({
            embeds: [
              createGameEmbed({
                title: 'Sync Dismissed',
                description: 'No channels or panels were modified.',
                color: 0xF59E0B,
              }),
            ],
            components: [],
          }).catch(() => null);
        });
      }
    } catch (error) {
      logger.debug('Error in sync_cancel button:', error?.message || error);
    }
  },
};

const setupOpenWizardHandler = {
  name: 'setup_open_wizard',
  async execute(interaction, client, args) {
    try {
      const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
      if (!auth.guild) {
        await interaction.reply({
          content: 'Could not resolve that server. Please run `/setup wizard` directly inside your server.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      if (!auth.ok) {
        await interaction.reply({
          content: 'Only the **Server Owner** or an **Administrator** can open the Fallen Angel setup wizard.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await runInteractiveSetupWizard({
        guild: auth.guild,
        client,
        interaction,
        isOwnerDm: !interaction.guild,
      });
    } catch (error) {
      logger.warn('Error in setup_open_wizard button:', error?.message || error);
    }
  },
};

async function handleSetupCustomizeButton(interaction, client, args) {
  try {
    const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
    if (!auth.guild) {
      await interaction.reply({
        content: 'Could not resolve that server. Please run `/setup wizard` directly inside your server.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }

    if (!auth.ok) {
      await interaction.reply({
        content: 'Only the **Server Owner** or an **Administrator** can open the Fallen Angel setup wizard.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }

    const isOwnerDm = !interaction.guild;
    if (!hasManageChannelsPermission(auth.guild)) {
      const missingPayload = {
        embeds: [
          createGameEmbed({
            title: '⚠️ Missing Permissions',
            description: 'I need the **Manage Channels** permission to create categories and channels.',
            color: 'warning',
          }),
        ],
        ...(isOwnerDm ? { components: [] } : { flags: MessageFlags.Ephemeral }),
      };
      if (isOwnerDm) {
        await interaction.update(missingPayload).catch(() => null);
      } else {
        await interaction.reply(missingPayload).catch(() => null);
      }
      return;
    }

    if (isOwnerDm) {
      await interaction.deferUpdate().catch(() => null);
      const locks = await getGuildChannelLocks(client, auth.guild.id).catch(() => null);
      const isSyncMode = Boolean(locks?.lastSyncedVersion || locks?.createdChannelIds?.length);
      const state = await getSetupCustomizerState(client, auth.guild);
      const customizerPayload = await buildSetupCustomizerPayload(auth.guild, state, {
        isOwnerDm: true,
        isSyncMode,
      });
      await interaction.editReply({
        attachments: [],
        ...customizerPayload,
      }).catch(() => null);
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await runInteractiveSetupWizard({
      guild: auth.guild,
      client,
      interaction,
      isOwnerDm: false,
      forceCustomizer: true,
    });
  } catch (error) {
    logger.warn('Error in setup_customize button:', error?.message || error);
  }
}

async function handleStatelessSyncButton(interaction, client, args) {
  let lockGuildId = args?.[0] || interaction.guildId || null;
  if (lockGuildId && activeSetupLocks.has(lockGuildId)) {
    await interaction.reply({
      content: '⏳ Setup is already running for this server—please wait a few seconds!',
      flags: MessageFlags.Ephemeral,
    }).catch(() => null);
    return;
  }

  let acquiredLock = false;
  if (lockGuildId) {
    activeSetupLocks.add(lockGuildId);
    acquiredLock = true;
  }

  try {
    const isDmMessage = !interaction.guild;
    const originalComponents = interaction.message?.components || [];

    if (isDmMessage) {
      await interaction.update({
        content: '⏳ **Syncing server...** Updating channels and refreshing pinned panels. Please wait a few seconds.',
        embeds: [],
        components: [],
      }).catch(() => null);
    }

    const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
    if (!auth.guild) {
      const payload = {
        content: 'Could not resolve that server. Please run `/setup sync` directly inside your server.',
        embeds: [],
        components: [],
      };
      if (isDmMessage) {
        await interaction.editReply(payload).catch(() => null);
      } else {
        await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral }).catch(() => null);
      }
      return;
    }

    if (!acquiredLock) {
      lockGuildId = auth.guild.id;
      if (activeSetupLocks.has(lockGuildId)) {
        const busyPayload = {
          content: '⏳ Setup is already running for this server—please wait a few seconds!',
          embeds: [],
          components: [],
        };
        if (isDmMessage) {
          await interaction.editReply(busyPayload).catch(() => null);
        } else {
          await interaction.reply({ ...busyPayload, flags: MessageFlags.Ephemeral }).catch(() => null);
        }
        return;
      }
      activeSetupLocks.add(lockGuildId);
      acquiredLock = true;
    }

    if (!auth.ok) {
      const forbiddenPayload = {
        content: 'Only the **Server Owner** or an **Administrator** can run server sync.',
        embeds: [],
        components: [],
      };
      if (isDmMessage) {
        await interaction.editReply(forbiddenPayload).catch(() => null);
      } else {
        await interaction.reply({ ...forbiddenPayload, flags: MessageFlags.Ephemeral }).catch(() => null);
      }
      return;
    }

    if (!isDmMessage) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => null);
      await interaction.editReply({
        content: `⏳ **Syncing ${auth.guild.name}...** Updating channels and refreshing pinned panels. Please wait a few seconds.`,
      }).catch(() => null);
    }

    const result = await syncGuildSetup(auth.guild, client, { forcePanels: true });

    if (!result?.success) {
      await interaction.editReply({
        content: '',
        embeds: [
          createGameEmbed({
            title: '❌ Sync Failed',
            description: result?.message || 'Could not complete server sync.',
            color: 0xEF4444,
          }),
        ],
        ...(isDmMessage ? { components: originalComponents } : {}),
      }).catch(() => null);
      return;
    }

    await saveGuildChannelLocks(client, auth.guild.id, {
      ...(result.locks || {}),
      lastSyncedVersion: CURRENT_SETUP_VERSION,
      lastPromptedVersion: Math.max(Number(result.locks?.lastPromptedVersion) || 0, CURRENT_SETUP_VERSION),
      lastNotifiedSetupHash: CURRENT_SETUP_HASH,
      lastSetupDmId: isDmMessage ? null : (result.locks?.lastSetupDmId || null),
      lastSetupChannelId: isDmMessage ? null : (result.locks?.lastSetupChannelId || null),
    }).catch(() => null);

    if (isDmMessage) {
      await postSetupAnnouncements(auth.guild, result.locks, result.roleSetupResult, {
        communityResult: result.communityResult,
      }).catch(() => null);
    }

    const fields = [];
    if ((result.renamedItems || []).length > 0) {
      fields.push({ name: '✏️ Renamed', value: result.renamedItems.slice(0, 12).map((x) => `• ${x}`).join('\n').slice(0, 1024), inline: false });
    }
    if ((result.createdItems || []).length > 0) {
      fields.push({ name: '📂 Created / Linked', value: result.createdItems.slice(0, 12).map((x) => `• ${x}`).join('\n').slice(0, 1024), inline: false });
    }
    if (result.stageFallbackNote) {
      fields.push({ name: '🫧 Event Stage Note', value: result.stageFallbackNote, inline: false });
    }

    const replyEmbed = isDmMessage
      ? buildMinimalistOwnerCompletionEmbed(auth.guild, result.locks)
      : createGameEmbed({
          title: `✅ Sync Complete — ${auth.guild.name}`,
          description: `Reconciled channels, roles, layout order, and embedded panel banners (Setup **v${CURRENT_SETUP_VERSION}**).`,
          color: 0x10B981,
          fields,
        });

    await interaction.editReply({
      content: '',
      embeds: [replyEmbed],
      ...(isDmMessage ? { components: [] } : {}),
    }).catch(() => null);
  } catch (error) {
    logger.warn('Error in setup sync button:', error?.message || error);
  } finally {
    if (acquiredLock && lockGuildId) {
      activeSetupLocks.delete(lockGuildId);
    }
  }
}

const setupSyncHandler = {
  name: 'setup_sync',
  execute: handleStatelessSyncButton,
};

const setupSyncApproveHandler = {
  name: 'setup_sync_approve',
  execute: handleStatelessSyncButton,
};

const setupSyncConfirmHandler = {
  name: 'setup_sync_confirm',
  execute: handleStatelessSyncButton,
};

const setupQuickSyncHandler = {
  name: 'setup_quick_sync',
  execute: handleStatelessSyncButton,
};

async function handleSetupDismissButton(interaction, client, args) {
  try {
    if (interaction.guild) {
      const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
      if (auth.guild && !auth.ok) {
        await interaction.reply({
          content: 'Only the **Server Owner** or an **Administrator** can dismiss this setup prompt.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }
    }

    await interaction.deferUpdate().catch(() => null);
    const deleted = await interaction.message?.delete?.().then(() => true).catch(() => false);
    if (!deleted) {
      await interaction.editReply({
        embeds: [
          createGameEmbed({
            title: '✖️ Prompt Ignored',
            description: 'No channels, roles, or panels were changed. Run `/setup sync` or `/setup wizard` anytime.',
            color: 0x64748B,
          }),
        ],
        components: [],
      }).catch(() => null);
    }

    const guildId = args?.[0] || interaction.guildId;
    if (guildId) {
      const locks = await getGuildChannelLocks(client, guildId).catch(() => null);
      await saveGuildChannelLocks(client, guildId, {
        ...(locks || {}),
        lastPromptedVersion: Math.max(Number(locks?.lastPromptedVersion) || 0, CURRENT_SETUP_VERSION),
        lastNotifiedSetupHash: locks?.lastNotifiedSetupHash || CURRENT_SETUP_HASH,
        lastSetupDmId: null,
        lastSetupChannelId: null,
      }).catch(() => null);
    }
  } catch (error) {
    logger.debug('Error dismissing setup card:', error?.message || error);
  }
}

const setupCardDismissHandler = {
  name: 'setup_card_dismiss',
  execute: handleSetupDismissButton,
};

const setupDismissHandler = {
  name: 'setup_dismiss',
  execute: handleSetupDismissButton,
};

async function handleWizardToggleModule(interaction, client, args) {
  try {
    const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
    if (!auth.guild) {
      await interaction.reply({
        content: 'Could not resolve that server. Run `/setup wizard` inside your server.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }
    if (!auth.ok) {
      await interaction.reply({
        content: 'Only the **Server Owner** or an **Administrator** can modify setup modules.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }

    const moduleKey = args?.[1];
    const state = parseWizardStateFromMessage(interaction.message);
    const nextSet = new Set(state.selectedKeys);
    if (moduleKey && SETUP_MODULES[moduleKey]) {
      if (nextSet.has(moduleKey) && nextSet.size > 1) {
        nextSet.delete(moduleKey);
      } else {
        nextSet.add(moduleKey);
      }
    }
    const selectedKeys = ALL_MODULE_KEYS.filter((k) => nextSet.has(k));
    const isOwnerDm = !interaction.guild;

    await interaction.update({
      embeds: [buildWizardEmbed(auth.guild, selectedKeys, state.hardenEveryone, { isOwnerDm })],
      components: buildWizardComponents(auth.guild.id, selectedKeys, state.hardenEveryone, false),
    });
  } catch (error) {
    logger.warn('Error in setup_toggle button:', error?.message || error);
  }
}

async function handleWizardToggleEveryone(interaction, client, args) {
  try {
    const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
    if (!auth.guild) {
      await interaction.reply({
        content: 'Could not resolve that server. Run `/setup wizard` inside your server.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }
    if (!auth.ok) {
      await interaction.reply({
        content: 'Only the **Server Owner** or an **Administrator** can use the Fallen Angel setup wizard.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }

    const state = parseWizardStateFromMessage(interaction.message, args?.[1]);
    const nextHarden = !state.hardenEveryone;
    const isOwnerDm = !interaction.guild;

    await interaction.update({
      embeds: [buildWizardEmbed(auth.guild, state.selectedKeys, nextHarden, { isOwnerDm })],
      components: buildWizardComponents(auth.guild.id, state.selectedKeys, nextHarden, false),
    });
  } catch (error) {
    logger.warn('Error in setup_wiz_everyone button:', error?.message || error);
  }
}

async function handleWizardSelectAll(interaction, client, args) {
  try {
    const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
    if (!auth.guild) {
      await interaction.reply({
        content: 'Could not resolve that server. Run `/setup wizard` inside your server.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }
    if (!auth.ok) {
      await interaction.reply({
        content: 'Only the **Server Owner** or an **Administrator** can use the Fallen Angel setup wizard.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }

    const state = parseWizardStateFromMessage(interaction.message, args?.[1]);
    const isOwnerDm = !interaction.guild;

    await interaction.update({
      embeds: [buildWizardEmbed(auth.guild, [...ALL_MODULE_KEYS], state.hardenEveryone, { isOwnerDm })],
      components: buildWizardComponents(auth.guild.id, [...ALL_MODULE_KEYS], state.hardenEveryone, false),
    });
  } catch (error) {
    logger.warn('Error in setup_wiz_all button:', error?.message || error);
  }
}

async function handleWizardCancel(interaction, client, args) {
  try {
    const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
    if (auth.guild && !auth.ok) {
      await interaction.reply({
        content: 'Only the **Server Owner** or an **Administrator** can cancel this wizard.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }

    await interaction.deferUpdate().catch(() => null);
    const deleted = await interaction.message?.delete?.().then(() => true).catch(() => false);
    if (!deleted) {
      await interaction.editReply({
        embeds: [
          createGameEmbed({
            title: 'Setup Wizard Cancelled',
            description: 'No roles, categories, or channels were modified. Run `/setup wizard` or `/setup sync` anytime.',
            color: 'secondary',
          }),
        ],
        components: [],
      }).catch(() => null);
    }
  } catch (error) {
    logger.debug('Error cancelling setup wizard:', error?.message || error);
  }
}

async function handleWizardBuild(interaction, client, args) {
  let lockGuildId = args?.[0] || interaction.guildId || null;
  if (lockGuildId && activeSetupLocks.has(lockGuildId)) {
    await interaction.reply({
      content: '⏳ Setup is already running for this server—please wait a few seconds!',
      flags: MessageFlags.Ephemeral,
    }).catch(() => null);
    return;
  }

  let acquiredLock = false;
  if (lockGuildId) {
    activeSetupLocks.add(lockGuildId);
    acquiredLock = true;
  }

  try {
    const isOwnerDm = !interaction.guild;
    const state = parseWizardStateFromMessage(interaction.message, args?.[1]);

    if (isOwnerDm) {
      await interaction.update({
        content: '⏳ **Building your server setup...** Creating roles, channels, and panels. Please wait ~5–10 seconds.',
        embeds: [],
        components: [],
      }).catch(() => null);
    }

    const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
    if (!auth.guild) {
      const payload = {
        content: 'Could not resolve that server. Run `/setup wizard` inside your server.',
        embeds: [],
        components: [],
      };
      if (isOwnerDm) {
        await interaction.editReply(payload).catch(() => null);
      } else {
        await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral }).catch(() => null);
      }
      return;
    }

    if (!acquiredLock) {
      lockGuildId = auth.guild.id;
      if (activeSetupLocks.has(lockGuildId)) {
        const busyPayload = {
          content: '⏳ Setup is already running for this server—please wait a few seconds!',
          embeds: [],
          components: [],
        };
        if (isOwnerDm) {
          await interaction.editReply(busyPayload).catch(() => null);
        } else {
          await interaction.reply({ ...busyPayload, flags: MessageFlags.Ephemeral }).catch(() => null);
        }
        return;
      }
      activeSetupLocks.add(lockGuildId);
      acquiredLock = true;
    }

    if (!auth.ok) {
      const forbiddenPayload = {
        content: 'Only the **Server Owner** or an **Administrator** can build server setup.',
        embeds: [],
        components: [],
      };
      if (isOwnerDm) {
        await interaction.editReply(forbiddenPayload).catch(() => null);
      } else {
        await interaction.reply({ ...forbiddenPayload, flags: MessageFlags.Ephemeral }).catch(() => null);
      }
      return;
    }

    if (!isOwnerDm) {
      // Immediately replace buttons with Building status on first millisecond to stop double-clicks
      await interaction.update({
        content: '⏳ **Building your server setup...** Creating roles, channels, and panels. Please wait ~5–10 seconds.',
        embeds: [],
        components: [],
      });
    }

    const guild = auth.guild;

    const buildResult = await buildSelectedModules(guild, client, state.selectedKeys, {
      hardenEveryone: state.hardenEveryone,
    });

    if (!buildResult.success) {
      await interaction.editReply({
        content: '',
        embeds: [
          createGameEmbed({
            title: '❌ Setup Failed',
            description: buildResult.message || 'Could not complete server setup.',
            color: 'error',
          }),
        ],
        components: [],
      }).catch(() => null);
      return;
    }

    const guideChannelId = await postSetupAnnouncements(guild, buildResult.locks, buildResult.roleSetupResult, {
      communityResult: buildResult.communityResult,
    });

    let replyEmbeds;
    if (isOwnerDm) {
      replyEmbeds = [buildMinimalistOwnerCompletionEmbed(guild, buildResult.locks)];
    } else {
      const summaryFields = buildResult.builtModules.map((mod) => ({
        name: `✅ ${mod.label}`,
        value: mod.channelIds.map((id) => `<#${id}>`).join(' · '),
        inline: false,
      }));

      if (guideChannelId) {
        summaryFields.push({
          name: '📖 Admin Quick-Start Guide',
          value: `Posted in <#${guideChannelId}>`,
          inline: false,
        });
      }

      if (buildResult.stageFallbackNote) {
        summaryFields.push({
          name: '🫧 Event Stage Note',
          value: buildResult.stageFallbackNote,
          inline: false,
        });
      }

      replyEmbeds = [
        createGameEmbed({
          title: `✅ Setup Complete — ${guild.name}`,
          description: 'Selected modules were built, pinned panels posted with embedded banners, and saved to PostgreSQL.',
          color: 'success',
          fields: summaryFields,
        }),
      ];

      if (buildResult.roleSetupResult) {
        replyEmbeds.push(buildRoleAnnouncementEmbed(buildResult.roleSetupResult));
      }
    }

    await interaction.editReply({
      content: '',
      embeds: replyEmbeds,
      components: [],
    }).catch(() => null);

    await saveGuildChannelLocks(client, guild.id, {
      ...(buildResult.locks || {}),
      lastSyncedVersion: CURRENT_SETUP_VERSION,
      lastPromptedVersion: Math.max(Number(buildResult.locks?.lastPromptedVersion) || 0, CURRENT_SETUP_VERSION),
      lastNotifiedSetupHash: CURRENT_SETUP_HASH,
      ...(isOwnerDm
        ? {
            lastSetupDmId: interaction.message?.id || null,
            lastSetupChannelId: interaction.channelId || null,
          }
        : {}),
    }).catch(() => null);

    if (!isOwnerDm && !guideChannelId) {
      await interaction.followUp({
        embeds: [buildQuickStartGuideEmbed(buildResult.locks)],
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
    }
  } catch (error) {
    logger.error('Error in stateless setup wizard build:', error);
  } finally {
    if (acquiredLock && lockGuildId) {
      activeSetupLocks.delete(lockGuildId);
    }
  }
}

async function handleSetupModeChoice(interaction, client, args, serverMode) {
  try {
    await interaction.deferUpdate().catch(() => null);
    const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
    if (!auth.guild) {
      await interaction.followUp({
        content: 'Could not resolve that server. Please run `/setup wizard` directly inside your server.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }
    if (!auth.ok) {
      await interaction.followUp({
        content: 'Only the **Server Owner** or an **Administrator** can customize setup.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }

    const current = await getSetupCustomizerState(client, auth.guild);
    const nextState = { ...current, serverMode };
    await setSetupCustomizerState(client, auth.guild.id, nextState);

    const locks = await getGuildChannelLocks(client, auth.guild.id).catch(() => null);
    const isSyncMode = Boolean(locks?.lastSyncedVersion || locks?.createdChannelIds?.length);
    const payload = await buildSetupCustomizerPayload(auth.guild, nextState, {
      isOwnerDm: !interaction.guild,
      isSyncMode,
    });

    await interaction.editReply({
      attachments: [],
      ...payload,
    }).catch(() => null);
  } catch (error) {
    logger.warn('Error in setup_mode button:', error?.message || error);
  }
}

async function handleCustomizerToggle(interaction, client, args, action) {
  try {
    await interaction.deferUpdate().catch(() => null);
    const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
    if (!auth.guild) {
      await interaction.followUp({
        content: 'Could not resolve that server. Please run `/setup wizard` directly inside your server.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }
    if (!auth.ok) {
      await interaction.followUp({
        content: 'Only the **Server Owner** or an **Administrator** can customize setup.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }

    const cachedState = await getSetupCustomizerState(client, auth.guild);
    const state = hydrateCustomizerStateFromMessage(interaction.message, auth.guild, cachedState);
    let nextState = state;

    if (action === 'panels') {
      nextState = { ...state, autoPanels: !state.autoPanels };
    } else if (action === 'everyone') {
      nextState = { ...state, hardenEveryone: !state.hardenEveryone };
    } else if (action === 'all') {
      nextState = {
        ...state,
        selectedCategoryKeys: [...ALL_CATEGORY_MODULE_KEYS],
        selectedRoleKeys: [...ALL_CUSTOMIZER_ROLE_KEYS],
      };
    }

    await setSetupCustomizerState(client, auth.guild.id, nextState);
    const locks = await getGuildChannelLocks(client, auth.guild.id).catch(() => null);
    const isSyncMode = Boolean(locks?.lastSyncedVersion || locks?.createdChannelIds?.length);
    const payload = await buildSetupCustomizerPayload(auth.guild, nextState, {
      isOwnerDm: !interaction.guild,
      isSyncMode,
    });

    await interaction.editReply({
      attachments: [],
      ...payload,
    }).catch(() => null);
  } catch (error) {
    logger.warn(`Error in setup_customizer_${action} button:`, error?.message || error);
  }
}

async function handleCustomizerApply(interaction, client, args) {
  let lockGuildId = args?.[0] || interaction.guildId || null;
  if (lockGuildId && activeSetupLocks.has(lockGuildId)) {
    await interaction.reply({
      content: '⏳ Setup is already running for this server—please wait a few seconds!',
      flags: MessageFlags.Ephemeral,
    }).catch(() => null);
    return;
  }

  let acquiredLock = false;
  if (lockGuildId) {
    activeSetupLocks.add(lockGuildId);
    acquiredLock = true;
  }

  try {
    const isOwnerDm = !interaction.guild;
    await interaction.deferUpdate().catch(() => null);

    const auth = await authorizeSetupInteraction(interaction, client, args?.[0]);
    if (!auth.guild) {
      await interaction.editReply({
        content: 'Could not resolve that server. Please run `/setup wizard` directly inside your server.',
        embeds: [],
        components: [],
      }).catch(() => null);
      return;
    }

    if (!acquiredLock) {
      lockGuildId = auth.guild.id;
      if (activeSetupLocks.has(lockGuildId)) {
        await interaction.editReply({
          content: '⏳ Setup is already running for this server—please wait a few seconds!',
          embeds: [],
          components: [],
        }).catch(() => null);
        return;
      }
      activeSetupLocks.add(lockGuildId);
      acquiredLock = true;
    }

    if (!auth.ok) {
      await interaction.followUp({
        content: 'Only the **Server Owner** or an **Administrator** can build server setup.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }

    const guild = auth.guild;
    const cachedState = await getSetupCustomizerState(client, guild);
    const state = hydrateCustomizerStateFromMessage(interaction.message, guild, cachedState);

    if (state.selectedCategoryKeys.length === 0 && state.selectedRoleKeys.length === 0) {
      await interaction.followUp({
        content: 'Please select at least one category or role from the dropdowns before clicking **Build / Sync Selected**.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }

    await interaction.editReply({
      content: `⏳ **Building & syncing ${guild.name}...** Configuring selected categories, roles, voice permissions, and panels.`,
      embeds: [],
      components: [],
      attachments: [],
    }).catch(() => null);

    const buildResult = await buildSelectedModules(guild, client, state.selectedCategoryKeys, {
      hardenEveryone: state.hardenEveryone,
      selectedRoleKeys: state.selectedRoleKeys,
      serverMode: state.serverMode,
      autoPanels: state.autoPanels,
    });

    if (!buildResult.success) {
      const retryPayload = await buildSetupCustomizerPayload(guild, state, { isOwnerDm });
      await interaction.editReply({
        content: `❌ **Setup Failed:** ${buildResult.message || 'Could not complete server setup.'}`,
        attachments: [],
        ...retryPayload,
      }).catch(() => null);
      return;
    }

    const guideChannelId = await postSetupAnnouncements(guild, buildResult.locks, buildResult.roleSetupResult, {
      communityResult: buildResult.communityResult,
      serverMode: state.serverMode,
    });

    if (isOwnerDm) {
      await interaction.editReply({
        content: '',
        attachments: [],
        embeds: [buildMinimalistOwnerCompletionEmbed(guild, buildResult.locks)],
        components: [],
      }).catch(() => null);
    } else {
      const summaryFields = [];
      if (buildResult.builtModules.length > 0) {
        for (const mod of buildResult.builtModules) {
          summaryFields.push({
            name: `✅ ${mod.label}`,
            value: mod.channelIds.map((id) => `<#${id}>`).join(' · '),
            inline: false,
          });
        }
      }

      if (state.serverMode === 'public') {
        const communityStatus = buildResult.communityResult?.enabled
          ? '✅ Discord Community mode enabled (`📖・server-rules` & `📣・announcement`), `🫧・Event` created as Stage Channel, and Onboarding & Discovery Checklist posted.'
          : buildResult.communityResult?.alreadyEnabled
            ? '✅ Community mode active, `🫧・Event` Stage Channel ready, and Onboarding & Discovery Checklist posted.'
            : `⚠️ Could not auto-enable Discord Community (${buildResult.communityResult?.reason || 'check permissions'}).`;
        summaryFields.push({
          name: '🌐 Public Community Mode',
          value: communityStatus,
          inline: false,
        });
      } else {
        summaryFields.push({
          name: '🔒 Private Server Mode',
          value: 'Server privacy left untouched · `🫧・Event` configured as a standard Voice Channel.',
          inline: false,
        });
      }

      if (guideChannelId) {
        summaryFields.push({
          name: '📖 Admin Guide & Checklist',
          value: `Posted in <#${guideChannelId}>`,
          inline: false,
        });
      }

      const bannerFile = await buildSetupBannerAttachment({
        title: 'SETUP APPLIED',
        subtitle: `${guild.name} • Live & Synced to PostgreSQL`,
        badge: state.serverMode === 'public' ? 'PUBLIC COMMUNITY' : 'PRIVATE SERVER',
        accentColor: '#10B981',
        secondaryColor: '#06B6D4',
      });

      const summaryEmbed = createGameEmbed({
        title: `✅ Setup & Sync Complete — ${guild.name}`,
        description: [
          `Applied **${buildResult.builtModules.length}** categories, **${buildResult.roleSetupResult?.roles?.length || 0}** roles, and Auto-Panels **${state.autoPanels ? 'ON' : 'OFF'}**.`,
          '',
          '• Voice Activities are restricted exclusively to `🎮・Activity & Games`.',
          '• Everything created is tracked in PostgreSQL.',
        ].join('\n'),
        color: 0x10B981,
        fields: summaryFields.slice(0, 20),
        thumbnail: guild.iconURL({ extension: 'png', size: 128 }) || undefined,
        footer: `Setup v${CURRENT_SETUP_VERSION} · Re-open anytime via /setup sync`,
      });
      if (bannerFile) {
        summaryEmbed.setImage('attachment://setup-banner.png');
      }

      const replyEmbeds = [summaryEmbed];
      if (buildResult.roleSetupResult?.roles?.length > 0) {
        replyEmbeds.push(buildRoleAnnouncementEmbed(buildResult.roleSetupResult));
      }

      await interaction.editReply({
        content: '',
        attachments: [],
        embeds: replyEmbeds,
        components: [],
        ...(bannerFile ? { files: [bannerFile] } : {}),
      }).catch(() => null);
    }

    await saveGuildChannelLocks(client, guild.id, {
      ...(buildResult.locks || {}),
      lastSyncedVersion: CURRENT_SETUP_VERSION,
      lastPromptedVersion: Math.max(Number(buildResult.locks?.lastPromptedVersion) || 0, CURRENT_SETUP_VERSION),
      lastNotifiedSetupHash: CURRENT_SETUP_HASH,
      ...(isOwnerDm
        ? {
            lastSetupDmId: interaction.message?.id || null,
            lastSetupChannelId: interaction.channelId || null,
          }
        : {}),
    }).catch(() => null);
  } catch (error) {
    logger.error('Error in setup_customizer_apply:', error);
  } finally {
    if (acquiredLock && lockGuildId) {
      activeSetupLocks.delete(lockGuildId);
    }
  }
}

export function buildAutoSyncActionRow(guildId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`autosync_customize:${guildId}`)
      .setLabel('Customize Setup')
      .setEmoji('🛠️')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`autosync_remove:${guildId}`)
      .setLabel('Unlink Setup')
      .setEmoji('🧹')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`autosync_dismiss:${guildId}`)
      .setLabel('Dismiss')
      .setStyle(ButtonStyle.Danger),
  );
}

export default [
  customizeHandler,
  removeHandler,
  dismissHandler,
  syncApplyHandler,
  syncSkipHandler,
  syncCancelHandler,
  setupOpenWizardHandler,
  setupSyncHandler,
  setupSyncApproveHandler,
  setupSyncConfirmHandler,
  setupQuickSyncHandler,
  setupCardDismissHandler,
  setupDismissHandler,
  { name: 'setup_customize', execute: handleSetupCustomizeButton },
  { name: 'setup_mode_public', execute: (i, c, a) => handleSetupModeChoice(i, c, a, 'public') },
  { name: 'setup_mode_private', execute: (i, c, a) => handleSetupModeChoice(i, c, a, 'private') },
  { name: 'setup_customizer_panels', execute: (i, c, a) => handleCustomizerToggle(i, c, a, 'panels') },
  { name: 'setup_customizer_everyone', execute: (i, c, a) => handleCustomizerToggle(i, c, a, 'everyone') },
  { name: 'setup_customizer_all', execute: (i, c, a) => handleCustomizerToggle(i, c, a, 'all') },
  { name: 'setup_customizer_apply', execute: handleCustomizerApply },
  { name: 'setup_toggle', execute: handleWizardToggleModule },
  { name: 'setup_build', execute: handleWizardBuild },
  { name: 'setup_wiz_everyone', execute: handleWizardToggleEveryone },
  { name: 'setup_wiz_all', execute: handleWizardSelectAll },
  { name: 'setup_wiz_cancel', execute: handleWizardCancel },
  { name: 'setup_wiz_build', execute: handleWizardBuild },
  // Legacy non-suffixed customIds supported seamlessly so older setup messages never go "outdated"
  { name: 'setup_wizard_everyone', execute: handleWizardToggleEveryone },
  { name: 'setup_wizard_all', execute: handleWizardSelectAll },
  { name: 'setup_wizard_cancel', execute: handleWizardCancel },
  { name: 'setup_wizard_build', execute: handleWizardBuild },
];

