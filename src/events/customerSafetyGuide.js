import { ChannelType, Events, PermissionFlagsBits } from 'discord.js';

const GUILD_ID = '1281775484102774879';
const CHANNEL_NAME = 'start-here';
const TOPIC = 'Customer safety and official support | GleeMart safety guide';

export const SAFETY_NOTICE = [
  '**Welcome to GleeMart — Start Here**',
  '',
  '**Uber Eats and Lyft**',
  'Use the official Uber Eats or Lyft app to review prices, place orders or book rides, and pay using a payment method you are authorized to use. Do not send deposits for orders or rides through unofficial payment channels.',
  '',
  '**Payments and refunds**',
  'Review the full price and applicable refund terms before paying. Keep your receipt. For an existing payment concern, use the official in-app support options and contact your payment provider if you notice an unauthorized charge.',
  '',
  '**Protect your information**',
  'Never share passwords, verification codes, full card details, or private addresses in public Discord channels or unsolicited direct messages.',
].join('\n');

export async function ensureSafetyGuide(client) {
  const guild = client.guilds.cache.get(GUILD_ID);
  if (!guild) return;

  const channels = await guild.channels.fetch();
  let channel = channels.find(entry =>
    entry?.type === ChannelType.GuildText && entry.name === CHANNEL_NAME
  );

  // Preserve an existing channel that was not created by this feature.
  if (channel && channel.topic !== TOPIC) return;

  if (!channel) {
    channel = await guild.channels.create({
      name: CHANNEL_NAME,
      type: ChannelType.GuildText,
      topic: TOPIC,
      position: 0,
      permissionOverwrites: [
        {
          id: guild.roles.everyone.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
          deny: [
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.AddReactions,
            PermissionFlagsBits.CreatePublicThreads,
            PermissionFlagsBits.CreatePrivateThreads,
            PermissionFlagsBits.SendMessagesInThreads,
          ],
        },
        {
          id: client.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ManageMessages,
          ],
        },
      ],
      reason: 'Create a read-only customer safety guide',
    });
  }

  const recent = await channel.messages.fetch({ limit: 100 });
  let message = recent.find(entry =>
    entry.author.id === client.user.id && entry.content === SAFETY_NOTICE
  );

  if (!message) {
    message = await channel.send({
      content: SAFETY_NOTICE,
      allowedMentions: { parse: [] },
    });
  }

  if (!message.pinned) await message.pin();
}

export default {
  name: Events.ClientReady,
  once: true,
  execute: ensureSafetyGuide,
};
