import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeSources, defaultSources } from '../src/config/notify.js';

test('normalizeSources keeps a per-streamer channel override', () => {
  const sources = normalizeSources({
    tiktok: [
      { username: '@streamer_one', displayName: 'Streamer One', channelId: '111111111111111111' },
      { username: 'streamer_two', channelId: '222222222222222222' },
    ],
  });

  assert.equal(sources.tiktok.length, 2);
  assert.equal(sources.tiktok[0].username, 'streamer_one');
  assert.equal(sources.tiktok[0].channelId, '111111111111111111');
  assert.equal(sources.tiktok[1].username, 'streamer_two');
  assert.equal(sources.tiktok[1].channelId, '222222222222222222');
});

test('normalizeSources defaults channelId to null when absent or invalid', () => {
  const sources = normalizeSources({
    tiktok: [
      { username: 'streamer_one' },
      { username: 'streamer_two', channelId: '' },
      { username: 'streamer_three', channelId: 12345 },
    ],
  });

  assert.deepEqual(sources.tiktok.map((entry) => entry.channelId), [null, null, null]);
});

test('normalizeSources handles an empty / malformed payload', () => {
  assert.deepEqual(normalizeSources(undefined), defaultSources());
  assert.deepEqual(normalizeSources({ tiktok: [{ username: '' }] }), { tiktok: [] });
});
