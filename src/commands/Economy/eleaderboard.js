import { SlashCommandBuilder } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder()
        .setName("eleaderboard")
        .setDescription("View the server's top 10 richest users.")
        .setDMPermission(false),

    execute: withErrorHandling(async (interaction, config, client) => {
        const deferred = await InteractionHelper.safeDefer(interaction);
        if (!deferred) return;

            const guildId = interaction.guildId;

            logger.debug(`[ECONOMY] Leaderboard requested`, { guildId });

            const { db, pgDb, getEconomyPrefix } = await import('../../utils/database.js');
            let topUsers = null;
            let totalEntries = 0;
            let userRank = 0;

            if (db.isAvailable() && typeof pgDb.getTopEconomy === 'function') {
                const topRows = await pgDb.getTopEconomy(guildId, 100);
                if (Array.isArray(topRows)) {
                    totalEntries = topRows.length;
                    userRank = topRows.findIndex((u) => u.userId === interaction.user.id) + 1;
                    topUsers = topRows.slice(0, 10).map((u) => ({ userId: u.userId, net_worth: u.netWorth }));
                }
            }

            if (!topUsers) {
                const prefix = getEconomyPrefix(guildId);

                let allKeys = await client.db.list(prefix);

                if (!Array.isArray(allKeys)) {
                    allKeys = [];
                }

                if (allKeys.length === 0) {
                    throw createError(
                        "No economy data found",
                        ErrorTypes.VALIDATION,
                        "No economy data found for this server."
                    );
                }

                const allUserData = [];

                for (const key of allKeys) {
                    const userId = key.replace(prefix, "");
                    const userData = await client.db.get(key);

                    if (userData) {
                        allUserData.push({
                            userId: userId,
                            net_worth: (userData.wallet || 0) + (userData.bank || 0),
                        });
                    }
                }

                allUserData.sort((a, b) => b.net_worth - a.net_worth);
                totalEntries = allUserData.length;
                topUsers = allUserData.slice(0, 10);
                userRank = allUserData.findIndex((u) => u.userId === interaction.user.id) + 1;
            }

            if (topUsers.length === 0) {
                throw createError(
                    "No economy data found",
                    ErrorTypes.VALIDATION,
                    "No economy data found for this server."
                );
            }
            const rankEmoji = ["🥇", "🥈", "🥉"];
            const leaderboardEntries = [];

            for (let i = 0; i < topUsers.length; i++) {
                const user = topUsers[i];
                const rank = i + 1;
                const emoji = rankEmoji[i] || `**#${rank}**`;

                leaderboardEntries.push(
                    `${emoji} <@${user.userId}> - 🏦 ${user.net_worth.toLocaleString()}`,
                );
            }

            logger.info(`[ECONOMY] Leaderboard generated`, { 
                guildId, 
                userCount: totalEntries,
                userRank 
            });

            const description = leaderboardEntries.length > 0
                ? leaderboardEntries.join("\n")
                : "No economy data is available for this server yet.";

            const embed = createEmbed({
                title: `Economy Leaderboard`,
                description,
                footer: `Your Rank: ${userRank > 0 ?`#${userRank}`: "No ranking data available"}`,
            });

            await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    }, { command: 'eleaderboard' })
};