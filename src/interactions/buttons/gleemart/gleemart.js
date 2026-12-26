import { trackingModal } from '../../../services/gleemart/lyftTracking.js';
import { MessageFlags } from 'discord.js';
import { getState, updateState } from '../../../services/gleemart/state.js';
import { isStaff, gmLog } from '../../../services/gleemart/common.js';
import { LYFT_RIDE_TYPES } from '../../../services/gleemart/config.js';
import * as lyft from '../../../services/gleemart/lyft.js';
import { vouchModal, skipProof } from '../../../services/gleemart/vouches.js';
import { openVipTicket, confirmVipPayment, declineVipRequest, requestButtons, isActiveVip } from '../../../services/gleemart/vip.js';

const E = MessageFlags.Ephemeral;
const deny = (i, content) => i.reply({ content, flags: E });

async function ticketCtx(i, client, { owner = false, staff = false } = {}) {
  const state = await getState(client, i.guildId);
  const t = state.lyftTickets[i.channelId];
  if (!t) { await deny(i, 'This is not a Lyft ticket.'); return null; }
  const staffOk = isStaff(i.member);
  if (owner && i.user.id !== t.userId) { await deny(i, 'Only the ticket owner can do this.'); return null; }
  if (staff && !staffOk) { await deny(i, 'Only staff can do this.'); return null; }
  return { t, state, staffOk };
}

const lyftOpen = { name: 'lyft_open', async execute(i, client) {
  await i.deferReply({ flags: E });
  const r = await lyft.openTicket(client, i);
  await i.editReply({ content: r.error || `Your Lyft ticket: ${r.channel}` });
} };

const lyftAgree = { name: 'lyft_agree', async execute(i, client) {
  const c = await ticketCtx(i, client, { owner: true }); if (!c) return;
  await updateState(client, i.guildId, (s) => { s.lyftTickets[i.channelId].status = 'details'; s.lyftTickets[i.channelId].agreedAt = new Date().toISOString(); });
  await i.showModal(lyft.addressModal());
} };

const lyftType = { name: 'lyft_type', async execute(i, client, [kind]) {
  const c = await ticketCtx(i, client, { owner: true }); if (!c) return;
  if (!LYFT_RIDE_TYPES[kind] || !c.t.pickup) return deny(i, 'Enter pickup and drop-off first.');
  const t = await updateState(client, i.guildId, (s) => { const x = s.lyftTickets[i.channelId]; x.rideType = kind; x.status = 'confirm'; return { ...x }; });
  await i.update({ embeds: [lyft.confirmEmbed(t)], components: [{ type: 1, components: [
    { type: 2, style: 3, label: 'Confirm Ride', custom_id: 'lyft_confirm' },
    { type: 2, style: 4, label: 'Close', custom_id: 'lyft_close' },
  ] }] });
} };

const lyftConfirm = { name: 'lyft_confirm', async execute(i, client) {
  const c = await ticketCtx(i, client, { owner: true }); if (!c) return;
  if (c.t.status !== 'confirm') return deny(i, 'Nothing to confirm yet.');
  await updateState(client, i.guildId, (s) => { s.lyftTickets[i.channelId].status = 'awaiting_total'; });
  await i.update({ components: [] });
  await i.channel.send({ content: 'Ride confirmed. Staff will send your total and payment details, then book the ride.', components: [lyft.staffButtons()] });
  await gmLog(client, i.guild, 'lyftLogs', { embeds: [lyft.confirmEmbed(c.t).setDescription(`Confirmed by <@${i.user.id}> in <#${i.channelId}>`)] });
} };

const lyftTotal = { name: 'lyft_total', async execute(i, client) {
  const c = await ticketCtx(i, client, { staff: true }); if (!c) return;
  await i.showModal(lyft.totalModal());
} };

const lyftPaid = { name: 'lyft_paid', async execute(i, client) {
  const c = await ticketCtx(i, client, { staff: true }); if (!c) return;
  if (!c.t.quote?.ok || c.t.status !== 'awaiting_payment') return deny(i, 'Set the ride price first, or payment has already been confirmed.');
  await updateState(client, i.guildId, (s) => {
    s.lyftTickets[i.channelId].paymentConfirmedAt = new Date().toISOString();
    s.lyftTickets[i.channelId].paymentConfirmedBy = i.user.id;
    s.lyftTickets[i.channelId].status = 'payment_confirmed';
  });
  await i.reply({ content: 'Staff payment confirmation recorded. You can mark the ride booked when completed.', flags: E });
} };

const lyftBooked = { name: 'lyft_booked', async execute(i, client) {
  const c = await ticketCtx(i, client, { staff: true }); if (!c) return;
  if (c.t.bookedAt) return deny(i, 'This Lyft order has already been marked booked.');
  if (c.t.status !== 'payment_confirmed' || !c.t.paymentConfirmedAt || !c.t.quote?.ok)
    return deny(i, 'Confirm the ride payment first.');
  return i.showModal(trackingModal(c.t));
} };

const lyftClose = { name: 'lyft_close', async execute(i, client) {
  const c = await ticketCtx(i, client); if (!c) return;
  if (!c.staffOk && i.user.id !== c.t.userId) return deny(i, 'Only staff or the ticket owner can close this.');
  await updateState(client, i.guildId, (s) => { s.lyftTickets[i.channelId].status = 'closed'; });
  await i.reply('Closing this ticket in 5 seconds.');
  const channelName = i.channel?.name || `ticket-${i.channelId}`;
  await gmLog(client, i.guild, 'lyftLogs', { content: `Lyft ticket ${channelName} closed by <@${i.user.id}> (status: ${c.t.status})`, allowedMentions: { parse: [] } });
  const channelToDelete = i.channel;
  setTimeout(() => channelToDelete?.delete('Lyft ticket closed').catch(() => null), 5000);
} };


const vouchRequest = { name: 'vouch_request', async execute(i, client) {
  const c = await ticketCtx(i, client, { owner: true }); if (!c) return;
  if (c.t.status !== 'awaiting_vouch') return deny(i, 'Your vouch has already been submitted or this order is not ready for a vouch.');
  await i.showModal(vouchModal());
} };

const vouchSkipProof = { name: 'vouch_skip_proof', async execute(i, client) {
  const c = await ticketCtx(i, client, { owner: true }); if (!c) return;
  const r = await skipProof(client, i.guild, i.channelId, i.user.id);
  if (r.kind !== 'completed') return deny(i, 'Proof is not pending for this order.');
  await i.update({ content: '✅ Order complete. Thank you for your vouch!', embeds: [], components: [] });
} };

const vipRequest = { name: 'vip_request', async execute(i, client) {
  await i.deferReply({ flags: E });
  const result = await openVipTicket(client, i.guild, i.user.id);
  await i.editReply(result);
} };

const vipConfirm = { name: 'vip_confirm', async execute(i, client, [id]) {
  if (!isStaff(i.member)) return deny(i, 'Only staff can confirm payments.');
  await i.deferReply({ flags: E });
  const r = await confirmVipPayment(client, i.guild, id, i.member);
  if (r.kind === 'missing') return i.editReply('Request not found.');
  if (r.kind === 'already') return i.editReply(`Already ${r.req.status}; nothing changed.`);
  await i.message.edit({ components: [requestButtons(id, true)] }).catch(() => null);
  const until = Math.floor(new Date(r.expiresAt).getTime() / 1000);
  await i.channel.send({ content: `VIP confirmed for <@${r.req.userId}> by <@${i.user.id}>. Expires <t:${until}:F>.${r.memberFound ? '' : ' (Member not in server; role not assigned.)'}`, allowedMentions: { parse: [] } });
  await i.editReply('Confirmed.');
} };

const vipDecline = { name: 'vip_decline', async execute(i, client, [id]) {
  if (!isStaff(i.member)) return deny(i, 'Only staff can decline payments.');
  const r = await declineVipRequest(client, i.guild, id, i.member);
  if (r.kind !== 'declined') return deny(i, r.kind === 'missing' ? 'Request not found.' : `Already ${r.req.status}.`);
  await i.update({ components: [requestButtons(id, true)] });
} };

export default [lyftOpen, lyftAgree, lyftType, lyftConfirm, lyftTotal, lyftPaid, lyftBooked, lyftClose, vouchRequest, vouchSkipProof, vipRequest, vipConfirm, vipDecline];
