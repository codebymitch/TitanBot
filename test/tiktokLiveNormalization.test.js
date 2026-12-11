import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeLive } from '../src/platforms/tiktok/api.js';

test('explicit ended status overrides a conflicting live flag', () => {
  assert.equal(normalizeLive({ isLive: true, status: 'ended' }).isLive, false);
  assert.equal(normalizeLive({ is_live: true, status: 'not live' }).isLive, false);
});

test('explicit offline flags are normalized from common provider values', () => {
  assert.equal(normalizeLive({ isLive: 'false' }).isLive, false);
  assert.equal(normalizeLive({ is_live: 0 }).isLive, false);
});

test('live flags and status continue to identify active streams', () => {
  assert.equal(normalizeLive({ isLive: true }).isLive, true);
  assert.equal(normalizeLive({ status: 'LIVE' }).isLive, true);
  assert.equal(normalizeLive({ isLive: 'true' }).isLive, true);
});
