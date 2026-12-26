import { blockedFormat, findNonGifLinks } from './gifLinks.js';
import { logEvent, EVENT_TYPES } from './loggingService.js';
import { logger } from '../utils/logger.js';
import { getTicketData } from '../utils/database.js';

const STAFF_ROLE_NAME = /staff/i;
function getStaffBoundary(guild) {
  const staffRoles = guild.roles.cache.filter((role) => STAFF_ROLE_NAME.test(role.name));
  if (!staffRoles.size) return null;
  return Math.max(...staffRoles.map((role) => role.position));
}

function memberMayPostLinks(member, staffBoundary) {
  if (member.id === member.guild.ownerId) return true;
  const highestPosition = member.roles.highest?.position ?? 0;
  return highestPosition > staffBoundary;
}

export async function enforceLinkPolicy(message, client) {
  // Uber Eats group-order links are an intentional part of the active ticket flow.
  // Allow only the ticket owner's Uber Eats group link while the flow is waiting for it;
  // all other non-GIF links remain subject to the normal server link policy.
  try {
    const ticketData = await getTicketData(message.guild.id, message.channel.id);
    const uberEatsFlow = ticketData?.uberEatsFlow;
    if (
      uberEatsFlow?.stage === 'awaiting_group_link' &&
      ticketData?.userId === message.author?.id &&
      typeof message.content === 'string' &&
      /(?:https?:\/\/)?(?:(?:www\.)?ubereats\.com|eats\.uber\.com)\//i.test(message.content)
    ) {
      return false;
    }
  } catch (error) {
    logger.debug('Could not inspect Uber Eats ticket state before link moderation:', { error: error.message });
  }

  if (!message?.guild || message.author?.bot) return false;

  const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
  if (!member) return false;

  const staffBoundary = getStaffBoundary(message.guild);
  if (staffBoundary === null) {
    logger.error('Link filter is not enforcing: no server role with "staff" in its name was found.', {
      guildId: message.guild.id,
    });
    return false;
  }

  if (memberMayPostLinks(member, staffBoundary)) return false;

  const blockedLinks = findNonGifLinks(message.content || '', message.embeds);
  if (!blockedLinks.length) return false;

  await message.delete().catch((error) => {
    logger.warn('Could not delete a message containing a prohibited link.', {
      guildId: message.guild.id,
      channelId: message.channel.id,
      messageId: message.id,
      error: error.message,
    });
  });

  const warning = await message.channel.send({
    content: `⚠️ <@${message.author.id}>, regular links aren't allowed here. Share GIFs from Tenor, GIPHY, KLIPY or Discord without other links.`,
    allowedMentions: { users: [message.author.id] },
  }).catch(() => null);

  if (warning) {
    setTimeout(() => warning.delete().catch(() => {}), 8000).unref?.();
  }

  await logEvent({
    client,
    guildId: message.guild.id,
    eventType: EVENT_TYPES.MODERATION_WARN,
    data: {
      title: 'Link filter: prohibited link removed',
      description: 'A member below the staff role boundary posted a regular link. The message was deleted.',
      lines: [
        `**Member:** ${message.author.tag} (${message.author.id})`,
        `**Channel:** ${message.channel}`,
        `**Detected link(s):** ${blockedLinks.slice(0, 3).join(', ').slice(0, 900)}`,
        `**Message ID:** ${message.id}`,
      ],
      userId: message.author.id,
      channelId: message.channel.id,
    },
  });

  logger.warn(`Prohibited link removed by GleeMart link filter. Formats: ${blockedLinks.slice(0, 3).map(blockedFormat).join(', ')}`, {
    guildId: message.guild.id,
    channelId: message.channel.id,
    userId: message.author.id,
    messageId: message.id,
    blockedCount: blockedLinks.length,
  });

  return true;
}
