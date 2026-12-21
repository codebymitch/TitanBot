import { EmbedBuilder, type Guild, type GuildMember, type GuildTextBasedChannel, type User } from 'discord.js';
import type { CaseType } from '@prisma/client';
import { prisma } from '../db.js';
import { UserError } from '../utils/errors.js';
import { getSettings } from '../config/settings.js';
import { embed } from '../theme.js';
import { log } from '../utils/logger.js';

export interface HierarchyInput {
  actorId: string; targetId: string; ownerId: string; botId: string;
  actorPos: number; targetPos: number; botPos: number;
}
/** Pure role-hierarchy rule. Returns an error message or null when allowed. */
export function hierarchyError(i: HierarchyInput): string | null {
  if (i.targetId === i.actorId) return 'You cannot moderate yourself.';
  if (i.targetId === i.botId) return 'I cannot moderate myself.';
  if (i.targetId === i.ownerId) return 'The server owner cannot be moderated.';
  if (i.actorId !== i.ownerId && i.targetPos >= i.actorPos) return 'That member has a role equal to or above yours.';
  if (i.targetPos >= i.botPos) return 'That member has a role equal to or above mine.';
  return null;
}

export function assertCanModerate(guild: Guild, actor: GuildMember, target: GuildMember) {
  const me = guild.members.me;
  if (!me) throw new UserError('Bot member not available.');
  const err = hierarchyError({
    actorId: actor.id, targetId: target.id, ownerId: guild.ownerId, botId: me.id,
    actorPos: actor.roles.highest.position, targetPos: target.roles.highest.position, botPos: me.roles.highest.position,
  });
  if (err) throw new UserError(err);
}

export function cleanReason(r: string | null | undefined): string {
  return (r ?? '').trim().slice(0, 400) || 'No reason provided';
}

export async function createCase(guildId: string, data: { type: CaseType; targetId?: string; moderatorId: string; reason: string; metadata?: object }) {
  return prisma.$transaction(async (tx) => {
    const c = await tx.guildCounter.upsert({ where: { guildId }, create: { guildId, cases: 1 }, update: { cases: { increment: 1 } } });
    return tx.modCase.create({ data: { guildId, caseNumber: c.cases, ...data, metadata: data.metadata as any } });
  });
}

export async function postLog(guild: Guild, channelId: string | null, e: EmbedBuilder) {
  if (!channelId) return;
  const ch = guild.channels.cache.get(channelId);
  if (ch?.isTextBased()) await (ch as GuildTextBasedChannel).send({ embeds: [e] }).catch((err) => log.warn('log post failed', { err }));
}

async function record(guild: Guild, type: CaseType, moderator: User, target: User | null, reason: string, metadata?: object) {
  const c = await createCase(guild.id, { type, targetId: target?.id, moderatorId: moderator.id, reason, metadata });
  const s = await getSettings(guild.id);
  const e = embed(`Case #${c.caseNumber} · ${type}`, undefined, type === 'BAN' || type === 'KICK' ? 'danger' : 'ok')
    .addFields(
      { name: 'Target', value: target ? `${target} (${target.id})` : 'n/a', inline: true },
      { name: 'Moderator', value: `${moderator} (${moderator.id})`, inline: true },
      { name: 'Reason', value: reason }).setTimestamp(c.createdAt);
  await postLog(guild, s.modLogChannel, e);
  return c;
}

async function dm(user: User, guild: Guild, text: string) {
  const s = await getSettings(guild.id);
  if (!s.moderation.dmOnAction) return;
  await user.send({ embeds: [embed(guild.name, text, 'warn')] }).catch(() => undefined);
}

export async function ban(guild: Guild, actor: GuildMember, targetUser: User, reasonIn?: string | null, deleteDays = 0) {
  const reason = cleanReason(reasonIn);
  const member = await guild.members.fetch(targetUser.id).catch(() => null);
  if (member) assertCanModerate(guild, actor, member);
  else if (targetUser.id === actor.id || targetUser.id === guild.ownerId) throw new UserError('You cannot ban that user.');
  await dm(targetUser, guild, `You were banned. Reason: ${reason}`);
  await guild.members.ban(targetUser.id, { reason: `${actor.user.tag}: ${reason}`, deleteMessageSeconds: Math.min(7, Math.max(0, deleteDays)) * 86400 });
  return record(guild, 'BAN', actor.user, targetUser, reason);
}
export async function unban(guild: Guild, actor: GuildMember, userId: string, reasonIn?: string | null) {
  const reason = cleanReason(reasonIn);
  const ban = await guild.bans.fetch(userId).catch(() => null);
  if (!ban) throw new UserError('That user is not banned.');
  await guild.members.unban(userId, `${actor.user.tag}: ${reason}`);
  return record(guild, 'UNBAN', actor.user, ban.user, reason);
}
export async function kick(guild: Guild, actor: GuildMember, target: GuildMember, reasonIn?: string | null) {
  const reason = cleanReason(reasonIn);
  assertCanModerate(guild, actor, target);
  await dm(target.user, guild, `You were kicked. Reason: ${reason}`);
  await target.kick(`${actor.user.tag}: ${reason}`);
  return record(guild, 'KICK', actor.user, target.user, reason);
}
export async function timeout(guild: Guild, actor: GuildMember, target: GuildMember, minutes: number, reasonIn?: string | null) {
  const reason = cleanReason(reasonIn);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 40320) throw new UserError('Timeout must be 1 to 40320 minutes.');
  assertCanModerate(guild, actor, target);
  await target.timeout(minutes * 60_000, `${actor.user.tag}: ${reason}`);
  await dm(target.user, guild, `You were timed out for ${minutes} minutes. Reason: ${reason}`);
  return record(guild, 'TIMEOUT', actor.user, target.user, reason, { minutes });
}
export async function untimeout(guild: Guild, actor: GuildMember, target: GuildMember, reasonIn?: string | null) {
  const reason = cleanReason(reasonIn);
  assertCanModerate(guild, actor, target);
  await target.timeout(null, `${actor.user.tag}: ${reason}`);
  return record(guild, 'UNTIMEOUT', actor.user, target.user, reason);
}
export async function warn(guild: Guild, actor: GuildMember, target: GuildMember, reasonIn?: string | null) {
  const reason = cleanReason(reasonIn);
  assertCanModerate(guild, actor, target);
  const c = await record(guild, 'WARN', actor.user, target.user, reason);
  await dm(target.user, guild, `You were warned. Reason: ${reason}`);
  const count = await activeWarnings(guild.id, target.id);
  const s = (await getSettings(guild.id)).moderation;
  let penalty: string | null = null;
  // Automated penalties are performed by the bot itself (moderator = bot) after hierarchy checks.
  const me = guild.members.me!;
  try {
    if (s.warnBanAt && count >= s.warnBanAt) { assertCanModerate(guild, me, target); await guild.members.ban(target.id, { reason: `Auto: ${count} warnings` }); penalty = 'ban'; await record(guild, 'BAN', me.user, target.user, `Automatic: ${count} warnings`); }
    else if (s.warnKickAt && count >= s.warnKickAt) { assertCanModerate(guild, me, target); await target.kick(`Auto: ${count} warnings`); penalty = 'kick'; await record(guild, 'KICK', me.user, target.user, `Automatic: ${count} warnings`); }
    else if (s.warnTimeoutAt && count >= s.warnTimeoutAt) { assertCanModerate(guild, me, target); await target.timeout(s.warnTimeoutMinutes * 60_000, `Auto: ${count} warnings`); penalty = `timeout (${s.warnTimeoutMinutes}m)`; await record(guild, 'TIMEOUT', me.user, target.user, `Automatic: ${count} warnings`, { minutes: s.warnTimeoutMinutes }); }
  } catch (err) { log.warn('auto penalty skipped', { err }); }
  return { case: c, count, penalty };
}
export const activeWarnings = (guildId: string, userId: string) =>
  prisma.modCase.count({ where: { guildId, targetId: userId, type: 'WARN', active: true } });
export const warningHistory = (guildId: string, userId: string) =>
  prisma.modCase.findMany({ where: { guildId, targetId: userId, type: 'WARN' }, orderBy: { createdAt: 'desc' }, take: 15 });
export const clearWarnings = (guildId: string, userId: string) =>
  prisma.modCase.updateMany({ where: { guildId, targetId: userId, type: 'WARN', active: true }, data: { active: false } });

export async function purge(guild: Guild, actor: GuildMember, channel: GuildTextBasedChannel, amount: number, only?: User | null) {
  if (!Number.isInteger(amount) || amount < 1 || amount > 100) throw new UserError('Amount must be 1 to 100.');
  let msgs = await channel.messages.fetch({ limit: 100 });
  if (only) msgs = msgs.filter((m) => m.author.id === only.id);
  const cutoff = Date.now() - 14 * 86_400_000; // Discord cannot bulk delete older messages
  const ids = [...msgs.filter((m) => m.createdTimestamp > cutoff && !m.pinned).values()].slice(0, amount);
  const deleted = ids.length ? (await (channel as any).bulkDelete(ids, true)).size : 0;
  await record(guild, 'PURGE', actor.user, only ?? null, `Purged ${deleted} messages in #${(channel as any).name}`, { channelId: channel.id, deleted });
  return deleted;
}
export async function slowmode(guild: Guild, actor: GuildMember, channel: GuildTextBasedChannel, seconds: number) {
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 21600) throw new UserError('Slowmode must be 0 to 21600 seconds.');
  await (channel as any).setRateLimitPerUser(seconds, `${actor.user.tag}`);
  return record(guild, 'SLOWMODE', actor.user, null, `Slowmode set to ${seconds}s in #${(channel as any).name}`, { seconds });
}
