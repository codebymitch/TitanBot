import assert from 'node:assert/strict';
import test from 'node:test';

import { EMBED_COLORS, emojis, platformEmoji } from '../src/config/notify.js';
import { buildEndedEmbed } from '../src/embeds/endedEmbed.js';
import { buildLiveEmbed } from '../src/embeds/liveEmbed.js';

const client = { user: { username: 'Manay' } };
const startEpoch = 1_796_049_240;
const endEpoch = 1_796_053_841;

function fieldsByName(embed) {
  return Object.fromEntries(embed.fields.map(({ name, value }) => [name, value]));
}

test('live-start embed contains the expected stream details', () => {
  const embed = buildLiveEmbed(client, 'tiktok', {
    name: 'Baba_donk',
    username: 'baba_donk.1',
    title: 'dari kontak anda',
    url: 'https://www.tiktok.com/@baba_donk.1/live',
    viewers: 53,
    totalViewers: 1582,
    startedAt: startEpoch * 1000,
  });
  const fields = fieldsByName(embed);

  assert.equal(embed.color, EMBED_COLORS.liveStart);
  assert.equal(embed.title, `${platformEmoji('tiktok')} Baba_donk is LIVE on TikTok!`);
  assert.equal(embed.description, '**Currently live**');
  assert.deepEqual(embed.fields.map(({ name }) => name), [
    'Status',
    'Streamer',
    'Viewers',
    'Total Viewers',
    'Platform',
    'Username',
    'Started',
    'Stream Title',
  ]);
  assert.equal(fields.Status, `${emojis.liveStarted} **LIVE**`);
  assert.equal(fields.Streamer, '**Baba_donk**');
  assert.equal(fields.Viewers, '**53**');
  assert.equal(fields['Total Viewers'], '**1,582**');
  assert.equal(fields.Platform, `**${platformEmoji('tiktok')} TikTok**`);
  assert.equal(fields.Username, '**@baba_donk.1**');
  assert.equal(fields.Started, `<t:${startEpoch}:R>`);
  assert.equal(fields['Stream Title'], '**dari kontak anda**');
  assert.equal(embed.footer.text, 'Powered by Manay');
});

test('stream-ended embed contains totals, end time, title, and peak viewers', () => {
  const embed = buildEndedEmbed(client, 'tiktok', {
    name: 'Baba_donk',
    username: 'baba_donk.1',
    title: 'dari kontak anda',
    url: 'https://www.tiktok.com/@baba_donk.1',
    endedAt: endEpoch * 1000,
    totalViewers: 1582,
    maxViewers: 54,
  });
  const fields = fieldsByName(embed);

  assert.equal(embed.color, EMBED_COLORS.liveEnd);
  assert.equal(embed.title, `${platformEmoji('tiktok')} Baba_donk Stream Ended`);
  assert.equal(embed.description, '**Stream has ended.**');
  assert.deepEqual(embed.fields.map(({ name }) => name), [
    'Status',
    'Streamer',
    'Total Viewers',
    'Ended',
    'Stream Title',
    'Peak Viewers',
  ]);
  assert.equal(fields.Status, `${emojis.liveEnded} **STREAM ENDED**`);
  assert.equal(fields.Streamer, '@baba_donk.1');
  assert.equal(fields['Total Viewers'], '1,582');
  assert.equal(fields.Ended, `<t:${endEpoch}:R>`);
  assert.equal(fields['Stream Title'], '**dari kontak anda**');
  assert.equal(fields['Peak Viewers'], '54');
  assert.equal(embed.footer.text, 'Powered by Manay');
});

test('stream-ended title omits a duplicated STREAM ENDED name prefix', () => {
  const embed = buildEndedEmbed(client, 'tiktok', {
    name: 'STREAM ENDED baba_donk.1',
    username: 'baba_donk.1',
  });

  assert.equal(embed.title, `${platformEmoji('tiktok')} baba_donk.1 Stream Ended`);
});
