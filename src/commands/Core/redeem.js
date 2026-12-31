// src/commands/Core/redeem.js — Redeem secret Instagram Drop Codes for Fallen Angel Pro

import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { withErrorHandling } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { redeemDropCodeForGuild } from '../../services/premiumService.js';

export default {
  data: new SlashCommandBuilder()
    .setName('redeem')
    .setDescription('Redeem a secret Fallen Angel Pro drop code for this server')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((opt) =>
      opt
        .setName('code')
        .setDescription('Drop code (e.g. ANGEL50)')
        .setRequired(true)
        .setMinLength(3)
        .setMaxLength(40)
    ),
  category: 'Core',
  deferEphemeral: true,

  execute: withErrorHandling(async (interaction) => {
    if (!interaction.inGuild()) {
      return InteractionHelper.safeEditReply(interaction, {
        content: 'Run `/redeem` inside the Discord server you want to upgrade.',
      });
    }

    const code = interaction.options.getString('code', true);
    const result = await redeemDropCodeForGuild(interaction.client, {
      guildId: interaction.guildId,
      guildName: interaction.guild?.name || 'Your Server',
      userId: interaction.user.id,
      code,
    });

    if (!result.ok) {
      const failEmbed = createEmbed({
        title: 'Drop Code Could Not Be Redeemed',
        description: result.error || 'Invalid or expired drop code.',
        color: 0xef4444,
      });
      return InteractionHelper.safeEditReply(interaction, { embeds: [failEmbed] });
    }

    const endsUnix = Math.floor(Number(result.expiresAt) / 1000);
    const okEmbed = createEmbed({
      title: `🎁 Code Redeemed — ${result.code}`,
      description: [
        `Unlocked **+${result.durationDays} days** of **Fallen Angel Pro** for **${interaction.guild?.name || 'this server'}**!`,
        '',
        `Pro remains active until <t:${endsUnix}:F>. Open the dashboard anytime to customize your bot nickname, avatar, card art, and 2× boosts.`,
      ].join('\n'),
      color: 0xf5c418,
    });

    return InteractionHelper.safeEditReply(interaction, {
      embeds: [okEmbed],
      flags: MessageFlags.Ephemeral,
    });
  }, { type: 'command', commandName: 'redeem' }),
};
