import { SlashCommandBuilder, type SlashCommandSubcommandBuilder, type SlashCommandSubcommandGroupBuilder } from 'discord.js';
import { runMusic } from '../services/music/player.js';
import { musicActions } from '../services/music/options.js';
import type { Module, Handler } from './util.js';

const descriptions: Record<typeof musicActions[number], string> = {
  play:'Play a song or add tracks to the queue',join:'Join your voice channel',leave:'Disconnect from voice',pause:'Pause playback',resume:'Resume playback',skip:'Skip the current track',stop:'Stop and clear playback',queue:'Show the music queue',nowplaying:'Show the current track and player controls',volume:'Set playback volume',loop:'Set loop mode',shuffle:'Shuffle queued tracks',seek:'Seek to a time in the current track',remove:'Remove a track from the queue',move:'Move a queued track',clear:'Clear queued tracks',247:'Stay connected when the queue ends',autoplay:'Toggle related-track autoplay',
};
function define(name:typeof musicActions[number], c:SlashCommandSubcommandBuilder) {
  c.setName(name).setDescription(descriptions[name]);
  switch(name){
    case 'play': c.addStringOption(o=>o.setName('query').setDescription('Song name or supported link').setRequired(true).setMaxLength(300));break;
    case 'queue':c.addIntegerOption(o=>o.setName('page').setDescription('Queue page').setMinValue(1).setMaxValue(10));break;
    case 'volume':c.addIntegerOption(o=>o.setName('level').setDescription('Volume, 0–100').setRequired(true).setMinValue(0).setMaxValue(100));break;
    case 'loop':c.addStringOption(o=>o.setName('mode').setDescription('Loop mode').setRequired(true).addChoices({name:'Off',value:'none'},{name:'Track',value:'track'},{name:'Queue',value:'queue'}));break;
    case 'seek':c.addIntegerOption(o=>o.setName('seconds').setDescription('Position in seconds').setRequired(true).setMinValue(0).setMaxValue(86400));break;
    case 'remove':c.addIntegerOption(o=>o.setName('position').setDescription('Queue position').setRequired(true).setMinValue(1).setMaxValue(100));break;
    case 'move':c.addIntegerOption(o=>o.setName('from').setDescription('Current position').setRequired(true).setMinValue(1).setMaxValue(100)).addIntegerOption(o=>o.setName('to').setDescription('New position').setRequired(true).setMinValue(1).setMaxValue(100));break;
    case '247':case 'autoplay':c.addBooleanOption(o=>o.setName('enabled').setDescription('Enable or disable').setRequired(true));break;
  }
  return c;
}
export const music:Module={name:'music',build(g:SlashCommandSubcommandGroupBuilder){g.setName('music').setDescription('Music player and voice controls');for(const a of musicActions)g.addSubcommand(c=>define(a,c));return g;},handlers:Object.fromEntries(musicActions.map(a=>[a,((i)=>runMusic(i,a)) as Handler]))};
// Preserve the original LOWKEY music command syntax as a compatibility alias.
export function buildLegacyMusicCommand(){const c=new SlashCommandBuilder().setName('lowkey').setDescription('LOWKEY music commands — powered by UNHEALING').setDMPermission(false);for(const a of musicActions)c.addSubcommand(s=>define(a,s));return c;}
