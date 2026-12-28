import { EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import gcreate from '../Giveaway/gcreate.js';
import gend from '../Giveaway/gend.js';
import gdelete from '../Giveaway/gdelete.js';
import greroll from '../Giveaway/greroll.js';
import { getGuildGiveaways } from '../../utils/giveaways.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder().setName('giveaways').setDescription('Create and manage giveaways')
        .addSubcommand(s => s.setName('start').setDescription('Start a giveaway').addStringOption(o => o.setName('duration').setDescription('Duration such as 30m, 1h, or 2d').setRequired(true)).addIntegerOption(o => o.setName('winners').setDescription('Number of winners').setRequired(true).setMinValue(1).setMaxValue(10)).addStringOption(o => o.setName('prize').setDescription('Giveaway prize').setRequired(true)).addChannelOption(o => o.setName('channel').setDescription('Where to post it').setRequired(false)))
        .addSubcommand(s => s.setName('end').setDescription('End a giveaway early').addStringOption(o => o.setName('messageid').setDescription('Giveaway message ID').setRequired(true)))
        .addSubcommand(s => s.setName('cancel').setDescription('Delete a giveaway without picking winners').addStringOption(o => o.setName('messageid').setDescription('Giveaway message ID').setRequired(true)))
        .addSubcommand(s => s.setName('reroll').setDescription('Reroll an ended giveaway').addStringOption(o => o.setName('messageid').setDescription('Giveaway message ID').setRequired(true)))
        .addSubcommand(s => s.setName('menu').setDescription('View and manage server giveaways')),
    async execute(interaction) {
        if (!interaction.inGuild()) return interaction.reply({ content: 'Use this command in a server.', flags: MessageFlags.Ephemeral });
        const action = interaction.options.getSubcommand();
        if (action === 'start') return gcreate.execute(interaction);
        if (action === 'end') return gend.execute(interaction);
        if (action === 'cancel') return gdelete.execute(interaction);
        if (action === 'reroll') return greroll.execute(interaction);
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.reply({ content: 'You need **Manage Server** to view the giveaway manager.', flags: MessageFlags.Ephemeral });
        await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        const giveaways = await getGuildGiveaways(interaction.client, interaction.guildId);
        const rows = giveaways.slice(-20).reverse().map(g => `• **${g.prize || 'Giveaway'}** — ${g.ended || g.isEnded ? 'Ended' : 'Active'} · <#${g.channelId}> · ID ${g.messageId}`);
        return InteractionHelper.safeEditReply(interaction, { embeds: [new EmbedBuilder().setColor(0xB91C1C).setTitle('Giveaway Manager').setDescription(rows.length ? rows.join('\n') : 'There are no giveaways in this server.').setFooter({ text: `${giveaways.length} giveaway(s)` })] });
    },
};
