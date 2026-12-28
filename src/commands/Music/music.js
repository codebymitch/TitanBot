import { SlashCommandBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import {
    skipTrack,
    stopPlayback,
    pausePlayback,
    resumePlayback,
    shuffleQueue,
    setLoopMode,
    setVolume,
    seekTrack,
    removeFromQueue,
    moveInQueue,
    clearQueue,
    setTwentyFourSeven,
    leaveVoiceChannel,
    replyMusicSuccess,
    buildQueueReply,
    joinVoiceChannel,
} from '../../services/music/musicActions.js';
import {
    endLastFmJam,
    fastForwardTrack,
    getLyrics,
    getMusicConfig,
    managePlaylist,
    passJamHost,
    recognizeAudio,
    rewindTrack,
    searchMusic,
    setAudioPreset,
    startLastFmJam,
} from '../../services/music/musicExtras.js';
import { deferMusicCommand } from '../../services/music/prefixSupport.js';

export default {
    category: 'Music',
    data: new SlashCommandBuilder()
        .setName('music')
        .setDescription('Manage playback, queue, playlists, and music services')
        .addSubcommand((sub) => sub.setName('pause').setDescription('Pause playback'))
        .addSubcommand((sub) => sub.setName('resume').setDescription('Resume playback'))
        .addSubcommand((sub) => sub.setName('skip').setDescription('Skip the current track'))
        .addSubcommand((sub) => sub.setName('stop').setDescription('Stop playback and clear the queue'))
        .addSubcommand((sub) => sub.setName('shuffle').setDescription('Shuffle the queue'))
        .addSubcommand((sub) => sub
            .setName('loop')
            .setDescription('Set loop mode')
            .addStringOption((opt) => opt.setName('mode').setDescription('Loop mode').setRequired(true).addChoices(
                { name: 'Off', value: 'none' }, { name: 'Track', value: 'track' }, { name: 'Queue', value: 'queue' },
            )))
        .addSubcommand((sub) => sub
            .setName('volume')
            .setDescription('Set playback volume')
            .addIntegerOption((opt) => opt.setName('level').setDescription('Volume (0-100)').setRequired(true).setMinValue(0).setMaxValue(100)))
        .addSubcommand((sub) => sub
            .setName('seek')
            .setDescription('Seek to a position in the current track')
            .addIntegerOption((opt) => opt.setName('seconds').setDescription('Position in seconds').setRequired(true).setMinValue(0)))
        .addSubcommand((sub) => sub
            .setName('remove')
            .setDescription('Remove a track from the queue')
            .addIntegerOption((opt) => opt.setName('position').setDescription('Queue position').setRequired(true).setMinValue(1)))
        .addSubcommand((sub) => sub
            .setName('move')
            .setDescription('Move a track in the queue')
            .addIntegerOption((opt) => opt.setName('from').setDescription('Current position').setRequired(true).setMinValue(1))
            .addIntegerOption((opt) => opt.setName('to').setDescription('New position').setRequired(true).setMinValue(1)))
        .addSubcommand((sub) => sub.setName('clear').setDescription('Clear the queue'))
        .addSubcommand((sub) => sub.setName('leave').setDescription('Disconnect the bot from voice'))
        .addSubcommand((sub) => sub.setName('disconnect').setDescription('Disconnect and stop playing music'))
        .addSubcommand((sub) => sub.setName('connect').setDescription('Join your current voice channel'))
        .addSubcommand((sub) => sub
            .setName('247')
            .setDescription('Toggle 24/7 mode')
            .addBooleanOption((opt) => opt.setName('enabled').setDescription('Enable or disable 24/7 mode').setRequired(true)))
        .addSubcommand((sub) => sub.setName('config').setDescription('View the music settings for this server'))
        .addSubcommand((sub) => sub
            .setName('search')
            .setDescription('Search supported music sources for tracks')
            .addStringOption((opt) => opt.setName('query').setDescription('Song or artist to search').setRequired(true).setMaxLength(200)))
        .addSubcommand((sub) => sub
            .setName('preset')
            .setDescription('Turn an audio filter on or off')
            .addStringOption((opt) => opt.setName('name').setDescription('Audio preset').setRequired(true).addChoices(
                { name: 'Off', value: 'off' }, { name: 'Bass Boost', value: 'bassboost' },
                { name: 'Nightcore', value: 'nightcore' }, { name: 'Vaporwave', value: 'vaporwave' },
                { name: '8D', value: '8d' }, { name: 'Soft', value: 'soft' }, { name: 'Karaoke', value: 'karaoke' },
            )))
        .addSubcommand((sub) => sub
            .setName('lyrics')
            .setDescription('Show lyrics for a song or the current track')
            .addStringOption((opt) => opt.setName('query').setDescription('Optional song or artist name').setMaxLength(200)))
        .addSubcommand((sub) => sub
            .setName('shazam')
            .setDescription('Identify a song from an audio attachment')
            .addAttachmentOption((opt) => opt.setName('audio').setDescription('Short audio clip to identify').setRequired(true)))
        .addSubcommand((sub) => sub
            .setName('fastforward')
            .setDescription('Fast forward in the current track')
            .addIntegerOption((opt) => opt.setName('seconds').setDescription('Seconds to move forward').setRequired(true).setMinValue(1).setMaxValue(3600)))
        .addSubcommand((sub) => sub
            .setName('rewind')
            .setDescription('Rewind in the current track')
            .addIntegerOption((opt) => opt.setName('seconds').setDescription('Seconds to move back').setRequired(true).setMinValue(1).setMaxValue(3600)))
        .addSubcommand((sub) => sub
            .setName('playlists')
            .setDescription('View, play, and edit your saved playlists')
            .addStringOption((opt) => opt.setName('action').setDescription('Playlist action').setRequired(true).addChoices(
                { name: 'List', value: 'list' }, { name: 'Create', value: 'create' }, { name: 'Add track', value: 'add' },
                { name: 'Play', value: 'play' }, { name: 'Remove track', value: 'remove' }, { name: 'Delete', value: 'delete' },
            ))
            .addStringOption((opt) => opt.setName('name').setDescription('Playlist name').setMaxLength(40))
            .addStringOption((opt) => opt.setName('query').setDescription('Song name or supported URL (for Add track)').setMaxLength(200))
            .addIntegerOption((opt) => opt.setName('position').setDescription('Track number (for Remove track)').setMinValue(1)))
        .addSubcommand((sub) => sub
            .setName('jam')
            .setDescription('Start and manage a Last.fm listening jam')
            .addStringOption((opt) => opt.setName('action').setDescription('Jam action').setRequired(true).addChoices(
                { name: 'Start', value: 'start' }, { name: 'Pass host', value: 'pass' }, { name: 'End', value: 'end' },
            ))
            .addStringOption((opt) => opt.setName('username').setDescription('Last.fm username (for Start)').setMaxLength(80))
            .addUserOption((opt) => opt.setName('member').setDescription('New host (for Pass host)'))),

    async execute(interaction, config, client) {
        await deferMusicCommand(interaction);
        const subcommand = interaction.options.getSubcommand();
        let embed;

        switch (subcommand) {
            case 'pause': embed = await pausePlayback(client, interaction); break;
            case 'resume': embed = await resumePlayback(client, interaction); break;
            case 'skip': embed = await skipTrack(client, interaction); break;
            case 'stop': embed = await stopPlayback(client, interaction); break;
            case 'shuffle': embed = await shuffleQueue(client, interaction); break;
            case 'loop': embed = await setLoopMode(client, interaction, interaction.options.getString('mode', true)); break;
            case 'volume': embed = await setVolume(client, interaction, interaction.options.getInteger('level', true)); break;
            case 'seek': embed = await seekTrack(client, interaction, interaction.options.getInteger('seconds', true)); break;
            case 'remove': embed = await removeFromQueue(client, interaction, interaction.options.getInteger('position', true)); break;
            case 'move': embed = await moveInQueue(client, interaction, interaction.options.getInteger('from', true), interaction.options.getInteger('to', true)); break;
            case 'clear': embed = await clearQueue(client, interaction); break;
            case 'leave':
            case 'disconnect': embed = await leaveVoiceChannel(client, interaction); break;
            case 'connect': embed = await joinVoiceChannel(client, interaction); break;
            case '247': embed = await setTwentyFourSeven(client, interaction, interaction.options.getBoolean('enabled', true)); break;
            case 'config': embed = getMusicConfig(client, interaction.guild.id); break;
            case 'search': embed = await searchMusic(client, interaction, interaction.options.getString('query', true)); break;
            case 'preset': embed = await setAudioPreset(client, interaction, interaction.options.getString('name', true)); break;
            case 'lyrics': embed = await getLyrics(client, interaction, interaction.options.getString('query')); break;
            case 'shazam': embed = await recognizeAudio(interaction.options.getAttachment('audio', true)); break;
            case 'fastforward': embed = await fastForwardTrack(client, interaction, interaction.options.getInteger('seconds', true)); break;
            case 'rewind': embed = await rewindTrack(client, interaction, interaction.options.getInteger('seconds', true)); break;
            case 'playlists':
                embed = await managePlaylist(client, interaction, interaction.options.getString('action', true), {
                    name: interaction.options.getString('name'),
                    query: interaction.options.getString('query'),
                    position: interaction.options.getInteger('position'),
                });
                break;
            case 'jam': {
                const action = interaction.options.getString('action', true);
                if (action === 'start') {
                    const username = interaction.options.getString('username');
                    if (!username) throw new Error('Enter a Last.fm username to start a jam.');
                    embed = await startLastFmJam(client, interaction, username);
                } else if (action === 'pass') {
                    const user = interaction.options.getUser('member');
                    if (!user) throw new Error('Choose a member to pass hosting to.');
                    const member = await interaction.guild.members.fetch(user.id);
                    embed = passJamHost(interaction, member);
                } else {
                    embed = endLastFmJam(interaction);
                }
                break;
            }
            default:
                await InteractionHelper.safeEditReply(interaction, { content: 'Unknown music command.' });
                return;
        }

        if (embed) await replyMusicSuccess(interaction, embed);
    },
};
