// Per-streamer custom message: the message set on /notify add must override the
// guild-wide /notify message for that streamer, and fall back when unset.

import test from 'node:test';
import assert from 'node:assert/strict';

import { deliverEvent } from '../src/handlers/notificationHandler.js';
import { normalizeSources } from '../src/config/notify.js';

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

function baseConfig() {
  return {
    enabled: true,
    channelId: 'chan1',
    intervalSec: 120,
    platforms: { tiktok: true },
    events: { tiktokLive: true, tiktokEnded: true, tiktokVideo: true },
    mention: { tiktokLive: 'none', tiktokEnded: 'none', tiktokVideo: 'none' },
    mentionRoles: {},
    mentionUsers: {},
    messages: { tiktokLive: 'GLOBAL MSG', tiktokEnded: '', tiktokVideo: '' },
  };
}

const LIVE_EVENT = { eventKey: 'tiktokLive', platform: 'tiktok', data: { username: 'x', name: 'X' } };

async function send(config, message) {
  const sent = [];
  await deliverEvent(makeClient(sent), 'g1', config, LIVE_EVENT, { force: true, message });
  return sent[0];
}

test('per-streamer message overrides the guild-wide one', async () => {
  const msg = await send(baseConfig(), 'PESAN STREAMER A');
  assert.equal(msg.content, 'PESAN STREAMER A');
});

test('falls back to the guild-wide message when the streamer has none', async () => {
  const msg = await send(baseConfig(), null);
  assert.equal(msg.content, 'GLOBAL MSG');
});

test('per-streamer message is still prefix-joined with the mention', async () => {
  const config = baseConfig();
  config.mention.tiktokLive = 'here';
  const msg = await send(config, 'A LIVE NIH');
  assert.equal(msg.content, '@here A LIVE NIH');
  assert.deepEqual(msg.allowedMentions.parse, ['everyone']);
});

test('normalizeSources keeps a non-empty message and drops an empty one', () => {
  const out = normalizeSources({
    tiktok: [
      { username: 'a', message: '  hi  ' },
      { username: 'b', message: '   ' },
      { username: 'c' },
    ],
  });
  assert.equal(out.tiktok[0].message, 'hi');
  assert.equal(out.tiktok[1].message, null);
  assert.equal(out.tiktok[2].message, null);
});
