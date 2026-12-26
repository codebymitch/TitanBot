import test from 'node:test';
import assert from 'node:assert/strict';
import { blockedFormat, findNonGifLinks } from '../src/services/gifLinks.js';

const gifs = [
  'https://tenor.com/view/hello-wave-gif-123',
  'https://www.tenor.com/en-GB/view/wave-gif-123',
  'https://media.tenor.com/abc/wave.gif',
  'https://c.tenor.com/example/tenor.mp4',
  'https://giphy.com/gifs/hello-abc',
  'https://media2.giphy.com/media/v1.example/abc/giphy.gif?cid=123',
  'https://i.giphy.com/media/abc/giphy.webp',
  'https://klipy.com/gifs/happy-wave',
  'https://static.klipy.com/photos/abc/123.gif',
  'https://cdn.discordapp.com/attachments/123/456/photo.GIF?ex=123&is=456&hm=abc',
  'https://media.discordapp.net/attachments/123/456/photo.webp?animated=true',
];

test('GIF shares survive captions, punctuation, spoilers and multiple GIFs', () => {
  for (const gif of gifs) {
    assert.deepEqual(findNonGifLinks('hello <' + gif + '>!'), [], gif);
    assert.deepEqual(findNonGifLinks(gif + '.'), [], gif);
  }
  assert.deepEqual(findNonGifLinks(gifs.join('\n')), []);
});

test('ordinary URLs, invites and lookalike domains remain blocked', () => {
  for (const link of [
    'example.com','https://discord.gg/example','https://evil.example/a.gif',
    'https://media1.giphy.com.evil.example/a.gif','https://tenor.com@evil.example/view/test',
    'https://evil.example@tenor.com/view/test','https://klipy.com/account',
    'https://tenor.com/redirect?next=photo.gif','https://media2.giphy.com/a.exe',
    'https://cdn.discordapp.com/attachments/123/456/file.zip',
    'https://cdn.discordapp.com/attachments/123/456/file.png?name=test.gif',
  ]) assert.deepEqual(findNonGifLinks(link), [link]);
});

test('GIFs never exempt a second link, including masked links', () => {
  for (const gif of gifs) {
    for (const text of [gif+' https://example.org', 'https://example.org\n'+gif, '['+gif+'](https://example.org)']) {
      assert.deepEqual(findNonGifLinks(text), ['https://example.org']);
    }
  }
  assert.deepEqual(findNonGifLinks('hello 👋'), []);
});

test('Tenor Discord shares and copied formatting are accepted independently', () => {
  const url = 'https://tenor.com/view/fnaf-deleted-i-saw-what-you-deleted-gif-7532358250017057212';
  for (const content of [url, '['+url+']('+url+')', '||'+url+'||', url.replace('view', 'vi\u200Bew')]) {
    assert.deepEqual(findNonGifLinks(content), []);
  }
  assert.deepEqual(findNonGifLinks(url+',https://example.org'), ['https://example.org']);
  const short = 'https://tenor.com/shortCode';
  const embeds = [{type:'gifv',url:short}];
  assert.deepEqual(findNonGifLinks(short, embeds), []);
  assert.deepEqual(findNonGifLinks(short+' https://example.org', embeds), ['https://example.org']);
  assert.deepEqual(findNonGifLinks(short, []), [short]);
  assert.deepEqual(findNonGifLinks('https://example.org/', [{type:'gifv',url:'https://example.org/'}]), ['https://example.org/']);
});

test('diagnostics omit private links and query data', () => {
  assert.equal(blockedFormat('https://cdn.discordapp.com/attachments/12/34/file.zip?token=secret'), 'discordapp.com/attachments');
  assert.equal(blockedFormat('https://private.example.org/secret'), 'other');
});
