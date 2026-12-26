import { referral } from '../../services/gleemart/referrals.js';
import { LedgerError } from '../../services/gleemart/commissionLedger.js';
import { pgDb } from '../../utils/postgresDatabase.js';
import { EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { setupLayout, refreshUberEatsInfo } from '../../services/gleemart/setup.js';
import { setServiceStatus } from '../../services/gleemart/status.js';
import { postGleeMartAnnouncement } from '../../services/gleemart/announcement.js';
import { syncAllBoosters } from '../../services/gleemart/boosters.js';
import { createVipRequest, vipPanel } from '../../services/gleemart/vip.js';
import { quote } from '../../services/gleemart/pricing.js';
import { redeemVipReward } from '../../services/gleemart/rewards.js';
import { getGmChannel } from '../../services/gleemart/common.js';
import { PRICING, PAYMENT_METHODS, STATUS } from '../../services/gleemart/config.js';
import * as lyft from '../../services/gleemart/lyft.js';

const pay = PAYMENT_METHODS.join(' • ');

async function postPanels(client, guild) {
  const posts = [];
  const send = async (key, payload) => {
    const ch = await getGmChannel(client, guild, key);
    if (!ch?.isTextBased()) return;
    const title = payload.embeds?.[0]?.data?.title || payload.embeds?.[0]?.title;
    const recent = await ch.messages.fetch({ limit: 50 });
    const existing = title && recent.find((m) => m.author?.id === client.user.id && m.embeds?.[0]?.title === title);
    if (existing) { await existing.edit(payload); posts.push(key + ' (updated)'); }
    else { await ch.send(payload); posts.push(key + ' (posted)'); }
  };
  await send('lyftInfo', { embeds: [lyft.infoEmbed()] });
  await send('lyftTickets', lyft.panel());
  await send('pricing', { embeds: [new EmbedBuilder().setColor('#00D084').setTitle('💰 Pricing').setDescription([
    `🍔 **Uber Eats** — ${PRICING.ubereats.discountPercent}% OFF • minimum $${PRICING.ubereats.minimum} • no maximum`,
    `🚕 **Lyft** — ${PRICING.lyft.discountPercent}% OFF • minimum $${PRICING.lyft.minimum} • no maximum`,
    `💎 **VIP** — ${PRICING.vipDiscountPercent}% OFF both • ${PRICING.vipPriceUsd}/month • separate merchant-funded reward up to ${PRICING.vipRewardMaxUsd} after eligible completed paid transactions`,
    `🚀 **Boosters** — ${PRICING.boosterDiscountPercent}% OFF both (does not stack)`,
    '', `**Payments:** ${pay}`].join('\n'))] });
  await send('vip', vipPanel());
  await send('boosters', { embeds: [new EmbedBuilder().setColor('#F47FFF').setTitle('🚀 Boosters').setDescription(
    `Boost the server to get the **Boosters** role and **${PRICING.boosterDiscountPercent}% OFF** eligible Uber Eats and Lyft transactions instead of 50%. Discounts do not stack, and minimums still apply.`)] });
  return posts;
}

export default {
  data: new SlashCommandBuilder()
    .setName('gleemart')
    .setDescription('GleeMart server setup, Lyft, status and VIP tools.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('setup').setDescription('Create the GleeMart channels/roles (never touches Uber Eats).')
      .addRoleOption((o) => o.setName('staff_role').setDescription('Role that can see staff channels and Lyft tickets')))
    .addSubcommand(s => s.setName('referral-format').setDescription('Owner only • format the original referral announcement in place'))
    .addSubcommand(s => s.setName('referral').setDescription('Owner only • manage Uber Eats referral credit')
      .addStringOption(o => o.setName('action').setDescription('Referral action').setRequired(true)
        .addChoices(...['balance','award','redeem-uber','reverse'].map(value => ({ name: value, value }))))
      .addUserOption(o => o.setName('referrer').setDescription('Credit holder').setRequired(true))
      .addUserOption(o => o.setName('customer').setDescription('New referred customer for award'))
      .addStringOption(o => o.setName('order').setDescription('Unique order ID, or original ID for reversal').setMaxLength(80))
      .addIntegerOption(o => o.setName('dollars').setDescription('Whole dollars applied to an Uber Eats order').setMinValue(1))
      .addBooleanOption(o => o.setName('verified').setDescription('Verified first completed paid order, no refund or alt, or authorized Uber Eats redemption')))
    .addSubcommand((s) => s.setName('vip-panel').setDescription('Post a fresh Request VIP panel in the VIP channel.'))
    .addSubcommand((s) => s.setName('panels').setDescription('Refresh Lyft, pricing, VIP and Booster panels without duplication.'))
    .addSubcommand((s) => s.setName('refresh-info').setDescription('Refresh the existing Uber Eats info text without resetting channels or tickets.'))
    .addSubcommand((s) => s.setName('announcement').setDescription('Post the full GleeMart introduction in announcements (one time).'))
    .addSubcommand((s) => s.setName('status').setDescription('Set the service status voice channel.')
      .addStringOption((o) => o.setName('state').setDescription('Status').setRequired(true)
        .addChoices(...Object.values(STATUS).map((v) => ({ name: v.name, value: v.key })))))
    .addSubcommand((s) => s.setName('vip-request').setDescription('Post a VIP payment request for a customer (renewals).')
      .addUserOption((o) => o.setName('user').setDescription('Customer').setRequired(true)))
    .addSubcommand((s) => s.setName('reward-redeem').setDescription('Record a merchant-authorized VIP reward redemption for a completed paid ticket.')
      .addStringOption((o) => o.setName('service').setDescription('Original service').setRequired(true).addChoices({ name: 'Uber Eats', value: 'ubereats' }, { name: 'Lyft', value: 'lyft' }))
      .addStringOption((o) => o.setName('ticket_id').setDescription('Original ticket channel ID').setRequired(true))
      .addNumberOption((o) => o.setName('amount').setDescription('Merchant-funded reward value, up to $40').setRequired(true))
      .addStringOption((o) => o.setName('merchant').setDescription('Merchant funding the reward').setRequired(true))
      .addStringOption((o) => o.setName('authorization').setDescription('Unique merchant-issued authorization reference').setRequired(true)))
    .addSubcommand((s) => s.setName('quote').setDescription('Preview pricing for an amount.')
      .addStringOption((o) => o.setName('service').setDescription('Service').setRequired(true).addChoices({ name: 'Uber Eats', value: 'ubereats' }, { name: 'Lyft', value: 'lyft' }))
      .addNumberOption((o) => o.setName('amount').setDescription('Pre-discount amount').setRequired(true))
      .addBooleanOption((o) => o.setName('vip').setDescription('VIP customer'))
      .addBooleanOption((o) => o.setName('booster').setDescription('Server booster'))),
  category: 'ticket',

  async execute(interaction, config, client) {
    if (!(await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral }))) return;
    const sub = interaction.options.getSubcommand();
    const reply = (content) => InteractionHelper.safeEditReply(interaction, { content });
    try {
      if (sub === 'setup') {
        const r = await setupLayout(client, interaction.guild, { staffRole: interaction.options.getRole('staff_role') });
        syncAllBoosters(client, interaction.guild).catch(() => null);
        return reply(`Created: ${r.created.join(', ') || 'nothing'}\nReused: ${r.reused.length}\nSkipped: ${r.skipped.join('; ') || 'none'}\nUber Eats channels were not touched.`);
      }
      if (sub === 'referral-format') {
        if (interaction.user.id !== interaction.guild.ownerId || interaction.guildId !== '1281775484102774879') {
          return reply('Only the GleeMart owner can format this announcement.');
        }
        const channel = await interaction.guild.channels.fetch('1585180422159994970');
        const content = [
          '🐝 GleeMart Referral Rewards',
          'Earn $1 in Uber Eats credit for every new customer you refer who completes their first verified, legitimately paid order.',
          '',
          'Program rules',
          '- Simply inviting someone does not qualify.',
          '- Each referred customer can qualify only once.',
          '- Credits accumulate and never expire.',
          '- Self-referrals and alternate accounts are prohibited.',
          '- Cancelled or refunded orders do not qualify.',
          '- Credits are exclusive to Uber Eats and cannot be used for Lyft or exchanged for cash.',
          '',
          'Referral rewards are subject to authorized payment verification.',
        ].join('\n');
        const recent = await channel.messages.fetch({ limit: 100 });
        const matches = recent.filter(m => m.author.id === client.user.id
          && m.content.includes('GleeMart Referral Rewards')
          && m.content.includes('Simply inviting someone does not qualify.'));
        if (matches.size > 1) return reply('Multiple referral posts found. No changes made.');
        const post = matches.first();
        const payload = { content, allowedMentions: { parse: [] } };
        if (!post && recent.size) return reply('No verified referral announcement found. No changes made.');
        try {
          const result = post ? await post.edit(payload) : await channel.send(payload);
          return reply(`Referral announcement saved. ${result.url}`);
        } catch (error) {
          if (error.code === 10008) return reply('The post disappeared. Run the command again to refresh.');
          throw error;
        }
      }
      if (sub === 'referral') {
        const o = interaction.options;
        const user = o.getUser('referrer');
        try {
          const total = await referral(pgDb.pool, interaction.guildId, {
            actor: interaction.user.id, owner: interaction.guild.ownerId, user,
            action: o.getString('action'), reference: o.getString('order'), customer: o.getUser('customer'),
            dollars: o.getInteger('dollars'), verified: o.getBoolean('verified'),
          });
          return reply(`Uber Eats credit for <@${user.id}> · $${Math.max(0,total)} available${total < 0 ? ' · $' + (-total) + ' reversed credit pending offset' : ''}`);
        } catch (error) {
          if (error instanceof LedgerError) return reply(error.message);
          throw error;
        }
      }
      if (sub === 'vip-panel') {
        const channel = await getGmChannel(client, interaction.guild, 'vip');
        if (!channel?.isTextBased()) return reply('VIP channel missing. Run /gleemart setup first.');
        const message = await channel.send(vipPanel());
        return reply(`VIP panel posted in ${channel}. ${message.url}`);
      }
      if (sub === 'panels') return reply(`Refreshed: ${(await postPanels(client, interaction.guild)).join(', ') || 'nothing (run /gleemart setup first)'}`);
      if (sub === 'refresh-info') {
        const r = await refreshUberEatsInfo(client, interaction.guild);
        return reply(r.status === 'missing' ? 'The existing Uber Eats info channel was not found; no channels or permissions were changed.' : `Uber Eats info ${r.status} in <#${r.channelId}> without changing permissions or tickets.`);
      }
      if (sub === 'announcement') {
        const result = await postGleeMartAnnouncement(client, interaction.guild);
        return reply(result.alreadyPosted
          ? `The GleeMart announcement was already posted (${result.count} messages). No duplicate was sent.`
          : `Posted the full GleeMart announcement in #announcements (${result.count} messages).`);
      }
      if (sub === 'status') return reply(`Status set to ${(await setServiceStatus(client, interaction.guild, interaction.options.getString('state'))).name}`);
      if (sub === 'vip-request') { await createVipRequest(client, interaction.guild, interaction.options.getUser('user').id, { requestedBy: interaction.user.tag }); return reply('Request posted in vip-payments.'); }
      if (sub === 'reward-redeem') {
        const r = await redeemVipReward(client, interaction.guildId, {
          service: interaction.options.getString('service'),
          ticketId: interaction.options.getString('ticket_id'),
          amount: interaction.options.getNumber('amount'),
          merchant: interaction.options.getString('merchant'),
          authorization: interaction.options.getString('authorization'),
          staffId: interaction.user.id,
        });
        return reply(r.kind === 'redeemed'
          ? `Recorded merchant-funded reward ${r.record.amount.toFixed(2)} for <@${r.record.userId}> (ticket ${r.record.ticketId}).`
          : r.message);
      }
      if (sub === 'quote') {
        const q = quote({ service: interaction.options.getString('service'), amount: interaction.options.getNumber('amount'), isVip: interaction.options.getBoolean('vip') || false, isBooster: interaction.options.getBoolean('booster') || false });
        return reply(q.ok ? `${q.label}: $${q.amount} → ${q.discountPercent}% OFF (${q.tier}) = **$${q.total}**` : q.message);
      }
    } catch (e) {
      return reply(`Failed: ${e.message}`);
    }
  },
};
