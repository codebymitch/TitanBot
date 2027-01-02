import { SlashCommandBuilder } from 'discord.js';
import { createEmbed, errorEmbed, successEmbed, infoEmbed, warningEmbed } from '../../utils/embeds.js';
import { getEconomyData, addMoney, removeMoney, setEconomyData } from '../../utils/economy.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import EconomyService from '../../services/economyService.js';

export default {
    data: new SlashCommandBuilder()
        .setName('pay')
        .setDescription('Pay another user some of your cash')
        .addUserOption(option =>
            option
                .setName('user')
                .setDescription('User to pay')
                .setRequired(true)
        )
        .addIntegerOption(option =>
            option
                .setName('amount')
                .setDescription('Amount to pay')
                .setRequired(true)
                .setMinValue(1)
                .setAutocomplete(true)
        ),

    async autocomplete(interaction, client) {
        const focused = String(interaction.options.getFocused() || '').trim();
        const suggestions = [];
        try {
            const userData = await getEconomyData(client, interaction.guildId, interaction.user.id);
            const wallet = Math.max(0, Math.floor(Number(userData?.wallet || 0)));
            if (wallet > 0) {
                suggestions.push({ name: `All Cash ($${wallet.toLocaleString()})`, value: wallet });
                const half = Math.floor(wallet / 2);
                if (half > 0) {
                    suggestions.push({ name: `50% Cash ($${half.toLocaleString()})`, value: half });
                }
            }
        } catch {
            // Fallback to static presets
        }

        for (const amt of [100, 500, 1000, 5000, 10000, 25000]) {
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
        const deferred = await InteractionHelper.safeDefer(interaction);
        if (!deferred) return;
            
            const senderId = interaction.user.id;
            const receiver = interaction.options.getUser("user");
            const amount = interaction.options.getInteger("amount");
            const guildId = interaction.guildId;

            logger.debug(`[ECONOMY] Pay command initiated`, { 
                senderId, 
                receiverId: receiver.id,
                amount,
                guildId
            });

            if (receiver.bot) {
                throw createError(
                    "Cannot pay bot",
                    ErrorTypes.VALIDATION,
                    "You cannot pay a bot.",
                    { receiverId: receiver.id, isBot: true }
                );
            }
            
            if (receiver.id === senderId) {
                throw createError(
                    "Cannot pay self",
                    ErrorTypes.VALIDATION,
                    "You cannot pay yourself.",
                    { senderId, receiverId: receiver.id }
                );
            }
            
            if (amount <= 0) {
                throw createError(
                    "Invalid payment amount",
                    ErrorTypes.VALIDATION,
                    "Amount must be greater than zero.",
                    { amount, senderId }
                );
            }

            const [senderData, receiverData] = await Promise.all([
                getEconomyData(client, guildId, senderId),
                getEconomyData(client, guildId, receiver.id)
            ]);

            if (!senderData) {
                throw createError(
                    "Failed to load sender economy data",
                    ErrorTypes.DATABASE,
                    "Failed to load your economy data. Please try again later.",
                    { userId: senderId, guildId }
                );
            }
            
            if (!receiverData) {
                throw createError(
                    "Failed to load receiver economy data",
                    ErrorTypes.DATABASE,
                    "Failed to load the receiver's economy data. Please try again later.",
                    { userId: receiver.id, guildId }
                );
            }

            const result = await EconomyService.transferMoney(
                client, 
                guildId, 
                senderId, 
                receiver.id, 
                amount
            );

            const updatedSenderData = await getEconomyData(client, guildId, senderId);
            const updatedReceiverData = await getEconomyData(client, guildId, receiver.id);

            const embed = successEmbed(
                'Payment Successful',
                `You successfully paid **${receiver.username}** the amount of **$${amount.toLocaleString()}**!`
            )
                .addFields(
                    {
                        name: "Payment Amount",
                        value: `$${amount.toLocaleString()}`,
                        inline: true,
                    },
                    {
                        name: "Your New Balance",
                        value: `$${updatedSenderData.wallet.toLocaleString()}`,
                        inline: true,
                    },
                )
                .setFooter({
                    text: `Paid to ${receiver.tag}`,
                    iconURL: receiver.displayAvatarURL(),
                });

            await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });

            logger.info(`[ECONOMY] Payment sent successfully`, {
                senderId,
                receiverId: receiver.id,
                amount,
                senderBalance: updatedSenderData.wallet,
                receiverBalance: updatedReceiverData.wallet
            });

            try {
                const receiverEmbed = createEmbed({ 
                    title: "Incoming Payment!", 
                    description: `${interaction.user.username} paid you **$${amount.toLocaleString()}**.` 
                }).addFields({
                    name: "Your New Cash",
                    value: `$${updatedReceiverData.wallet.toLocaleString()}`,
                    inline: true,
                });
                await receiver.send({ embeds: [receiverEmbed] });
            } catch (e) {
                    logger.warn(`Could not DM user ${receiver.id}: ${e.message}`);
            }
    }, { command: 'pay' })
};