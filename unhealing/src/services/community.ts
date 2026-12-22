import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits as P, type GuildMember, type GuildTextBasedChannel, type PartialGuildMember, type TextChannel } from 'discord.js';
import { prisma } from '../db.js';
import { getSettings } from '../config/settings.js';
import { embed } from '../theme.js';
import { UserError } from '../utils/errors.js';
import { log } from '../utils/logger.js';

// ---------------- welcome / goodbye ----------------

export function renderTemplate(tpl: string, v: { user: string; username: string; server: string; count: number }): string {
  return tpl.replace(/\{(user|username|server|count)\}/g, (_m, k: keyof typeof v) => String(v[k]));
}

export async function handleJoin(member: GuildMember) {
  const s = (await getSettings(member.guild.id)).welcome;
  if (s.autoroleId && !member.user.bot) await member.roles.add(s.autoroleId, 'UNHEALING autorole').catch((e) => log.warn('autorole failed', { e }));
  if (!s.enabled || !s.channelId) return;
  const ch = member.guild.channels.cache.get(s.channelId);
  if (!ch?.isTextBased()) return;
  const vars = { user: `${member}`, username: member.user.username, server: member.guild.name, count: member.guild.memberCount };
  const e = embed(renderTemplate(s.title, vars), renderTemplate(s.message, vars)).setThumbnail(member.displayAvatarURL({ size: 256 }))
    .addFields({ name: 'Member', value: `#${member.guild.memberCount}`, inline: true });
  await (ch as GuildTextBasedChannel).send({ embeds: [e], allowedMentions: { users: [member.id] } }).catch(() => undefined);
}
export async function handleLeave(member: GuildMember | PartialGuildMember) {
  const s = (await getSettings(member.guild.id)).welcome;
  if (!s.goodbyeEnabled || !s.goodbyeChannelId) return;
  const ch = member.guild.channels.cache.get(s.goodbyeChannelId);
  if (!ch?.isTextBased()) return;
  const name = member.user?.username ?? 'A member';
  const text = renderTemplate(s.goodbyeMessage, { user: name, username: name, server: member.guild.name, count: member.guild.memberCount });
  await (ch as GuildTextBasedChannel).send({ embeds: [embed('Goodbye', text)], allowedMentions: { parse: [] } }).catch(() => undefined);
}

export const verifyRow = () => new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder().setCustomId('verify:go').setLabel('Verify').setStyle(ButtonStyle.Secondary));
export async function verify(member: GuildMember) {
  const s = (await getSettings(member.guild.id)).welcome;
  if (!s.verificationRoleId) throw new UserError('Verification is not configured.');
  if (member.roles.cache.has(s.verificationRoleId)) throw new UserError('You are already verified.');
  await member.roles.add(s.verificationRoleId, 'UNHEALING verification').catch(() => { throw new UserError('I cannot assign the verification role. Check my role position.'); });
}

// ---------------- tickets ----------------

export const ticketPanelRow = () => new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder().setCustomId('tk:open').setLabel('Open ticket').setStyle(ButtonStyle.Secondary));
export const ticketControlRow = () => new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder().setCustomId('tk:claim').setLabel('Claim').setStyle(ButtonStyle.Secondary),
  new ButtonBuilder().setCustomId('tk:close').setLabel('Close').setStyle(ButtonStyle.Danger));

export async function isTicketStaff(member: GuildMember): Promise<boolean> {
  const s = (await getSettings(member.guild.id)).tickets;
  return member.permissions.has(P.ManageChannels) || !!(s.staffRoleId && member.roles.cache.has(s.staffRoleId));
}

export async function openTicket(member: GuildMember, subject: string) {
  const guild = member.guild;
  const s = (await getSettings(guild.id)).tickets;
  const open = await prisma.ticket.count({ where: { guildId: guild.id, openerId: member.id, status: 'OPEN' } });
  if (open >= s.maxOpenPerUser) throw new UserError('You already have the maximum number of open tickets.');
  for (let attempt = 0; attempt < 3; attempt++) {
    const last = await prisma.ticket.aggregate({ where: { guildId: guild.id }, _max: { number: true } });
    const number = (last._max.number ?? 0) + 1;
    try {
      const ticket = await prisma.ticket.create({ data: { guildId: guild.id, number, openerId: member.id, subject: subject.slice(0, 200) } });
      // Private by default: @everyone denied; only opener, staff and the bot can view.
      const overwrites = [
        { id: guild.id, deny: [P.ViewChannel] },
        { id: member.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles] },
        { id: guild.members.me!.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.ManageChannels] },
        ...(s.staffRoleId ? [{ id: s.staffRoleId, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.ManageMessages] }] : []),
      ];
      const ch = await guild.channels.create({
        name: `ticket-${String(number).padStart(4, '0')}`, type: ChannelType.GuildText, parent: s.categoryId ?? undefined,
        permissionOverwrites: overwrites, topic: `Ticket #${number} · opener ${member.id}`,
      }).catch(async (e) => { await prisma.ticket.delete({ where: { id: ticket.id } }); throw e; });
      await prisma.ticket.update({ where: { id: ticket.id }, data: { channelId: ch.id } });
      await ch.send({ content: `${member}${s.staffRoleId ? ` <@&${s.staffRoleId}>` : ''}`, embeds: [embed(`Ticket #${number}`, subject || 'Describe your issue and staff will respond.')], components: [ticketControlRow()],
        allowedMentions: { users: [member.id], roles: s.staffRoleId ? [s.staffRoleId] : [] } });
      return { ticket, channel: ch };
    } catch (e: any) { if (e?.code !== 'P2002') throw e; }
  }
  throw new UserError('Could not allocate a ticket number; try again.');
}

export async function claimTicket(channelId: string, staff: GuildMember) {
  if (!(await isTicketStaff(staff))) throw new UserError('Only staff can claim tickets.');
  const r = await prisma.ticket.updateMany({ where: { channelId, status: 'OPEN', assigneeId: null }, data: { assigneeId: staff.id } });
  if (r.count !== 1) throw new UserError('This ticket is already claimed or closed.');
}

export async function closeTicket(channel: TextChannel, closer: GuildMember) {
  const t = await prisma.ticket.findFirst({ where: { channelId: channel.id, status: 'OPEN' } });
  if (!t) throw new UserError('This is not an open ticket.');
  if (closer.id !== t.openerId && !(await isTicketStaff(closer))) throw new UserError('Only the opener or staff can close this ticket.');
  const r = await prisma.ticket.updateMany({ where: { id: t.id, status: 'OPEN' }, data: { status: 'CLOSED', closedAt: new Date(), closedBy: closer.id } });
  if (r.count !== 1) throw new UserError('This ticket is already closed.');
  const s = (await getSettings(channel.guild.id)).tickets;
  let transcript: string | null = null;
  if (s.transcripts) {
    const msgs = await channel.messages.fetch({ limit: 100 }).catch(() => null);
    transcript = msgs ? [...msgs.values()].reverse().map((m) => `[${m.createdAt.toISOString()}] ${m.author.tag}: ${m.content}${m.attachments.size ? ' [attachments: ' + [...m.attachments.values()].map((a) => a.url).join(', ') + ']' : ''}`).join('\n').slice(0, 900_000) : null;
    if (transcript) await prisma.ticket.update({ where: { id: t.id }, data: { transcript } });
  }
  const logId = (await getSettings(channel.guild.id)).logChannel;
  const logCh = logId ? channel.guild.channels.cache.get(logId) : null;
  if (transcript && logCh?.isTextBased()) {
    await (logCh as GuildTextBasedChannel).send({ embeds: [embed(`Ticket #${t.number} closed`, `Opener <@${t.openerId}> · closed by ${closer}`)],
      files: [{ attachment: Buffer.from(transcript), name: `ticket-${t.number}.txt` }], allowedMentions: { parse: [] } }).catch(() => undefined);
  }
  setTimeout(() => void channel.delete(`Ticket closed by ${closer.user.tag}`).catch(() => undefined), 5000);
  return t;
}

export const ticketHistory = (guildId: string, userId?: string) =>
  prisma.ticket.findMany({ where: { guildId, ...(userId ? { openerId: userId } : {}) }, orderBy: { number: 'desc' }, take: 10 });
