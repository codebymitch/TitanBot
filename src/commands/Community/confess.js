import { EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { randomUUID } from 'node:crypto';
import { getCommunityState, saveCommunityState } from '../../services/communityFeatureService.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder()
        .setName('confess')
        .setDescription('Post an anonymous confession')
        .addStringOption(option => option.setName('message').setDescription('Your confession').setRequired(true).setMaxLength(1800))
        .addStringOption(option => option.setName('server').setDescription('Optional destination server ID (defaults to this server)').setRequired(false)),
    async execute(interaction) {
        if (!interaction.inGuild()) return interaction.reply({ content: 'Use this command in a server.', flags: MessageFlags.Ephemeral });
        await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        const message = interaction.options.getString('message', true).trim();
        const serverId = interaction.options.getString('server')?.trim() || interaction.guildId;
        const targetGuild = interaction.client.guilds.cache.get(serverId) || (serverId === interaction.guildId ? interaction.guild : null);
        if (!targetGuild) return InteractionHelper.safeEditReply(interaction, { content: 'I cannot find that destination server. Use its server ID and make sure Moni Mod is in it.' });
        if (targetGuild.id !== interaction.guildId && !(await targetGuild.members.fetch(interaction.user.id).catch(() => null))) {
            return InteractionHelper.safeEditReply(interaction, { content: 'You need to be a member of the destination server to post there.' });
        }
        const targetChannel = targetGuild.id === interaction.guildId ? interaction.channel : targetGuild.systemChannel;
        if (!targetChannel?.isTextBased() || !targetChannel.permissionsFor(interaction.client.user)?.has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
            return InteractionHelper.safeEditReply(interaction, { content: 'I need a text channel where I can send messages and embeds to post the confession.' });
        }
        const state = await getCommunityState(interaction.client, targetGuild.id, 'confessions', { blockedUsers: [], entries: {} });
        if ((state.blockedUsers || []).includes(interaction.user.id)) {
            return InteractionHelper.safeEditReply(interaction, { content: 'You are blocked from posting confessions in that server.' });
        }
        const recordId = randomUUID().slice(0, 8);
        const post = await targetChannel.send({
            embeds: [new EmbedBuilder().setColor(0xB91C1C).setTitle('Anonymous Confession').setDescription(message).setFooter({ text: `Confession ${recordId}` }).setTimestamp()],
            allowedMentions: { parse: [] },
        });
        state.entries = { ...(state.entries || {}), [recordId]: { authorId: interaction.user.id, channelId: targetChannel.id, messageId: post.id, createdAt: Date.now() } };
        await saveCommunityState(interaction.client, targetGuild.id, 'confessions', state);
        return InteractionHelper.safeEditReply(interaction, { content: `Your confession was posted anonymously in ${targetChannel}.` });
    },
};
