import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { successEmbed, buildUserErrorEmbed } from '../../utils/embeds.js';
import { getEconomyData, setEconomyData, getMaxBankCapacity } from '../../utils/economy.js';
import { evaluateAndAwardAchievements } from '../../services/progressionRoleService.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
    data: new SlashCommandBuilder()
        .setName('deposit')
        .setDescription('Deposit money from your wallet into your bank')
        .addStringOption(option =>
            option
                .setName('amount')
                .setDescription('Amount to deposit (select a preset or enter a number)')
                .setRequired(true)
                .setAutocomplete(true)
        ),

    async autocomplete(interaction, client) {
        const focused = String(interaction.options.getFocused() || '').trim().toLowerCase();
        const suggestions = [];
        try {
            const userData = await getEconomyData(client, interaction.guildId, interaction.user.id);
            const wallet = Math.max(0, Math.floor(Number(userData?.wallet || 0)));
            if (wallet > 0) {
                suggestions.push({ name: `All Cash ($${wallet.toLocaleString()})`, value: 'all' });
                const half = Math.floor(wallet / 2);
                if (half > 0) {
                    suggestions.push({ name: `50% Cash ($${half.toLocaleString()})`, value: String(half) });
                }
            }
        } catch {
            suggestions.push({ name: 'All Cash (all)', value: 'all' });
        }

        for (const amt of [500, 1000, 5000, 10000, 50000]) {
            suggestions.push({ name: `$${amt.toLocaleString()}`, value: String(amt) });
        }

        const filtered = suggestions.filter(
            (s) => !focused || s.name.toLowerCase().includes(focused) || s.value.includes(focused),
        );
        if (/^\d+$/.test(focused) && !filtered.some((s) => s.value === focused)) {
            filtered.unshift({ name: `$${parseInt(focused, 10).toLocaleString()} (Custom)`, value: focused });
        }
        await interaction.respond(filtered.slice(0, 25)).catch(() => {});
    },

    execute: withErrorHandling(async (interaction, config, client) => {
        const deferred = await InteractionHelper.safeDefer(interaction);
        if (!deferred) return;
        
        const userId = interaction.user.id;
            const guildId = interaction.guildId;
            const amountInput = interaction.options.getString("amount");

            const userData = await getEconomyData(client, guildId, userId);
            
            if (!userData) {
                throw createError(
                    "Failed to load economy data",
                    ErrorTypes.DATABASE,
                    "Failed to load your economy data. Please try again later.",
                    { userId, guildId }
                );
            }
            
            const maxBank = getMaxBankCapacity(userData);
            let depositAmount;

            if (amountInput.toLowerCase() === "all") {
                depositAmount = userData.wallet;
            } else {
                depositAmount = parseInt(amountInput);

                if (isNaN(depositAmount) || depositAmount <= 0) {
                    throw createError(
                        "Invalid deposit amount",
                        ErrorTypes.VALIDATION,
                        `Please enter a valid number or 'all'. You entered: \`${amountInput}\``,
                        { amountInput, userId }
                    );
                }
            }

            if (depositAmount === 0) {
                throw createError(
                    "Zero deposit amount",
                    ErrorTypes.VALIDATION,
                    "You have no cash to deposit.",
                    { userId, walletBalance: userData.wallet }
                );
            }

            if (depositAmount > userData.wallet) {
                depositAmount = userData.wallet;
                await interaction.followUp({
                    embeds: [
                        buildUserErrorEmbed(
                            'validation',
                            `You tried to deposit more than you have. Depositing your remaining cash: **$${depositAmount.toLocaleString()}**`
                        )
                    ],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const availableSpace = maxBank - userData.bank;

            if (availableSpace <= 0) {
                throw createError(
                    "Bank is full",
                    ErrorTypes.VALIDATION,
                    `Your bank is currently full (Max Capacity: $${maxBank.toLocaleString()}). Purchase a **Bank Upgrade** to increase your limit.`,
                    { maxBank, currentBank: userData.bank, userId }
                );
            }

            if (depositAmount > availableSpace) {
                const originalDepositAmount = depositAmount;
                depositAmount = availableSpace;

                if (amountInput.toLowerCase() !== "all") {
                    await interaction.followUp({
                        embeds: [
                            buildUserErrorEmbed(
                                'validation',
                                `You only had space for **$${depositAmount.toLocaleString()}** in your bank account (Max: $${maxBank.toLocaleString()}). The rest remains in your cash.`
                            )
                        ],
                        flags: MessageFlags.Ephemeral,
                    });
                }
            }

            if (depositAmount === 0) {
                throw createError(
                    "No space or cash for deposit",
                    ErrorTypes.VALIDATION,
                    "The amount you tried to deposit was either 0 or exceeded your bank capacity after checking your cash balance.",
                    { depositAmount, availableSpace, walletBalance: userData.wallet }
                );
            }

            userData.wallet -= depositAmount;
            userData.bank += depositAmount;
            userData.stats = userData.stats || {};
            userData.stats.maxBankBalance = Math.max(Number(userData.stats.maxBankBalance) || 0, userData.bank);

            await setEconomyData(client, guildId, userId, userData);
            await evaluateAndAwardAchievements(client, interaction.guild, interaction.member, userData, {
                channel: interaction.channel,
                announce: true,
            }).catch(() => {});

            const embed = successEmbed(
                'Deposit Successful',
                `You successfully deposited **$${depositAmount.toLocaleString()}** into your bank.`
            )
                .addFields(
                    {
                        name: "New Cash Balance",
                        value: `$${userData.wallet.toLocaleString()}`,
                        inline: true,
                    },
                    {
                        name: "New Bank Balance",
                        value: `$${userData.bank.toLocaleString()} / $${maxBank.toLocaleString()}`,
                        inline: true,
                    },
                );

            await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    }, { command: 'deposit' })
};