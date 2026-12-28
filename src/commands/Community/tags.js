import { EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { getCommunityState, saveCommunityState } from '../../services/communityFeatureService.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder().setName('tags').setDescription('Create and use server tags')
        .addSubcommand(s => s.setName('use').setDescription('Show a tag').addStringOption(o => o.setName('name').setDescription('Tag name').setRequired(true)))
        .addSubcommand(s => s.setName('add').setDescription('Add a tag').addStringOption(o => o.setName('name').setDescription('Tag name').setRequired(true).setMaxLength(32)).addStringOption(o => o.setName('content').setDescription('Tag text').setRequired(true).setMaxLength(1800)))
        .addSubcommand(s => s.setName('random').setDescription('Get a random tag'))
        .addSubcommand(s => s.setName('search').setDescription('Search for tags containing a keyword').addStringOption(o => o.setName('query').setDescription('Keyword to search for').setRequired(true)))
        .addSubcommand(s => s.setName('remove').setDescription('Remove a tag').addStringOption(o => o.setName('name').setDescription('Tag name').setRequired(true)))
        .addSubcommand(s => s.setName('menu').setDescription('Manage and view server tags')),
    async execute(interaction) {
        if (!interaction.inGuild()) return interaction.reply({ content: 'Use this command in a server.', flags: MessageFlags.Ephemeral });
        await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        const action = interaction.options.getSubcommand();
        const state = await getCommunityState(interaction.client, interaction.guildId, 'tags', { tags: {} });
        state.tags ||= {};
        const key = interaction.options.getString('name')?.trim().toLowerCase();
        if (action === 'add') {
            const name = key;
            if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(name || '')) return InteractionHelper.safeEditReply(interaction, { content: 'Use 1–32 letters, numbers, underscores, or hyphens for the tag name.' });
            if (state.tags[name]) return InteractionHelper.safeEditReply(interaction, { content: `The tag **${name}** already exists.` });
            state.tags[name] = { content: interaction.options.getString('content', true).trim(), createdBy: interaction.user.id, createdAt: Date.now() };
            await saveCommunityState(interaction.client, interaction.guildId, 'tags', state);
            return InteractionHelper.safeEditReply(interaction, { content: `Added tag **${name}**.` });
        }
        if (action === 'remove') {
            if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return InteractionHelper.safeEditReply(interaction, { content: 'You need the **Manage Server** permission to remove tags.' });
            if (!state.tags[key]) return InteractionHelper.safeEditReply(interaction, { content: `Tag **${key}** was not found.` });
            delete state.tags[key];
            await saveCommunityState(interaction.client, interaction.guildId, 'tags', state);
            return InteractionHelper.safeEditReply(interaction, { content: `Removed tag **${key}**.` });
        }
        if (action === 'use') {
            const tag = state.tags[key];
            return InteractionHelper.safeEditReply(interaction, tag ? { content: tag.content, allowedMentions: { parse: [], users: [], roles: [] } } : { content: `Tag **${key}** was not found.` });
        }
        if (action === 'random') {
            const names = Object.keys(state.tags);
            if (!names.length) return InteractionHelper.safeEditReply(interaction, { content: 'There are no tags in this server yet.' });
            const name = names[Math.floor(Math.random() * names.length)];
            return InteractionHelper.safeEditReply(interaction, { embeds: [new EmbedBuilder().setColor(0xB91C1C).setTitle(`Tag: ${name}`).setDescription(state.tags[name].content)] });
        }
        if (action === 'search') {
            const query = interaction.options.getString('query', true).trim().toLowerCase();
            const matches = Object.entries(state.tags).filter(([name, tag]) => name.includes(query) || tag.content.toLowerCase().includes(query)).slice(0, 20);
            return InteractionHelper.safeEditReply(interaction, { content: matches.length ? matches.map(([name]) => `• ${name}`).join('\n') : `No tags matched **${query}**.` });
        }
        const names = Object.keys(state.tags).sort();
        return InteractionHelper.safeEditReply(interaction, { embeds: [new EmbedBuilder().setColor(0xB91C1C).setTitle('Server Tags').setDescription(names.length ? names.map(name => `• ${name}`).join('\n') : 'No tags have been created yet. Use `/tags add` to create one.').setFooter({ text: `${names.length} tag(s)` })] });
    },
};
