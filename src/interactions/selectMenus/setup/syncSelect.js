import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import {
  ALL_MODULE_KEYS,
  buildSyncApprovalComponents,
  buildSyncApprovalEmbed,
  buildWizardComponents,
  buildWizardEmbed,
  inspectGuildSyncDiff,
  loadPendingSyncPlan,
  resolveGuildFromWizardInteraction,
  setPendingSyncPlan,
} from '../../../services/channelSetupService.js';
import { logger } from '../../../utils/logger.js';

async function handleSyncSelect(interaction, client, args, mode) {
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
        content: 'Only the **Server Owner** or an **Administrator** can adjust sync selections.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }

    const diff = await inspectGuildSyncDiff(guild, client);
    let plan = (await loadPendingSyncPlan(client, guild.id)) || {
      guildId: guild.id,
      selectedChannelKeys: diff.missingItems.map((i) => i.key),
      selectedPanelKeys: diff.panelItems.filter((p) => !p.posted).map((p) => p.key),
    };

    if (mode === 'channels') {
      plan = { ...plan, selectedChannelKeys: [...(interaction.values || [])] };
    } else {
      plan = { ...plan, selectedPanelKeys: [...(interaction.values || [])] };
    }

    await setPendingSyncPlan(client, guild.id, plan);

    await interaction.editReply({
      embeds: [buildSyncApprovalEmbed(guild, diff, plan)],
      components: buildSyncApprovalComponents(guild.id, diff, plan, false),
    }).catch(() => null);
  } catch (error) {
    logger.warn('Error in setup sync select menu:', error?.message || error);
  }
}

async function handleWizardSelect(interaction, client, args) {
  try {
    const guild = await resolveGuildFromWizardInteraction(interaction, client, args?.[0]);
    if (!guild) {
      await interaction.reply({
        content: 'Could not resolve that server. Run `/setup wizard` inside your server.',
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
        content: 'Only the **Server Owner** or an **Administrator** can customize setup.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
      return;
    }

    const hardenEveryone = args?.[1] !== '0';
    const selectedKeys = ALL_MODULE_KEYS.filter((k) => (interaction.values || []).includes(k));
    const isOwnerDm = !interaction.guild;

    await interaction.update({
      embeds: [buildWizardEmbed(guild, selectedKeys, hardenEveryone, { isOwnerDm })],
      components: buildWizardComponents(guild.id, selectedKeys, hardenEveryone, false),
    });
  } catch (error) {
    logger.warn('Error in stateless setup wizard select menu:', error?.message || error);
  }
}

export default [
  {
    name: 'sync_channels_select',
    async execute(interaction, client, args) {
      return await handleSyncSelect(interaction, client, args, 'channels');
    },
  },
  {
    name: 'sync_panels_select',
    async execute(interaction, client, args) {
      return await handleSyncSelect(interaction, client, args, 'panels');
    },
  },
  {
    name: 'setup_wiz_select',
    async execute(interaction, client, args) {
      return await handleWizardSelect(interaction, client, args);
    },
  },
  {
    name: 'setup_wizard_select',
    async execute(interaction, client, args) {
      return await handleWizardSelect(interaction, client, args);
    },
  },
];
