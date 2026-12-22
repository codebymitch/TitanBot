import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configuredNodes, parseNodes, musicShortcut, musicActions, normalizeQuery, queueRoom, duration } from '../src/services/music/options.js';
import { buildCommand, findHandler } from '../src/commands/index.js';
import { buildLegacyMusicCommand } from '../src/commands/music.js';
import { parseCommand, type GroupDef } from '../src/commands/prefix/parser.js';

test('legacy music shortcuts do not alter non-music commands',()=>{
  assert.equal(musicShortcut('play The song'),'music play The song');
  assert.equal(musicShortcut('NP'),'music nowplaying');
  assert.equal(musicShortcut('economy balance'),'economy balance');
  assert.equal(musicShortcut('music play x'),'music play x');
});
test('both slash routes register every music handler, without losing other groups',()=>{
  const groups=buildCommand().toJSON().options as unknown as GroupDef[];
  for(const group of ['security','mod','welcome','giveaway','economy','casino','level','ticket','admin','music']) assert.ok(groups.some(g=>g.name===group),group);
  const primary=groups.find(g=>g.name==='music')!;
  const alias=buildLegacyMusicCommand().toJSON();
  assert.equal(alias.name,'lowkey');
  assert.deepEqual(primary.options?.map(s=>s.name),[...musicActions]);
  assert.deepEqual(alias.options?.map(s=>s.name),[...musicActions]);
  for(const a of musicActions)assert.equal(typeof findHandler('music',a),'function');
  assert.equal(parseCommand('play song name',groups).raw.get('query'),'song name');
});
test('explicit node configuration wins over legacy file; invalid config does not silently fall back',()=>{
  const node={host:'music.example.com',port:443,password:'example',secure:true,name:'A'};
  assert.deepEqual(configuredNodes({},[node]),[node]);
  assert.deepEqual(configuredNodes({LAVALINK_HOST:'private.railway.internal',LAVALINK_PASSWORD:'test'},[node]).map(n=>n.host),['private.railway.internal']);
  assert.deepEqual(configuredNodes({LAVALINK_HOST:'invalid://host'},[node]),[]);
  assert.deepEqual(configuredNodes({LAVALINK_USE_LEGACY_NODES:'false'},[node]),[]);
  assert.equal(parseNodes([node,node]).length,1);
  assert.throws(()=>configuredNodes({LAVALINK_NODES:'not json'},[node]));
});
test('query restrictions, queue limit and duration formatting',()=>{
  assert.equal(normalizeQuery('  song name  '),'song name');
  assert.equal(normalizeQuery('https://soundcloud.com/artist/track'),'https://soundcloud.com/artist/track');
  for(const q of ['https://youtu.be/test','https://127.0.0.1/test','http://soundcloud.com/artist/track','file:///etc/passwd','https://evil.example/track','https://soundcloud.com@evil.example/','https://soundcloud.com:9000/x',''])assert.throws(()=>normalizeQuery(q));
  assert.equal(queueRoom(95,20),5);assert.equal(queueRoom(100,5),0);
  assert.equal(duration(65000),'1:05');assert.equal(duration(3661000),'1:01:01');
});
