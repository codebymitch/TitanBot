import {
  AuditLogEvent, ChannelType, OverwriteType, PermissionFlagsBits as P, PermissionsBitField,
  type Guild, type GuildAuditLogsEntry, type GuildMember, type Message, type Role, type User,
} from 'discord.js';
import { prisma } from '../db.js';
import { getSettings, type SecuritySettings } from '../config/settings.js';
import { embed } from '../theme.js';
import { log } from '../utils/logger.js';
import { createCase, postLog } from './moderation.js';

// ---------------------------------------------------------------- pure helpers (unit tested)

/** Sliding-window counter. */
export class WindowCounter {
  private hits = new Map<string, number[]>();
  /** Record one hit and return how many hits fall inside the window. */
  hit(key: string, windowMs: number, now = Date.now()): number {
    const arr = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    arr.push(now);
    this.hits.set(key, arr);
    return arr.length;
  }
  reset(key: string) { this.hits.delete(key); }
  sweep(maxAgeMs = 600_000, now = Date.now()) {
    for (const [k, v] of this.hits) if (!v.length || now - v[v.length - 1]! > maxAgeMs) this.hits.delete(k);
  }
}

export const DANGEROUS_PERMS = [
  P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.BanMembers, P.KickMembers, P.ManageWebhooks, P.MentionEveryone,
];
export function gainedDangerous(oldPerms: bigint, newPerms: bigint): bigint[] {
  return DANGEROUS_PERMS.filter((p) => (newPerms & p) === p && (oldPerms & p) !== p);
}
export function hasDangerous(perms: bigint): boolean { return DANGEROUS_PERMS.some((p) => (perms & p) === p); }

export function extractHosts(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,}|\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?:\/[^\s]*)?/gi)) out.push(m[1]!.toLowerCase());
  return out;
}
export function suspiciousLink(text: string, denylist: string[]): string | null {
  for (const h of extractHosts(text)) {
    if (denylist.some((d) => h === d.toLowerCase() || h.endsWith('.' + d.toLowerCase()))) return `denylisted domain ${h}`;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return `raw IP link ${h}`;
    if (h.split('.').some((l) => l.startsWith('xn--'))) return `punycode domain ${h}`;
  }
  return null;
}
/** Text used for repeat detection: mentions removed, so a message made only of pings can never count as a repeat. */
export const repeatableContent = (s: string) => s.replace(/<(?:@[!&]?|#)\d+>|@everyone|@here/g, '').trim();
export const normalizeContent = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- state

const counters = new WindowCounter();
const cooldowns = new Map<string, number>();
setInterval(() => { counters.sweep(); for (const [k, t] of cooldowns) if (Date.now() > t) cooldowns.delete(k); }, 60_000).unref();

const onCooldown = (key: string, ms: number) => {
  const now = Date.now();
  if ((cooldowns.get(key) ?? 0) > now) return true;
  cooldowns.set(key, now + ms);
  return false;
};

const trustCache = new Map<string, { at: number; ids: Set<string> }>();
export async function isTrusted(guild: Guild, userId: string): Promise<boolean> {
  if (userId === guild.ownerId || userId === guild.client.user.id) return true;
  let c = trustCache.get(guild.id);
  if (!c || Date.now() - c.at > 30_000) {
    const rows = await prisma.trustedUser.findMany({ where: { guildId: guild.id } });
    c = { at: Date.now(), ids: new Set(rows.map((r) => r.userId)) };
    trustCache.set(guild.id, c);
  }
  return c.ids.has(userId);
}
export const addTrusted = async (guildId: string, userId: string, by: string) => {
  await prisma.trustedUser.upsert({ where: { guildId_userId: { guildId, userId } }, create: { guildId, userId, addedBy: by }, update: {} });
  trustCache.delete(guildId);
};
export const removeTrusted = async (guildId: string, userId: string) => {
  const r = await prisma.trustedUser.deleteMany({ where: { guildId, userId } });
  trustCache.delete(guildId);
  return r.count > 0;
};

// ---------------------------------------------------------------- attribution

/**
 * Identify who performed an action from the audit log. Returns null unless an entry matches the target
 * and is fresh; callers must treat null as "unknown" and must never punish on it.
 */
export async function findExecutor(guild: Guild, type: AuditLogEvent, targetId: string, maxAgeMs = 8000): Promise<User | null> {
  if (!guild.members.me?.permissions.has(P.ViewAuditLog)) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const logs = await guild.fetchAuditLogs({ type, limit: 6 }).catch(() => null);
    const entry = logs?.entries.find((e: GuildAuditLogsEntry) => (e.targetId === targetId) && Date.now() - e.createdTimestamp < maxAgeMs);
    if (entry?.executor) return entry.executor as User;
    await new Promise((r) => setTimeout(r, 1200)); // audit entries can lag the gateway event
  }
  return null;
}

// ---------------------------------------------------------------- incidents & alerts

export async function recordIncident(guild: Guild, i: { kind: string; severity: 'low' | 'medium' | 'high'; actorId?: string | null; attributed: boolean; evidence: object; response: string }) {
  const row = await prisma.securityIncident.create({
    data: { guildId: guild.id, kind: i.kind, severity: i.severity, actorId: i.actorId ?? null, attributed: i.attributed, evidence: i.evidence as any, response: i.response },
  });
  const s = await getSettings(guild.id);
  const e = embed(`Security · ${i.kind}`, undefined, i.severity === 'high' ? 'danger' : 'warn').addFields(
    { name: 'Severity', value: i.severity, inline: true },
    { name: 'Responsible', value: i.actorId ? `<@${i.actorId}> (${i.actorId})${i.attributed ? '' : ' — unverified'}` : 'Unknown (not attributed)', inline: true },
    { name: 'Response', value: i.response || 'Logged only' },
    { name: 'Evidence', value: '```json\n' + JSON.stringify(i.evidence).slice(0, 900) + '\n```' },
  ).setFooter({ text: `Incident ${row.id}` }).setTimestamp();
  await postLog(guild, s.secLogChannel, e);
  if (s.security.alertOwner && i.severity !== 'low') {
    const owner = await guild.fetchOwner().catch(() => null);
    await owner?.send({ embeds: [e] }).catch(() => undefined);
  }
  log.info('security incident', { guild: guild.id, kind: i.kind, actor: i.actorId });
  return row;
}

// ---------------------------------------------------------------- punishment of an attributed actor

async function stripDangerous(guild: Guild, member: GuildMember): Promise<string[]> {
  const me = guild.members.me!;
  const removed: string[] = [];
  for (const role of member.roles.cache.values()) {
    if (role.id === guild.id || role.managed) continue;
    if (hasDangerous(role.permissions.bitfield) && role.position < me.roles.highest.position) {
      if (await member.roles.remove(role, 'UNHEALING: anti-nuke').then(() => true).catch(() => false)) removed.push(role.name);
    }
  }
  return removed;
}

async function punishActor(guild: Guild, actorId: string, mode: SecuritySettings['punishNukers']): Promise<string> {
  if (mode === 'none') return 'Alert only (punishment disabled)';
  const member = await guild.members.fetch(actorId).catch(() => null);
  if (!member) return 'Actor is no longer a member';
  const me = guild.members.me!;
  if (member.roles.highest.position >= me.roles.highest.position) return 'Cannot act: actor role is equal to or above the bot';
  const parts: string[] = [];
  const stripped = await stripDangerous(guild, member);
  if (stripped.length) parts.push(`removed roles: ${stripped.join(', ')}`);
  if (mode === 'kick' && await member.kick('UNHEALING anti-nuke').then(() => true).catch(() => false)) parts.push('kicked');
  if (mode === 'ban' && await guild.members.ban(actorId, { reason: 'UNHEALING anti-nuke' }).then(() => true).catch(() => false)) parts.push('banned');
  if (parts.length) await createCase(guild.id, { type: mode === 'ban' ? 'BAN' : mode === 'kick' ? 'KICK' : 'TIMEOUT', targetId: actorId, moderatorId: me.id, reason: 'Anti-nuke response', metadata: { parts } }).catch(() => undefined);
  return parts.join('; ') || 'No permitted action available';
}

// ---------------------------------------------------------------- nuke detection

type NukeKind = 'channelDelete' | 'roleDelete' | 'ban' | 'webhook';
const nukeLimit = (s: SecuritySettings, k: NukeKind) =>
  ({ channelDelete: s.nukeChannelDeletes, roleDelete: s.nukeRoleDeletes, ban: s.nukeBans, webhook: s.nukeWebhooks })[k];

export async function registerDestructive(guild: Guild, kind: NukeKind, actor: User | null, detail: object) {
  const s = (await getSettings(guild.id)).security;
  if (!s.enabled) return;
  if (!actor) {
    // Unknown executor: record low-severity evidence once, but take no punitive action.
    if (!onCooldown(`unk:${guild.id}:${kind}`, 60_000))
      await recordIncident(guild, { kind: `${kind}-unattributed`, severity: 'low', attributed: false, evidence: detail, response: 'No audit-log match; no action taken' });
    return;
  }
  if (await isTrusted(guild, actor.id)) return;
  const n = counters.hit(`${guild.id}:${kind}:${actor.id}`, s.nukeWindowSec * 1000);
  if (n < nukeLimit(s, kind)) return;
  counters.reset(`${guild.id}:${kind}:${actor.id}`);
  const response = [await punishActor(guild, actor.id, s.punishNukers)];
  if (s.autoLockdown) response.push(await lockdown(guild, `Anti-nuke: ${kind} burst by ${actor.id}`, s.lockdownMinutes, true));
  await recordIncident(guild, { kind: `nuke:${kind}`, severity: 'high', actorId: actor.id, attributed: true, evidence: { count: n, windowSec: s.nukeWindowSec, ...detail }, response: response.join(' | ') });
}

export async function onChannelDelete(guild: Guild, channelId: string, name: string) {
  const actor = await findExecutor(guild, AuditLogEvent.ChannelDelete, channelId);
  await registerDestructive(guild, 'channelDelete', actor, { channelId, name });
}
export async function onRoleDelete(guild: Guild, roleId: string, name: string) {
  const actor = await findExecutor(guild, AuditLogEvent.RoleDelete, roleId);
  await registerDestructive(guild, 'roleDelete', actor, { roleId, name });
}
export async function onBanOrKick(guild: Guild, targetId: string, type: 'ban' | 'kick') {
  const actor = await findExecutor(guild, type === 'ban' ? AuditLogEvent.MemberBanAdd : AuditLogEvent.MemberKick, targetId);
  if (!actor && type === 'kick') return; // member leaves are common; unattributed leaves are not evidence
  await registerDestructive(guild, 'ban', actor, { targetId, type });
}
export async function onWebhookUpdate(guild: Guild, channelId: string) {
  const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.WebhookCreate, limit: 5 }).catch(() => null);
  const entry = logs?.entries.find((e) => Date.now() - e.createdTimestamp < 8000);
  if (!entry?.executor) return;
  const s = (await getSettings(guild.id)).security;
  if (!s.enabled || await isTrusted(guild, entry.executor.id)) return;
  await registerDestructive(guild, "webhook", entry.executor as User, { channelId, webhookId: entry.targetId });
  // Delete a webhook only when its creator is attributed and counters already crossed the limit.
  const n = counters.hit(`${guild.id}:webhook-del:${entry.executor.id}`, s.nukeWindowSec * 1000);
  if (n >= s.nukeWebhooks && entry.targetId) {
    const hooks = await guild.fetchWebhooks().catch(() => null);
    await hooks?.get(entry.targetId)?.delete('UNHEALING: webhook abuse').catch(() => undefined);
  }
}

export async function onRoleUpdate(guild: Guild, oldRole: Role, newRole: Role) {
  const s = (await getSettings(guild.id)).security;
  if (!s.enabled) return;
  const gained = gainedDangerous(oldRole.permissions.bitfield, newRole.permissions.bitfield);
  if (!gained.length) return;
  const actor = await findExecutor(guild, AuditLogEvent.RoleUpdate, newRole.id);
  const names = new PermissionsBitField(gained).toArray();
  if (!actor) {
    await recordIncident(guild, { kind: 'permission-escalation-unattributed', severity: 'medium', attributed: false, evidence: { role: newRole.id, gained: names }, response: 'No audit-log match; no action taken' });
    return;
  }
  if (await isTrusted(guild, actor.id)) return;
  let response = 'Alert only';
  if (newRole.editable) {
    response = await newRole.setPermissions(oldRole.permissions, 'UNHEALING: reverted unauthorized permission escalation').then(() => 'Reverted role permissions').catch(() => 'Revert failed');
  }
  await recordIncident(guild, { kind: 'permission-escalation', severity: 'high', actorId: actor.id, attributed: true, evidence: { role: newRole.id, name: newRole.name, gained: names }, response });
}

export async function onMemberRoleAdd(guild: Guild, member: GuildMember, added: Role[]) {
  const s = (await getSettings(guild.id)).security;
  if (!s.enabled) return;
  const risky = added.filter((r) => hasDangerous(r.permissions.bitfield) && !r.managed);
  if (!risky.length) return;
  const actor = await findExecutor(guild, AuditLogEvent.MemberRoleUpdate, member.id);
  if (!actor || await isTrusted(guild, actor.id)) {
    if (!actor) await recordIncident(guild, { kind: 'dangerous-role-granted-unattributed', severity: 'low', attributed: false, evidence: { member: member.id, roles: risky.map((r) => r.id) }, response: 'No audit-log match; no action taken' });
    return;
  }
  const removed: string[] = [];
  for (const r of risky) if (r.position < guild.members.me!.roles.highest.position && await member.roles.remove(r, 'UNHEALING: unauthorized dangerous role grant').then(() => true).catch(() => false)) removed.push(r.name);
  await recordIncident(guild, { kind: 'dangerous-role-granted', severity: 'high', actorId: actor.id, attributed: true, evidence: { member: member.id, roles: risky.map((r) => r.name) }, response: removed.length ? `Removed roles: ${removed.join(', ')}` : 'Alert only (role not removable)' });
}

export async function onMemberJoin(member: GuildMember) {
  const guild = member.guild;
  const s = (await getSettings(guild.id)).security;
  if (!s.enabled) return;
  if (member.user.bot && s.blockUnauthorizedBots) {
    const actor = await findExecutor(guild, AuditLogEvent.BotAdd, member.id, 15000);
    if (actor && !(await isTrusted(guild, actor.id))) {
      const kicked = await member.kick('UNHEALING: bot added by untrusted user').then(() => true).catch(() => false);
      await recordIncident(guild, { kind: 'unauthorized-bot', severity: 'high', actorId: actor.id, attributed: true, evidence: { bot: member.id, tag: member.user.tag }, response: kicked ? 'Bot kicked' : 'Could not kick bot' });
    } else if (!actor) {
      await recordIncident(guild, { kind: 'bot-added-unattributed', severity: 'medium', attributed: false, evidence: { bot: member.id, tag: member.user.tag }, response: 'No audit-log match; bot left in place' });
    }
    return;
  }
  const n = counters.hit(`${guild.id}:join`, s.raidJoinWindowSec * 1000);
  const recent = (joinLog.get(guild.id) ?? []).filter((j) => Date.now() - j.t < s.raidJoinWindowSec * 1000);
  recent.push({ t: Date.now(), id: member.id, created: member.user.createdTimestamp });
  joinLog.set(guild.id, recent);
  if (n >= s.raidJoinCount && !onCooldown(`raid:${guild.id}`, s.lockdownMinutes * 60_000)) {
    // Joiners are NOT punished: a burst of joins is not evidence against any individual.
    const response = s.autoLockdown ? await lockdown(guild, 'Mass join detected', s.lockdownMinutes, true) : 'Alert only';
    await recordIncident(guild, { kind: 'mass-join', severity: 'high', attributed: false, evidence: { joins: n, windowSec: s.raidJoinWindowSec, users: recent.map((j) => j.id).slice(0, 25) }, response });
  }
}
const joinLog = new Map<string, { t: number; id: string; created: number }[]>();

// ---------------------------------------------------------------- message abuse (author is certain evidence)

const lastContent = new Map<string, string>();

export async function inspectMessage(msg: Message): Promise<boolean> {
  if (!msg.inGuild() || msg.author.bot || !msg.member) return false;
  const guild = msg.guild;
  const s = (await getSettings(guild.id)).security;
  if (!s.enabled) return false;
  if (msg.member.permissions.has(P.ManageMessages) || msg.member.permissions.has(P.Administrator)) return false;
  if (await isTrusted(guild, msg.author.id)) return false;

  let offence: string | null = null;
  // Mentions (@everyone, @here, roles, users, any count) are deliberately NOT evidence of abuse, so staff announcements are never affected.
  if (s.blockLinks && msg.content) { const l = suspiciousLink(msg.content, s.linkDenylist); if (l) offence = `malicious link: ${l}`; }
  if (!offence) {
    const key = `${guild.id}:${msg.author.id}`;
    const rate = counters.hit(`spam:${key}`, s.spamWindowSec * 1000);
    if (rate >= s.spamCount) offence = `message spam (${rate} in ${s.spamWindowSec}s)`;
    else if (repeatableContent(msg.content).length > 3) {
      const norm = normalizeContent(repeatableContent(msg.content));
      const same = lastContent.get(key) === norm ? counters.hit(`rep:${key}`, 60_000) : (counters.reset(`rep:${key}`), counters.hit(`rep:${key}`, 60_000));
      lastContent.set(key, norm);
      if (same >= s.repeatCount) offence = `repeated message (${same}x)`;
    }
  }
  if (!offence) return false;
  await msg.delete().catch(() => undefined);
  if (onCooldown(`msgoffence:${guild.id}:${msg.author.id}`, 60_000)) return true;
  let response = 'Message deleted';
  if (msg.member.moderatable) response += await msg.member.timeout(10 * 60_000, `UNHEALING: ${offence}`).then(() => '; timed out 10m').catch(() => '');
  await recordIncident(guild, { kind: 'message-abuse', severity: 'low', actorId: msg.author.id, attributed: true, evidence: { offence, channel: msg.channelId }, response });
  return true;
}

// ---------------------------------------------------------------- lockdown

interface LockState { channels: { id: string; prev: 'neutral' | 'allow' }[] }

export async function lockdown(guild: Guild, reason: string, minutes: number, auto = false): Promise<string> {
  const existing = await prisma.guildConfig.findUnique({ where: { guildId: guild.id } });
  if (existing?.lockedAt) return 'Already in lockdown';
  const everyone = guild.roles.everyone;
  const state: LockState = { channels: [] };
  for (const ch of guild.channels.cache.values()) {
    if (ch.type !== ChannelType.GuildText && ch.type !== ChannelType.GuildAnnouncement) continue;
    const ow = ch.permissionOverwrites.cache.get(everyone.id);
    if (ow?.deny.has(P.SendMessages)) continue;
    const prev = ow?.allow.has(P.SendMessages) ? 'allow' : 'neutral';
    const ok = await ch.permissionOverwrites.edit(everyone, { SendMessages: false }, { reason: `UNHEALING lockdown: ${reason}` }).then(() => true).catch(() => false);
    if (ok) state.channels.push({ id: ch.id, prev });
  }
  const until = new Date(Date.now() + minutes * 60_000);
  await prisma.guildBackup.create({ data: { guildId: guild.id, reason: 'lockdown-state', data: state as any } });
  await prisma.guildConfig.upsert({ where: { guildId: guild.id }, create: { guildId: guild.id, lockedAt: new Date(), lockdownUntil: until }, update: { lockedAt: new Date(), lockdownUntil: until } });
  await prisma.scheduledTask.upsert({ where: { kind_refId: { kind: 'LOCKDOWN_END', refId: guild.id } }, create: { kind: 'LOCKDOWN_END', refId: guild.id, runAt: until }, update: { runAt: until, status: 'PENDING' } });
  if (!auto) await recordIncident(guild, { kind: 'manual-lockdown', severity: 'medium', attributed: false, evidence: { reason, channels: state.channels.length }, response: `Locked ${state.channels.length} channels` });
  return `Lockdown: ${state.channels.length} channels locked until ${until.toISOString()}`;
}

export async function unlock(guild: Guild, reason = 'unlock'): Promise<number> {
  const cfg = await prisma.guildConfig.findUnique({ where: { guildId: guild.id } });
  if (!cfg?.lockedAt) return -1;
  const rec = await prisma.guildBackup.findFirst({ where: { guildId: guild.id, reason: 'lockdown-state' }, orderBy: { createdAt: 'desc' } });
  const state = (rec?.data ?? { channels: [] }) as unknown as LockState;
  let restored = 0;
  for (const c of state.channels) {
    const ch = guild.channels.cache.get(c.id);
    if (!ch || !('permissionOverwrites' in ch)) continue;
    const ok = await ch.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: c.prev === 'allow' ? true : null }, { reason: `UNHEALING ${reason}` }).then(() => true).catch(() => false);
    if (ok) restored++;
  }
  if (rec) await prisma.guildBackup.delete({ where: { id: rec.id } });
  await prisma.guildConfig.update({ where: { guildId: guild.id }, data: { lockedAt: null, lockdownUntil: null } });
  await prisma.scheduledTask.deleteMany({ where: { kind: 'LOCKDOWN_END', refId: guild.id } });
  return restored;
}

// ---------------------------------------------------------------- structure backups

export interface BackupData {
  version: 1;
  roles: { id: string; name: string; color: number; hoist: boolean; mentionable: boolean; permissions: string; position: number }[];
  channels: { id: string; name: string; type: number; parentId: string | null; position: number; topic: string | null; nsfw: boolean; rateLimitPerUser: number;
    overwrites: { id: string; type: number; allow: string; deny: string }[] }[];
}

export async function createBackup(guild: Guild, reason = 'scheduled') {
  const data: BackupData = {
    version: 1,
    roles: guild.roles.cache.filter((r) => !r.managed && r.id !== guild.id).map((r) => ({
      id: r.id, name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: r.permissions.bitfield.toString(), position: r.position })),
    channels: guild.channels.cache.filter((c) => !c.isThread()).map((c: any) => ({
      id: c.id, name: c.name, type: c.type, parentId: c.parentId ?? null, position: c.position ?? 0, topic: c.topic ?? null, nsfw: !!c.nsfw, rateLimitPerUser: c.rateLimitPerUser ?? 0,
      overwrites: c.permissionOverwrites ? [...c.permissionOverwrites.cache.values()].map((o: any) => ({ id: o.id, type: o.type, allow: o.allow.bitfield.toString(), deny: o.deny.bitfield.toString() })) : [] })),
  };
  const row = await prisma.guildBackup.create({ data: { guildId: guild.id, reason, data: data as any } });
  const old = await prisma.guildBackup.findMany({ where: { guildId: guild.id, reason: { not: 'lockdown-state' } }, orderBy: { createdAt: 'desc' }, skip: 10, select: { id: true } });
  if (old.length) await prisma.guildBackup.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  return { id: row.id, roles: data.roles.length, channels: data.channels.length };
}

/**
 * Recreate roles and channels that no longer exist. New objects get NEW Discord IDs and no messages are restored.
 * Existing roles/channels are never modified.
 */
export async function restoreMissing(guild: Guild, backupId?: string) {
  const rec = backupId
    ? await prisma.guildBackup.findFirst({ where: { id: backupId, guildId: guild.id } })
    : await prisma.guildBackup.findFirst({ where: { guildId: guild.id, reason: { not: 'lockdown-state' } }, orderBy: { createdAt: 'desc' } });
  if (!rec) return null;
  const data = rec.data as unknown as BackupData;
  const roleMap = new Map<string, string>();
  let rolesMade = 0, channelsMade = 0, failed = 0;
  for (const r of [...data.roles].sort((a, b) => a.position - b.position)) {
    if (guild.roles.cache.has(r.id)) { roleMap.set(r.id, r.id); continue; }
    const made = await guild.roles.create({ name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: BigInt(r.permissions), reason: 'UNHEALING restore' }).catch(() => null);
    if (made) { roleMap.set(r.id, made.id); rolesMade++; } else failed++;
  }
  const chMap = new Map<string, string>();
  const ordered = [...data.channels].sort((a, b) => (a.type === ChannelType.GuildCategory ? -1 : 1) - (b.type === ChannelType.GuildCategory ? -1 : 1) || a.position - b.position);
  for (const c of ordered) {
    if (guild.channels.cache.has(c.id)) { chMap.set(c.id, c.id); continue; }
    if (![ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildAnnouncement].includes(c.type)) continue;
    const overwrites = c.overwrites.filter((o) => o.type === OverwriteType.Role ? (o.id === guild.id || roleMap.has(o.id)) : true)
      .map((o) => ({ id: o.type === OverwriteType.Role ? (roleMap.get(o.id) ?? o.id) : o.id, type: o.type, allow: BigInt(o.allow), deny: BigInt(o.deny) }));
    const made = await guild.channels.create({
      name: c.name, type: c.type as any, topic: c.topic ?? undefined, nsfw: c.nsfw, rateLimitPerUser: c.rateLimitPerUser || undefined,
      parent: c.parentId ? chMap.get(c.parentId) ?? null : null, permissionOverwrites: overwrites, reason: 'UNHEALING restore',
    }).catch(() => null);
    if (made) { chMap.set(c.id, made.id); channelsMade++; } else failed++;
  }
  return { backupId: rec.id, createdAt: rec.createdAt, rolesMade, channelsMade, failed };
}
