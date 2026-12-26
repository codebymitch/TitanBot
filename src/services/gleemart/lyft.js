import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder,
  ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle,
} from 'discord.js';
import { PRICING, LYFT_RIDE_TYPES, PAYMENT_METHODS } from './config.js';
import { getState, updateState } from './state.js';
import { getGmChannel, gmLog } from './common.js';

const L = PRICING.lyft;
const COLOR = '#FF00BF';
const LYFT_LOGO_URL = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/63/Lyft_logo_2025.svg/330px-Lyft_logo_2025.svg.png';
const btn = (id, label, style = ButtonStyle.Primary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const row = (...b) => new ActionRowBuilder().addComponents(...b);

export const terms = () => [
  `• Lyft: **${L.discountPercent}% OFF** regular/VIP, **${PRICING.boosterDiscountPercent}% OFF** Boosters. Staff confirms the final price.`,
  `• Minimum ride: **$${L.minimum}**. There is no maximum.`,
  `• Payment: **${PAYMENT_METHODS.join(' • ')}**. Staff will send your total and book the ride.`,
  '• Provide accurate pickup and drop-off addresses.',
].join('\n');

export function infoEmbed() {
  return new EmbedBuilder().setColor(COLOR).setAuthor({ name: 'Lyft', iconURL: LYFT_LOGO_URL }).setTitle(`🚕 ${L.discountPercent}% OFF Lyft`).setThumbnail(LYFT_LOGO_URL)
    .setDescription([
      'Rides for less. Open a ticket in **🎫・lyft-tickets** and we will guide you.',
      '',
      `🚕 **Minimum $${L.minimum}** — no maximum`,
      `🚘 **Regular • XL • Black Truck (Luxury)**`,
      `💎 **VIP: ${PRICING.vipDiscountPercent}% OFF** + eligible separate merchant-funded reward up to ${PRICING.vipRewardMaxUsd}`,
      `🚀 **Boosters: ${PRICING.boosterDiscountPercent}% OFF**`,
      '',
      `**Accepted Payments:** ${PAYMENT_METHODS.join(' • ')}`,
    ].join('\n'));
}

export const panel = () => ({
  embeds: [new EmbedBuilder().setColor(COLOR).setAuthor({ name: 'Lyft', iconURL: LYFT_LOGO_URL }).setTitle('🚕 Book a Lyft').setThumbnail(LYFT_LOGO_URL)
    .setDescription(`${terms()}\n\nPress the button to open a ride ticket.`)],
  components: [row(btn('lyft_open', 'Open Lyft Ticket', ButtonStyle.Danger))],
});

const cleanName = (u) => u.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'user';

export async function openTicket(client, interaction) {
  const { guild, user } = interaction;
  const state = await getState(client, guild.id);
  const existing = Object.entries(state.lyftTickets).find(([cid, t]) => t.userId === user.id && t.status !== 'closed' && guild.channels.cache.has(cid));
  if (existing) return { error: `You already have an open Lyft ticket: <#${existing[0]}>` };
  const panelCh = state.channels.lyftTickets && await guild.channels.fetch(state.channels.lyftTickets).catch(() => null);
  const allow = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory];
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: user.id, allow },
    { id: client.user.id, allow: [...allow, PermissionFlagsBits.ManageChannels] },
  ];
  if (state.staffRoleId) overwrites.push({ id: state.staffRoleId, allow });
  const ch = await guild.channels.create({
    name: `lyft-${cleanName(user)}`, type: ChannelType.GuildText,
    parent: panelCh?.parentId || undefined, permissionOverwrites: overwrites, reason: 'Lyft ticket',
  });
  await updateState(client, guild.id, (s) => {
    s.lyftTickets[ch.id] = { userId: user.id, status: 'terms', createdAt: new Date().toISOString() };
  });
  await ch.send({
    content: `<@${user.id}>`,
    embeds: [new EmbedBuilder().setColor(COLOR).setAuthor({ name: 'Lyft', iconURL: LYFT_LOGO_URL }).setTitle('🚕 Lyft Ride — Terms').setThumbnail(LYFT_LOGO_URL).setDescription(`${terms()}\n\n**Step 1:** agree to the terms to continue.`)],
    components: [row(btn('lyft_agree', 'I Agree', ButtonStyle.Success), btn('lyft_close', 'Close', ButtonStyle.Danger))],
  });
  await gmLog(client, guild, 'lyftLogs', { content: `Lyft ticket opened: ${ch} by <@${user.id}>`, allowedMentions: { parse: [] } });
  return { channel: ch };
}

export const addressModal = () => new ModalBuilder().setCustomId('lyft_addr').setTitle('Ride details').addComponents(
  row(new TextInputBuilder().setCustomId('pickup').setLabel('Pickup address').setStyle(TextInputStyle.Short).setMaxLength(200).setRequired(true)),
  row(new TextInputBuilder().setCustomId('dropoff').setLabel('Drop-off address').setStyle(TextInputStyle.Short).setMaxLength(200).setRequired(true)),
);

export const typeButtons = () => row(...Object.entries(LYFT_RIDE_TYPES).map(([k, v]) => btn(`lyft_type:${k}`, v, ButtonStyle.Secondary)));

export const confirmEmbed = (t) => new EmbedBuilder().setColor(COLOR).setTitle('Confirm your ride').addFields(
  { name: 'Pickup', value: t.pickup }, { name: 'Drop-off', value: t.dropoff }, { name: 'Ride type', value: LYFT_RIDE_TYPES[t.rideType] },
);

export const staffButtons = () => row(
  btn('lyft_total', 'Provide Total (staff)', ButtonStyle.Success),
  btn('lyft_paid', 'Payment Confirmed (staff)', ButtonStyle.Success),
  btn('lyft_booked', 'Mark Booked (staff)'),
  btn('lyft_close', 'Close', ButtonStyle.Danger),
);

export const totalModal = () => new ModalBuilder().setCustomId('lyft_total_modal').setTitle('Ride total').addComponents(
  row(new TextInputBuilder().setCustomId('amount').setLabel('Pre-discount ride price (USD)').setStyle(TextInputStyle.Short).setRequired(true)),
);
