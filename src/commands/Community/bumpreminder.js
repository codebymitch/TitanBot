import { EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { getCommunityState } from '../../services/communityFeatureService.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder().setName('bumpreminder').setDescription('Bump reminder settings')
        .addSubcommand(s => s.setName('config').setDescription('View the Bump Reminder configuration')),
    async execute(interaction) {
        if (!interaction.inGuild()) return interaction.reply({ content: 'Use this command in a server.', flags: MessageFlags.Ephemeral });
        await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        const cfg = await getCommunityState(interaction.client, interaction.guildId, 'bumpreminder', { channelId: null, roleId: null, enabled: false, intervalHours: 2 });
        return InteractionHelper.safeEditReply(interaction, { embeds: [new EmbedBuilder().setColor(0x5865F2).setTitle('Bump Reminder Settings').addFields(
            { name: 'Status', value: cfg.enabled ? 'Enabled' : 'Not configured', inline: true },
            { name: 'Reminder channel', value: cfg.channelId ? `<#${cfg.channelId}>` : 'Not set', inline: true },
            { name: 'Reminder role', value: cfg.roleId ? `<@&${cfg.roleId}>` : 'Not set', inline: true },
            { name: 'Reminder interval', value: `${cfg.intervalHours ?? 2} hours`, inline: true },
        )] });
    },
};
