# Moni Mod Music Commands

## New commands

### `/music`

- `/music config` shows this server's music settings.
- `/music search query` searches Lavalink's configured sources.
- `/music playlists action` supports `list`, `create`, `add`, `play`, `remove`, and `delete`. Use `name`, `query`, or `position` when the selected action needs them.
- `/music jam action` supports `start`, `pass`, and `end`. Start takes a Last.fm `username`; pass takes a `member`.
- `/music preset name` supports off, bass boost, nightcore, vaporwave, 8D, soft, and karaoke.
- `/music lyrics query` looks up lyrics. Leave `query` blank to use the current track.
- `/music shazam audio` identifies the song in an attached audio clip.
- `/music fastforward seconds` and `/music rewind seconds` move the current player position.
- `/music connect` joins your current voice channel. This replaces the standalone `/join` command so the bot remains within Discord's 100 global chat-input command limit.
- Existing playback, loop, volume, queue edit, stop, and 24/7 controls remain available under `/music`. `/queue`, `/play`, and `/nowplaying` remain available as before.

### `/spotify`

`/spotify` includes device-list, device-transfer, search, login, logout, next, previous, pause, resume, repeat, shuffle, seek, volume, queue, play, like, unlike, vc, topartists, and toptracks.

Spotify playback controls act on the linked user's Spotify account. `/spotify vc` sends the currently playing Spotify track to Moni Mod's Discord voice player.

## Railway setup

Add these variables to the Moni Mod service in Railway:

| Variable | Required for | Value |
| --- | --- | --- |
| `SPOTIFY_CLIENT_ID` | `/spotify` | Spotify Developer app client ID |
| `SPOTIFY_CLIENT_SECRET` | `/spotify` | Spotify Developer app client secret |
| `SPOTIFY_REDIRECT_URI` | `/spotify login` | `https://YOUR-RAILWAY-DOMAIN/oauth/spotify/callback` |
| `LASTFM_API_KEY` | `/music jam` | Last.fm API key |
| `AUDD_API_TOKEN` | `/music shazam` | AudD API token |

Register the exact value of `SPOTIFY_REDIRECT_URI` in the Spotify Developer app's redirect URI list. The Spotify account must authorize the scopes shown by the login page. Playback control may require Spotify Premium and an active Spotify device.

Saved playlists use Moni Mod's database storage. If PostgreSQL is unavailable and the bot falls back to memory storage, saved playlists reset when the service restarts.
