// Regression: a new stream must still post "live started" even when our stored
// state still says "live" — e.g. the creator restarted before the previous
// stream was confirmed offline. The provider's per-stream id decides whether the
// reading is the same stream or a brand-new one.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { checkTikTokSource } from '../src/platforms/tiktok/monitor.js';

let liveQueue = [];

const server = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path.endsWith('/videos')) {
    res.end(JSON.stringify({ videos: [] }));
    return;
  }
  if (path.endsWith('/live')) {
    const next = liveQueue.shift() || { isLive: false };
    res.end(JSON.stringify({ live: next }));
    return;
  }
  res.statusCode = 404;
  res.end('{}');
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
process.env.TIKTOK_PROVIDER_URL = `http://127.0.0.1:${port}`;
delete process.env.TIKTOK_PROVIDER_KEY;

after(() => server.close());

const SOURCE = { username: 'creator' };

async function step(state) {
  const result = await checkTikTokSource(null, SOURCE, state);
  state.tiktok[SOURCE.username] = result.nextState;
  return result;
}

test('fires live-started for a new stream that begins during the offline debounce window', async () => {
  liveQueue = [
    { isLive: true, id: 'room-A', title: 'A', viewers: 10, startedAt: 1_700_000_000 },
    { isLive: false },
    { isLive: true, id: 'room-B', title: 'B', viewers: 20, startedAt: 1_700_003_600 },
  ];
  const state = { tiktok: {} };

  const first = await step(state);
  assert.deepEqual(first.events.map((e) => e.eventKey), ['tiktokLive']);

  // Stream looks offline once: state stays live but is flagged for re-verification.
  const second = await step(state);
  assert.equal(second.events.length, 0);
  assert.equal(second.nextState.isLive, true);
  assert.equal(second.nextState.pendingOffline, true);

  // A brand-new stream (different room id) starts: it must post live-started
  // again, and its start time must come from the new reading.
  const third = await step(state);
  assert.deepEqual(third.events.map((e) => e.eventKey), ['tiktokLive']);
  assert.equal(third.nextState.liveId, 'room-B');
  assert.equal(third.nextState.liveStartedAt, 1_700_003_600 * 1000);
});

test('does not re-fire live-started when the same stream recovers from a flaky offline reading', async () => {
  liveQueue = [
    { isLive: true, id: 'room-A', title: 'A', viewers: 10, startedAt: 1_700_000_000 },
    { isLive: false },
    { isLive: true, id: 'room-A', title: 'A', viewers: 12, startedAt: 1_700_000_000 },
  ];
  const state = { tiktok: {} };

  await step(state);
  await step(state);

  const third = await step(state);
  assert.equal(third.events.length, 0);
  assert.equal(third.nextState.isLive, true);
});
