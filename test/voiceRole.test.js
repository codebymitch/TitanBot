import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits } from 'discord.js';
import {
  getVoiceRoleConfig,
  saveVoiceRoleConfig,
  setVoiceRoleEnabled,
  validateVoiceRole,
  handleVoiceRoleUpdate,
  syncGuildVoiceRoles,
} from '../src/services/voiceRoleService.js';
import voiceRoleCommand from '../src/commands/VoiceRole/voicerole.js';
import voiceRoleButton from '../src/interactions/buttons/voiceRole.js';
import voiceRoleEvent from '../src/events/voiceRoleUpdate.js';

const GUILD_ID = '111111111111111111';
const ROLE_ID = '222222222222222222';
const USER_ID = '333333333333333333';

function makeRole(id, { position = 1, managed = false } = {}) {
  return { id, name: `role-${String(id).slice(-2)}`, position, managed };
}

function makeMember({ id = USER_ID, roles = new Set(), bot = false } = {}) {
  return {
    id,
    user: { id, bot },
    roles: {
      cache: { has: (rid) => roles.has(rid) },
      add: async (role) => { roles.add(role.id); },
      remove: async (role) => { roles.delete(role.id); },
    },
  };
}

function makeGuild() {
  const roles = new Map([[ROLE_ID, makeRole(ROLE_ID)]]);
  const botMember = {
    permissions: { has: () => true },
    roles: { highest: { position: 100 } },
  };
  const voiceStates = new Map();
  const guild = {
    id: GUILD_ID,
    roles: {
      cache: { get: (id) => roles.get(id) || null, has: (id) => roles.has(id) },
      fetch: async () => null,
    },
    members: { me: botMember, fetch: async () => null },
    voiceStates: { cache: voiceStates },
  };
  return { guild, roles, botMember, voiceStates };
}

function makeClient(store = new Map()) {
  return {
    db: {
      get: async (key, defaultValue = null) => (store.has(key) ? store.get(key) : defaultValue),
      set: async (key, value) => { store.set(key, structuredClone(value)); },
    },
  };
}

test('voice role config defaults, normalizes and clears correctly', async () => {
  const client = makeClient();

  assert.deepEqual(await getVoiceRoleConfig(client, GUILD_ID), { enabled: false, roleId: null });

  const saved = await saveVoiceRoleConfig(client, GUILD_ID, { enabled: true, roleId: ROLE_ID });
  assert.deepEqual(saved, { enabled: true, roleId: ROLE_ID });
  assert.deepEqual(await getVoiceRoleConfig(client, GUILD_ID), { enabled: true, roleId: ROLE_ID });

  // enabled true but no roleId -> forced off
  const cleared = await saveVoiceRoleConfig(client, GUILD_ID, { enabled: true, roleId: null });
  assert.deepEqual(cleared, { enabled: false, roleId: null });
});

test('voice role config persists in the shared store (survives restart)', async () => {
  const store = new Map();
  await saveVoiceRoleConfig(makeClient(store), GUILD_ID, { enabled: true, roleId: ROLE_ID });

  // A fresh client reading the same store simulates a bot restart.
  const config = await getVoiceRoleConfig(makeClient(store), GUILD_ID);
  assert.deepEqual(config, { enabled: true, roleId: ROLE_ID });

  // Toggle keeps the configured role.
  const toggled = await setVoiceRoleEnabled(makeClient(store), GUILD_ID, false);
  assert.deepEqual(toggled, { enabled: false, roleId: ROLE_ID });
});

test('validateVoiceRole enforces bot hierarchy and permissions', () => {
  const { guild, roles, botMember } = makeGuild();

  assert.equal(validateVoiceRole(guild, roles.get(ROLE_ID)), null);
  assert.match(validateVoiceRole(guild, { id: GUILD_ID, position: 1, managed: false }), /everyone/i);
  assert.match(validateVoiceRole(guild, makeRole('managed', { managed: true })), /integrasi/i);
  assert.match(validateVoiceRole(guild, makeRole('high', { position: 100 })), /lebih tinggi/i);

  botMember.permissions.has = () => false;
  assert.match(validateVoiceRole(guild, roles.get(ROLE_ID)), /Manage Roles/i);
});

test('joining voice grants the role and leaving removes it', async () => {
  const client = makeClient();
  await saveVoiceRoleConfig(client, GUILD_ID, { enabled: true, roleId: ROLE_ID });

  const { guild } = makeGuild();
  const roles = new Set();
  const member = makeMember({ roles });

  await handleVoiceRoleUpdate({ channelId: null, member, guild }, { channelId: 'vc1', member, guild }, client);
  assert.ok(roles.has(ROLE_ID), 'role should be granted on join');

  await handleVoiceRoleUpdate({ channelId: 'vc1', member, guild }, { channelId: null, member, guild }, client);
  assert.ok(!roles.has(ROLE_ID), 'role should be removed on leave');
});

test('rejoining voice grants the role again', async () => {
  const client = makeClient();
  await saveVoiceRoleConfig(client, GUILD_ID, { enabled: true, roleId: ROLE_ID });

  const { guild } = makeGuild();
  const roles = new Set();
  const member = makeMember({ roles });

  await handleVoiceRoleUpdate({ channelId: null, member, guild }, { channelId: 'vc1', member, guild }, client);
  await handleVoiceRoleUpdate({ channelId: 'vc1', member, guild }, { channelId: null, member, guild }, client);
  await handleVoiceRoleUpdate({ channelId: null, member, guild }, { channelId: 'vc2', member, guild }, client);

  assert.ok(roles.has(ROLE_ID), 'role should be granted again after rejoining');
});

test('moving between voice channels never removes or re-adds the role', async () => {
  const client = makeClient();
  await saveVoiceRoleConfig(client, GUILD_ID, { enabled: true, roleId: ROLE_ID });

  const { guild } = makeGuild();
  const roles = new Set([ROLE_ID]);
  let addCount = 0;
  let removeCount = 0;
  const member = {
    id: USER_ID,
    user: { id: USER_ID, bot: false },
    roles: {
      cache: { has: (id) => roles.has(id) },
      add: async () => { addCount += 1; },
      remove: async () => { removeCount += 1; },
    },
  };

  await handleVoiceRoleUpdate({ channelId: 'vc1', member, guild }, { channelId: 'vc2', member, guild }, client);

  assert.equal(addCount, 0);
  assert.equal(removeCount, 0);
  assert.ok(roles.has(ROLE_ID));
});

test('does not duplicate the role when the member already has it', async () => {
  const client = makeClient();
  await saveVoiceRoleConfig(client, GUILD_ID, { enabled: true, roleId: ROLE_ID });

  const { guild } = makeGuild();
  const roles = new Set([ROLE_ID]);
  let addCount = 0;
  const member = {
    id: USER_ID,
    user: { id: USER_ID, bot: false },
    roles: {
      cache: { has: (id) => roles.has(id) },
      add: async () => { addCount += 1; },
      remove: async () => {},
    },
  };

  await handleVoiceRoleUpdate({ channelId: null, member, guild }, { channelId: 'vc1', member, guild }, client);
  assert.equal(addCount, 0);
});

test('no action when the feature is disabled or the role is missing', async () => {
  const client = makeClient(); // default disabled
  const { guild } = makeGuild();
  const roles = new Set();
  const member = makeMember({ roles });

  await handleVoiceRoleUpdate({ channelId: null, member, guild }, { channelId: 'vc1', member, guild }, client);
  assert.ok(!roles.has(ROLE_ID));

  await saveVoiceRoleConfig(client, GUILD_ID, { enabled: true, roleId: '999999999999999999' });
  await handleVoiceRoleUpdate({ channelId: null, member, guild }, { channelId: 'vc1', member, guild }, client);
  assert.ok(!roles.has(ROLE_ID));
});

test('bots are ignored', async () => {
  const client = makeClient();
  await saveVoiceRoleConfig(client, GUILD_ID, { enabled: true, roleId: ROLE_ID });

  const { guild } = makeGuild();
  const roles = new Set();
  const member = makeMember({ roles, bot: true });

  await handleVoiceRoleUpdate({ channelId: null, member, guild }, { channelId: 'vc1', member, guild }, client);
  assert.ok(!roles.has(ROLE_ID));
});

test('grant is skipped when the role sits above the bot hierarchy', async () => {
  const client = makeClient();
  await saveVoiceRoleConfig(client, GUILD_ID, { enabled: true, roleId: ROLE_ID });

  const { guild, roles } = makeGuild();
  roles.set(ROLE_ID, makeRole(ROLE_ID, { position: 100 }));
  const memberRoles = new Set();
  const member = makeMember({ roles: memberRoles });

  await handleVoiceRoleUpdate({ channelId: null, member, guild }, { channelId: 'vc1', member, guild }, client);
  assert.ok(!memberRoles.has(ROLE_ID));
});

test('sync grants the role to members already in voice without duplicates', async () => {
  const client = makeClient();
  await saveVoiceRoleConfig(client, GUILD_ID, { enabled: true, roleId: ROLE_ID });

  const { guild, voiceStates } = makeGuild();
  const pendingRoles = new Set();
  const alreadyRoles = new Set([ROLE_ID]);
  voiceStates.set('vc1', { channelId: 'vc1', member: makeMember({ id: '111', roles: pendingRoles }) });
  voiceStates.set('vc2', { channelId: 'vc2', member: makeMember({ id: '222', roles: alreadyRoles }) });
  voiceStates.set('vc3', { channelId: null, member: makeMember({ id: '333', roles: new Set() }) });

  const processed = await syncGuildVoiceRoles(client, guild);

  assert.equal(processed, 1);
  assert.ok(pendingRoles.has(ROLE_ID));
  assert.deepEqual([...alreadyRoles], [ROLE_ID]);
});

test('voicerole command is a guild-only Manage Server command with the expected subcommands', () => {
  const data = voiceRoleCommand.data.toJSON();

  assert.equal(data.name, 'voicerole');
  assert.equal(data.dm_permission, false);
  assert.equal(data.default_member_permissions, String(PermissionFlagsBits.ManageGuild));
  assert.deepEqual(
    data.options.map((option) => option.name).sort(),
    ['config', 'remove', 'setup', 'toggle'],
  );
});

test('event and button handlers are wired to the right names', () => {
  assert.equal(voiceRoleEvent.name, 'voiceStateUpdate');
  assert.equal(voiceRoleButton.name, 'voicerole');
});
