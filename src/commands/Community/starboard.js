import { EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { getCommunityState } from '../../services/communityFeatureService.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder().setName('starboard').setDescription('Starboard settings')
        .addSubcommand(s => s.setName('config').setDescription('View the Starboard settings')),
    async execute(interaction) {
        if (!interaction.inGuild()) return interaction.reply({ content: 'Use this command in a server.', flags: MessageFlags.Ephemeral });
        await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        const cfg = await getCommunityState(interaction.client, interaction.guildId, 'starboard', { channelId: null, emoji: '⭐', threshold: 3, enabled: false });
        return InteractionHelper.safeEditReply(interaction, { embeds: [new EmbedBuilder().setColor(0xF1C40F).setTitle('Starboard Settings').addFields(
            { name: 'Status', value: cfg.enabled ? 'Enabled' : 'Not configured', inline: true },
            { name: 'Channel', value: cfg.channelId ? `<#${cfg.channelId}>` : 'Not set', inline: true },
            { name: 'Reaction', value: cfg.emoji || '⭐', inline: true },
            { name: 'Reaction threshold', value: String(cfg.threshold ?? 3), inline: true },
        )] });
    },
};
