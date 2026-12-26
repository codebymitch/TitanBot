import {
  ButtonBuilder,
  ButtonStyle,
  FileUploadBuilder,
  LabelBuilder,
  ModalBuilder,
  MessageFlags,
} from 'discord.js';
import { Mutex } from '../../utils/mutex.js';
import { getGmChannel } from './common.js';
import { getState } from './state.js';

const services = new Map([
  ['uber', '🍔 Uber Eats'],
  ['lyft', '🚕 Lyft'],
]);
const formats = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);
const keyFor = (i, service) => 'gleemart:land:' + i.guildId + ':' + service + ':' + i.channelId;

export function showLandButton(service) {
  return new ButtonBuilder()
    .setCustomId('show_land:' + service)
    .setLabel('Show Land')
    .setEmoji('📸')
    .setStyle(ButtonStyle.Secondary);
}

export function landModal(service) {
  const file = new FileUploadBuilder()
    .setCustomId('arrival')
    .setMinValues(1)
    .setMaxValues(1)
    .setRequired(true);
  return new ModalBuilder()
    .setCustomId('land_photo:' + service)
    .setTitle('Show Land • Post to vouches')
    .addLabelComponents(
      new LabelBuilder()
        .setLabel(service === 'uber' ? 'Food arrival photo' : 'Ride arrival photo')
        .setDescription(
          'Posts publicly in vouches. Hide faces, addresses and plates. JPG, PNG or WebP up to 8 MB.',
        )
        .setFileUploadComponent(file),
    );
}

export async function eligible(i, client, service, readUber) {
  if (!i.guild || !services.has(service)) return false;
  if (service === 'uber') {
    const read = readUber || (await import('../../utils/database.js')).getTicketData;
    const ticket = await read(i.guildId, i.channelId);
    return ticket?.userId === i.user.id && ticket.uberEatsFlow?.stage === 'order_placed';
  }
  const ticket = (await getState(client, i.guildId)).lyftTickets[i.channelId];
  return (
    ticket?.userId === i.user.id &&
    !!ticket.bookedAt &&
    ['awaiting_vouch', 'awaiting_proof', 'completed'].includes(ticket.status)
  );
}

const denied = 'Only the customer on a placed order or booked ride can share a photo.';
const duplicate = 'An arrival photo has already been shared for this ticket.';

export async function openLand(i, client, [service]) {
  if (!(await eligible(i, client, service)))
    return i.reply({ content: denied, flags: MessageFlags.Ephemeral });
  if (await client.db.get(keyFor(i, service)))
    return i.reply({ content: duplicate, flags: MessageFlags.Ephemeral });
  return i.showModal(landModal(service));
}

export async function submitLand(i, client, [service], readUber) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const key = keyFor(i, service);
  let sent = false;
  let result;
  try {
    result = await Mutex.runExclusive(key, async () => {
      if (!(await eligible(i, client, service, readUber))) return denied;
      if (await client.db.get(key)) return duplicate;
      const files = i.fields.getUploadedFiles('arrival', true);
      const file = files.first();
      const ext = formats.get(file?.contentType);
      if (
        files.size !== 1 ||
        !ext ||
        !file.width ||
        !file.height ||
        file.size > 8 * 1024 * 1024 ||
        !/^https:\/\/cdn\.discordapp\.com\/(?:ephemeral-)?attachments\//.test(file.url)
      ) {
        return 'Choose one JPG, PNG or WebP photo up to 8 MB.';
      }
      const channel = await getGmChannel(client, i.guild, 'vouches');
      if (!channel?.isTextBased() || channel.id === i.channelId)
        return 'Vouches channel unavailable. Please contact staff.';
      const post = await channel.send({
        content: '**' + services.get(service) + ' • Landed!**',
        files: [{ attachment: file.url, name: 'arrival.' + ext }],
        allowedMentions: { parse: [] },
        nonce: service + i.channelId,
        enforceNonce: true,
      });
      sent = true;
      const saved = await client.db.set(key, { messageId: post.id });
      if (saved === false) throw new Error('Save failed');
      return '📸 Arrival photo posted in <#' + channel.id + '>. Thank you!';
    });
  } catch {
    result = sent
      ? 'Photo posted. Please let staff know the receipt could not be saved.'
      : 'Could not confirm posting. Check vouches before retrying or contact staff.';
  }
  return i.editReply({ content: result, allowedMentions: { parse: [] } });
}
