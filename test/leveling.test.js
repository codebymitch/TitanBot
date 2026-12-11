import assert from 'node:assert/strict';
import test from 'node:test';

import {
  computeLevelInfo,
  xpToNextLevel,
  totalXpForLevel,
  normalizeLevelingConfig,
  DEFAULT_LEVELING_CONFIG,
  getLevelingConfig,
  saveLevelingConfig,
  updateLevelingConfig,
  getUserLevelingData,
  setUserXp,
  setUserLevel,
  applyXpGain,
  addRoleReward,
  removeRoleReward,
  clearRoleRewards,
  getLevelingLeaderboard,
  getUserRank,
  formatLevelUpMessage,
  handleLevelingMessage,
  resetUserLeveling,
  __clearCooldownCache,
} from '../src/services/levelingService.js';
import { getLevelingConfigKey, getLevelingUserKey } from '../src/utils/database/keys.js';

function createClient(seed = {}) {
  const values = new Map(Object.entries(seed));
  return {
    db: {
      async get(key, fallback) {
        return values.has(key) ? values.get(key) : fallback;
      },
      async set(key, value) {
        values.set(key, value);
      },
      async delete(key) {
        values.delete(key);
      },
      async list(prefix) {
        return [...values.keys()].filter((key) => key.startsWith(prefix));
      },
    },
    _values: values,
  };
}

function createGuild(guildId) {
  return {
    id: guildId,
    name: 'Test Guild',
    roles: { cache: new Map() },
    channels: {
      cache: new Map(),
      async fetch() {
        return null;
      },
    },
    members: {
      me: { roles: { highest: { position: 100 } } },
      cache: new Map(),
      async fetch() {
        return null;
      },
    },
  };
}

function createMessage({ guild, authorId = 'user-1', content = 'hello', bot = false, webhook = false, channelId = 'chan-1' } = {}) {
  return {
    guild,
    webhookId: webhook ? 'webhook-1' : null,
    author: { id: authorId, bot, username: `user-${authorId}`, tag: `user-${authorId}#0001` },
    content,
    channel: { id: channelId },
    member: null,
  };
}

test('level math is monotonic and consistent', () => {
  assert.equal(xpToNextLevel(1), 155);
  assert.equal(totalXpForLevel(1), 0);
  assert.equal(totalXpForLevel(2), xpToNextLevel(1));

  const info = computeLevelInfo(0);
  assert.equal(info.level, 1);
  assert.equal(info.xpIntoLevel, 0);
  assert.equal(info.xpToNext, xpToNextLevel(1));
  assert.equal(info.progress, 0);

  const level2 = computeLevelInfo(totalXpForLevel(2));
  assert.equal(level2.level, 2);
  assert.equal(level2.xpIntoLevel, 0);

  const midway = computeLevelInfo(totalXpForLevel(2) + Math.floor(xpToNextLevel(2) / 2));
  assert.equal(midway.level, 2);
  assert.ok(midway.progress > 0 && midway.progress < 1);
});

test('config normalization clamps and fills defaults', () => {
  const config = normalizeLevelingConfig({ minXp: 50, maxXp: 10, cooldownSeconds: -5, xpChannels: ['a', 'a', 'b'] });
  assert.equal(config.minXp, 50);
  assert.equal(config.maxXp, 50); // max < min -> clamped up to min
  assert.equal(config.cooldownSeconds, 0);
  assert.deepEqual(config.xpChannels, ['a', 'b']);
  assert.equal(config.enabled, false);

  const empty = normalizeLevelingConfig(null);
  assert.deepEqual(empty, DEFAULT_LEVELING_CONFIG);
});

test('config is persisted per guild and survives reload', async () => {
  const client = createClient();
  await saveLevelingConfig(client, 'g1', { enabled: true, minXp: 5, maxXp: 10, cooldownSeconds: 30 });

  const reloaded = await getLevelingConfig(client, 'g1');
  assert.equal(reloaded.enabled, true);
  assert.equal(reloaded.minXp, 5);
  assert.equal(reloaded.maxXp, 10);
  assert.equal(reloaded.cooldownSeconds, 30);

  const other = await getLevelingConfig(client, 'g2');
  assert.equal(other.enabled, false);

  const patched = await updateLevelingConfig(client, 'g1', { cooldownSeconds: 5 });
  assert.equal(patched.cooldownSeconds, 5);
  assert.equal(patched.minXp, 5);
});

test('setting XP and level keeps level derived from XP', async () => {
  const client = createClient();
  const guildId = 'g-level';

  const savedXp = await setUserXp(client, guildId, 'u1', totalXpForLevel(3));
  assert.equal(savedXp.level, 3);
  assert.equal(savedXp.xp, totalXpForLevel(3));

  const savedLevel = await setUserLevel(client, guildId, 'u1', 5);
  assert.equal(savedLevel.level, 5);
  assert.equal(savedLevel.xp, totalXpForLevel(5));

  const reloaded = await getUserLevelingData(client, guildId, 'u1');
  assert.equal(reloaded.level, 5);
});

test('applyXpGain reports level ups and message count', async () => {
  const client = createClient();
  const guildId = 'g-gain';

  await setUserXp(client, guildId, 'u1', xpToNextLevel(1) - 10);
  const result = await applyXpGain(client, guildId, 'u1', 20, { countMessage: true });

  assert.equal(result.oldLevel, 1);
  assert.equal(result.newLevel, 2);
  assert.equal(result.leveledUp, true);
  assert.equal(result.totalMessages, 1);
});

test('role rewards can be added, removed and cleared', async () => {
  const client = createClient();
  const guildId = 'g-reward';

  const added = await addRoleReward(client, guildId, { level: 5, roleId: 'role-a' });
  assert.equal(added.created, true);

  const duplicate = await addRoleReward(client, guildId, { level: 5, roleId: 'role-a' });
  assert.equal(duplicate.created, false);

  await addRoleReward(client, guildId, { level: 10, roleId: 'role-b' });
  let config = await getLevelingConfig(client, guildId);
  assert.equal(config.rewards.length, 2);
  // sorted by level
  assert.deepEqual(config.rewards.map((r) => r.level), [5, 10]);

  const removed = await removeRoleReward(client, guildId, { level: 5, roleId: 'role-a' });
  assert.equal(removed.removed, 1);
  config = await getLevelingConfig(client, guildId);
  assert.equal(config.rewards.length, 1);

  const cleared = await clearRoleRewards(client, guildId);
  assert.equal(cleared.rewards.length, 0);
});

test('leaderboard paginates and ranks by XP then messages', async () => {
  const client = createClient();
  const guildId = 'g-lb';

  for (let index = 0; index < 12; index += 1) {
    await setUserXp(client, guildId, `user-${index}`, (index + 1) * 100);
  }

  const page1 = await getLevelingLeaderboard(client, guildId, { page: 1, pageSize: 10 });
  assert.equal(page1.entries.length, 10);
  assert.equal(page1.totalPages, 2);
  assert.equal(page1.total, 12);
  assert.equal(page1.entries[0].userId, 'user-11');
  assert.equal(page1.entries[0].rank, 1);

  const page2 = await getLevelingLeaderboard(client, guildId, { page: 2, pageSize: 10 });
  assert.equal(page2.entries.length, 2);
  assert.equal(page2.entries[0].rank, 11);

  const rank = await getUserRank(client, guildId, 'user-0');
  assert.equal(rank.rank, 12);
  assert.equal(rank.ranked, true);

  const unranked = await getUserRank(client, guildId, 'nobody');
  assert.equal(unranked.ranked, false);
  assert.equal(unranked.rank, 13);
});

test('formatLevelUpMessage replaces all placeholders', () => {
  const text = formatLevelUpMessage('{user} naik ke Level {level} di {server} ({xp} XP)', {
    user: '<@1>',
    level: 7,
    server: 'Guild',
    xp: 1234,
  });
  assert.equal(text, '<@1> naik ke Level 7 di Guild (1234 XP)');
});

test('message handler grants XP, blocks duplicates, cooldowns and bots', async () => {
  __clearCooldownCache();
  const client = createClient();
  const guildId = 'g-msg';
  const guild = createGuild(guildId);

  await saveLevelingConfig(client, guildId, {
    enabled: true,
    minXp: 20,
    maxXp: 20,
    cooldownSeconds: 0,
  });

  const first = await handleLevelingMessage(createMessage({ guild }), client);
  assert.ok(first, 'first message should grant XP');
  assert.equal(first.gain, 20);
  assert.equal(first.oldLevel, 1);

  // duplicate consecutive content -> no XP
  const duplicate = await handleLevelingMessage(createMessage({ guild }), client);
  assert.equal(duplicate, null);

  // different content -> XP again
  const second = await handleLevelingMessage(createMessage({ guild, content: 'a different message' }), client);
  assert.ok(second, 'different content should grant XP');

  // bot messages never grant XP
  const fromBot = await handleLevelingMessage(createMessage({ guild, bot: true, content: 'bot text' }), client);
  assert.equal(fromBot, null);

  // webhook messages never grant XP
  const fromWebhook = await handleLevelingMessage(createMessage({ guild, webhook: true, content: 'hook text' }), client);
  assert.equal(fromWebhook, null);
});

test('message handler respects disabled system, ignored channels and xp channels', async () => {
  __clearCooldownCache();
  const client = createClient();
  const guild = createGuild('g-filter');

  // disabled
  await saveLevelingConfig(client, 'g-filter', { enabled: false });
  assert.equal(await handleLevelingMessage(createMessage({ guild }), client), null);

  // enabled but channel excluded
  await saveLevelingConfig(client, 'g-filter', {
    enabled: true,
    cooldownSeconds: 0,
    minXp: 10,
    maxXp: 10,
    ignoredChannels: ['chan-1'],
  });
  assert.equal(await handleLevelingMessage(createMessage({ guild, channelId: 'chan-1' }), client), null);

  // enabled but only another channel gives XP
  await saveLevelingConfig(client, 'g-filter', {
    enabled: true,
    cooldownSeconds: 0,
    minXp: 10,
    maxXp: 10,
    xpChannels: ['chan-2'],
  });
  assert.equal(await handleLevelingMessage(createMessage({ guild, channelId: 'chan-1' }), client), null);
  const allowed = await handleLevelingMessage(createMessage({ guild, channelId: 'chan-2' }), client);
  assert.ok(allowed);
});

test('cooldown prevents XP spam', async () => {
  __clearCooldownCache();
  const client = createClient();
  const guild = createGuild('g-cd');

  await saveLevelingConfig(client, 'g-cd', {
    enabled: true,
    cooldownSeconds: 60,
    minXp: 10,
    maxXp: 10,
  });

  const first = await handleLevelingMessage(createMessage({ guild, content: 'one' }), client);
  assert.ok(first);

  const blocked = await handleLevelingMessage(createMessage({ guild, content: 'two' }), client);
  assert.equal(blocked, null);
});

test('reset removes user data and cooldown cache', async () => {
  const client = createClient();
  const guildId = 'g-reset';
  await setUserXp(client, guildId, 'u1', 500);
  await resetUserLeveling(client, guildId, 'u1');

  assert.equal(client._values.has(getLevelingUserKey(guildId, 'u1')), false);
  const data = await getUserLevelingData(client, guildId, 'u1');
  assert.equal(data.xp, 0);
  assert.equal(data.level, 1);
  assert.equal(client._values.has(getLevelingConfigKey(guildId)), false);
});
