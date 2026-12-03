import {
    SlashCommandBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
} from "discord.js";
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { createEmbed } from "../../utils/embeds.js";
import {
    createSelectMenu,
} from "../../utils/components.js";
import { isBotOwner } from "../../config/bot.js";
import {
    formatCategoryName,
    getCategoryIcon,
    getCommandCategories,
} from "../../config/commands/commandCategories.js";
import {
    createHelpCloseButton,
    HELP_MENU_TIMEOUT_MS,
} from "../../handlers/help/helpComponents.js";
import { logger } from "../../utils/logger.js";

const CATEGORY_SELECT_ID = "help-category-select";
const ALL_COMMANDS_ID = "help-all-commands";
const HELP_FALLBACK_MESSAGE = "Menu bantuan sedang bermasalah. Silakan coba lagi sebentar.";

export async function createInitialHelpMenu(client, viewerId = null) {
    const categories = getCommandCategories(client, {
        includeOwner: isBotOwner(viewerId),
    });

    const options = categories.map((category) => {
        const categoryName = formatCategoryName(category);
        const icon = getCategoryIcon(category);
        return {
            label: `${icon} ${categoryName}`,
            description: `Browse ${categoryName} commands`,
            value: category,
        };
    });

    const botName = client?.user?.username || "Bot";
    const embed = createEmbed({
        title: `📖 ${botName} Help`,
        description: 'Set up your server, pick what to enable, then browse commands below.',
        color: 'primary',
        thumbnail: client?.user?.displayAvatarURL?.({ size: 1024 }),
        fields: [
            {
                name: '🚀 Getting Started',
                value: [
                    '**1. Configure** — Run `/configwizard` to set up this server.',
                    '**2. Choose features** — Use `/commands dashboard` to enable or disable commands.',
                    '**3. Browse** — Select a category or “All Commands” below.',
                ].join('\n'),
                inline: false,
            },
            {
                name: 'ℹ️ How It Works',
                value: [
                    '• Commands are grouped by feature and include usage descriptions.',
                    '• Server settings and command access are managed per server.',
                    '• Some commands require permissions or additional setup.',
                ].join('\n'),
                inline: false,
            },
        ],
    });

    embed.setFooter({ text: "Page 1 · Made with ❤️" });

    const supportButton = new ButtonBuilder()
        .setLabel("🙏🏼 Support Server")
        .setURL("https://discord.gg/wmxB2qgUBQ")
        .setStyle(ButtonStyle.Link);

    const allCommandsButton = new ButtonBuilder()
        .setCustomId(ALL_COMMANDS_ID)
        .setLabel("All Commands")
        .setEmoji("📋")
        .setStyle(ButtonStyle.Primary);

    const selectRow = createSelectMenu(
        CATEGORY_SELECT_ID,
        "Select a category to view commands",
        options,
    );

    const buttonRow = new ActionRowBuilder().addComponents([
        supportButton,
        allCommandsButton,
        createHelpCloseButton(),
    ]);

    return {
        embeds: [embed],
        components: [buttonRow, selectRow],
    };
}

export default {
    slashOnly: true,
    data: new SlashCommandBuilder()
        .setName("help")
        .setDescription("Displays the help menu with all available commands"),

    async execute(interaction, guildConfig, client) {
        const deferred = await InteractionHelper.safeDefer(interaction);
        if (!deferred) return;

        let payload;
        try {
            payload = await createInitialHelpMenu(client, interaction.user.id);
        } catch (error) {
            logger.error("Failed to build /help menu", {
                event: "command.help.render_failed",
                traceId: interaction.traceContext?.traceId || interaction.traceId,
                guildId: interaction.guildId,
                userId: interaction.user.id,
                error,
            });
        }

        let sent = payload
            ? await InteractionHelper.safeEditReply(interaction, payload)
            : false;

        if (!sent) {
            logger.warn("Interactive /help menu failed; sending text fallback", {
                event: "command.help.fallback",
                traceId: interaction.traceContext?.traceId || interaction.traceId,
                guildId: interaction.guildId,
                userId: interaction.user.id,
            });
            sent = await InteractionHelper.safeEditReply(interaction, {
                content: HELP_FALLBACK_MESSAGE,
                embeds: [],
                components: [],
            });
        }

        if (sent) {
            const timeout = setTimeout(() => {
                interaction.deleteReply().catch(() => {});
            }, HELP_MENU_TIMEOUT_MS);
            timeout.unref?.();
        }
    },
};
