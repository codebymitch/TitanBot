import { randomInt } from 'node:crypto';
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, type Client, type GuildMember, type GuildTextBasedChannel,
} from 'discord.js';
import { prisma } from '../db.js';
import { UserError } from '../utils/errors.js';
import { embed } from '../theme.js';
import { levelFromXp } from './leveling.js';

/** Uniform sampling without replacement. */
export function pickWinners<T>(pool: readonly T[], count: number, rng: (n: number) => number = randomInt): T[] {
  const a = [...pool];
  const out: T[] = [];
  while (out.length < count && a.length) out.push(a.splice(rng(a.length), 1)[0]!);
  return out;
}

export function parseDuration(input: string): number {
  const m = /^(\d+)\s*([smhdw])$/i.exec(input.trim());
  if (!m) throw new UserError('Duration looks like 30m, 2h, 1d or 1w.');
  const ms = Number(m[1]) * { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 }[m[2]!.toLowerCase() as 's']!;
  if (ms < 10_000 || ms > 90 * 864e5) throw new UserError('Duration must be between 10 seconds and 90 days.');
  return ms;
}

const row = (id: string, disabled = false) => new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder().setCustomId(`gw:enter:${id}`).setLabel('Enter').setStyle(ButtonStyle.Secondary).setDisabled(disabled));

export async function createGiveaway(channel: GuildTextBasedChannel, host: GuildMember, o: { prize: string; durationMs: number; winners: number; requiredRoleId?: string | null; minLevel?: number }) {
  if (o.winners < 1 || o.winners > 20) throw new UserError('Winners must be 1 to 20.');
  const g = await prisma.giveaway.create({ data: {
    guildId: channel.guildId, channelId: channel.id, hostId: host.id, prize: o.prize.slice(0, 200), winnerCount: o.winners,
    endsAt: new Date(Date.now() + o.durationMs), requiredRoleId: o.requiredRoleId ?? null, minLevel: o.minLevel ?? 0 } });
  const msg = await channel.send({ embeds: [giveawayEmbed(g, 0)], components: [row(g.id)] });
  await prisma.giveaway.update({ where: { id: g.id }, data: { messageId: msg.id } });
  await prisma.scheduledTask.create({ data: { kind: 'GIVEAWAY_END', refId: g.id, runAt: g.endsAt } });
  return g;
}

export function giveawayEmbed(g: { prize: string; winnerCount: number; endsAt: Date; hostId: string; status: string; winners: string[]; requiredRoleId: string | null; minLevel: number }, entries: number) {
  const ts = Math.floor(g.endsAt.getTime() / 1000);
  const e = embed(`Giveaway · ${g.prize}`, g.status === 'ACTIVE'
    ? `Press **Enter** to join.\nEnds <t:${ts}:R> (<t:${ts}:f>)`
    : g.status === 'CANCELLED' ? 'This giveaway was cancelled.' : `Ended.\nWinners: ${g.winners.length ? g.winners.map((w) => `<@${w}>`).join(', ') : 'no valid entries'}`);
  e.addFields({ name: 'Winners', value: String(g.winnerCount), inline: true }, { name: 'Entries', value: String(entries), inline: true }, { name: 'Host', value: `<@${g.hostId}>`, inline: true });
  const req = [g.requiredRoleId && `role <@&${g.requiredRoleId}>`, g.minLevel > 0 && `level ${g.minLevel}+`].filter(Boolean).join(', ');
  if (req) e.addFields({ name: 'Requires', value: req });
  return e;
}

export async function enter(giveawayId: string, member: GuildMember) {
  const g = await prisma.giveaway.findUnique({ where: { id: giveawayId } });
  if (!g || g.status !== 'ACTIVE' || g.endsAt <= new Date()) throw new UserError('This giveaway is no longer accepting entries.');
  if (g.requiredRoleId && !member.roles.cache.has(g.requiredRoleId)) throw new UserError(`You need the <@&${g.requiredRoleId}> role to enter.`);
  if (g.minLevel > 0) {
    const lv = await prisma.memberLevel.findUnique({ where: { guildId_userId: { guildId: g.guildId, userId: member.id } } });
    if (levelFromXp(lv?.xp ?? 0) < g.minLevel) throw new UserError(`You need level ${g.minLevel} to enter.`);
  }
  const r = await prisma.giveawayEntry.createMany({ data: [{ giveawayId, userId: member.id }], skipDuplicates: true });
  const entries = await prisma.giveawayEntry.count({ where: { giveawayId } });
  return { duplicate: r.count === 0, entries, giveaway: g };
}

async function refreshMessage(client: Client, giveawayId: string) {
  const g = await prisma.giveaway.findUnique({ where: { id: giveawayId }, include: { _count: { select: { entries: true } } } });
  if (!g?.messageId) return;
  const ch = await client.channels.fetch(g.channelId).catch(() => null);
  if (!ch?.isTextBased()) return;
  const msg = await ch.messages.fetch(g.messageId).catch(() => null);
  await msg?.edit({ embeds: [giveawayEmbed(g, g._count.entries)], components: [row(g.id, g.status !== 'ACTIVE')] }).catch(() => undefined);
}

async function eligibleEntrants(client: Client, guildId: string, ids: string[]): Promise<string[]> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return ids;
  const out: string[] = [];
  for (const id of ids) if (await guild.members.fetch(id).then(() => true).catch(() => false)) out.push(id);
  return out;
}

/** Ends a giveaway exactly once (atomic ACTIVE -> ENDED flip). Returns null if it was already ended/cancelled. */
export async function endGiveaway(client: Client, id: string) {
  const flipped = await prisma.giveaway.updateMany({ where: { id, status: 'ACTIVE' }, data: { status: 'ENDED' } });
  if (flipped.count !== 1) return null;
  const g = await prisma.giveaway.findUniqueOrThrow({ where: { id } });
  const entrants = (await prisma.giveawayEntry.findMany({ where: { giveawayId: id }, select: { userId: true } })).map((e) => e.userId);
  const winners = pickWinners(await eligibleEntrants(client, g.guildId, entrants), g.winnerCount);
  await prisma.giveaway.update({ where: { id }, data: { winners } });
  await refreshMessage(client, id);
  await announce(client, g.channelId, g.messageId, winners.length ? `Congratulations ${winners.map((w) => `<@${w}>`).join(', ')}. You won **${g.prize}**.` : `No valid entries for **${g.prize}**.`, winners);
  return winners;
}

export async function rerollGiveaway(client: Client, id: string, guildId: string) {
  const g = await prisma.giveaway.findFirst({ where: { id, guildId } });
  if (!g) throw new UserError('Giveaway not found.');
  if (g.status !== 'ENDED') throw new UserError('Only ended giveaways can be rerolled.');
  const entrants = (await prisma.giveawayEntry.findMany({ where: { giveawayId: id }, select: { userId: true } })).map((e) => e.userId);
  // Previous winners are excluded so the same prize is never awarded to the same person twice.
  const pool = (await eligibleEntrants(client, g.guildId, entrants)).filter((u) => !g.winners.includes(u));
  const fresh = pickWinners(pool, 1);
  if (!fresh.length) throw new UserError('No remaining eligible entrants.');
  const updated = await prisma.giveaway.updateMany({ where: { id, status: 'ENDED', winners: { equals: g.winners } }, data: { winners: [...g.winners, ...fresh] } });
  if (updated.count !== 1) throw new UserError('Giveaway changed while rerolling; try again.');
  await announce(client, g.channelId, g.messageId, `New winner: ${fresh.map((w) => `<@${w}>`).join(', ')} for **${g.prize}**.`, fresh);
  return fresh;
}

export async function cancelGiveaway(client: Client, id: string, guildId: string) {
  const r = await prisma.giveaway.updateMany({ where: { id, guildId, status: 'ACTIVE' }, data: { status: 'CANCELLED' } });
  if (r.count !== 1) throw new UserError('No active giveaway with that ID.');
  await prisma.scheduledTask.deleteMany({ where: { kind: 'GIVEAWAY_END', refId: id } });
  await refreshMessage(client, id);
}

async function announce(client: Client, channelId: string, replyTo: string | null, content: string, users: string[]) {
  const ch = await client.channels.fetch(channelId).catch(() => null);
  if (ch?.isTextBased() && 'send' in ch) await ch.send({ content, allowedMentions: { users }, reply: replyTo ? { messageReference: replyTo } : undefined }).catch(() => undefined);
}

export const listGiveaways = (guildId: string) => prisma.giveaway.findMany({ where: { guildId, status: 'ACTIVE' }, orderBy: { endsAt: 'asc' }, take: 15 });
export const lastGiveaways = (guildId: string) => prisma.giveaway.findMany({ where: { guildId }, orderBy: { createdAt: 'desc' }, take: 10 });
