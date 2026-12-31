// src/interactions/buttons/setup/milestoneClaim.js — 1-click DM button handler for 50+ member Pro milestone

import { MessageFlags } from 'discord.js';
import { claimMilestone50ForGuild } from '../../../services/premiumService.js';

export default {
  name: 'milestone_claim',
  async execute(interaction, client, args) {
    const guildId = args?.[0] || interaction.guildId;
    if (!guildId) {
      return interaction.reply({
        content: 'Could not identify which server to reward.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => {});
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});

    const guild = client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null));
    if (!guild) {
      return interaction.editReply({ content: 'I could not find that server anymore.' }).catch(() => {});
    }

    if (String(guild.ownerId) !== String(interaction.user.id)) {
      const member = await guild.members.fetch(interaction.user.id).catch(() => null);
      if (!member?.permissions?.has('ManageGuild') && !member?.permissions?.has('Administrator')) {
        return interaction.editReply({
          content: 'Only the Server Owner or an Administrator can claim this server reward.',
        }).catch(() => {});
      }
    }

    const res = await claimMilestone50ForGuild(client, guild, interaction.user.id);
    if (!res.ok) {
      return interaction.editReply({ content: `⚠️ ${res.error}` }).catch(() => {});
    }

    const endsSec = Math.floor(Number(res.expiresAt) / 1000);
    return interaction.editReply({
      content: `🎉 **14 Days of Fallen Angel Pro unlocked for ${guild.name}!** Active until <t:${endsSec}:F>.`,
    }).catch(() => {});
  },
};
