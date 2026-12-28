import { successEmbed } from '../../utils/embeds.js';
import { getFromDb, setInDb } from '../../utils/database.js';
import { TitanBotError, ErrorTypes } from '../../utils/errorHandler.js';
import { assertCanControl, getPlayer, playQuery, seekTrack } from './musicActions.js';
import { getGuildMusicData } from './playerStore.js';

const playlistKey = (guildId, userId) => `temp:music:playlists:${guildId}:${userId}`;
const PRESETS = {
    off: {},
    bassboost: { equalizer: [{ band: 0, gain: 0.25 }, { band: 1, gain: 0.2 }, { band: 2, gain: 0.15 }] },
    nightcore: { timescale: { speed: 1.15, pitch: 1.12, rate: 1 } },
    vaporwave: { timescale: { speed: 0.85, pitch: 0.8, rate: 1 } },
    '8d': { rotation: { rotationHz: 0.2 } },
    soft: { lowPass: { smoothing: 20 } },
    karaoke: { karaoke: { level: 1, monoLevel: 1, filterBand: 220, filterWidth: 100 } },
};

export async function searchMusic(client, interaction, query) {
    const result = await client.riffy.resolve({ query, requester: interaction.user });
    const tracks = (result?.tracks || []).slice(0, 5);
    if (!tracks.length) {
        throw new TitanBotError('No results', ErrorTypes.USER_INPUT, 'No tracks matched that search.');
    }
    const lines = tracks.map((track, index) => `${index + 1}. **${track.info?.title || 'Unknown'}** — ${track.info?.author || 'Unknown'}`);
    return successEmbed('Music Search', lines.join('\n'));
}

export async function getLyrics(client, interaction, query) {
    let trackName = query;
    let artistName = '';
    if (!trackName) {
        const player = getPlayer(client, interaction.guild.id);
        if (!player?.current?.info) {
            throw new TitanBotError('No track', ErrorTypes.USER_INPUT, 'Provide a song search or start a track first.');
        }
        trackName = player.current.info.title;
        artistName = player.current.info.author || '';
    }

    const url = new URL('https://lrclib.net/api/search');
    if (artistName) {
        url.searchParams.set('track_name', trackName);
        url.searchParams.set('artist_name', artistName);
    } else {
        url.searchParams.set('q', trackName);
    }
    const response = await fetch(url, { headers: { 'User-Agent': 'MoniMod/1.0 (Discord music command)' } });
    if (!response.ok) {
        throw new TitanBotError('Lyrics unavailable', ErrorTypes.CONFIGURATION, 'The lyrics service is unavailable right now. Try again shortly.');
    }
    const matches = await response.json();
    const song = Array.isArray(matches) ? matches.find((item) => item.plainLyrics || item.syncedLyrics) : null;
    if (!song) {
        throw new TitanBotError('No lyrics', ErrorTypes.USER_INPUT, 'No lyrics were found for that track.');
    }
    const lyrics = song.plainLyrics || song.syncedLyrics.replace(/\[[^\]]+\]\s*/g, '');
    return successEmbed(`${song.trackName || trackName} — ${song.artistName || artistName || 'Lyrics'}`, lyrics.slice(0, 3900));
}

export async function recognizeAudio(attachment) {
    const apiToken = process.env.AUDD_API_TOKEN;
    if (!apiToken) {
        throw new TitanBotError('Shazam is not configured', ErrorTypes.CONFIGURATION, 'Set AUDD_API_TOKEN in Railway to enable /music shazam.');
    }
    if (!attachment?.url) {
        throw new TitanBotError('Audio required', ErrorTypes.USER_INPUT, 'Attach a short audio clip for recognition.');
    }
    const form = new FormData();
    form.set('api_token', apiToken);
    form.set('url', attachment.url);
    form.set('return', 'spotify');
    const response = await fetch('https://api.audd.io/', { method: 'POST', body: form });
    const data = await response.json();
    if (!response.ok || data.status !== 'success') {
        throw new TitanBotError('Recognition failed', ErrorTypes.CONFIGURATION, 'The audio recognition service could not identify that clip. Try another short audio attachment.');
    }
    const track = data.result;
    if (!track) {
        throw new TitanBotError('No match', ErrorTypes.USER_INPUT, 'No matching song was found in that clip.');
    }
    const title = track.title || 'Unknown track';
    const artist = track.artist || 'Unknown artist';
    return successEmbed('Audio Recognized', `**${title}** by **${artist}**${track.album ? `\nAlbum: ${track.album}` : ''}${track.spotify?.external_urls?.spotify ? `\n[Open on Spotify](${track.spotify.external_urls.spotify})` : ''}`);
}

export async function setAudioPreset(client, interaction, preset) {
    const player = getPlayer(client, interaction.guild.id);
    if (!player) {
        throw new TitanBotError('No player', ErrorTypes.USER_INPUT, 'Join a voice channel and start music before setting an audio preset.');
    }
    assertCanControl(interaction.member, player);
    if (typeof player.setFilters !== 'function') {
        throw new TitanBotError('Filters unavailable', ErrorTypes.CONFIGURATION, 'The current Lavalink player does not expose audio filters.');
    }
    await player.setFilters(PRESETS[preset]);
    getGuildMusicData(interaction.guild.id).audioPreset = preset;
    return successEmbed('Audio Preset Updated', preset === 'off' ? 'Audio filters are off.' : `Enabled the **${preset}** audio preset.`);
}

export function getMusicConfig(client, guildId) {
    const player = getPlayer(client, guildId);
    const data = getGuildMusicData(guildId);
    return successEmbed('Music Settings', [
        `Volume: **${data.volume}%**`,
        `Loop: **${data.loop}**`,
        `24/7: **${data.twentyFourSeven ? 'On' : 'Off'}**`,
        `Audio preset: **${data.audioPreset || 'off'}**`,
        `Queue: **${player?.queue?.length || 0}** track(s)`,
        `Jam host: ${data.jamHostId ? `<@${data.jamHostId}>` : '**None**'}`,
    ].join('\n'));
}

function normalizePlaylistName(name) {
    return String(name || '').trim().toLowerCase();
}

export async function managePlaylist(client, interaction, action, values = {}) {
    const key = playlistKey(interaction.guild.id, interaction.user.id);
    const playlists = await getFromDb(key, {});
    const name = normalizePlaylistName(values.name);
    const displayName = String(values.name || '').trim();

    if (action === 'list') {
        const entries = Object.entries(playlists);
        if (!entries.length) return successEmbed('Your Playlists', 'You have no saved playlists. Create one with **/music playlists create**.');
        return successEmbed('Your Playlists', entries.map(([itemName, items]) => `**${itemName}** — ${items.length} track(s)`).join('\n'));
    }

    if (action === 'create') {
        if (!name) throw new TitanBotError('Playlist name required', ErrorTypes.USER_INPUT, 'Enter a playlist name.');
        if (playlists[name]) throw new TitanBotError('Playlist exists', ErrorTypes.USER_INPUT, `A playlist named **${displayName}** already exists.`);
        playlists[name] = [];
        await setInDb(key, playlists);
        return successEmbed('Playlist Created', `Created **${displayName}**.`);
    }

    const tracks = playlists[name];
    if (!tracks) throw new TitanBotError('Playlist not found', ErrorTypes.USER_INPUT, `You do not have a playlist named **${displayName}**.`);
    if (action === 'add') {
        if (!values.query?.trim()) {
            throw new TitanBotError('Track required', ErrorTypes.USER_INPUT, 'Enter a song name or supported URL to add.');
        }
        if (tracks.length >= 50) throw new TitanBotError('Playlist full', ErrorTypes.USER_INPUT, 'Playlists can contain up to 50 tracks.');
        tracks.push(String(values.query).trim());
        await setInDb(key, playlists);
        return successEmbed('Track Saved', `Added **${values.query}** to **${displayName}**.`);
    }
    if (action === 'remove') {
        const index = Number(values.position) - 1;
        if (index < 0 || index >= tracks.length) throw new TitanBotError('Invalid position', ErrorTypes.USER_INPUT, `Choose a position from 1 to ${tracks.length}.`);
        const [removed] = tracks.splice(index, 1);
        await setInDb(key, playlists);
        return successEmbed('Track Removed', `Removed **${removed}** from **${displayName}**.`);
    }
    if (action === 'delete') {
        delete playlists[name];
        await setInDb(key, playlists);
        return successEmbed('Playlist Deleted', `Deleted **${displayName}**.`);
    }
    if (action === 'play') {
        if (!tracks.length) throw new TitanBotError('Empty playlist', ErrorTypes.USER_INPUT, `**${displayName}** has no tracks yet.`);
        let added = 0;
        for (const query of tracks) {
            await playQuery(client, interaction, query);
            added += 1;
        }
        return successEmbed('Playlist Playing', `Queued **${added}** track(s) from **${displayName}**.`);
    }
    throw new TitanBotError('Unknown playlist action', ErrorTypes.USER_INPUT, 'Choose a supported playlist action.');
}

export async function startLastFmJam(client, interaction, username) {
    const apiKey = process.env.LASTFM_API_KEY;
    if (!apiKey) {
        throw new TitanBotError('Last.fm is not configured', ErrorTypes.CONFIGURATION, 'Set LASTFM_API_KEY in Railway to enable Last.fm jams.');
    }
    const url = new URL('https://ws.audioscrobbler.com/2.0/');
    url.search = new URLSearchParams({ method: 'user.getrecenttracks', user: username, api_key: apiKey, format: 'json', limit: '10' }).toString();
    const response = await fetch(url);
    const data = await response.json();
    const recent = data?.recenttracks?.track;
    if (!response.ok || !Array.isArray(recent) || !recent.length) {
        throw new TitanBotError('No Last.fm tracks', ErrorTypes.USER_INPUT, 'No recent Last.fm tracks were found for that username.');
    }
    const guildData = getGuildMusicData(interaction.guild.id);
    guildData.jamHostId = interaction.user.id;
    guildData.jamLastFmUsername = username;
    let queued = 0;
    for (const item of recent) {
        const title = item?.name;
        const artist = item?.artist?.['#text'] || item?.artist?.name;
        if (!title || !artist) continue;
        try {
            await playQuery(client, interaction, `${artist} - ${title}`);
            queued += 1;
        } catch {
            // A single unavailable track should not cancel the rest of the jam.
        }
    }
    if (!queued) {
        guildData.jamHostId = null;
        guildData.jamLastFmUsername = null;
        throw new TitanBotError('No playable Last.fm tracks', ErrorTypes.USER_INPUT, 'The recent tracks were found, but none could be added to the music queue.');
    }
    return successEmbed('Last.fm Jam Started', `Queued **${queued}** recent tracks from [${username}](https://www.last.fm/user/${encodeURIComponent(username)}). Host: <@${interaction.user.id}>.`);
}

export function passJamHost(interaction, member) {
    const data = getGuildMusicData(interaction.guild.id);
    if (!data.jamHostId || data.jamHostId !== interaction.user.id) {
        throw new TitanBotError('Not jam host', ErrorTypes.PERMISSION, 'Only the current jam host can pass hosting.');
    }
    if (!member?.voice?.channel || member.voice.channel.id !== getPlayer(interaction.client, interaction.guild.id)?.voiceChannel) {
        throw new TitanBotError('Member not in music channel', ErrorTypes.USER_INPUT, 'Choose a member in the bot’s voice channel.');
    }
    data.jamHostId = member.id;
    return successEmbed('Jam Host Changed', `**${member.user.username}** is now hosting the jam.`);
}

export function endLastFmJam(interaction) {
    const data = getGuildMusicData(interaction.guild.id);
    if (!data.jamHostId) throw new TitanBotError('No active jam', ErrorTypes.USER_INPUT, 'There is no active Last.fm jam.');
    if (data.jamHostId !== interaction.user.id) {
        throw new TitanBotError('Not jam host', ErrorTypes.PERMISSION, 'Only the current jam host can end this jam.');
    }
    data.jamHostId = null;
    data.jamLastFmUsername = null;
    return successEmbed('Jam Ended', 'The Last.fm jam has ended. Tracks already in the queue will keep playing.');
}

export async function fastForwardTrack(client, interaction, seconds) {
    const player = getPlayer(client, interaction.guild.id);
    if (!player?.current) throw new TitanBotError('No track', ErrorTypes.USER_INPUT, 'Nothing is playing right now.');
    const targetSeconds = Math.floor((player.position || 0) / 1000) + seconds;
    await seekTrack(client, interaction, targetSeconds);
    return successEmbed('Fast Forwarded', `Moved playback forward by **${seconds}** second(s).`);
}

export async function rewindTrack(client, interaction, seconds) {
    const player = getPlayer(client, interaction.guild.id);
    if (!player?.current) throw new TitanBotError('No track', ErrorTypes.USER_INPUT, 'Nothing is playing right now.');
    const targetSeconds = Math.max(0, Math.floor((player.position || 0) / 1000) - seconds);
    await seekTrack(client, interaction, targetSeconds);
    return successEmbed('Rewound', `Moved playback back by **${seconds}** second(s).`);
}
