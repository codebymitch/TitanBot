import assert from 'node:assert/strict';
import test from 'node:test';

import { renderChatLeaderboardCard } from '../src/services/chatLeaderboardCard.js';
import { getChatLeaderboard } from '../src/services/chatLeaderboardService.js';
import { renderVoiceLeaderboardCard } from '../src/services/voiceLeaderboardCard.js';
import {
  getVoiceLeaderboard,
  getVoiceMilestoneData,
  trackVoiceJoin,
  trackVoiceLeave,
} from '../src/services/voiceMilestoneService.js';
import {
  getChatLeaderboardUserKey,
  getVoiceMilestoneConfigKey,
  getVoiceMilestoneUserKey,
} from '../src/utils/database/keys.js';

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
      async list(prefix) {
        return [...values.keys()].filter((key) => key.startsWith(prefix));
      },
    },
    guilds: { cache: new Map() },
  };
}

function createGuild(guildId, userIds) {
  const members = new Map(userIds.map((userId) => [userId, {
    id: userId,
    displayName: `Member ${userId}`,
    user: { bot: false, username: `member-${userId}` },
  }]));
  return {
    id: guildId,
    members: {
      cache: members,
      async fetch(userId) {
        return members.get(userId) ?? null;
      },
    },
  };
}

test('chat leaderboard totals include every participant beyond the displayed top ten', async () => {
  const guildId = 'guild-chat-test';
  const userIds = Array.from({ length: 12 }, (_, index) => `chat-user-${index}`);
  const seed = Object.fromEntries(userIds.map((userId, index) => [
    getChatLeaderboardUserKey(guildId, userId),
    index + 1,
  ]));
  const result = await getChatLeaderboard(createClient(seed), createGuild(guildId, userIds));

  assert.equal(result.entries.length, 10);
  assert.equal(result.participantCount, 12);
  assert.equal(result.totalMessages, 78);
});

test('voice leaderboard totals include every participant beyond the displayed top ten', async () => {
  const guildId = 'guild-voice-test';
  const userIds = Array.from({ length: 12 }, (_, index) => `voice-user-${index}`);
  const seed = Object.fromEntries(userIds.map((userId, index) => [
    getVoiceMilestoneUserKey(guildId, userId),
    { totalMs: (index + 1) * 1000 },
  ]));
  const result = await getVoiceLeaderboard(createClient(seed), createGuild(guildId, userIds));

  assert.equal(result.entries.length, 10);
  assert.equal(result.participantCount, 12);
  assert.equal(result.totalVoiceMs, 78_000);
});

test('voice leaderboard configuration records time without milestone tracking enabled', async () => {
  const guildId = 'guild-voice-tracking-test';
  const userId = 'voice-user-tracking-test';
  const client = createClient({
    [getVoiceMilestoneConfigKey(guildId)]: {
      enabled: false,
      leaderboard: { channelId: 'leaderboard-channel' },
    },
  });

  await trackVoiceJoin(client, guildId, userId);
  await new Promise((resolve) => setTimeout(resolve, 10));
  await trackVoiceLeave(client, guildId, userId);

  const data = await getVoiceMilestoneData(client, guildId, userId);
  assert.ok(data.totalMs > 0);
});

test('voice and chat leaderboard cards render with bundled typography assets', async () => {
  const displayName = 'AFK PINAT NGANTUK PROMAKS';
  const member = {
    displayName,
    user: { displayAvatarURL: () => null },
  };
  const [voiceCard, chatCard] = await Promise.all([
    renderVoiceLeaderboardCard({
      entries: [{ displayName, member, totalMs: 7_200_000 }],
    }),
    renderChatLeaderboardCard({
      entries: [{ displayName, member, totalMessages: 120 }],
    }),
  ]);

  assert.equal(voiceCard.toString('hex', 0, 8), '89504e470d0a1a0a');
  assert.equal(chatCard.toString('hex', 0, 8), '89504e470d0a1a0a');
});
