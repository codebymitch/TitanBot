# Moni Mod Music Commands

## New commands

### `/music`

- `/music config` shows this server's music settings.
- `/music search query` searches Lavalink's configured sources.
- `/music playlists action` supports `list`, `create`, `add`, `play`, `remove`, and `delete`. Use `name`, `query`, or `position` when the selected action needs them.
- `/music preset name` supports off, bass boost, nightcore, vaporwave, 8D, soft, and karaoke.
- `/music lyrics query` looks up lyrics. Leave `query` blank to use the current track.
- `/music fastforward seconds` and `/music rewind seconds` move the current player position.
- `/music connect` joins your current voice channel. This replaces the standalone `/join` command so the bot remains within Discord's 100 global chat-input command limit.
- Existing playback, loop, volume, queue edit, stop, and 24/7 controls remain available under `/music`. `/queue`, `/play`, and `/nowplaying` remain available as before.

## Persistence

Saved playlists use Moni Mod's database storage. If PostgreSQL is unavailable and the bot falls back to memory storage, saved playlists reset when the service restarts.
