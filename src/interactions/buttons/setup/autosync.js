import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { createGameEmbed } from '../../../commands/Fun/modules/gameUtils.js';
import {
  cleanupPreviousSetupMessage,
  removeGuildSetup,
  runInteractiveSetupWizard,
} from '../../../services/channelSetupService.js';
import { getGuildChannelLocks, saveGuildChannelLocks } from '../../../services/channelLockService.js';
import { logger } from '../../../utils/logger.js';

const customizeHandler = {
  name: 'autosync_customize',
  async execute(interaction, client, args) {
    try {
      await interaction.deferUpdate().catch(() => null);

      const guildId = args?.[0];
      const guild = guildId
        ? client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null))
        : interaction.guild;

      if (!guild) {
        await interaction.followUp({
          content: 'Could not resolve that server. Please run `/setup wizard` directly inside your server.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const member = await guild.members.fetch(interaction.user.id).catch(() => null);
      const isAuthorized =
        interaction.user.id === guild.ownerId ||
        Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));

      if (!isAuthorized) {
        await interaction.followUp({
          content: '⛔ Only the **Server Owner** or an **Administrator** can customize setup.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const dmChannel = interaction.channel || (await interaction.user.createDM().catch(() => null));
      await interaction.message?.delete?.().catch(() => null);

      if (dmChannel) {
        await runInteractiveSetupWizard({
          guild,
          client,
          messageTarget: dmChannel,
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

      const guildId = args?.[0];
      const guild = guildId
        ? client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null))
        : interaction.guild;

      if (!guild) {
        await interaction.followUp({
          content: 'Could not resolve that server. Run `/setup remove` inside the server.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const member = await guild.members.fetch(interaction.user.id).catch(() => null);
      const isAuthorized =
        interaction.user.id === guild.ownerId ||
        Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));

      if (!isAuthorized) {
        await interaction.followUp({
          content: '⛔ Only the **Server Owner** or an **Administrator** can unlink setup.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const result = await removeGuildSetup(guild, client, { deleteChannels: false, deleteRoles: false });
      await interaction.message?.delete?.().catch(() => null);

      if (interaction.channel) {
        const msg = await interaction.channel.send({
          embeds: [
            createGameEmbed({
              title: result?.success ? '🧹 Setup Unlinked' : '⚠️ Cleanup Incomplete',
              description: result?.success
                ? `Unlinked Fallen Angel setup for **${guild.name}** in PostgreSQL. All Discord channels & roles were left intact.\n\nRun \`/setup wizard\` anytime to set up again.`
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
      const guildId = args?.[0] || interaction.guildId;
      const guild = guildId
        ? client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null))
        : interaction.guild;

      if (!guild) {
        await interaction.followUp({
          content: 'Could not resolve that server. Please run `/setup sync` inside your server.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const member = await guild.members.fetch(interaction.user.id).catch(() => null);
      const isAuthorized =
        interaction.user.id === guild.ownerId ||
        Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));

      if (!isAuthorized) {
        await interaction.followUp({
          content: '⛔ Only the **Server Owner** or an **Administrator** can apply server sync.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const {
        applySelectedSyncPlan,
        CURRENT_SETUP_VERSION,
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
        lastSetupDmId: null,
        lastSetupChannelId: null,
      }).catch(() => null);

      const createdLines = (result.createdItems || []).length > 0
        ? result.createdItems.slice(0, 15).map((item) => `• ${item}`).join('\n')
        : '• All selected existing channels & categories were linked cleanly without duplicating anything.';

      const panelStatus = [];
      if (result.panelReport?.rules) panelStatus.push(`• **Server Rules:** ${result.panelReport.rules}`);
      if (result.panelReport?.reactionRoles) panelStatus.push(`• **Reaction Roles:** ${result.panelReport.reactionRoles}`);
      if (result.panelReport?.ticketPanel) panelStatus.push(`• **Ticket Panel:** ${result.panelReport.ticketPanel}`);
      if (result.panelReport?.activityInfo) panelStatus.push(`• **Activity Info:** ${result.panelReport.activityInfo}`);
      if (result.panelReport?.economyInfo) panelStatus.push(`• **Economy/Crime Info & Most Wanted:** ${result.panelReport.economyInfo}`);

      const summaryEmbed = createGameEmbed({
        title: `✅ Sync Applied — ${guild.name}`,
        description: `Approved channels and panels were synced cleanly to Setup **v${CURRENT_SETUP_VERSION}**.`,
        color: 0x10B981,
        fields: [
          { name: '📂 Channels & Roles', value: createdLines.slice(0, 1024), inline: false },
          ...(panelStatus.length > 0
            ? [{ name: '📌 Panels & Info Guides', value: panelStatus.join('\n').slice(0, 1024), inline: false }]
            : []),
        ],
      });

      // Delete the old sync prompt message once confirmed (or update & auto-delete ephemeral)
      const deleted = await interaction.message?.delete?.().then(() => true).catch(() => false);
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
        const { CURRENT_SETUP_VERSION } = await import('../../../services/channelSetupService.js');
        const locks = await getGuildChannelLocks(client, guildId).catch(() => null);
        if (locks) {
          await saveGuildChannelLocks(client, guildId, {
            ...locks,
            lastSyncedVersion: CURRENT_SETUP_VERSION,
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
      const guildId = args?.[0] || interaction.guildId;
      const guild = guildId
        ? client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null))
        : interaction.guild;

      if (!guild) {
        await interaction.reply({
          content: 'Could not resolve that server. Please run `/setup wizard` directly inside your server.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const member = await guild.members.fetch(interaction.user.id).catch(() => null);
      const isAuthorized =
        interaction.user.id === guild.ownerId ||
        Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));

      if (!isAuthorized) {
        await interaction.reply({
          content: '⛔ Only the **Server Owner** or an **Administrator** can open the Fallen Angel setup wizard.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await runInteractiveSetupWizard({
        guild,
        client,
        interaction,
        isOwnerDm: !interaction.guild,
      });
    } catch (error) {
      logger.warn('Error in setup_open_wizard button:', error?.message || error);
    }
  },
};

const setupQuickSyncHandler = {
  name: 'setup_quick_sync',
  async execute(interaction, client, args) {
    try {
      const guildId = args?.[0] || interaction.guildId;
      const guild = guildId
        ? client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null))
        : interaction.guild;

      if (!guild) {
        await interaction.reply({
          content: 'Could not resolve that server. Please run `/setup sync` directly inside your server.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const member = await guild.members.fetch(interaction.user.id).catch(() => null);
      const isAuthorized =
        interaction.user.id === guild.ownerId ||
        Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));

      if (!isAuthorized) {
        await interaction.reply({
          content: '⛔ Only the **Server Owner** or an **Administrator** can run server sync.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const { CURRENT_SETUP_VERSION, syncGuildSetup } = await import('../../../services/channelSetupService.js');
      const result = await syncGuildSetup(guild, client, { forcePanels: true });

      if (!result?.success) {
        await interaction.editReply({
          embeds: [
            createGameEmbed({
              title: '❌ Sync Failed',
              description: result?.message || 'Could not complete server sync.',
              color: 0xEF4444,
            }),
          ],
        }).catch(() => null);
        return;
      }

      const fields = [];
      if ((result.renamedItems || []).length > 0) {
        fields.push({ name: '✏️ Renamed', value: result.renamedItems.slice(0, 12).map((x) => `• ${x}`).join('\n').slice(0, 1024), inline: false });
      }
      if ((result.createdItems || []).length > 0) {
        fields.push({ name: '📂 Created', value: result.createdItems.slice(0, 12).map((x) => `• ${x}`).join('\n').slice(0, 1024), inline: false });
      }
      if (result.stageFallbackNote) {
        fields.push({ name: '🫧 Event Stage Note', value: result.stageFallbackNote, inline: false });
      }

      await interaction.editReply({
        embeds: [
          createGameEmbed({
            title: `✅ Sync Complete — ${guild.name}`,
            description: `Reconciled channels, roles, layout order, and pinned auto-panels (Setup **v${CURRENT_SETUP_VERSION}**).`,
            color: 0x10B981,
            fields,
          }),
        ],
      }).catch(() => null);
    } catch (error) {
      logger.warn('Error in setup_quick_sync button:', error?.message || error);
    }
  },
};

const setupCardDismissHandler = {
  name: 'setup_card_dismiss',
  async execute(interaction, client, args) {
    try {
      const guildId = args?.[0] || interaction.guildId;
      const guild = guildId
        ? client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null))
        : interaction.guild;

      if (guild) {
        const member = await guild.members.fetch(interaction.user.id).catch(() => null);
        const isAuthorized =
          interaction.user.id === guild.ownerId ||
          Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));

        if (!isAuthorized) {
          await interaction.reply({
            content: '⛔ Only the **Server Owner** or an **Administrator** can dismiss this setup card.',
            flags: MessageFlags.Ephemeral,
          }).catch(() => null);
          return;
        }
      }

      await interaction.deferUpdate().catch(() => null);
      await interaction.message?.delete?.().catch(() => null);
    } catch (error) {
      logger.debug('Error dismissing setup card:', error?.message || error);
    }
  },
};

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
      .setEmoji('✖️')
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
  setupQuickSyncHandler,
  setupCardDismissHandler,
];

