import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  SlashCommandBuilder,
} from 'discord.js';
import { createGameEmbed, disableRows } from '../Fun/modules/gameUtils.js';
import { getEconomyData, getJailStatus, setEconomyData, toDiscordTimestamp } from '../../utils/economy.js';
import { withErrorHandling, createError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { releaseCriminalOnBail } from '../../services/crimeConsequenceService.js';

function resolveDeductionPlan(payerData, bailCost, source = 'auto') {
  const wallet = Math.max(0, Math.floor(Number(payerData.wallet) || 0));
  const bank = Math.max(0, Math.floor(Number(payerData.bank) || 0));

  if (source === 'wallet') {
    if (wallet < bailCost) return { ok: false, needed: bailCost, available: wallet, label: 'Wallet' };
    return { ok: true, fromWallet: bailCost, fromBank: 0, label: 'Wallet' };
  }
  if (source === 'bank') {
    if (bank < bailCost) return { ok: false, needed: bailCost, available: bank, label: 'Bank' };
    return { ok: true, fromWallet: 0, fromBank: bailCost, label: 'Bank' };
  }

  // Auto: wallet first, then bank
  if (wallet + bank < bailCost) {
    return { ok: false, needed: bailCost, available: wallet + bank, label: 'Wallet + Bank' };
  }
  const fromWallet = Math.min(wallet, bailCost);
  const fromBank = bailCost - fromWallet;
  return {
    ok: true,
    fromWallet,
    fromBank,
    label: fromBank > 0 && fromWallet > 0 ? 'Wallet + Bank' : fromWallet > 0 ? 'Wallet' : 'Bank',
  };
}

export default {
  slashOnly: true,
  deferEphemeral: true,
  category: 'Economy',
  data: new SlashCommandBuilder()
    .setName('bail')
    .setDescription('Pay heavy bail to free a jailed criminal and lift their Discord timeout')
    .setDMPermission(false)
    .addUserOption((option) =>
      option
        .setName('user')
        .setDescription('The jailed member to bail out')
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName('payment_source')
        .setDescription('Where to deduct the bail payment from (default: Auto)')
        .setRequired(false)
        .addChoices(
          { name: 'Auto (Wallet + Bank)', value: 'auto' },
          { name: 'Wallet Only', value: 'wallet' },
          { name: 'Bank Only', value: 'bank' },
        ),
    ),

  execute: withErrorHandling(
    async (interaction, config, client) => {
      const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferred) return;

      const targetUser = interaction.options.getUser('user', true);
      const source = interaction.options.getString('payment_source') || 'auto';
      const guildId = interaction.guildId;
      const payerId = interaction.user.id;
      const now = Date.now();

      if (targetUser.bot) {
        throw createError('Invalid bail target', ErrorTypes.VALIDATION, 'Bots cannot be jailed or bailed out.');
      }
      if (targetUser.id === payerId) {
        throw createError('Cannot self-bail', ErrorTypes.VALIDATION, 'You cannot bail yourself out! Another player must run `/bail` for you.');
      }

      const [targetData, payerData] = await Promise.all([
        getEconomyData(client, guildId, targetUser.id),
        getEconomyData(client, guildId, payerId),
      ]);

      const jail = getJailStatus(targetData, now);
      if (!jail.isJailed) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: '🔓 Not In Jail',
              description: `<@${targetUser.id}> is not currently locked up.`,
              color: 0x06B6D4,
            }),
          ],
        });
      }

      const bailCost = Math.max(2500, jail.bailAmount || 2500);
      const plan = resolveDeductionPlan(payerData, bailCost, source);

      if (!plan.ok) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: '💸 Insufficient Funds for Bail',
              description: [
                `<@${targetUser.id}>'s bail is **$${bailCost.toLocaleString()}** (${jail.criminalRecord} felonies on record).`,
                '',
                `You need **$${bailCost.toLocaleString()}** from **${plan.label}**, but only have **$${plan.available.toLocaleString()}**.`,
              ].join('\n'),
              color: 0xEF4444,
            }),
          ],
        });
      }

      const confirmEmbed = createGameEmbed({
        title: `⚖️ Confirm Bail — ${targetUser.username}`,
        description: `Review the bail details for <@${targetUser.id}> before paying. Paying bail lifts their Discord timeout and clears their jail lock immediately.`,
        color: 0xF59E0B,
        fields: [
          { name: '⚖️ Required Bail', value: `**$${bailCost.toLocaleString()}**`, inline: true },
          { name: '📁 Felony Record', value: `${jail.criminalRecord} / 15`, inline: true },
          { name: '⏰ Sentence Ends', value: toDiscordTimestamp(jail.jailedUntil, 'R'), inline: true },
          {
            name: '💳 Your Payment',
            value: `Wallet: $${plan.fromWallet.toLocaleString()} · Bank: $${plan.fromBank.toLocaleString()}`,
            inline: false,
          },
        ],
        footer: 'Confirmation expires in 30 seconds',
      });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('game_bail_confirm')
          .setLabel(`Pay Bail ($${bailCost.toLocaleString()})`)
          .setEmoji('💸')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId('game_bail_cancel')
          .setLabel('Cancel')
          .setStyle(ButtonStyle.Secondary),
      );

      const promptMsg = await interaction.editReply({
        embeds: [confirmEmbed],
        components: [row],
      });

      if (!promptMsg?.createMessageComponentCollector) return;

      let resolved = false;
      const collector = promptMsg.createMessageComponentCollector({
        filter: (i) => i.user.id === payerId && (i.customId === 'game_bail_confirm' || i.customId === 'game_bail_cancel'),
        time: 30_000,
      });

      collector.on('collect', async (btn) => {
        if (resolved) return;
        resolved = true;
        await btn.deferUpdate().catch(() => null);
        collector.stop('handled');

        if (btn.customId === 'game_bail_cancel') {
          await btn.editReply({
            embeds: [
              createGameEmbed({
                title: 'Bail Cancelled',
                description: `No money was deducted. <@${targetUser.id}> remains in jail until ${toDiscordTimestamp(jail.jailedUntil, 'R')}.`,
                color: 0x06B6D4,
              }),
            ],
            components: disableRows([row]),
          }).catch(() => null);
          return;
        }

        // Re-verify latest jail & balance state atomically
        const [latestTarget, latestPayer] = await Promise.all([
          getEconomyData(client, guildId, targetUser.id),
          getEconomyData(client, guildId, payerId),
        ]);
        const latestJail = getJailStatus(latestTarget, Date.now());
        if (!latestJail.isJailed) {
          await btn.editReply({
            embeds: [
              createGameEmbed({
                title: '🔓 Already Released',
                description: `<@${targetUser.id}> was already released before you paid.`,
                color: 0x06B6D4,
              }),
            ],
            components: disableRows([row]),
          }).catch(() => null);
          return;
        }

        const latestCost = Math.max(2500, latestJail.bailAmount || bailCost);
        const latestPlan = resolveDeductionPlan(latestPayer, latestCost, source);
        if (!latestPlan.ok) {
          await btn.editReply({
            embeds: [
              createGameEmbed({
                title: '💸 Insufficient Funds',
                description: `Your balance changed and no longer covers **$${latestCost.toLocaleString()}**.`,
                color: 0xEF4444,
              }),
            ],
            components: disableRows([row]),
          }).catch(() => null);
          return;
        }

        latestPayer.wallet = Math.max(0, Math.floor((latestPayer.wallet || 0) - latestPlan.fromWallet));
        latestPayer.bank = Math.max(0, Math.floor((latestPayer.bank || 0) - latestPlan.fromBank));
        await setEconomyData(client, guildId, payerId, latestPayer);

        const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
        await releaseCriminalOnBail({
          client,
          guild: interaction.guild,
          targetMember,
          targetUser,
          payerUser: interaction.user,
          bailPaid: latestCost,
          fallbackChannel: interaction.channel,
        });

        await btn.editReply({
          embeds: [
            createGameEmbed({
              title: '✅ Bail Paid!',
              description: `You paid **$${latestCost.toLocaleString()}** (${latestPlan.label}) and freed <@${targetUser.id}>!`,
              color: 0x10B981,
              fields: [
                { name: 'Your Wallet', value: `$${latestPayer.wallet.toLocaleString()}`, inline: true },
                { name: 'Your Bank', value: `$${latestPayer.bank.toLocaleString()}`, inline: true },
              ],
            }),
          ],
          components: disableRows([row]),
        }).catch(() => null);
      });

      collector.on('end', async (_collected, reason) => {
        if (!resolved && reason !== 'handled') {
          await interaction.editReply({
            components: disableRows([row]),
          }).catch(() => null);
        }
        collector.removeAllListeners();
      });
    },
    { command: 'bail' },
  ),
};
