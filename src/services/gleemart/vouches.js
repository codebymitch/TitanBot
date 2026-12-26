import { showLandButton } from './showLand.js';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { getState, updateState } from './state.js';
import { getGmChannel, gmLog } from './common.js';
import { recordCompletedOrder } from './staffLeaderboard.js';

const row = (...buttons) => new ActionRowBuilder().addComponents(...buttons);
const btn = (id, label, style = ButtonStyle.Primary) =>
  new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

export function completionMessage(trackingLink) {
  return {
    embeds: [
      new EmbedBuilder()
        .setColor('#57F287')
        .setTitle('✅ Order Complete')
        .setDescription('Your Lyft ride has been booked. Thank you for ordering with GleeMart!\n\nPlease leave a quick vouch below. Use **Show Land** to share a ride arrival photo in vouches. If you have proof, upload the image in this ticket after submitting your vouch and GleeMart will automatically post it in **📸・proof**.')
    ],
    components: [row(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Track').setURL(trackingLink),
      btn('vouch_request', '⭐ Leave Review', ButtonStyle.Success),
      showLandButton('lyft'),
    )]
  };
}

export function vouchModal() {
  return new ModalBuilder()
    .setCustomId('vouch_submit')
    .setTitle('Leave a Vouch')
    .addComponents(
      row(new TextInputBuilder()
        .setCustomId('rating')
        .setLabel('Rating (1-5)')
        .setStyle(TextInputStyle.Short)
        .setMinLength(1)
        .setMaxLength(1)
        .setRequired(true)),
      row(new TextInputBuilder()
        .setCustomId('review')
        .setLabel('Your vouch')
        .setStyle(TextInputStyle.Paragraph)
        .setMaxLength(1000)
        .setRequired(true)),
    );
}

export function proofButtons() {
  return row(btn('vouch_skip_proof', 'Skip Proof', ButtonStyle.Secondary));
}

export async function submitVouch(client, guild, channelId, userId, rating, review) {
  const state = await getState(client, guild.id);
  const ticket = state.lyftTickets[channelId];
  if (!ticket || ticket.userId !== userId) return { kind: 'invalid' };
  if (ticket.status !== 'awaiting_vouch' || ticket.vouchSubmittedAt) return { kind: 'already' };

  const ratingNumber = Number(rating);
  if (!Number.isInteger(ratingNumber) || ratingNumber < 1 || ratingNumber > 5) return { kind: 'bad_rating' };
  if (!review.trim()) return { kind: 'bad_review' };

  const channel = await getGmChannel(client, guild, 'vouches');
  if (!channel?.isTextBased()) return { kind: 'missing_channel' };

  const posted = await channel.send({
    embeds: [
      new EmbedBuilder()
        .setColor('#FEE75C')
        .setTitle('⭐ New GleeMart Vouch')
        .setDescription(review.trim())
        .addFields(
          { name: 'Rating', value: '⭐'.repeat(ratingNumber), inline: true },
          { name: 'Customer', value: '<@' + userId + '>', inline: true },
          { name: 'Service', value: 'Lyft', inline: true },
        )
        .setFooter({ text: 'GleeMart' })
    ]
  });

  await updateState(client, guild.id, (s) => {
    const t = s.lyftTickets[channelId];
    t.vouchSubmittedAt = new Date().toISOString();
    t.vouchMessageId = posted.id;
    t.vouchRating = ratingNumber;
    t.vouchReview = review.trim();
    t.status = 'awaiting_proof';
  });

  await gmLog(client, guild, 'lyftLogs', {
    content: 'Vouch submitted in <#' + channelId + '> by <@' + userId + '> (' + ratingNumber + '/5)',
    allowedMentions: { parse: [] },
  });

  return { kind: 'submitted' };
}

export async function skipProof(client, guild, channelId, userId) {
  const state = await getState(client, guild.id);
  const ticket = state.lyftTickets[channelId];
  if (!ticket || ticket.userId !== userId) return { kind: 'invalid' };
  if (ticket.status !== 'awaiting_proof') return { kind: 'already' };

  await updateState(client, guild.id, (s) => {
    s.lyftTickets[channelId].status = 'completed';
    s.lyftTickets[channelId].completedAt = new Date().toISOString();
  });
  const completedBy = ticket.bookedBy;
  if (completedBy) {
    await recordCompletedOrder(client, { guildId: guild.id, ticketId: channelId, staffId: completedBy, service: 'lyft' });
  }
  return { kind: 'completed' };
}

export async function handleProofMessage(message, client) {
  if (!message.channel.name?.startsWith('lyft-')) return false;
  const state = await getState(client, message.guild.id);
  const ticket = state.lyftTickets[message.channel.id];
  if (!ticket || ticket.userId !== message.author.id || ticket.status !== 'awaiting_proof') return false;

  const attachments = [...message.attachments.values()];
  if (!attachments.length) return false;

  const proofChannel = await getGmChannel(client, message.guild, 'proof');
  if (!proofChannel?.isTextBased()) return false;

  const check = message.guild.emojis.cache.find(e => e.animated && e.available !== false && /^(green_?check|check_?green|animated_?check|checkmark|check|verified)$/i.test(e.name));
  const mark = check ? '<a:' + check.name + ':' + check.id + '>' : '✅';
  const embed = new EmbedBuilder()
    .setColor('#FF00BF')
    .setAuthor({ name: 'GleeMart · Ride Confirmed' })
    .setTitle('Lyft Proof')
    .setThumbnail('https://www.google.com/s2/favicons?sz=256&domain=lyft.com')
    .setDescription(mark + ' **Ride booked.**\nOpen a ticket to book your own ride.')
    .addFields({ name: 'Customer', value: '<@' + message.author.id + '>' }, { name: 'Vouch', value: '<#' + message.channel.id + '>' });
  await proofChannel.send({
    embeds: [embed],
    files: attachments.map((a) => a.url),
    allowedMentions: { parse: [] },
  });

  await updateState(client, message.guild.id, (s) => {
    const t = s.lyftTickets[message.channel.id];
    t.status = 'completed';
    t.proofSubmittedAt = new Date().toISOString();
    t.proofMessageId = message.id;
  });

  await message.channel.send('📸 Proof received and posted automatically in **📸・proof**. Your order is now fully complete.');
  await gmLog(client, message.guild, 'lyftLogs', {
    content: 'Proof submitted in <#' + message.channel.id + '> by <@' + message.author.id + '>',
    allowedMentions: { parse: [] },
  });
  if (ticket.bookedBy) {
    await recordCompletedOrder(client, { guildId: message.guild.id, ticketId: message.channel.id, staffId: ticket.bookedBy, service: 'lyft' });
  }
  return true;
}
