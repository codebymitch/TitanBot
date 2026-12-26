import { MessageFlags } from 'discord.js';
import { getState, updateState } from '../../../services/gleemart/state.js';
import { isStaff, gmLog } from '../../../services/gleemart/common.js';
import { isBooster } from '../../../services/gleemart/boosters.js';
import { isActiveVip } from '../../../services/gleemart/vip.js';
import { quote } from '../../../services/gleemart/pricing.js';
import { PAYMENT_METHODS } from '../../../services/gleemart/config.js';
import * as lyft from '../../../services/gleemart/lyft.js';
import { submitVouch, proofButtons } from '../../../services/gleemart/vouches.js';

const lyftAddr = { name: 'lyft_addr', async execute(i, client) {
  const state = await getState(client, i.guildId);
  const t = state.lyftTickets[i.channelId];
  if (!t || t.userId !== i.user.id) return i.reply({ content: 'Not your ticket.', flags: MessageFlags.Ephemeral });
  const pickup = i.fields.getTextInputValue('pickup').trim();
  const dropoff = i.fields.getTextInputValue('dropoff').trim();
  await updateState(client, i.guildId, (s) => { Object.assign(s.lyftTickets[i.channelId], { pickup, dropoff, status: 'type' }); });
  await i.reply({ content: '**Step 3:** choose your ride type.', components: [lyft.typeButtons()] });
} };

const lyftTotalModal = { name: 'lyft_total_modal', async execute(i, client) {
  if (!isStaff(i.member)) return i.reply({ content: 'Only staff can do this.', flags: MessageFlags.Ephemeral });
  const state = await getState(client, i.guildId);
  const t = state.lyftTickets[i.channelId];
  if (!t) return i.reply({ content: 'This is not a Lyft ticket.', flags: MessageFlags.Ephemeral });
  const amount = Number(i.fields.getTextInputValue('amount').replace(/[$,\s]/g, ''));
  const member = await i.guild.members.fetch(t.userId).catch(() => null);
  const isVip = await isActiveVip(client, i.guildId, t.userId);
  const q = quote({ service: 'lyft', amount, isVip, isBooster: isBooster(member) });
  if (!q.ok) return i.reply({ content: q.message, flags: MessageFlags.Ephemeral });
  await updateState(client, i.guildId, (s) => { Object.assign(s.lyftTickets[i.channelId], { quote: q, status: 'awaiting_payment' }); });
  await i.reply({ content: `<@${t.userId}> **Lyft total**\nRide price: $${q.amount.toFixed(2)}\n${q.tier} discount (${q.discountPercent}% OFF): -$${q.discount.toFixed(2)}\n**You pay: $${q.total.toFixed(2)}**\nPayment: ${PAYMENT_METHODS.join(' • ')}` });
  await gmLog(client, i.guild, 'lyftLogs', { content: `Total sent in <#${i.channelId}> by <@${i.user.id}>: $${q.total.toFixed(2)} (${q.tier}, ${q.discountPercent}% OFF)`, allowedMentions: { parse: [] } });
} };


const vouchSubmit = { name: 'vouch_submit', async execute(i, client) {
  const state = await getState(client, i.guildId);
  const t = state.lyftTickets[i.channelId];
  if (!t || t.userId !== i.user.id) return i.reply({ content: 'Not your ticket.', flags: MessageFlags.Ephemeral });
  const rating = i.fields.getTextInputValue('rating').trim();
  const review = i.fields.getTextInputValue('review').trim();
  const r = await submitVouch(client, i.guild, i.channelId, i.user.id, rating, review);
  if (r.kind === 'bad_rating') return i.reply({ content: 'Rating must be a whole number from 1 to 5.', flags: MessageFlags.Ephemeral });
  if (r.kind === 'bad_review') return i.reply({ content: 'Please enter a vouch before submitting.', flags: MessageFlags.Ephemeral });
  if (r.kind === 'missing_channel') return i.reply({ content: 'The vouches channel is unavailable. Please contact staff.', flags: MessageFlags.Ephemeral });
  if (r.kind === 'already') return i.reply({ content: 'You already submitted a vouch for this order.', flags: MessageFlags.Ephemeral });
  if (r.kind !== 'submitted') return i.reply({ content: 'This is not a valid completed Lyft ticket.', flags: MessageFlags.Ephemeral });
  await i.reply({ content: '⭐ Vouch posted in **⭐・vouches**. If you have proof, upload the image in this ticket now and the bot will automatically post it in **📸・proof**.', components: [proofButtons()] });
} };

export default [lyftAddr, lyftTotalModal, vouchSubmit];
