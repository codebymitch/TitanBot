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
    getCategoryDescription,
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

// Discord membatasi satu select menu maksimal 25 opsi dan satu pesan maksimal
// 5 action row. Kalau kategori melebihi 25, pecah ke beberapa select menu —
// sisakan 1 baris untuk tombol, jadi maksimal 4 baris select.
const SELECT_MAX_OPTIONS = 25;
const MAX_SELECT_ROWS = 4;

export async function createInitialHelpMenu(client, viewerId = null) {
    const categories = getCommandCategories(client, {
        includeOwner: isBotOwner(viewerId),
    });

    const options = categories.map((category) => {
        const categoryName = formatCategoryName(category);
        const icon = getCategoryIcon(category);
        return {
            label: `${icon} ${categoryName}`,
            description: getCategoryDescription(category) || `Browse ${categoryName} commands`,
            value: category,
        };
    });

    const botName = client?.user?.username || "Bot";
    const embed = createEmbed({
        title: `📖 ${botName} Help`,
        description: 'Atur server kamu, pilih fitur yang ingin diaktifkan, lalu lihat daftar perintah di bawah ini',
        color: 'primary',
        thumbnail: client?.user?.displayAvatarURL?.({ size: 1024 }),
        fields: [
            {
                name: '🚀 Getting Started',
                value: [
                    '**1** Konfigurasi - Jalankan `/configwizard` untuk mengatur server ini',
                    '**2** Pilih Fitur - Gunakan `/commands dashboard` untuk mengaktifkan atau menonaktifkan perintah',
                    '**3** Jelajahi - Pilih kategori atau **📋 All Commands** di bawah ini',
                ].join('\n'),
                inline: false,
            },
            {
                name: 'ℹ️ How It Works',
                value: [
                    '• Perintah dikelompokkan berdasarkan fitur dan dilengkapi dengan penjelasan cara penggunaannya',
                    
                    '• Pengaturan server dan akses perintah dikelola secara terpisah di setiap server',
                    
                    '• Beberapa perintah memerlukan izin khusus atau pengaturan tambahan',
                ].join('\n'),
                inline: false,
            },
        ],
    });

    embed.setFooter({ text: "Page 1 · Made with cinta" });

    const supportButton = new ButtonBuilder()
        .setLabel("✍🏼 Support Server")
        .setURL("https://discord.gg/wmxB2qgUBQ")
        .setStyle(ButtonStyle.Link);

    const allCommandsButton = new ButtonBuilder()
        .setCustomId(ALL_COMMANDS_ID)
        .setLabel("All Commands")
        .setEmoji("📋")
        .setStyle(ButtonStyle.Primary);

    const selectRow = buildCategorySelectRows(options);

    const buttonRow = new ActionRowBuilder().addComponents([
        supportButton,
        allCommandsButton,
        createHelpCloseButton(),
    ]);

    return {
        embeds: [embed],
        components: [buttonRow, ...selectRow],
    };
}

/**
 * Susun select menu kategori. Kalau kategori melebihi batas 25 opsi, pecah ke
 * beberapa select menu dengan customId `help-category-select[:n]` — router
 * memakai bagian sebelum ':' sehingga semuanya tetap ditangani handler yang sama.
 * Opsi dibagi rata antar menu, jadi tetap ringkas (mis. 28 kategori -> 2 menu).
 */
function buildCategorySelectRows(options) {
    const total = options.length;
    if (total === 0) return [];

    const rowCount = Math.min(
        Math.ceil(total / SELECT_MAX_OPTIONS),
        MAX_SELECT_ROWS,
    );
    const perRow = Math.ceil(total / rowCount);

    const rows = [];
    for (let index = 0; index < total; index += perRow) {
        const chunk = options.slice(index, index + perRow);
        const customId = rows.length === 0
            ? CATEGORY_SELECT_ID
            : `${CATEGORY_SELECT_ID}:${rows.length + 1}`;

        rows.push(
            createSelectMenu(
                customId,
                rows.length === 0 ? "Select a category to view commands" : "More categories",
                chunk,
            ),
        );
    }

    return rows;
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
