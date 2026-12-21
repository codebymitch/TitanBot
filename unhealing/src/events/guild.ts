import { AuditLogEvent, Events, type Client } from 'discord.js';
import { onInteraction } from './interaction.js';
import { handlePrefixMessage } from '../commands/prefix/handler.js';
import { awardMessageXp } from '../services/leveling.js';
import * as sec from '../services/security.js';
import * as cm from '../services/community.js';
import { ensureGuildTasks } from '../jobs/scheduler.js';
import { log } from '../utils/logger.js';

const safe = <A extends unknown[]>(name: string, fn: (...a: A) => Promise<unknown>) => (...a: A) =>
  void fn(...a).catch((err) => log.error(`event ${name} failed`, { err }));

export function registerEvents(client: Client) {
  client.on(Events.InteractionCreate, (i) => void onInteraction(i));
  client.on(Events.MessageCreate, safe('messageCreate', async (m) => {
    if (await handlePrefixMessage(m)) return;
    if (await sec.inspectMessage(m)) return;
    await awardMessageXp(m);
  }));
  client.on(Events.GuildMemberAdd, safe('memberAdd', async (m) => { await sec.onMemberJoin(m); await cm.handleJoin(m); }));
  client.on(Events.GuildMemberRemove, safe('memberRemove', async (m) => {
    await cm.handleLeave(m);
    await sec.onBanOrKick(m.guild, m.id, 'kick');
  }));
  client.on(Events.GuildBanAdd, safe('banAdd', (b) => sec.onBanOrKick(b.guild, b.user.id, 'ban')));
  client.on(Events.ChannelDelete, safe('channelDelete', async (c) => { if (!c.isDMBased()) await sec.onChannelDelete(c.guild, c.id, c.name); }));
  client.on(Events.GuildRoleDelete, safe('roleDelete', (r) => sec.onRoleDelete(r.guild, r.id, r.name)));
  client.on(Events.GuildRoleUpdate, safe('roleUpdate', (o, n) => sec.onRoleUpdate(n.guild, o, n)));
  client.on(Events.WebhooksUpdate, safe('webhooks', async (ch) => { if ('guild' in ch) await sec.onWebhookUpdate(ch.guild, ch.id); }));
  client.on(Events.GuildMemberUpdate, safe('memberUpdate', async (o, n) => {
    const added = n.roles.cache.filter((r) => !o.roles.cache.has(r.id));
    if (added.size) await sec.onMemberRoleAdd(n.guild, n, [...added.values()]);
  }));
  client.on(Events.GuildCreate, safe('guildCreate', async (g) => { await ensureGuildTasks(g.id); await sec.createBackup(g, 'joined'); }));
  client.on(Events.Error, (err) => log.error('client error', { err }));
  client.on(Events.ShardDisconnect, (_e, id) => log.warn('shard disconnected', { shard: id }));
  client.on(Events.ShardReconnecting, (id) => log.info('shard reconnecting', { shard: id }));
  client.on(Events.ShardResume, (id) => log.info('shard resumed', { shard: id }));
}
export { AuditLogEvent };
