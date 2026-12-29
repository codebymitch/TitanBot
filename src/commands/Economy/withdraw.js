import { SlashCommandBuilder } from 'discord.js';
import { createEmbed, errorEmbed, successEmbed, infoEmbed, warningEmbed } from '../../utils/embeds.js';
import { getEconomyData, setEconomyData, getMaxBankCapacity } from '../../utils/economy.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';

import { InteractionHelper } from '../../utils/interactionHelper.js';
export default {
    data: new SlashCommandBuilder()
        .setName('withdraw')
        .setDescription('Withdraw money from your bank to your wallet')
        .addIntegerOption(option =>
            option
                .setName('amount')
                .setDescription('Amount to withdraw')
                .setRequired(true)
                .setMinValue(1)
                .setAutocomplete(true)
        ),

    async autocomplete(interaction, client) {
        const focused = String(interaction.options.getFocused() || '').trim();
        const suggestions = [];
        try {
            const userData = await getEconomyData(client, interaction.guildId, interaction.user.id);
            const bank = Math.max(0, Math.floor(Number(userData?.bank || 0)));
            if (bank > 0) {
                suggestions.push({ name: `All Bank ($${bank.toLocaleString()})`, value: bank });
                const half = Math.floor(bank / 2);
                if (half > 0) {
                    suggestions.push({ name: `50% Bank ($${half.toLocaleString()})`, value: half });
                }
            }
        } catch {
            // Fallback to static amounts
        }

        for (const amt of [500, 1000, 5000, 10000, 50000]) {
            if (!suggestions.some((s) => s.value === amt)) {
                suggestions.push({ name: `$${amt.toLocaleString()}`, value: amt });
            }
        }

        const filtered = suggestions.filter(
            (s) => !focused || s.name.toLowerCase().includes(focused.toLowerCase()) || String(s.value).includes(focused),
        );
        if (/^\d+$/.test(focused)) {
            const parsed = parseInt(focused, 10);
            if (parsed > 0 && !filtered.some((s) => s.value === parsed)) {
                filtered.unshift({ name: `$${parsed.toLocaleString()} (Custom)`, value: parsed });
            }
        }
        await interaction.respond(filtered.slice(0, 25)).catch(() => {});
    },

    execute: withErrorHandling(async (interaction, config, client) => {
        await InteractionHelper.safeDefer(interaction);
            
            const userId = interaction.user.id;
            const guildId = interaction.guildId;
            const amountInput = interaction.options.getInteger("amount");

            const userData = await getEconomyData(client, guildId, userId);
            
            if (!userData) {
                throw createError(
                    "Failed to load economy data",
                    ErrorTypes.DATABASE,
                    "Failed to load your economy data. Please try again later.",
                    { userId, guildId }
                );
            }

            let withdrawAmount = amountInput;

            if (withdrawAmount <= 0) {
                throw createError(
                    "Invalid withdrawal amount",
                    ErrorTypes.VALIDATION,
                    "You must withdraw a positive amount.",
                    { amount: withdrawAmount, userId }
                );
            }

            if (withdrawAmount > userData.bank) {
                withdrawAmount = userData.bank;
            }

            if (withdrawAmount === 0) {
                throw createError(
                    "Empty bank account",
                    ErrorTypes.VALIDATION,
                    "Your bank account is empty.",
                    { userId, bankBalance: userData.bank }
                );
            }

            userData.wallet += withdrawAmount;
            userData.bank -= withdrawAmount;

            await setEconomyData(client, guildId, userId, userData);

            const embed = successEmbed(
                'Withdrawal Successful',
                `You successfully withdrew **$${withdrawAmount.toLocaleString()}** from your bank.`
            )
                .addFields(
                    {
                        name: "New Cash Balance",
                        value: `$${userData.wallet.toLocaleString()}`,
                        inline: true,
                    },
                    {
                        name: "New Bank Balance",
                        value: `$${userData.bank.toLocaleString()}`,
                        inline: true,
                    },
                );

            await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    }, { command: 'withdraw' })
};