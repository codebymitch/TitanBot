import assert from 'node:assert/strict';
import test from 'node:test';

import { extractEmojiZip } from '../src/services/emojiZip.js';

function crc32(buffer) {
  let crc = 0xFFFFFFFF;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? 0xEDB88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function makeStoredZip(path, data, checksum = crc32(data)) {
  const name = Buffer.from(path);
  const local = Buffer.alloc(30 + name.length);
  local.writeUInt32LE(0x04034B50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(0, 8);
  local.writeUInt32LE(checksum, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  name.copy(local, 30);

  const central = Buffer.alloc(46 + name.length);
  central.writeUInt32LE(0x02014B50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(0, 10);
  central.writeUInt32LE(checksum, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  name.copy(central, 46);

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054B50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(local.length + data.length, 16);

  return Buffer.concat([local, data, central, end]);
}

const pngFixture = Buffer.from([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0x00, 0x00, 0x00, 0x00,
]);

test('extracts supported emoji files from nested ZIP paths without preserving directories', () => {
  const zip = makeStoredZip('../emojis/wave.png', pngFixture);
  const items = extractEmojiZip(zip);

  assert.equal(items.length, 1);
  assert.equal(items[0].name, 'wave.png');
  assert.deepEqual(items[0].buffer, pngFixture);
  assert.equal(items[0].error, undefined);
});

test('returns a per-file failure when a ZIP entry checksum does not match', () => {
  const zip = makeStoredZip('bad.png', pngFixture, 0);
  const items = extractEmojiZip(zip);

  assert.equal(items.length, 1);
  assert.equal(items[0].name, 'bad.png');
  assert.match(items[0].error, /checksum/i);
});

test('rejects invalid ZIP input', () => {
  assert.throws(() => extractEmojiZip(Buffer.from('not a zip')), /ZIP tidak valid/);
});
