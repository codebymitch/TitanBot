import { UserError } from '../../utils/errors.js';
import { musicShortcut } from '../../services/music/options.js';

/** Text command prefixes. Matching is case-insensitive; a space after the prefix is optional. */
export const PREFIXES = ['lowkey!', 'unhealing!'] as const;

export function stripPrefix(content: string): string | null {
  const lower = content.toLowerCase();
  for (const p of PREFIXES) if (lower.startsWith(p)) return content.slice(p.length).trim();
  return null;
}

export interface Token { text: string; start: number }

/** Whitespace-separated tokens; double quotes group words (also after `key=`), quotes are removed. */
export function tokenize(input: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < input.length) {
    while (i < input.length && /\s/.test(input[i]!)) i++;
    if (i >= input.length) break;
    const start = i;
    let text = '', q = false;
    while (i < input.length && (q || !/\s/.test(input[i]!))) {
      if (input[i] === '"') q = !q; else text += input[i];
      i++;
    }
    if (q) throw new UserError('Unclosed quote in command.');
    out.push({ text, start });
  }
  return out;
}

// ---- option schema (subset of Discord's application command option JSON) ----
export const T = { STRING: 3, INTEGER: 4, BOOLEAN: 5, USER: 6, CHANNEL: 7, ROLE: 8, NUMBER: 10 } as const;
export interface OptionDef {
  name: string; type: number; required?: boolean; description?: string;
  choices?: { name: string; value: string | number }[];
  min_value?: number; max_value?: number; min_length?: number; max_length?: number;
}
export interface SubDef { name: string; description?: string; options?: OptionDef[] }
export interface GroupDef { name: string; description?: string; options?: SubDef[] }

export interface Resolved { subcommandGroup: string; subcommand: string; raw: Map<string, string> }

/** Usage line generated from the same definition slash commands register, e.g. `mod ban <user> [reason] [delete_days]`. */
export function usage(group: string, sub: SubDef): string {
  return `${group} ${sub.name}` + (sub.options ?? []).map((o) => (o.required ? ` <${o.name}>` : ` [${o.name}]`)).join('');
}

/**
 * Parse `<group> <subcommand> args...` into raw (still unresolved) string values per option.
 * Positional args fill options in definition order; `name=value` sets an option explicitly.
 * A string option that is the last unfilled option takes the rest of the line.
 */
export function parseCommand(rest: string, groups: GroupDef[]): Resolved {
  const tokens = tokenize(musicShortcut(rest));
  const group = groups.find((g) => g.name === tokens[0]?.text.toLowerCase());
  if (!group) throw new UserError(tokens[0] ? `Unknown group \`${tokens[0].text}\`.` : 'Specify a command.');
  const sub = (group.options ?? []).find((s) => s.name === tokens[1]?.text.toLowerCase());
  if (!sub) throw new UserError(`Use: ${(group.options ?? []).map((s) => s.name).join(', ')}`);
  const defs = sub.options ?? [];
  const raw = new Map<string, string>();

  const positional: Token[] = [];
  for (const t of tokens.slice(2)) {
    const m = /^([a-z_]+)=([\s\S]*)$/.exec(t.text);
    if (m && defs.some((d) => d.name === m[1])) {
      if (raw.has(m[1]!)) throw new UserError(`\`${m[1]}\` was given twice.`);
      raw.set(m[1]!, m[2]!);
    } else positional.push(t);
  }
  const free = defs.filter((d) => !raw.has(d.name));
  let idx = 0;
  for (let n = 0; n < free.length && idx < positional.length; n++) {
    const d = free[n]!;
    if (d.type === T.STRING && n === free.length - 1) { raw.set(d.name, positional.slice(idx).map((t) => t.text).join(' ')); idx = positional.length; }
    else raw.set(d.name, positional[idx++]!.text);
  }
  if (idx < positional.length) throw new UserError(`Too many arguments. Usage: \`${usage(group.name, sub)}\``);
  const missing = defs.find((d) => d.required && !raw.has(d.name));
  if (missing) throw new UserError(`Missing \`${missing.name}\`. Usage: \`${usage(group.name, sub)}\``);
  return { subcommandGroup: group.name, subcommand: sub.name, raw };
}

export const idFromMention = (s: string, kind: '@' | '#' | '@&'): string | null => {
  const m = kind === '@' ? /^<@!?(\d{15,25})>$/.exec(s) : kind === '#' ? /^<#(\d{15,25})>$/.exec(s) : /^<@&(\d{15,25})>$/.exec(s);
  if (m) return m[1]!;
  return /^\d{15,25}$/.test(s) ? s : null;
};

/** Validate a primitive (non-entity) option value against its definition. */
export function coercePrimitive(def: OptionDef, value: string): string | number | boolean {
  const bad = (why: string) => new UserError(`\`${def.name}\`: ${why}`);
  switch (def.type) {
    case T.INTEGER: case T.NUMBER: {
      if (!(def.type === T.INTEGER ? /^-?\d+$/ : /^-?\d+(\.\d+)?$/).test(value)) throw bad(def.type === T.INTEGER ? 'must be a whole number' : 'must be a number');
      const n = Number(value);
      if (!Number.isSafeInteger(n) && def.type === T.INTEGER) throw bad('number is too large');
      if (def.min_value !== undefined && n < def.min_value) throw bad(`must be at least ${def.min_value}`);
      if (def.max_value !== undefined && n > def.max_value) throw bad(`must be at most ${def.max_value}`);
      return n;
    }
    case T.BOOLEAN: {
      const v = value.toLowerCase();
      if (['true', 'yes', 'on', '1'].includes(v)) return true;
      if (['false', 'no', 'off', '0'].includes(v)) return false;
      throw bad('must be true or false');
    }
    default: {
      if (def.min_length !== undefined && value.length < def.min_length) throw bad(`must be at least ${def.min_length} characters`);
      if (def.max_length !== undefined && value.length > def.max_length) throw bad(`must be at most ${def.max_length} characters`);
      if (def.choices) {
        const c = def.choices.find((x) => String(x.value).toLowerCase() === value.toLowerCase() || x.name.toLowerCase() === value.toLowerCase());
        if (!c) throw bad(`must be one of: ${def.choices.map((x) => x.name).join(', ')}`);
        return c.value;
      }
      return value;
    }
  }
}
