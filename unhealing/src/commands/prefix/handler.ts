import type { Message } from 'discord.js';
import { buildCommand } from '../index.js';
import { embed } from '../../theme.js';
import { claimEvent } from '../../services/dedupe.js';
import { runCommand, errorEmbed } from '../run.js';
import { PrefixContext, isTextChannel, resolveOptions } from './adapter.js';
import { PREFIXES, parseCommand, stripPrefix, usage, type GroupDef } from './parser.js';

let groups: GroupDef[] | null = null;
const defs = (): GroupDef[] => (groups ??= buildCommand().toJSON().options as unknown as GroupDef[]);

function helpEmbed() {
  const e = embed('UNHEALING commands', `Prefixes: ${PREFIXES.map((p) => `\`${p}\``).join(' ')} (same commands as \`/unhealing\`).\nExample: \`lowkey! economy pay @user 100\`. Use quotes for multi-word text, or \`name=value\`.`);
  for (const g of defs()) e.addFields({ name: g.name, value: (g.options ?? []).map((s) => `\`${usage(g.name, s)}\``).join('\n').slice(0, 1000) });
  return e;
}

/** Returns true if the message was a text command (handled or rejected), false if it is an ordinary message. */
export async function handlePrefixMessage(msg: Message): Promise<boolean> {
  if (msg.author.bot || !msg.inGuild()) return false;
  const rest = stripPrefix(msg.content);
  if (rest === null) return false;
  if (!isTextChannel(msg)) return true;
  if (!(await claimEvent(`msg:${msg.id}`))) return true; // another instance already runs this command
  try {
    if (rest === '' || /^help$/i.test(rest)) { await msg.reply({ embeds: [helpEmbed()], allowedMentions: { repliedUser: false } }); return true; }
    const parsed = parseCommand(rest, defs());
    const sub = defs().find((g) => g.name === parsed.subcommandGroup)!.options!.find((s) => s.name === parsed.subcommand)!;
    const ctx = new PrefixContext(msg, await resolveOptions(msg, sub, parsed));
    await runCommand(ctx.asCtx(), parsed.subcommandGroup, parsed.subcommand);
  } catch (e) {
    await msg.reply({ embeds: [errorEmbed(e)], allowedMentions: { repliedUser: false } }).catch(() => undefined);
  }
  return true;
}
