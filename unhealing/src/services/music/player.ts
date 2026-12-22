import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, Events, GatewayDispatchEvents, PermissionFlagsBits as P, type Client, type GuildMember, type Guild, type User, type Message, type ButtonInteraction } from 'discord.js';
import { embed } from '../../theme.js';
import { UserError } from '../../utils/errors.js';
import { log } from '../../utils/logger.js';
import { configuredNodes, duration, normalizeQuery, queueRoom } from './options.js';
import type { Ctx } from '../../commands/util.js';

// Riffy 1.0.12 is the same backend used by the previous bot. Keep its boundary isolated.
const require = createRequire(import.meta.url);
type Loop = 'none'|'track'|'queue';
type Track = { info: { title?: string; author?: string; length?: number; isStream?: boolean; isSeekable?: boolean; artworkUrl?: string; thumbnail?: string; uri?: string; requester?: User } };
interface Queue extends Array<Track> { add(t: Track): unknown; clear(): unknown; shuffle(): unknown; remove(index: number): unknown }
interface Player { guildId: string; voiceChannel: string; textChannel: string; current?: Track | null; queue: Queue; connected: boolean; playing: boolean; paused: boolean; position?: number; loop: Loop; connection: {resolve(): unknown}; play(): unknown; stop(): unknown; destroy(): unknown; pause(value:boolean): unknown; setVolume(value:number): unknown; setLoop(value:Loop): unknown; seek(ms:number): unknown; autoplay(p:Player): unknown }
interface Engine { players: Map<string,Player>; nodeMap: Map<string,{connected:boolean}>; init(id:string): unknown; on(event:string,handler:(...args:any[])=>void): unknown; updateVoiceState(packet:unknown): unknown; createConnection(o:{guildId:string;voiceChannel:string;textChannel:string;deaf:boolean}): Player; resolve(o:{query:string;requester:User}): Promise<{loadType:string;tracks?:Track[];playlistInfo?:{name?:string}}> }
interface Session { id:string; player:Player; guild:Guild; textId:string; volume:number; loop:Loop; stay:boolean; autoplay:boolean; autoPaused:boolean; idle?:ReturnType<typeof setTimeout>; panel?:Message; update?:ReturnType<typeof setInterval>; closing:boolean }
const engines = new WeakMap<Client,Engine>();
const sessions = new Map<string,Session>();
const locks = new Map<string,Promise<unknown>>();
const delays = (ms:number) => new Promise<void>(r=>setTimeout(r,ms));
const safe = (label:string, task:()=>unknown) => { void Promise.resolve().then(task).catch(()=>log.warn(`music ${label} failed`)); };
async function serial<T>(guildId:string, work:()=>Promise<T>):Promise<T> {
  const previous = locks.get(guildId) ?? Promise.resolve();
  const next = previous.catch(()=>undefined).then(work);
  locks.set(guildId,next);
  try { return await next; } finally { if (locks.get(guildId)===next) locks.delete(guildId); }
}
function active(p:Player) { const s=sessions.get(p.guildId); return s?.player===p&&!s.closing ? s : undefined; }
function clearIdle(s:Session) { if(s.idle) clearTimeout(s.idle); s.idle=undefined; }
function startIdle(s:Session) {
  clearIdle(s); if(s.stay||s.closing) return;
  s.idle=setTimeout(()=>safe('idle cleanup',()=>serial(s.guild.id,async()=>{ if(active(s.player)===s&&!s.stay&&!s.player.playing&&!s.player.paused&&!s.player.queue.length) await close(s); })),30_000);
  s.idle.unref?.();
}
function clearUpdates(s:Session){if(s.update)clearInterval(s.update);s.update=undefined;}
async function close(s:Session) {
  if(s.closing) return; s.closing=true; clearIdle(s); clearUpdates(s);
  if(sessions.get(s.guild.id)===s) sessions.delete(s.guild.id);
  // Destroy even if a previous playback or queue operation failed.
  try { await s.player.destroy(); } finally { if(s.panel) await s.panel.edit({components:[]}).catch(()=>undefined); }
}
function engine(client:Client) { const e=engines.get(client); if(!e) throw new UserError('Music is not configured. Ask the bot host to configure Lavalink.'); return e; }
function connected(e:Engine) { if(![...e.nodeMap.values()].some(n=>n.connected)) throw new UserError('Music server unavailable. Check the Lavalink node and try again.'); }
function text(s:unknown, max=180) { return String(s||'Unknown').replace(/[@`]/g,'').slice(0,max); }
function trackName(t?:Track|null) { return `${text(t?.info.title)} — ${text(t?.info.author,100)}`; }
function controls(s:Session) {
  const p=s.player;
  const b=(id:string,label:string,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(`music:${s.id}:${id}`).setLabel(label).setStyle(style);
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(b(p.paused?'resume':'pause',p.paused?'Resume':'Pause',ButtonStyle.Primary),b('skip','Skip'),b('stop','Stop',ButtonStyle.Danger),b('queue','Queue'),b('shuffle','Shuffle')),
    new ActionRowBuilder<ButtonBuilder>().addComponents(b('loop','Loop'),b('down','Vol -'),b('up','Vol +'),b('leave','Leave'))];
}
function nowPlaying(s:Session) {
  const p=s.player,t=p.current; if(!t) return {embeds:[embed('Music','Nothing is playing.')],components:[]};
  const length=t.info.length??0, pos=p.position??0;
  const progress=length>0?Math.max(0,Math.min(12,Math.round(12*pos/length))):0;
  const e=embed('Now playing',trackName(t)).addFields(
    {name:'Playback',value:p.paused?'Paused':'Playing',inline:true},{name:'Volume',value:`${s.volume}%`,inline:true},{name:'Loop',value:s.loop,inline:true},
    {name:'Progress',value:t.info.isStream?'Live':`${'■'.repeat(progress)}${'□'.repeat(12-progress)} ${duration(pos)} / ${duration(length)}`},
    {name:'Queue',value:`${p.queue.length} track(s)`,inline:true});
  const art=t.info.artworkUrl||t.info.thumbnail; if(art&&/^https?:\/\//i.test(art)) { try{e.setThumbnail(art);}catch{/* ignore invalid artwork */} }
  return {embeds:[e],components:controls(s)};
}
function queueView(s:Session,page=1) {
  const p=s.player, pages=Math.max(1,Math.ceil(p.queue.length/10));
  if(page<1||page>pages) throw new UserError(`Choose a page from 1 to ${pages}.`);
  const lines=p.queue.slice((page-1)*10,page*10).map((t,i)=>`${(page-1)*10+i+1}. ${trackName(t)}`);
  return embed('Music queue',`**Now:** ${p.current?trackName(p.current):'Nothing'}\n\n${lines.join('\n')||'Queue is empty.'}\n\nPage ${page}/${pages} · ${p.queue.length} queued`);
}
async function refresh(s:Session, create=false) {
  if(active(s.player)!==s||!s.player.current) return;
  const payload=nowPlaying(s);
  if(s.panel) { try{await s.panel.edit(payload);return;}catch{s.panel=undefined;} }
  if(!create) return;
  const ch=s.guild.channels.cache.get(s.textId);
  if(ch?.isTextBased()&&'send' in ch) s.panel=await ch.send(payload);
}
function registerPlayerEvents(client:Client,e:Engine) {
  e.on('nodeConnect',()=>log.info('music node connected'));
  e.on('nodeError',()=>log.warn('music node error'));
  e.on('nodeDisconnect',()=>log.warn('music node disconnected'));
  e.on('playerError',()=>log.warn('music player error'));
  e.on('error',()=>log.warn('music backend error'));
  e.on('trackError',()=>log.warn('music track failed'));
  e.on('trackStart',(p:Player)=>safe('track start',()=>serial(p.guildId,async()=>{const s=active(p);if(!s)return;clearIdle(s);clearUpdates(s);if(p.loop!==s.loop)await p.setLoop(s.loop);await refresh(s,true).catch(()=>undefined);s.update=setInterval(()=>safe('progress',()=>serial(p.guildId,async()=>{if(active(p)===s)await refresh(s);})),15_000);s.update.unref?.();})));
  e.on('queueEnd',(p:Player)=>safe('queue end',()=>serial(p.guildId,async()=>{const s=active(p);if(!s)return;clearUpdates(s);if(s.autoplay){try{await p.autoplay(p);if(p.playing||p.queue.length)return;}catch{log.warn('music autoplay failed');}}if(s.panel){await s.panel.edit({embeds:[embed('Music','Queue ended.')],components:[]}).catch(()=>undefined);s.panel=undefined;}startIdle(s);} )));
  const disconnected=(p:Player)=>safe('disconnect',async()=>{const s=active(p);if(!s)return;s.closing=true;clearIdle(s);clearUpdates(s);sessions.delete(p.guildId);if(s.panel)await s.panel.edit({components:[]}).catch(()=>undefined);});
  e.on('playerDisconnect',disconnected);
  e.on('playerDestroy',disconnected);
  client.on(Events.VoiceStateUpdate,(oldState,newState)=>safe('voice state',()=>serial(newState.guild.id,async()=>{
    const s=sessions.get(newState.guild.id); if(!s||s.closing)return;
    if(newState.id===client.user?.id&&oldState.channelId===s.player.voiceChannel&&newState.channelId!==s.player.voiceChannel){await close(s);return;}
    if(oldState.channelId!==s.player.voiceChannel&&newState.channelId!==s.player.voiceChannel)return;
    const ch=newState.guild.channels.cache.get(s.player.voiceChannel);
    if(!ch||ch.type!==ChannelType.GuildVoice)return;
    if(!ch.members.some(m=>!m.user.bot)&&s.player.playing&&!s.player.paused){s.autoPaused=true;await s.player.pause(true);await refresh(s);}
    else if(ch.members.some(m=>!m.user.bot)&&s.autoPaused&&s.player.paused){s.autoPaused=false;await s.player.pause(false);await refresh(s);}
  })));
}
export function initMusic(client:Client) {
  try {
    let fallback:unknown=[];
    if(!process.env.LAVALINK_NODES&&!process.env.LAVALINK_HOST&&process.env.LAVALINK_USE_LEGACY_NODES!=='false') {try{fallback=JSON.parse(readFileSync(process.env.LAVALINK_NODES_FILE||'lavalink/nodes.json','utf8'));}catch{/* optional */}}
    const nodes=configuredNodes(process.env,fallback);
    if(!nodes.length){log.warn('music disabled: no valid Lavalink nodes');return;}
    const {Riffy}=require('riffy');
    const e:Engine=new Riffy(client,nodes,{send:(packet:any)=>{const guild=client.guilds.cache.get(packet.d?.guild_id);guild?.shard.send(packet);},defaultSearchPlatform:process.env.LAVALINK_SEARCH_PLATFORM||'ytmsearch',restVersion:process.env.LAVALINK_REST_VERSION||'v4',bypassChecks:{nodeFetchInfo:true}});
    engines.set(client,e); registerPlayerEvents(client,e);
    client.on('raw',packet=>{if(packet.t===GatewayDispatchEvents.VoiceStateUpdate||packet.t===GatewayDispatchEvents.VoiceServerUpdate)safe('gateway',()=>e.updateVoiceState(packet));});
    log.info('music configured',{nodes:nodes.length});
  }catch{log.warn('music initialization failed; other systems remain available');}
}
export function musicReady(client:Client) {const e=engines.get(client);if(e&&client.user)safe('ready',()=>e.init(client.user!.id));}
export async function stopMusic(client:Client) {await Promise.allSettled([...sessions.values()].filter(s=>s.guild.client===client).map(s=>close(s)));}
function voice(member:GuildMember) {
  const ch=member.voice.channel;
  if(!ch||ch.type!==ChannelType.GuildVoice)throw new UserError('Join a regular voice channel first.');
  return ch;
}
function sameVoice(member:GuildMember,s:Session) {if(member.voice.channelId!==s.player.voiceChannel)throw new UserError('Join the same voice channel as the bot to control music.');}
function currentSession(member:GuildMember) { const s=sessions.get(member.guild.id);if(!s||s.closing)throw new UserError('No active music session. Use /unhealing music play.');sameVoice(member,s);return s; }
async function connection(p:Player) {
  if(p.connected)return;
  safe('voice resolve',()=>p.connection.resolve());
  for(let i=0;i<48&&!p.connected;i++) await delays(250);
  if(!p.connected)throw new UserError('Voice connection timed out. Check Lavalink and the bot’s Connect/Speak permissions.');
}
async function ensure(i:Ctx):Promise<Session> {
  const e=engine(i.client);connected(e);
  const ch=voice(i.member), me=i.guild.members.me;
  if(!me||!ch.permissionsFor(me)?.has([P.Connect,P.Speak]))throw new UserError('I need Connect and Speak permissions in your voice channel.');
  const old=sessions.get(i.guildId);
  if(old&&!old.closing){sameVoice(i.member,old);clearIdle(old);return old;}
  const orphan=e.players.get(i.guildId);if(orphan)await orphan.destroy();
  const player=e.createConnection({guildId:i.guildId,voiceChannel:ch.id,textChannel:i.channelId,deaf:true});
  const s:Session={id:randomUUID().slice(0,12),player,guild:i.guild,textId:i.channelId,volume:75,loop:'none',stay:false,autoplay:false,autoPaused:false,closing:false};
  sessions.set(i.guildId,s);
  try{await connection(player);await player.setVolume(s.volume);startIdle(s);return s;}catch(err){await close(s).catch(()=>undefined);throw err;}
}
async function play(i:Ctx,raw:string) {
  let query:string;try{query=normalizeQuery(raw);}catch(e){throw new UserError((e as Error).message);}
  const e=engine(i.client);connected(e);voice(i.member);
  const existing=sessions.get(i.guildId);if(existing)sameVoice(i.member,existing);
  const result=await e.resolve({query,requester:i.user});
  const type=String(result.loadType).toLowerCase(), candidates=Array.isArray(result.tracks)?result.tracks:[];
  if(!candidates.length||!['track','search','playlist','track_loaded','search_result','playlist_loaded'].includes(type))throw new UserError('No playable results found on the configured music server. Try another song name.');
  const s=await ensure(i),p=s.player;
  const tracks=type.includes('playlist')?candidates:candidates.slice(0,1);
  const selected=tracks.slice(0,queueRoom(p.queue.length,tracks.length));
  if(!selected.length){startIdle(s);throw new UserError('Queue is full (100 tracks).');}
  for(const t of selected){t.info.requester=i.user;p.queue.add(t);}
  clearIdle(s);
  if(!p.playing&&!p.paused){try{await connection(p);await p.play();}catch(err){await close(s).catch(()=>undefined);throw err;}}
  return embed('Music',selected.length===1?`Added **${trackName(selected[0])}**.`:`Added ${selected.length} track(s)${selected.length<tracks.length?' (queue limit reached)':''}.`);
}
async function act(s:Session,action:string,opts?:Ctx['options']) {
  const p=s.player;
  const needTrack=()=>{if(!p.current)throw new UserError('Nothing is playing.');};
  const pos=(n:number)=>{if(n<1||n>p.queue.length)throw new UserError('Invalid queue position.');return n-1;};
  let message='';
  switch(action){
    case 'pause':needTrack();s.autoPaused=false;await p.pause(true);message='Paused.';break;
    case 'resume':needTrack();s.autoPaused=false;await p.pause(false);message='Resumed.';break;
    case 'skip':needTrack();if(p.loop==='track')await p.setLoop('none');await p.stop();message='Skipped current track.';break;
    case 'stop':case 'leave':await close(s);return embed('Music',action==='stop'?'Playback stopped and queue cleared.':'Disconnected.');
    case 'shuffle':if(p.queue.length<2)throw new UserError('At least two queued tracks are needed.');await p.queue.shuffle();message='Queue shuffled.';break;
    case 'loop':{const mode=(opts?.getString('mode')??(s.loop==='none'?'track':s.loop==='track'?'queue':'none')) as Loop;if(!['none','track','queue'].includes(mode))throw new UserError('Choose none, track or queue.');s.loop=mode;await p.setLoop(mode);message=`Loop: ${mode}.`;break;}
    case 'volume':case 'up':case 'down':{const v=action==='volume'?opts!.getInteger('level',true):s.volume+(action==='up'?10:-10);s.volume=Math.max(0,Math.min(100,v));await p.setVolume(s.volume);message=`Volume ${s.volume}%.`;break;}
    case 'seek':{needTrack();const ms=opts!.getInteger('seconds',true)*1000;if(p.current!.info.isStream||p.current!.info.isSeekable===false||ms<0||ms>(p.current!.info.length??0))throw new UserError('This position is not seekable.');await p.seek(ms);message=`Seeked to ${duration(ms)}.`;break;}
    case 'remove':{const t=p.queue[pos(opts!.getInteger('position',true))];p.queue.remove(pos(opts!.getInteger('position',true)));message=`Removed ${trackName(t)}.`;break;}
    case 'move':{const from=pos(opts!.getInteger('from',true)),to=pos(opts!.getInteger('to',true)),t=p.queue[from];p.queue.remove(from);p.queue.splice(to,0,t);message=`Moved ${trackName(t)} to #${to+1}.`;break;}
    case 'clear':p.queue.clear();message='Queued tracks cleared.';break;
    case '247':s.stay=opts!.getBoolean('enabled',true);if(s.stay)clearIdle(s);else if(!p.playing&&!p.paused)startIdle(s);message=`24/7 mode ${s.stay?'enabled':'disabled'}.`;break;
    case 'autoplay':s.autoplay=opts!.getBoolean('enabled',true);message=`Autoplay ${s.autoplay?'enabled':'disabled'}. Availability depends on the music node.`;break;
    case 'queue':return queueView(s,opts?.getInteger('page')??1);
    default:throw new UserError('Unknown music control.');
  }
  await refresh(s).catch(()=>undefined);return embed('Music',message);
}
export async function runMusic(i:Ctx,action:string) {
  await i.deferReply();
  const payload=await serial(i.guildId,async()=>{
    if(action==='play')return {embeds:[await play(i,i.options.getString('query',true))]};
    if(action==='join'){const s=await ensure(i);if(!s.player.playing&&!s.player.paused)startIdle(s);return {embeds:[embed('Music',`Connected to <#${s.player.voiceChannel}>.`)]};}
    const s=currentSession(i.member);
    if(action==='nowplaying')return nowPlaying(s);
    return {embeds:[await act(s,action,i.options)]};
  });
  await i.editReply(payload);
}
export async function musicButton(i:ButtonInteraction<'cached'>) {
  const [,id,action]=i.customId.split(':');
  // Only listeners in the current voice session may operate its controls.
  const s=currentSession(i.member);if(s.id!==id)throw new UserError('This player panel is no longer active.');
  await i.deferReply({flags:64});
  const result=await serial(i.guildId,async()=>{const current=currentSession(i.member);if(current!==s)throw new UserError('This player panel has expired.');return act(s,action);});
  await i.editReply({embeds:[result]});
}
