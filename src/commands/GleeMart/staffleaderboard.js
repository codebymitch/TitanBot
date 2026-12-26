import { PermissionFlagsBits, SlashCommandBuilder, MessageFlags } from 'discord.js';
import { setupStaffLeaderboard, refreshLeaderboard } from '../../services/gleemart/staffLeaderboard.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';

export default {
  data: new SlashCommandBuilder()
    .setName('staffleaderboard')
    .setDescription('Manage the GleeMart weekly staff order leaderboard.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand((sub) =>
      sub.setName('setup').setDescription('Create or reuse the public and staff weekly order channels.')
        .addRoleOption((o) => o.setName('staff_role').setDescription('Staff role allowed to view the tracking channel.').setRequired(false))
    )
    .addSubcommand((sub) =>
      sub.setName('refresh').setDescription('Refresh the current weekly leaderboard.')
    ),

  async execute(interaction, config, client) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
      return interaction.reply({ content: 'You need Manage Channels to use this command.', flags: MessageFlags.Ephemeral });
    }

    if (interaction.options.getSubcommand() === 'setup') {
      const guildConfig = await getGuildConfig(client, interaction.guildId);
      const staffRole = interaction.options.getRole('staff_role') || (guildConfig.ticketStaffRoleId ? interaction.guild.roles.cache.get(guildConfig.ticketStaffRoleId) : null);
      const result = await setupStaffLeaderboard(client, interaction.guild, { staffRoleId: staffRole?.id || null });
      return interaction.reply({
        content: `✅ Staff leaderboard is ready.\n\n🏆 Public: <#${result.publicChannelId}>\n📊 Staff tracking: <#${result.trackingChannelId}>\n\nThe bot will automatically update the totals when eligible orders are completed and reset the displayed week every Sunday.`,
        flags: MessageFlags.Ephemeral,
      });
    }

    await refreshLeaderboard(client, interaction.guildId);
    return interaction.reply({ content: '✅ Weekly staff leaderboard refreshed.', flags: MessageFlags.Ephemeral });
  },
};
