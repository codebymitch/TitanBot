import { EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { getCommunityState, saveCommunityState } from '../../services/communityFeatureService.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const data = () => new SlashCommandBuilder().setName('confessions').setDescription('Manage anonymous confessions')
    .addSubcommand(s => s.setName('config').setDescription('View the Confessions settings'))
    .addSubcommand(s => s.setName('block').setDescription('Stop a member from confessing').addUserOption(o => o.setName('user').setDescription('Member to block').setRequired(true)))
    .addSubcommand(s => s.setName('unblock').setDescription('Let a blocked member confess again').addUserOption(o => o.setName('user').setDescription('Member to unblock').setRequired(true)))
    .addSubcommand(s => s.setName('delete').setDescription('Delete a confession').addStringOption(o => o.setName('id').setDescription('Confession ID shown in its footer').setRequired(true)))
    .addSubcommand(s => s.setName('author').setDescription('View who sent a confession').addStringOption(o => o.setName('id').setDescription('Confession ID shown in its footer').setRequired(true)))
    .addSubcommand(s => s.setName('reset').setDescription('Reset all Confessions settings'));

export default {
    data: data(),
    async execute(interaction) {
        if (!interaction.inGuild()) return interaction.reply({ content: 'Use this command in a server.', flags: MessageFlags.Ephemeral });
        await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        const action = interaction.options.getSubcommand();
        let state = await getCommunityState(interaction.client, interaction.guildId, 'confessions', { blockedUsers: [], entries: {} });
        if (action === 'config') {
            return InteractionHelper.safeEditReply(interaction, { embeds: [new EmbedBuilder().setColor(0xB91C1C).setTitle('Confessions Settings').addFields(
                { name: 'Saved confessions', value: String(Object.keys(state.entries || {}).length), inline: true },
                { name: 'Blocked members', value: String((state.blockedUsers || []).length), inline: true },
                { name: 'Posting', value: 'Confessions post anonymously in the channel where `/confess` is used.', inline: false },
            )] });
        }
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return InteractionHelper.safeEditReply(interaction, { content: 'You need **Manage Server** permission to manage confessions.' });
        if (action === 'block' || action === 'unblock') {
            const user = interaction.options.getUser('user', true);
            const blocked = new Set(state.blockedUsers || []);
            if (action === 'block') blocked.add(user.id); else blocked.delete(user.id);
            state.blockedUsers = [...blocked];
            await saveCommunityState(interaction.client, interaction.guildId, 'confessions', state);
            return InteractionHelper.safeEditReply(interaction, { content: action === 'block' ? `${user} can no longer post confessions.` : `${user} can post confessions again.` });
        }
        const id = interaction.options.getString('id', true).trim();
        const entry = state.entries?.[id];
        if (action === 'author') {
            return InteractionHelper.safeEditReply(interaction, { content: entry ? `Confession **${id}** was submitted by <@${entry.authorId}>.` : `I could not find confession **${id}**.` });
        }
        if (action === 'delete') {
            if (!entry) return InteractionHelper.safeEditReply(interaction, { content: `I could not find confession **${id}**.` });
            const channel = await interaction.client.channels.fetch(entry.channelId).catch(() => null);
            const message = await channel?.messages?.fetch(entry.messageId).catch(() => null);
            if (message) await message.delete().catch(() => null);
            delete state.entries[id];
            await saveCommunityState(interaction.client, interaction.guildId, 'confessions', state);
            return InteractionHelper.safeEditReply(interaction, { content: `Confession **${id}** was removed.` });
        }
        if (action === 'reset') {
            state = { blockedUsers: [], entries: {} };
            await saveCommunityState(interaction.client, interaction.guildId, 'confessions', state);
            return InteractionHelper.safeEditReply(interaction, { content: 'Confessions settings and saved confession records were reset.' });
        }
    },
};
