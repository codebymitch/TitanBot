import { MessageFlags, type Channel, type Guild, type GuildMember, type GuildTextBasedChannel, type Message, type PermissionsBitField, type Role, type User } from 'discord.js';
import { UserError } from '../../utils/errors.js';
import { type OptionDef, type Resolved, type SubDef, T, coercePrimitive, idFromMention } from './parser.js';
import type { Ctx } from '../util.js';

type Payload = Record<string, any>;

/** Typed option reader mirroring the subset of CommandInteractionOptionResolver the handlers use. */
class PrefixOptions {
  constructor(private values: Map<string, string | number | boolean>, private entities: Map<string, unknown>, private group: string, private sub: string) {}
  private get<T>(map: Map<string, any>, name: string, required?: boolean): T | null {
    const v = map.get(name) ?? null;
    if (v === null && required) throw new UserError(`Missing \`${name}\`.`);
    return v;
  }
  getString(n: string, r?: boolean) { return this.get<string>(this.values, n, r); }
  getInteger(n: string, r?: boolean) { return this.get<number>(this.values, n, r); }
  getNumber(n: string, r?: boolean) { return this.get<number>(this.values, n, r); }
  getBoolean(n: string, r?: boolean) { return this.get<boolean>(this.values, n, r); }
  getUser(n: string, r?: boolean) { return this.get<User>(this.entities, n, r); }
  getRole(n: string, r?: boolean) { return this.get<Role>(this.entities, n, r); }
  getChannel(n: string, r?: boolean) { return this.get<Channel>(this.entities, n, r); }
  getSubcommand() { return this.sub; }
  getSubcommandGroup() { return this.group; }
}

/** Resolve raw strings to typed values/entities using the guild, with the same validation as slash options. */
export async function resolveOptions(msg: Message<true>, sub: SubDef, parsed: Resolved) {
  const values = new Map<string, string | number | boolean>();
  const entities = new Map<string, unknown>();
  for (const def of sub.options ?? []) {
    const raw = parsed.raw.get(def.name);
    if (raw === undefined) continue;
    await resolveOne(msg, def, raw, values, entities);
  }
  return new PrefixOptions(values, entities, parsed.subcommandGroup, parsed.subcommand);
}

async function resolveOne(msg: Message<true>, def: OptionDef, raw: string, values: Map<string, any>, entities: Map<string, unknown>) {
  const bad = (w: string) => new UserError(`\`${def.name}\`: ${w}`);
  if (def.type === T.USER) {
    const id = idFromMention(raw, '@'); if (!id) throw bad('mention a user or use their ID');
    const u = await msg.client.users.fetch(id).catch(() => null); if (!u) throw bad('user not found');
    entities.set(def.name, u);
  } else if (def.type === T.ROLE) {
    const id = idFromMention(raw, '@&'); const r = id ? msg.guild.roles.cache.get(id) : undefined;
    if (!r) throw bad('mention a role or use its ID');
    entities.set(def.name, r);
  } else if (def.type === T.CHANNEL) {
    const id = idFromMention(raw, '#'); const c = id ? msg.guild.channels.cache.get(id) : undefined;
    if (!c) throw bad('mention a channel or use its ID');
    entities.set(def.name, c);
  } else values.set(def.name, coercePrimitive(def, raw));
}

/**
 * Presents a text-command message as a slash interaction so the exact same handlers, permission checks and
 * business logic run for both. Differences: replies are normal messages; "ephemeral" replies are sent by DM.
 */
export class PrefixContext {
  readonly commandName = 'unhealing';
  readonly isPrefix = true;
  readonly guild: Guild;
  readonly guildId: string;
  readonly member: GuildMember;
  readonly user: User;
  readonly channel: GuildTextBasedChannel;
  readonly channelId: string;
  readonly client;
  readonly id: string;
  deferred = false;
  replied = false;
  private reply_: Message | null = null;
  private ephemeralDefer = false;

  constructor(private msg: Message<true>, readonly options: PrefixOptions) {
    this.guild = msg.guild; this.guildId = msg.guildId; this.member = msg.member!; this.user = msg.author;
    this.channel = msg.channel as GuildTextBasedChannel; this.channelId = msg.channelId; this.client = msg.client; this.id = msg.id;
  }
  get memberPermissions(): Readonly<PermissionsBitField> {
    return (this.channel as any).permissionsFor?.(this.member) ?? this.member.permissions;
  }
  inGuild() { return true; }
  inCachedGuild() { return true; }
  isChatInputCommand() { return true; }

  private isEphemeral(p: Payload) { return ((p.flags ?? 0) & MessageFlags.Ephemeral) !== 0; }
  private clean(p: Payload): Payload {
    const { flags: _f, ephemeral: _e, ...rest } = p;
    return { ...rest, allowedMentions: { parse: [], repliedUser: false, ...(p.allowedMentions ?? {}) } };
  }
  private async send(p: Payload, ephemeral: boolean): Promise<Message> {
    const body = this.clean(p);
    if (ephemeral && !p.components?.length) {
      try { return await this.user.send(body as any); }
      catch { return this.msg.reply({ content: 'I could not DM you the private response. Enable DMs from server members or use the slash command.', allowedMentions: { repliedUser: false } }); }
    }
    return this.msg.reply(body as any);
  }

  async deferReply(p: Payload = {}) {
    this.deferred = true; this.ephemeralDefer = this.isEphemeral(p);
    if (!this.ephemeralDefer) await this.channel.sendTyping().catch(() => undefined);
  }
  async reply(p: Payload) { this.replied = true; this.reply_ = await this.send(p, this.isEphemeral(p)); return this.reply_; }
  async editReply(p: Payload) {
    this.replied = true;
    if (this.reply_) { this.reply_ = await this.reply_.edit(this.clean(p) as any); return this.reply_; }
    this.reply_ = await this.send(p, this.ephemeralDefer);
    return this.reply_;
  }
  async followUp(p: Payload) { return this.send(p, this.isEphemeral(p)); }
  async fetchReply() { if (!this.reply_) throw new Error('No reply'); return this.reply_; }
  asCtx(): Ctx { return this as unknown as Ctx; }
}

export const isTextChannel = (m: Message): m is Message<true> => m.inGuild() && !!m.member && m.channel.isTextBased();
