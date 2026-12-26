import { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { updateState } from './state.js';
import { markBooked } from './lyftCommission.js';
import { completionMessage } from './vouches.js';

export function trackingModal(ticket) {
  const input = new TextInputBuilder()
    .setCustomId('ride_link')
    .setLabel('Lyft tracking link • shared in this ticket')
    .setPlaceholder('https://ride.lyft.com/rsl?token=…')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(512)
    .setRequired(true);
  return new ModalBuilder()
    .setCustomId('lyft_tracking:' + Date.parse(ticket.paymentConfirmedAt))
    .setTitle('Confirm Lyft booking')
    .addComponents(new ActionRowBuilder().addComponents(input));
}

export function trackingUrl(raw) {
  const value = raw.trim();
  if (value.length > 512 || !/^https:\/\/ride\.lyft\.com\/rsl\/?\?[^\s#\\]+$/i.test(value)) return null;
  const url = new URL(value);
  const hasShareData = [...url.searchParams].some(([key, value]) => key.trim() && value.trim());
  return hasShareData && url.href.length <= 512 ? url.href : null;
}

// Recheck the paid ticket under the existing guild lock. A failed send must leave it retryable.
export function bookWithTracking(i, client, link, payment) {
  return updateState(client, i.guildId, async (state) => {
    const ticket = state.lyftTickets[i.channelId];
    if (
      !ticket ||
      !Number.isFinite(Date.parse(ticket.paymentConfirmedAt)) ||
      String(Date.parse(ticket.paymentConfirmedAt)) !== payment
    )
      return null;
    const booked = markBooked({ ...ticket }, i.user.id);
    if (!booked) return null;
    const receipt = await i.channel.send({
      content: `<@${booked.userId}> • Ride booked by <@${i.user.id}>.`,
      allowedMentions: { users: [booked.userId], parse: [] },
      nonce: 'ride' + i.channelId,
      enforceNonce: true,
      ...completionMessage(link),
    });
    booked.trackingMessageId = receipt.id;
    state.lyftTickets[i.channelId] = booked;
    return booked;
  });
}
