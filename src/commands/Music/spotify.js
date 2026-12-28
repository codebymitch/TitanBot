import { SlashCommandBuilder } from 'discord.js';
import { successEmbed } from '../../utils/embeds.js';
import { playQuery, replyMusicSuccess } from '../../services/music/musicActions.js';
import { deferMusicCommand } from '../../services/music/prefixSupport.js';
import {
    beginSpotifyLink,
    searchSpotifyTracks,
    spotifyCurrentTrack,
    spotifyDeviceList,
    spotifyLikeCurrent,
    spotifyPlaybackAction,
    spotifyRequest,
    spotifyTopList,
    spotifyTransferDevice,
    unlinkSpotify,
} from '../../services/music/spotifyService.js';

function trackLine(track, index) {
    const artist = track.artists?.map((entry) => entry.name).join(', ') || 'Unknown artist';
    return `${index + 1}. **${track.name}** — ${artist}`;
}

export default {
    category: 'Music',
    data: new SlashCommandBuilder()
        .setName('spotify')
        .setDescription('Link Spotify and control your Spotify account')
        .addSubcommand((sub) => sub.setName('device-list').setDescription('List devices connected to your Spotify account'))
        .addSubcommand((sub) => sub.setName('device-transfer').setDescription('Change your active Spotify device')
            .addStringOption((opt) => opt.setName('device_id').setDescription('Device ID from /spotify device-list').setRequired(true).setMaxLength(100)))
        .addSubcommand((sub) => sub.setName('search').setDescription('Find a track on Spotify')
            .addStringOption((opt) => opt.setName('query').setDescription('Song or artist to search').setRequired(true).setMaxLength(200)))
        .addSubcommand((sub) => sub.setName('login').setDescription('Link your Spotify account'))
        .addSubcommand((sub) => sub.setName('logout').setDescription('Disconnect your Spotify account'))
        .addSubcommand((sub) => sub.setName('next').setDescription('Skip to the next Spotify song'))
        .addSubcommand((sub) => sub.setName('previous').setDescription('Skip to the previous Spotify song'))
        .addSubcommand((sub) => sub.setName('pause').setDescription('Pause Spotify playback'))
        .addSubcommand((sub) => sub.setName('resume').setDescription('Resume Spotify playback'))
        .addSubcommand((sub) => sub.setName('repeat').setDescription('Toggle repeat for the current Spotify track'))
        .addSubcommand((sub) => sub.setName('shuffle').setDescription('Toggle Spotify playback shuffle'))
        .addSubcommand((sub) => sub.setName('seek').setDescription('Seek in the current Spotify song')
            .addIntegerOption((opt) => opt.setName('seconds').setDescription('Position in seconds').setRequired(true).setMinValue(0).setMaxValue(86400)))
        .addSubcommand((sub) => sub.setName('volume').setDescription('Set Spotify playback volume')
            .addIntegerOption((opt) => opt.setName('level').setDescription('Volume (0-100)').setRequired(true).setMinValue(0).setMaxValue(100)))
        .addSubcommand((sub) => sub.setName('queue').setDescription('Add a song to your Spotify queue')
            .addStringOption((opt) => opt.setName('query').setDescription('Song name or Spotify track link').setRequired(true).setMaxLength(200)))
        .addSubcommand((sub) => sub.setName('play').setDescription('Immediately play a song on Spotify')
            .addStringOption((opt) => opt.setName('query').setDescription('Song name or Spotify track link').setRequired(true).setMaxLength(200)))
        .addSubcommand((sub) => sub.setName('like').setDescription('Like the currently playing Spotify song'))
        .addSubcommand((sub) => sub.setName('unlike').setDescription('Unlike the currently playing Spotify song'))
        .addSubcommand((sub) => sub.setName('vc').setDescription('Play your current Spotify song in a voice channel'))
        .addSubcommand((sub) => sub.setName('topartists').setDescription('Show your top Spotify artists')
            .addStringOption((opt) => opt.setName('timeframe').setDescription('Time range').setRequired(true).addChoices(
                { name: 'Last 4 weeks', value: 'short_term' }, { name: 'Last 6 months', value: 'medium_term' }, { name: 'All time', value: 'long_term' },
            )))
        .addSubcommand((sub) => sub.setName('toptracks').setDescription('Show your top Spotify tracks')
            .addStringOption((opt) => opt.setName('timeframe').setDescription('Time range').setRequired(true).addChoices(
                { name: 'Last 4 weeks', value: 'short_term' }, { name: 'Last 6 months', value: 'medium_term' }, { name: 'All time', value: 'long_term' },
            ))),

    async execute(interaction, config, client) {
        await deferMusicCommand(interaction);
        const command = interaction.options.getSubcommand();
        const userId = interaction.user.id;
        let embed;

        if (command === 'login') {
            const url = beginSpotifyLink(userId);
            embed = successEmbed('Link Spotify', `[Connect your Spotify account](${url})\nThis link expires after 10 minutes. Spotify playback controls require an active Spotify device; playback control may require Premium.`);
        } else if (command === 'logout') {
            await unlinkSpotify(userId);
            embed = successEmbed('Spotify Disconnected', 'Your Spotify account has been unlinked from Moni Mod.');
        } else if (command === 'device-list') {
            const data = await spotifyDeviceList(userId);
            const devices = data?.devices || [];
            embed = successEmbed('Spotify Devices', devices.length
                ? devices.map((device) => `**${device.name}** — ${device.type}${device.is_active ? ' (active)' : ''}\nID: ${device.id}`).join('\n\n')
                : 'No Spotify devices are available. Open Spotify on a device first.');
        } else if (command === 'device-transfer') {
            const deviceId = interaction.options.getString('device_id', true);
            await spotifyTransferDevice(userId, deviceId);
            embed = successEmbed('Spotify Device Changed', `Playback was transferred to device ${deviceId}.`);
        } else if (command === 'search') {
            const tracks = await searchSpotifyTracks(userId, interaction.options.getString('query', true));
            embed = successEmbed('Spotify Search', tracks.length ? tracks.map(trackLine).join('\n') : 'No Spotify tracks matched that search.');
        } else if (command === 'repeat') {
            const state = await spotifyRequest(userId, 'GET', '/me/player');
            const mode = state?.repeat_state === 'track' ? 'off' : 'track';
            await spotifyPlaybackAction(userId, 'repeat', mode);
            embed = successEmbed('Spotify Repeat Updated', `Track repeat is **${mode === 'track' ? 'on' : 'off'}**.`);
        } else if (command === 'shuffle') {
            const state = await spotifyRequest(userId, 'GET', '/me/player');
            const enabled = !state?.shuffle_state;
            await spotifyPlaybackAction(userId, 'shuffle', enabled);
            embed = successEmbed('Spotify Shuffle Updated', `Shuffle is **${enabled ? 'on' : 'off'}**.`);
        } else if (command === 'like' || command === 'unlike') {
            await spotifyLikeCurrent(userId, command === 'like');
            embed = successEmbed(command === 'like' ? 'Song Liked' : 'Song Unliked', 'Updated your Spotify library for the current song.');
        } else if (command === 'topartists' || command === 'toptracks') {
            const timeframe = interaction.options.getString('timeframe', true);
            const data = await spotifyTopList(userId, command === 'topartists' ? 'artists' : 'tracks', timeframe);
            const items = data?.items || [];
            const lines = items.map((item, index) => command === 'topartists' ? `${index + 1}. **${item.name}**` : trackLine(item, index));
            embed = successEmbed(command === 'topartists' ? 'Your Top Spotify Artists' : 'Your Top Spotify Tracks', lines.join('\n') || 'Spotify has no listening history for that time range.');
        } else if (command === 'vc') {
            const current = await spotifyCurrentTrack(userId);
            if (!current?.item) {
                embed = successEmbed('Spotify Is Not Playing', 'Start a song in Spotify first, then run this command again.');
            } else {
                const artists = current.item.artists?.map((artist) => artist.name).join(', ') || '';
                const result = await playQuery(client, interaction, `${artists} - ${current.item.name}`);
                embed = result.embed;
            }
        } else {
            const value = command === 'seek'
                ? interaction.options.getInteger('seconds', true)
                : command === 'volume'
                    ? interaction.options.getInteger('level', true)
                    : ['queue', 'play'].includes(command)
                        ? interaction.options.getString('query', true)
                        : undefined;
            await spotifyPlaybackAction(userId, command, value);
            embed = successEmbed('Spotify Updated', `${command[0].toUpperCase()}${command.slice(1)} completed on your Spotify account.`);
        }

        await replyMusicSuccess(interaction, embed);
    },
};
