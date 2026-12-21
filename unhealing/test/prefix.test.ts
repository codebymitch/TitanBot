import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripPrefix, tokenize, parseCommand, coercePrimitive, usage, type GroupDef } from '../src/commands/prefix/parser.js';
import { buildCommand } from '../src/commands/index.js';
import { PrefixContext, resolveOptions } from '../src/commands/prefix/adapter.js';
import { runCommand } from '../src/commands/run.js';
import { repeatableContent } from '../src/services/security.js';
import { parseSettings } from '../src/config/settings.js';

const groups = buildCommand().toJSON().options as unknown as GroupDef[];

test('both prefixes are recognised, case-insensitive; other text is not', () => {
  assert.equal(stripPrefix('lowkey! economy balance'), 'economy balance');
  assert.equal(stripPrefix('UNHEALING!economy daily'), 'economy daily');
  assert.equal(stripPrefix('unhealing! help'), 'help');
  assert.equal(stripPrefix('lowkey economy'), null);
  assert.equal(stripPrefix('hello lowkey! x'), null);
});

test('tokenizer handles quotes and key="quoted value"', () => {
  assert.deepEqual(tokenize('a "b c" d').map((t) => t.text), ['a', 'b c', 'd']);
  assert.deepEqual(tokenize('reason="x y z" n=1').map((t) => t.text), ['reason=x y z', 'n=1']);
  assert.throws(() => tokenize('a "b'), /Unclosed/);
});

test('parser fills options positionally and greedily for the last string', () => {
  const p = parseCommand('mod warn <@123456789012345678> being rude to others', groups);
  assert.equal(p.raw.get('user'), '<@123456789012345678>');
  assert.equal(p.raw.get('reason'), 'being rude to others');
  const b = parseCommand('mod ban 123456789012345678 delete_days=2 spam and scams', groups);
  assert.equal(b.raw.get('delete_days'), '2');
  assert.equal(b.raw.get('reason'), 'spam and scams');
});

test('parser errors: unknown group, missing required, too many args', () => {
  assert.throws(() => parseCommand('nope x', groups), /Unknown group/);
  assert.throws(() => parseCommand('economy pay 123456789012345678', groups), /Missing `amount`/);
  assert.throws(() => parseCommand('economy balance a b', groups), /Too many/);
  assert.throws(() => parseCommand('economy', groups), /Use:/);
});

test('every slash subcommand is reachable and has a usage line', () => {
  let n = 0;
  for (const g of groups) for (const s of g.options ?? []) { assert.ok(usage(g.name, s).startsWith(`${g.name} ${s.name}`)); n++; }
  assert.ok(n >= 50, `only ${n} subcommands`);
});

test('primitive validation honours min/max, choices and booleans', () => {
  const int = { name: 'n', type: 4, min_value: 1, max_value: 10 };
  assert.equal(coercePrimitive(int, '5'), 5);
  assert.throws(() => coercePrimitive(int, '11'), /at most/);
  assert.throws(() => coercePrimitive(int, 'x'), /whole number/);
  assert.equal(coercePrimitive({ name: 'b', type: 5 }, 'yes'), true);
  const ch = { name: 'side', type: 3, choices: [{ name: 'heads', value: 'heads' }, { name: 'tails', value: 'tails' }] };
  assert.equal(coercePrimitive(ch, 'TAILS'), 'tails');
  assert.throws(() => coercePrimitive(ch, 'edge'), /one of/);
});

// ---- same permission checks for text commands ----
function fakeMessage(perms: boolean) {
  const sent: any[] = [];
  const user = { id: '111111111111111111', bot: false, send: async (p: any) => { sent.push(p); return { id: 'dm' }; } };
  const target = { id: '222222222222222222', bot: false, username: 'target' };
  const msg: any = {
    id: 'm1', guildId: 'g1', author: user,
    guild: { id: 'g1', ownerId: 'owner', roles: { cache: new Map() }, channels: { cache: new Map() }, members: { me: null, fetch: async () => null } },
    member: { id: user.id, permissions: { has: () => perms } },
    channel: { permissionsFor: () => ({ has: () => perms }), sendTyping: async () => undefined, isTextBased: () => true },
    client: { users: { fetch: async (id: string) => (id === target.id ? target : null) } },
    reply: async (p: any) => { sent.push(p); return { id: 'r', edit: async (q: any) => q }; },
  };
  return { msg, sent };
}
async function run(content: string, perms: boolean) {
  const { msg, sent } = fakeMessage(perms);
  const parsed = parseCommand(content, groups);
  const sub = groups.find((g) => g.name === parsed.subcommandGroup)!.options!.find((s) => s.name === parsed.subcommand)!;
  const ctx = new PrefixContext(msg, await resolveOptions(msg, sub, parsed));
  return { sent, p: runCommand(ctx.asCtx(), parsed.subcommandGroup, parsed.subcommand) };
}

test('text commands enforce the same permission checks as slash commands', async () => {
  for (const cmd of ['mod ban 222222222222222222 spam', 'mod purge 5', 'security lockdown', 'admin set economy dailyReward 1', 'economy admin grant 222222222222222222 5', 'giveaway end abc']) {
    const { p } = await run(cmd, false);
    await assert.rejects(p, /lack the permission|Only the server owner/, cmd);
  }
  const { p } = await run('security trust list', false);
  await assert.rejects(p, /Only the server owner/);
});

test('dashboard refuses text invocation', async () => {
  const { p } = await run('admin dashboard', true);
  await assert.rejects(p, /run \/unhealing admin dashboard/);
});

test('mention rule: pings never count; mention-only text is not repeatable content', () => {
  assert.equal(repeatableContent('@everyone <@123456789012345678> <@&123456789012345678> @here'), '');
  assert.equal(repeatableContent('@everyone meeting at 5'), 'meeting at 5');
  const s = parseSettings(null).security as Record<string, unknown>;
  assert.ok(!('mentionLimit' in s), 'no mention threshold may exist in security settings');
});
