import { EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { getCommunityState, saveCommunityState } from '../../services/communityFeatureService.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const LABELS = { pending: 'Pending', consider: 'In Consideration', progress: 'In Progress', approve: 'Approved', deny: 'Denied' };
const data = () => new SlashCommandBuilder().setName('suggest').setDescription('Submit and manage server suggestions')
    .addSubcommand(s => s.setName('create').setDescription('Suggest a new idea or feature').addStringOption(o => o.setName('suggestion').setDescription('Your idea').setRequired(true).setMaxLength(1600)))
    .addSubcommand(s => s.setName('reply').setDescription('Reply to a suggestion').addStringOption(o => o.setName('id').setDescription('Suggestion ID').setRequired(true)).addStringOption(o => o.setName('reply').setDescription('Staff response').setRequired(true).setMaxLength(1000)))
    .addSubcommand(s => s.setName('consider').setDescription('Mark a suggestion In Consideration').addStringOption(o => o.setName('id').setDescription('Suggestion ID').setRequired(true)))
    .addSubcommand(s => s.setName('reset').setDescription('Return a suggestion to Pending').addStringOption(o => o.setName('id').setDescription('Suggestion ID').setRequired(true)))
    .addSubcommand(s => s.setName('progress').setDescription('Mark a suggestion In Progress').addStringOption(o => o.setName('id').setDescription('Suggestion ID').setRequired(true)))
    .addSubcommand(s => s.setName('deny').setDescription('Deny a suggestion').addStringOption(o => o.setName('id').setDescription('Suggestion ID').setRequired(true)))
    .addSubcommand(s => s.setName('approve').setDescription('Approve a suggestion').addStringOption(o => o.setName('id').setDescription('Suggestion ID').setRequired(true)))
    .addSubcommand(s => s.setName('config').setDescription('View suggestion system configuration'));

export default {
    data: data(),
    async execute(interaction) {
        if (!interaction.inGuild()) return interaction.reply({ content: 'Use this command in a server.', flags: MessageFlags.Ephemeral });
        await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        const action = interaction.options.getSubcommand();
        const state = await getCommunityState(interaction.client, interaction.guildId, 'suggestions', { nextId: 1, entries: {} });
        state.entries ||= {};
        if (action === 'create') {
            const id = String(state.nextId || 1);
            const text = interaction.options.getString('suggestion', true).trim();
            const channel = interaction.channel;
            const message = await channel.send({ embeds: [new EmbedBuilder().setColor(0xF1C40F).setTitle(`Suggestion #${id}`).setDescription(text).addFields({ name: 'Status', value: LABELS.pending }).setFooter({ text: `Suggested by ${interaction.user.username}` }).setTimestamp()], allowedMentions: { parse: [] } });
            state.entries[id] = { authorId: interaction.user.id, channelId: channel.id, messageId: message.id, text, status: 'pending', replies: [] };
            state.nextId = Number(id) + 1;
            state.channelId ||= channel.id;
            await saveCommunityState(interaction.client, interaction.guildId, 'suggestions', state);
            return InteractionHelper.safeEditReply(interaction, { content: `Your suggestion was posted as **#${id}**.` });
        }
        if (action === 'config') {
            const counts = Object.values(state.entries).reduce((all, entry) => ((all[entry.status] = (all[entry.status] || 0) + 1), all), {});
            return InteractionHelper.safeEditReply(interaction, { embeds: [new EmbedBuilder().setColor(0x5865F2).setTitle('Suggestion System').addFields(
                { name: 'Suggestion channel', value: state.channelId ? `<#${state.channelId}>` : 'First suggestion will use its current channel', inline: false },
                { name: 'Total suggestions', value: String(Object.keys(state.entries).length), inline: true },
                { name: 'Pending', value: String(counts.pending || 0), inline: true },
            )] });
        }
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) return InteractionHelper.safeEditReply(interaction, { content: 'You need **Manage Messages** to manage suggestions.' });
        const id = interaction.options.getString('id', true).trim().replace(/^#/, '');
        const entry = state.entries[id];
        if (!entry) return InteractionHelper.safeEditReply(interaction, { content: `Suggestion **#${id}** was not found.` });
        const channel = await interaction.client.channels.fetch(entry.channelId).catch(() => null);
        const message = await channel?.messages?.fetch(entry.messageId).catch(() => null);
        if (action === 'reply') {
            const reply = interaction.options.getString('reply', true).trim();
            entry.replies ||= [];
            entry.replies.push({ userId: interaction.user.id, text: reply, at: Date.now() });
            if (message) await message.reply({ content: `Staff reply to suggestion #${id}: ${reply}`, allowedMentions: { parse: [] } });
        } else {
            entry.status = action === 'reset' ? 'pending' : action;
            if (message) {
                const embed = EmbedBuilder.from(message.embeds[0] || new EmbedBuilder().setTitle(`Suggestion #${id}`).setDescription(entry.text)).setFields({ name: 'Status', value: LABELS[entry.status] || entry.status });
                await message.edit({ embeds: [embed] });
            }
        }
        await saveCommunityState(interaction.client, interaction.guildId, 'suggestions', state);
        return InteractionHelper.safeEditReply(interaction, { content: action === 'reply' ? `Replied to suggestion **#${id}**.` : `Suggestion **#${id}** status set to **${LABELS[entry.status]}**.` });
    },
};
