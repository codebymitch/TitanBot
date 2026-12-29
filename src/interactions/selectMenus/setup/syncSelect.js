import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import {
  buildSyncApprovalComponents,
  buildSyncApprovalEmbed,
  inspectGuildSyncDiff,
  loadPendingSyncPlan,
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
        content: '⛔ Only the **Server Owner** or an **Administrator** can adjust sync selections.',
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
];
