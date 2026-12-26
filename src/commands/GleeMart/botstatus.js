import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('botstatus')
    .setDescription("Change GleeMart's Discord presence status.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false)
    .addStringOption((option) =>
      option
        .setName('status')
        .setDescription("Choose the bot's status.")
        .setRequired(true)
        .addChoices(
          { name: 'Online', value: 'online' },
          { name: 'Do Not Disturb', value: 'dnd' },
          { name: 'Idle', value: 'idle' },
        ),
    ),

  async execute(interaction) {
    const status = interaction.options.getString('status', true);
    const labels = {
      online: 'Online',
      dnd: 'Do Not Disturb',
      idle: 'Idle',
    };

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await interaction.client.user.setPresence({
      status,
      activities: [{ name: 'GleeMart', type: 0 }],
    });

    await interaction.editReply({
      content: `Bot status changed to **${labels[status]}**.`,
    });
  },
};
