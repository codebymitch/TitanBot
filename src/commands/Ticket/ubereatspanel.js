import { getColor } from '../../config/bot.js';
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from 'discord.js';
import { getGuildConfig, setGuildConfig } from '../../services/config/guildConfig.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';

const TICKET_OPENER_ROLE_ID = '1576393151680225290';

const PANEL_MESSAGE = `:svc_ubereats: **50% OFF Uber Eats — Delivery Only**
Your favorites, for less. Open a ticket and we’ll guide you through your order.

🛒 **Minimum $30 order**
🍽️ **Big chains & local restaurants**
🛵 **Delivery only**

**Start Here**
1. Open a ticket and send your Uber Eats group link.
2. Place your order through the group link.
3. Send a screenshot of your final Uber Eats total at checkout.
4. GleeMart will calculate your price with **50% OFF** (or **60% OFF** for Boosters).

:cur_money_bag: **Accepted Payments**
**Chime** • **Zelle** • **Crypto**

👑 **Your Team**
<@754770403049865237>`;

function resolveCustomEmojis(guild, client, message) {
    return message.replace(/:([a-zA-Z0-9_]+):/g, (match, name) => {
        const emoji =
            guild.emojis.cache.find((item) => item.name === name) ||
            client.emojis.cache.find((item) => item.name === name);
        return emoji ? emoji.toString() : match;
    });
}

export default {
    data: new SlashCommandBuilder()
        .setName('ubereatspanel')
        .setDescription('Post the GleeMart Uber Eats ticket panel.')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    category: 'ticket',

    async execute(interaction, config, client) {
        if (!interaction.member?.permissions.has(PermissionFlagsBits.ManageChannels)) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: 'You need the Manage Channels permission to post the Uber Eats panel.',
            });
        }

        const deferred = await InteractionHelper.safeDefer(interaction, {
            flags: MessageFlags.Ephemeral,
        });
        if (!deferred) return;

        const guildConfig = await getGuildConfig(client, interaction.guildId);
        const panelChannelId = guildConfig?.ticketPanelChannelId;

        if (!panelChannelId) {
            return replyUserError(interaction, {
                type: ErrorTypes.CONFIGURATION,
                message: 'The ticket system has not been set up yet. Run /ticket setup first so I know which channel to use.',
            });
        }

        const panelChannel = await interaction.guild.channels.fetch(panelChannelId).catch(() => null);
        if (!panelChannel?.isTextBased()) {
            return replyUserError(interaction, {
                type: ErrorTypes.CONFIGURATION,
                message: 'The configured ticket panel channel could not be found. Use /ticket dashboard to fix the ticket setup.',
            });
        }

        const panelBody = PANEL_MESSAGE.replace(/^:svc_ubereats: \*\*50% OFF Uber Eats — Delivery Only\*\*\n/, '');
        const panelMessage = resolveCustomEmojis(interaction.guild, interaction.client, panelBody);

        const uberEatsLogo = 'https://upload.wikimedia.org/wikipedia/commons/9/9c/Uber_Eats.png';

        const embed = new EmbedBuilder()
            .setAuthor({
                name: 'GleeMart — Powered by Uber Eats',
                iconURL: uberEatsLogo,
            })
            .setTitle(resolveCustomEmojis(
                interaction.guild,
                interaction.client,
                ':svc_ubereats: **50% OFF Uber Eats — Delivery Only**',
            ))
            .setDescription(panelMessage)
            .setThumbnail(uberEatsLogo)
            .setColor('#00D084')
            .setFooter({ text: 'GleeMart • Uber Eats Delivery' });

        const buttonRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('create_ticket')
                .setLabel(guildConfig.ticketButtonLabel || 'Create Ticket')
                .setStyle(ButtonStyle.Success)
                .setEmoji('📩'),
        );

        // Refresh the already configured panel; never add duplicates just to update pricing.
        let existingPanel = guildConfig.ticketPanelMessageId
            ? await panelChannel.messages.fetch(guildConfig.ticketPanelMessageId).catch(() => null)
            : null;
        if (!existingPanel) {
            const recentPanels = await panelChannel.messages.fetch({ limit: 50 });
            existingPanel = recentPanels.find((message) =>
                message.author?.id === client.user.id
                && message.embeds?.[0]?.author?.name === 'GleeMart — Powered by Uber Eats'
            );
        }
        const sentPanel = existingPanel
            ? await existingPanel.edit({ embeds: [embed], components: [buttonRow] })
            : await panelChannel.send({ embeds: [embed], components: [buttonRow] });

        guildConfig.ticketPanelMessageId = sentPanel.id;
        guildConfig.ticketPanelMessage = panelMessage;
        guildConfig.ticketOpenerRoleId = TICKET_OPENER_ROLE_ID;
        guildConfig.uberEatsDeliveryGuideEnabled = true;

        if (client.db) {
            await setGuildConfig(client, interaction.guildId, guildConfig);
        }

        return InteractionHelper.safeEditReply(interaction, {
            content: `✅ Uber Eats panel refreshed in ${panelChannel} without duplicating existing tickets.`,
        });
    },
};
