// Guards the notification mention/allowedMentions wiring: a configured ping must
// end up in the message content AND in allowedMentions, otherwise Discord
// silently drops it (the exact bug this test protects against).

import test from 'node:test';
import assert from 'node:assert/strict';

import { deliverEvent } from '../src/handlers/notificationHandler.js';
import { normalizeNotifyConfig } from '../src/config/notify.js';

const NONE = 'none';

function makeClient(sent) {
  const channel = {
    id: 'chan1',
    send: async (payload) => {
      sent.push(payload);
      return { id: 'm1', channelId: 'chan1' };
    },
  };
  return { user: { username: 'Manay' }, channels: { cache: new Map([['chan1', channel]]) } };
}

function configWith({ mention, mentionRoles, mentionUsers, messages }) {
  return {
    enabled: true,
    channelId: 'chan1',
    intervalSec: 120,
    platforms: { tiktok: true },
    events: { tiktokLive: true, tiktokEnded: true, tiktokVideo: true },
    mention,
    mentionRoles,
    mentionUsers,
    messages,
  };
}

const LIVE_EVENT = { eventKey: 'tiktokLive', platform: 'tiktok', data: { username: 'x', name: 'X' } };

async function send(config) {
  const sent = [];
  await deliverEvent(makeClient(sent), 'g1', config, LIVE_EVENT, { force: true });
  return sent[0];
}

test('@here mention pings via allowedMentions.parse', async () => {
  const msg = await send(
    configWith({
      mention: { tiktokLive: 'here', tiktokEnded: NONE, tiktokVideo: NONE },
      mentionRoles: {},
      mentionUsers: {},
      messages: {},
    }),
  );
  assert.equal(msg.content, '@here');
  assert.deepEqual(msg.allowedMentions.parse, ['everyone']);
});

test('role mention pings via allowedMentions.roles', async () => {
  const msg = await send(
    configWith({
      mention: { tiktokLive: 'role', tiktokEnded: NONE, tiktokVideo: NONE },
      mentionRoles: { tiktokLive: '123456789012345678' },
      mentionUsers: {},
      messages: {},
    }),
  );
  assert.equal(msg.content, '<@&123456789012345678>');
  assert.deepEqual(msg.allowedMentions.roles, ['123456789012345678']);
});

test('user mention pings via allowedMentions.users', async () => {
  const msg = await send(
    configWith({
      mention: { tiktokLive: 'user', tiktokEnded: NONE, tiktokVideo: NONE },
      mentionRoles: {},
      mentionUsers: { tiktokLive: '987654321098765432' },
      messages: {},
    }),
  );
  assert.equal(msg.content, '<@987654321098765432>');
  assert.deepEqual(msg.allowedMentions.users, ['987654321098765432']);
});

test('a tag typed into the custom message is still whitelisted', async () => {
  const msg = await send(
    configWith({
      mention: { tiktokLive: NONE, tiktokEnded: NONE, tiktokVideo: NONE },
      mentionRoles: {},
      mentionUsers: {},
      messages: { tiktokLive: '@here OWNER LIVE NIH!' },
    }),
  );
  assert.equal(msg.content, '@here OWNER LIVE NIH!');
  assert.deepEqual(msg.allowedMentions.parse, ['everyone']);
});

test('no mention and no message sends no content', async () => {
  const msg = await send(
    configWith({
      mention: { tiktokLive: NONE, tiktokEnded: NONE, tiktokVideo: NONE },
      mentionRoles: {},
      mentionUsers: {},
      messages: {},
    }),
  );
  assert.equal(msg.content, undefined);
});

test('normalizeNotifyConfig keeps a stored user mention', () => {
  const out = normalizeNotifyConfig({
    mention: { tiktokLive: 'user' },
    mentionUsers: { tiktokLive: '111111111111111111' },
  });
  assert.equal(out.mention.tiktokLive, 'user');
  assert.equal(out.mentionUsers.tiktokLive, '111111111111111111');
});
