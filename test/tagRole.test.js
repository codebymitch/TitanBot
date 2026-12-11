import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits } from 'discord.js';
import {
  normalizeTag,
  validateTagFormat,
  getTagRoleConfig,
  saveTagRoleConfig,
  addTagRole,
  removeTagRole,
  clearTagRoles,
  validateTagRole,
  getDisplayedTag,
  handlePrimaryGuildUpdate,
  getTagRoleEntries,
} from '../src/services/tagRoleService.js';
import tagRoleCommand from '../src/commands/TagRole/tagrole.js';
import tagRoleEvent from '../src/events/tagRoleUpdate.js';

const GUILD_ID = '111111111111111111';
const ROLE_A = '222222222222222222';
const ROLE_B = '444444444444444444';
const OTHER_ROLE = '555555555555555555';
const USER_ID = '333333333333333333';

function makeRole(id, { position = 1, managed = false } = {}) {
  return { id, name: `role-${String(id).slice(-2)}`, position, managed, toString: () => `<@&${id}>` };
}

function makeMember({ id = USER_ID, roles = new Set(), bot = false } = {}) {
  return {
    id,
    user: { id, bot, primaryGuild: null },
    roles: {
      cache: { has: (rid) => roles.has(rid) },
      add: async (role) => { roles.add(typeof role === 'string' ? role : role.id); },
      remove: async (role) => { roles.delete(typeof role === 'string' ? role : role.id); },
    },
  };
}

function makeGuild({ roles: roleDefs = {}, member = null } = {}) {
  const roles = new Map();
  for (const [id, def] of Object.entries(roleDefs)) {
    roles.set(id, makeRole(id, def));
  }

  const botMember = {
    permissions: { has: () => true },
    roles: { highest: { position: 100 } },
  };

  const membersCache = new Map();
  if (member) {
    membersCache.set(member.id, member);
  }

  const guild = {
    id: GUILD_ID,
    roles: {
      cache: { get: (id) => roles.get(id) || null, has: (id) => roles.has(id) },
      fetch: async () => null,
    },
    members: {
      me: botMember,
      cache: { get: (id) => membersCache.get(id) || null, values: () => membersCache.values(), has: (id) => membersCache.has(id) },
    },
  };

  return { guild, roles, botMember, membersCache };
}

function makeClient(store = new Map(), guilds = []) {
  const guildsCache = new Map();
  for (const guild of guilds) {
    guildsCache.set(guild.id, guild);
  }

  return {
    db: {
      get: async (key, defaultValue = null) => (store.has(key) ? structuredClone(store.get(key)) : defaultValue),
      set: async (key, value) => { store.set(key, structuredClone(value)); },
    },
    guilds: {
      cache: { values: () => guildsCache.values(), get: (id) => guildsCache.get(id) || null, has: (id) => guildsCache.has(id) },
    },
  };
}

function makeUser(id = USER_ID, { bot = false, tag = null, enabled = true, guildId = GUILD_ID } = {}) {
  return {
    id,
    bot,
    primaryGuild: tag === null
      ? null
      : { identityGuildId: guildId, identityEnabled: enabled, tag, badge: null },
  };
}

test('tag normalization and format validation', () => {
  assert.equal(normalizeTag(' abcd '), 'ABCD');
  assert.equal(validateTagFormat('abcd'), null);
  assert.equal(validateTagFormat('A1'), null);
  assert.match(validateTagFormat(''), /kosong/i);
  assert.match(validateTagFormat('A'), /format/i);
  assert.match(validateTagFormat('TOOLONG'), /format/i);
  assert.match(validateTagFormat('A B'), /format/i);
  assert.match(validateTagFormat('AB-C'), /format/i);
});

test('getDisplayedTag only reports an active, non-empty tag', () => {
  assert.equal(getDisplayedTag(makeUser(USER_ID, { tag: 'abcd' })), 'ABCD');
  assert.equal(getDisplayedTag(makeUser(USER_ID, { tag: 'ABCD', enabled: false })), null);
  assert.equal(getDisplayedTag(makeUser(USER_ID, { tag: null })), null);
  assert.equal(getDisplayedTag(null), null);
});

test('config defaults, normalizes and survives a restart', async () => {
  const store = new Map();
  const client = makeClient(store);

  assert.deepEqual(await getTagRoleConfig(client, GUILD_ID), { tags: {} });

  const saved = await saveTagRoleConfig(client, GUILD_ID, { tags: { abcd: ROLE_A, 'invalid!': '' } });
  assert.deepEqual(saved, { tags: { ABCD: ROLE_A } });

  // A fresh client reading the same store simulates a bot restart.
  const afterRestart = await getTagRoleConfig(makeClient(store), GUILD_ID);
  assert.deepEqual(afterRestart, { tags: { ABCD: ROLE_A } });
});

test('add, update, remove and clear manage the tag map', async () => {
  const client = makeClient();

  const first = await addTagRole(client, GUILD_ID, 'abcd', ROLE_A);
  assert.equal(first.created, true);
  assert.equal(first.previousRoleId, null);
  assert.deepEqual(first.config, { tags: { ABCD: ROLE_A } });

  const updated = await addTagRole(client, GUILD_ID, 'ABCD', ROLE_B);
  assert.equal(updated.created, false);
  assert.equal(updated.previousRoleId, ROLE_A);
  assert.deepEqual(updated.config, { tags: { ABCD: ROLE_B } });

  const removed = await removeTagRole(client, GUILD_ID, 'abcd');
  assert.equal(removed.removedRoleId, ROLE_B);
  assert.deepEqual(removed.config, { tags: {} });

  const missing = await removeTagRole(client, GUILD_ID, 'ZZZZ');
  assert.equal(missing.removedRoleId, null);

  await addTagRole(client, GUILD_ID, 'ABCD', ROLE_A);
  await addTagRole(client, GUILD_ID, 'WXYZ', ROLE_B);
  const cleared = await clearTagRoles(client, GUILD_ID);
  assert.deepEqual(cleared, { tags: {} });
});

test('getTagRoleEntries returns tags sorted with their roles', async () => {
  const client = makeClient();
  await addTagRole(client, GUILD_ID, 'WXYZ', ROLE_B);
  await addTagRole(client, GUILD_ID, 'ABCD', ROLE_A);

  const config = await getTagRoleConfig(client, GUILD_ID);
  assert.deepEqual(getTagRoleEntries(config), [
    { tag: 'ABCD', roleId: ROLE_A },
    { tag: 'WXYZ', roleId: ROLE_B },
  ]);
});

test('validateTagRole enforces bot hierarchy and permissions', () => {
  const { guild, roles, botMember } = makeGuild({ roles: { [ROLE_A]: {} } });

  assert.equal(validateTagRole(guild, roles.get(ROLE_A)), null);
  assert.match(validateTagRole(guild, { id: GUILD_ID, position: 1, managed: false }), /everyone/i);
  assert.match(validateTagRole(guild, makeRole('managed', { managed: true })), /integrasi/i);
  assert.match(validateTagRole(guild, makeRole('high', { position: 100 })), /lebih tinggi/i);

  botMember.permissions.has = () => false;
  assert.match(validateTagRole(guild, roles.get(ROLE_A)), /Manage Roles/i);
});

test('setting a registered tag grants the role', async () => {
  const member = makeMember();
  const { guild } = makeGuild({ roles: { [ROLE_A]: {} }, member });
  const client = makeClient(new Map(), [guild]);
  await saveTagRoleConfig(client, GUILD_ID, { tags: { ABCD: ROLE_A } });

  const changed = await handlePrimaryGuildUpdate(
    makeUser(USER_ID, { tag: null }),
    makeUser(USER_ID, { tag: 'abcd' }),
    client,
  );

  assert.equal(changed, 1);
  assert.ok(member.roles.cache.has(ROLE_A));
});

test('switching tags swaps the managed roles and leaves other roles alone', async () => {
  const roles = new Set([ROLE_A, OTHER_ROLE]);
  const member = makeMember({ roles });
  const { guild } = makeGuild({ roles: { [ROLE_A]: {}, [ROLE_B]: {}, [OTHER_ROLE]: {} }, member });
  const client = makeClient(new Map(), [guild]);
  await saveTagRoleConfig(client, GUILD_ID, { tags: { AAA: ROLE_A, BBB: ROLE_B } });

  const changed = await handlePrimaryGuildUpdate(
    makeUser(USER_ID, { tag: 'AAA' }),
    makeUser(USER_ID, { tag: 'BBB' }),
    client,
  );

  assert.equal(changed, 2);
  assert.ok(!roles.has(ROLE_A));
  assert.ok(roles.has(ROLE_B));
  assert.ok(roles.has(OTHER_ROLE), 'unrelated role must not be touched');
});

test('clearing the tag removes the managed role only', async () => {
  const roles = new Set([ROLE_A, OTHER_ROLE]);
  const member = makeMember({ roles });
  const { guild } = makeGuild({ roles: { [ROLE_A]: {}, [OTHER_ROLE]: {} }, member });
  const client = makeClient(new Map(), [guild]);
  await saveTagRoleConfig(client, GUILD_ID, { tags: { ABCD: ROLE_A } });

  const changed = await handlePrimaryGuildUpdate(
    makeUser(USER_ID, { tag: 'ABCD' }),
    makeUser(USER_ID, { tag: null }),
    client,
  );

  assert.equal(changed, 1);
  assert.ok(!roles.has(ROLE_A));
  assert.ok(roles.has(OTHER_ROLE));
});

test('no role changes when the displayed tag does not change', async () => {
  const roles = new Set();
  let addCount = 0;
  let removeCount = 0;
  const member = {
    id: USER_ID,
    user: { id: USER_ID, bot: false, primaryGuild: null },
    roles: {
      cache: { has: (id) => roles.has(id) },
      add: async () => { addCount += 1; },
      remove: async () => { removeCount += 1; },
    },
  };
  const { guild } = makeGuild({ roles: { [ROLE_A]: {} }, member });
  const client = makeClient(new Map(), [guild]);
  await saveTagRoleConfig(client, GUILD_ID, { tags: { ABCD: ROLE_A } });

  // Same tag on both sides (e.g. a username/avatar update fired the event).
  const changed = await handlePrimaryGuildUpdate(
    makeUser(USER_ID, { tag: 'ABCD' }),
    makeUser(USER_ID, { tag: 'ABCD' }),
    client,
  );

  assert.equal(changed, 0);
  assert.equal(addCount, 0);
  assert.equal(removeCount, 0);
});

test('ignores bots, uncached members and guilds without config', async () => {
  const member = makeMember();
  const { guild } = makeGuild({ roles: { [ROLE_A]: {} }, member });
  const client = makeClient(new Map(), [guild]);
  await saveTagRoleConfig(client, GUILD_ID, { tags: { ABCD: ROLE_A } });

  // Bot user.
  const botChanged = await handlePrimaryGuildUpdate(
    makeUser(USER_ID, { tag: null }),
    makeUser(USER_ID, { tag: 'ABCD', bot: true }),
    client,
  );
  assert.equal(botChanged, 0);
  assert.ok(!member.roles.cache.has(ROLE_A));

  // Guild where the member is not cached.
  const emptyGuild = makeGuild({ roles: { [ROLE_A]: {} } }).guild;
  const client2 = makeClient(new Map(), [emptyGuild]);
  await saveTagRoleConfig(client2, GUILD_ID, { tags: { ABCD: ROLE_A } });
  const noMember = await handlePrimaryGuildUpdate(
    makeUser(USER_ID, { tag: null }),
    makeUser(USER_ID, { tag: 'ABCD' }),
    client2,
  );
  assert.equal(noMember, 0);

  // Guild with no Tag Role config.
  const member2 = makeMember();
  const { guild: guild2 } = makeGuild({ roles: { [ROLE_A]: {} }, member: member2 });
  const client3 = makeClient(new Map(), [guild2]);
  const noConfig = await handlePrimaryGuildUpdate(
    makeUser(USER_ID, { tag: null }),
    makeUser(USER_ID, { tag: 'ABCD' }),
    client3,
  );
  assert.equal(noConfig, 0);
  assert.ok(!member2.roles.cache.has(ROLE_A));
});

test('grant is skipped when the role sits above the bot hierarchy', async () => {
  const member = makeMember();
  const { guild } = makeGuild({ roles: { [ROLE_A]: { position: 100 } }, member });
  const client = makeClient(new Map(), [guild]);
  await saveTagRoleConfig(client, GUILD_ID, { tags: { ABCD: ROLE_A } });

  const changed = await handlePrimaryGuildUpdate(
    makeUser(USER_ID, { tag: null }),
    makeUser(USER_ID, { tag: 'ABCD' }),
    client,
  );

  assert.equal(changed, 0);
  assert.ok(!member.roles.cache.has(ROLE_A));
});

test('tagrole command is a guild-only Manage Roles command with the expected subcommands', () => {
  const data = tagRoleCommand.data.toJSON();

  assert.equal(data.name, 'tagrole');
  assert.equal(data.dm_permission, false);
  assert.equal(data.default_member_permissions, String(PermissionFlagsBits.ManageRoles));
  assert.deepEqual(
    data.options.map((option) => option.name).sort(),
    ['add', 'clear', 'info', 'list', 'remove'],
  );
});

test('the event handler is wired to the userUpdate event', () => {
  assert.equal(tagRoleEvent.name, 'userUpdate');
  assert.equal(typeof tagRoleEvent.execute, 'function');
});
