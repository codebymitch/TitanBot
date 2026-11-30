import { createEmbed } from '../../utils/embeds.js';
import { createButton, getPaginationRow } from '../../utils/components.js';
import { Collection, ActionRowBuilder } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { handleInteractionError } from '../../utils/errorHandler.js';
import { isBotOwner } from '../../config/bot.js';
import {
    formatCategoryName,
    getCategoryIcon,
    getCommandCategories,
    OWNER_CATEGORIES,
} from '../../config/commands/commandCategories.js';

const BACK_BUTTON_ID = "help-back-to-main";
const ALL_COMMANDS_ID = "help-all-commands";
const PAGINATION_PREFIX = "help-page";
const CATEGORY_SELECT_ID = "help-category-select";
const FOOTER_TEXT = "Made with ❤️";
const SUBCOMMAND_TYPE = 1;
const SUBCOMMAND_GROUP_TYPE = 2;

export function buildHelpEntries(command, category) {
    const commandData = normalizeCommandData(command);
    if (!commandData?.name) {
        return [];
    }

    const baseName = commandData.name;
    const baseDescription = commandData.description || "No description";
    const options = commandData.options || [];

    const entries = [];

    for (const option of options) {
        if (!option) continue;

        if (option.type === SUBCOMMAND_TYPE) {
            entries.push({
                baseName,
                displayName: `${baseName} ${option.name}`,
                description: option.description || baseDescription,
                category,
            });
            continue;
        }

        if (option.type === SUBCOMMAND_GROUP_TYPE) {
            const nestedOptions = option.options || [];
            for (const nested of nestedOptions) {
                if (nested?.type !== SUBCOMMAND_TYPE) continue;

                entries.push({
                    baseName,
                    displayName: `${baseName} ${option.name} ${nested.name}`,
                    description: nested.description || option.description || baseDescription,
                    category,
                });
            }
        }
    }

    if (entries.length === 0) {
        entries.push({
            baseName,
            displayName: baseName,
            description: baseDescription,
            category,
        });
    }

    return entries;
}

function normalizeCommandData(command) {
    const rawData = command?.data;
    if (!rawData) {
        return null;
    }

    const jsonData = typeof rawData.toJSON === 'function' ? rawData.toJSON() : rawData;
    if (!jsonData?.name) {
        return null;
    }

    return {
        ...jsonData,
        options: Array.isArray(jsonData.options)
            ? jsonData.options.map((option) =>
                  typeof option?.toJSON === 'function' ? option.toJSON() : option,
              )
            : [],
    };
}

export function formatHelpCommandLine(command, registeredCommand = null, { includeCategory = true } = {}) {
    const mention = registeredCommand?.id
        ? `</${command.displayName}:${registeredCommand.id}>`
        : `\`/${command.displayName}\``;
    const description = String(command.description || 'No description provided.')
        .replace(/\s+/g, ' ')
        .slice(0, 180);

    return includeCategory
        ? `${mention} · **${command.category}**\n${description}`
        : `${mention}\n${description}`;
}

export function groupHelpEntriesByCategory(entries) {
    const groups = new Map();
    for (const entry of entries || []) {
        const category = entry.category || 'Other';
        if (!groups.has(category)) groups.set(category, []);
        groups.get(category).push(entry);
    }

    return [...groups.entries()].map(([category, commands]) => ({
        category,
        commands: commands.sort((left, right) => left.displayName.localeCompare(right.displayName)),
    }));
}

/**
 * Bangun entri help untuk satu kategori dari registry command yang SUDAH live
 * (setelah command digabung jadi subcommand). Command yang sudah diserap jadi
 * subcommand (`__groupParent`) dilewati supaya tidak dobel, sedangkan parent-nya
 * otomatis menampilkan semua subcommand hasil gabungan.
 */
function collectCategoryEntries(client, category) {
    const entries = [];

    if (!client?.commands) {
        return entries;
    }

    const categoryName = formatCategoryName(category);

    for (const command of client.commands.values()) {
        if (command.__groupParent) continue;
        if (!command?.data) continue;
        if (command.category !== category) continue;

        const commandData = normalizeCommandData(command);
        if (!commandData?.name) continue;

        entries.push(...buildHelpEntries(command, categoryName));
    }

    return entries;
}

async function createCategoryCommandsMenu(category, client, viewerId = null) {
    // Kategori khusus owner: jangan tampilkan ke non-owner.
    if (OWNER_CATEGORIES.has(category.toLowerCase()) && !isBotOwner(viewerId)) {
        const backButton = createButton(
            BACK_BUTTON_ID,
            "Back",
            "primary",
            "⬅️",
            false,
        );

        return {
            embeds: [createEmbed({
                title: "🔒 Owner Commands",
                description: "This category is only available to the bot owner.",
            })],
            components: [new ActionRowBuilder().addComponents(backButton)],
        };
    }

    const categoryName = formatCategoryName(category);
    const icon = getCategoryIcon(category);

    const categoryCommands = [];

    try {
        categoryCommands.push(...collectCategoryEntries(client, category));
    } catch (error) {
        logger.error(
            `Error building commands for category ${category}:`,
            error,
        );
    }

    categoryCommands.sort((a, b) => a.displayName.localeCompare(b.displayName));

    let registeredCommands = new Collection();
    try {
        if (client?.application?.commands?.fetch) {
            const commands = await client.application.commands.fetch();
            for (const cmd of commands.values()) {
                registeredCommands.set(cmd.name, cmd);
            }
        }
    } catch (error) {
        logger.error('Error fetching registered commands:', error);
    }

    const embed = createEmbed({
        title: `${icon} ${categoryName} Commands`,
        description: categoryCommands.length > 0
            ? `Click any command mention below to use it.`
            : `No commands found in the **${categoryName}** category.`
    });

    if (categoryCommands.length > 0) {
        const commandMentions = categoryCommands
            .map((cmd) => {
                const registeredCmd = registeredCommands.get(cmd.baseName);
                if (registeredCmd && registeredCmd.id) {
                    return `</${cmd.displayName}:${registeredCmd.id}> · ${cmd.description}`;
                }
                return `\`/${cmd.displayName}\` · ${cmd.description}`;
            })
            .join("\n");

        const maxLength = 1000;
        if (commandMentions.length <= maxLength) {
            embed.addFields({
                name: "Commands",
                value: commandMentions,
                inline: false,
            });
        } else {
            const chunks = [];
            let currentChunk = "";
            const lines = commandMentions.split("\n");

            for (const line of lines) {
                if ((currentChunk + "\n" + line).length > maxLength) {
                    if (currentChunk) chunks.push(currentChunk);
                    currentChunk = line;
                } else {
                    currentChunk += (currentChunk ? "\n" : "") + line;
                }
            }
            if (currentChunk) chunks.push(currentChunk);

            chunks.forEach((chunk, index) => {
                embed.addFields({
                    name: `Commands (Part ${index + 1})`,
                    value: chunk,
                    inline: false,
                });
            });
        }
    }

    embed.setFooter({ text: `Category Page 1 · ${FOOTER_TEXT}` });

    const backButton = createButton(
        BACK_BUTTON_ID,
        "Back",
        "primary",
        "⬅️",
        false,
    );

    const buttonRow = new ActionRowBuilder().addComponents(backButton);

    return {
        embeds: [embed],
        components: [buttonRow],
    };
}

export async function createAllCommandsMenu(page = 1, client, viewerId = null) {
    const commandsPerPage = 20;
    const allCommands = [];

    const categories = getCommandCategories(client, {
        includeOwner: isBotOwner(viewerId),
    });

    for (const category of categories) {
        // Kategori khusus owner disembunyikan dari daftar all-commands non-owner.
        if (OWNER_CATEGORIES.has(category.toLowerCase()) && !isBotOwner(viewerId)) {
            continue;
        }

        try {
            allCommands.push(...collectCategoryEntries(client, category)
                .sort((left, right) => left.displayName.localeCompare(right.displayName)));
        } catch (error) {
            logger.error(
                `Error building commands for category ${category}:`,
                error,
            );
        }
    }

    allCommands.forEach((entry) => {
        entry.category = formatCategoryName(entry.category);
    });

    let registeredCommands = new Collection();
    try {
        if (client?.application?.commands?.fetch) {
            const commands = await client.application.commands.fetch();
            for (const cmd of commands.values()) {
                registeredCommands.set(cmd.name, cmd);
            }
        }
    } catch (error) {
        logger.error('Error fetching registered commands:', error);
    }

    const totalPages = Math.max(1, Math.ceil(allCommands.length / commandsPerPage));
    const currentPage = Math.min(Math.max(Number(page) || 1, 1), totalPages);
    const startIndex = (currentPage - 1) * commandsPerPage;
    const endIndex = startIndex + commandsPerPage;
    const pageCommands = allCommands.slice(startIndex, endIndex);

    const embed = createEmbed({
        title: "📋 All Commands",
        description: allCommands.length > 0
            ? `Showing ${startIndex + 1}-${Math.min(endIndex, allCommands.length)} of ${allCommands.length} slash commands and subcommands, grouped by category.`
            : 'No commands are currently available.',
    });

    embed.setFooter({ text: `Page ${currentPage} of ${totalPages} · ${FOOTER_TEXT}` });

    if (pageCommands.length > 0) {
        const categoryGroups = groupHelpEntriesByCategory(pageCommands);
        for (const group of categoryGroups) {
            const commandLines = group.commands.map((command) =>
                formatHelpCommandLine(
                    command,
                    registeredCommands.get(command.baseName),
                    { includeCategory: false },
                ));
            const chunks = [];
            let currentChunk = '';
            for (const line of commandLines) {
                const candidate = currentChunk ? `${currentChunk}\n\n${line}` : line;
                if (candidate.length > 1000 && currentChunk) {
                    chunks.push(currentChunk);
                    currentChunk = line;
                } else {
                    currentChunk = candidate;
                }
            }
            if (currentChunk) chunks.push(currentChunk);

            for (const [index, chunk] of chunks.entries()) {
                embed.addFields({
                    name: index === 0 ? group.category : `${group.category} (continued)`,
                    value: chunk,
                    inline: false,
                });
            }
        }
    }

    const components = [];

    if (totalPages > 1) {
        const paginationRow = getPaginationRow(
            PAGINATION_PREFIX,
            currentPage,
            totalPages,
        );
        components.push(paginationRow);
    }

    const backButton = createButton(
        BACK_BUTTON_ID,
        "Back",
        "primary",
        "⬅️",
        false,
    );

    const buttonRow = new ActionRowBuilder().addComponents(backButton);
    components.push(buttonRow);

    return {
        embeds: [embed],
        components,
        currentPage,
        totalPages,
    };
}

export const helpCategorySelectMenu = {
    name: CATEGORY_SELECT_ID,
    async execute(interaction, client) {
        try {
            if (!interaction.deferred && !interaction.replied) {
                await interaction.deferUpdate();
            }

            const selectedCategory = interaction.values[0];

            if (selectedCategory === ALL_COMMANDS_ID) {
                const { embeds, components } = await createAllCommandsMenu(1, client, interaction.user.id);
                await interaction.editReply({
                    embeds,
                    components,
                });
            } else {
                const { embeds, components } = await createCategoryCommandsMenu(selectedCategory, client, interaction.user.id);
                await interaction.editReply({
                    embeds,
                    components,
                });
            }
        } catch (error) {
            if (error?.code === 40060 || error?.code === 10062) {
                logger.warn('Help category select interaction already acknowledged or expired.', {
                    event: 'interaction.help.select.unavailable',
                    errorCode: String(error.code),
                    customId: interaction.customId,
                    interactionId: interaction.id,
                });
                return;
            }

            await handleInteractionError(interaction, error, {
                type: 'select_menu',
                customId: interaction.customId,
                handler: 'help_category',
            });
        }
    },
};
