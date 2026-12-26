import { MessageFlags, EmbedBuilder } from 'discord.js';
import { pgDb } from '../../../utils/postgresDatabase.js';
import { recordBookedLyft } from '../../../services/gleemart/lyftCommission.js';
import { getGmChannel, gmLog, isStaff } from '../../../services/gleemart/common.js';
import { LYFT_RIDE_TYPES } from '../../../services/gleemart/config.js';
import { queueVipReward } from '../../../services/gleemart/rewards.js';
import { bookWithTracking, trackingUrl } from '../../../services/gleemart/lyftTracking.js';

const E = MessageFlags.Ephemeral;

export default {
  name: 'lyft_tracking',
  async execute(i, client, [payment]) {
    await i.deferReply({ flags: E });
    if (!i.guild || !isStaff(i.member)) return i.editReply('Only staff can confirm a booking.');
    const link = trackingUrl(i.fields.getTextInputValue('ride_link'));
    if (!link)
      return i.editReply('Use the HTTPS link from Lyft’s Share ride details. Press Mark Booked to retry.');
    let booked;
    try {
      booked = await bookWithTracking(i, client, link, payment);
    } catch {
      return i.editReply('Could not confirm delivery. Check the ticket and bot permissions before retrying.');
    }
    if (!booked) return i.editReply('Ride already booked or payment changed. Check the ticket.');
    const status = await recordBookedLyft(i, pgDb.pool, booked);
    await i.editReply({ content: 'Tracking posted. ' + status, allowedMentions: { parse: [] } });
    try {
      const proof = await getGmChannel(client, i.guild, 'proof');
      const q = booked.quote;
      if (proof?.isTextBased() && q?.ok && [q.amount, q.total, q.discountPercent].every(Number.isFinite)) {
        const embed = new EmbedBuilder()
          .setColor('#FF00BF')
          .setAuthor({ name: 'GleeMart · Order Confirmed' })
          .setTitle('🚕 Lyft Ride')
          .setDescription(
            '**Ride booked.** Saved $' +
              (q.amount - q.total).toFixed(2) +
              ' on this ride.\nOpen a ticket to book your own ride.',
          )
          .addFields(
            { name: 'Ride Total', value: '$' + q.amount.toFixed(2), inline: true },
            { name: 'Customer Price', value: '$' + q.total.toFixed(2), inline: true },
            { name: 'Total Saved', value: '$' + (q.amount - q.total).toFixed(2), inline: true },
            { name: 'Status', value: '✅ Booked', inline: true },
            { name: 'Discount', value: q.discountPercent + '% OFF', inline: true },
            { name: 'Ride Type', value: LYFT_RIDE_TYPES[booked.rideType] || 'Lyft', inline: true },
            { name: 'Booked', value: '<t:' + Math.floor(Date.now() / 1000) + ':R>' },
          )
          .setFooter({ text: 'GleeMart · Lyft' });
        await proof.send({ embeds: [embed], allowedMentions: { parse: [] } });
      } else {
        await i.followUp({
          content: 'Ride booked, but proof could not be posted: missing proof channel or ride quote.',
          flags: E,
        });
      }
    } catch (error) {
      await i
        .followUp({ content: 'Ride booked, but the proof receipt could not be posted.', flags: E })
        .catch(() => null);
    }
    if (booked.paymentConfirmedAt) {
      try {
        const reward = await queueVipReward(client, i.guildId, {
          service: 'lyft',
          ticketId: i.channelId,
          userId: booked.userId,
          paymentConfirmedAt: booked.paymentConfirmedAt,
          completedAt: new Date().toISOString(),
        });
        if (reward.kind === 'created')
          await i.channel.send({
            content: `💎 <@${booked.userId}> This completed paid VIP ride qualifies for a **separate merchant-funded reward worth up to $40**, subject to merchant authorization. This is not a checkout discount or automatic cash payout.`,
            allowedMentions: { parse: [] },
          });
      } catch (rewardError) {
        await i
          .followUp({
            content:
              'Ride booked, but the VIP reward record could not be created. Staff should check the logs.',
            flags: E,
          })
          .catch(() => null);
      }
    }
    await gmLog(client, i.guild, 'lyftLogs', {
      content: `Lyft ride booked in <#${i.channelId}> by <@${i.user.id}>`,
      allowedMentions: { parse: [] },
    });
  },
};
