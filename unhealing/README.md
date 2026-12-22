# UNHEALING

*YOUR SERVER. OUR PROTECTION.* — TypeScript · discord.js 14 · PostgreSQL · Prisma. Everything is under one slash command, `/unhealing <group> <subcommand>`.

This lives in `unhealing/` next to the legacy TitanBot code; it shares nothing with it. Set Railway's **Root Directory** to `unhealing`.

## Command map

| Group | Subcommands |
|---|---|
| `security` | `status` `lockdown` `unlock` `trust` `incidents` `logchannel` `backup` `restore` |
| `mod` | `ban` `unban` `kick` `timeout` `untimeout` `warn` `warnings` `clearwarnings` `purge` `slowmode` `cases` |
| `welcome` | `setup` `goodbye` `disable` `autorole` `verification` `announce` `preview` |
| `giveaway` | `create` `end` `reroll` `cancel` `list` |
| `economy` | `balance` `daily` `work` `pay` `leaderboard` `history` `admin` |
| `casino` | `coinflip` `slots` `roulette` `blackjack` `odds` `history` `break` |
| `level` | `rank` `leaderboard` `reward` |
| `ticket` | `panel` `setup` `history` (open/claim/close are buttons) |
| `admin` | `dashboard` (select menu + toggle button) `set` (validated settings) `logs` |

## Text commands

`lowkey!` and `unhealing!` (case-insensitive) run the same commands as `/unhealing`, through the same handlers and permission checks: `lowkey! economy pay @user 100`, `unhealing! mod warn @user being rude`. `lowkey! help` lists every command with its usage. Positional arguments follow the slash option order; the last text option takes the rest of the line; use quotes or `name=value` otherwise. Private ("ephemeral") replies are sent by DM. `admin dashboard` is slash-only. Duplicate processing (e.g. two instances during a redeploy) is prevented by a database claim on each interaction/message ID.

**Announcements:** mention counts (@everyone, @here, roles, users) are never used by anti-spam or anti-raid detection.

## What it does and does not do

**Security.** Detects mass joins, message spam, repeated messages, denylisted / raw-IP / punycode links, mass channel and role deletion, mass bans/kicks, webhook creation bursts, unauthorized bot additions, and dangerous permission grants.
- Attribution comes from the audit log (target must match and entry must be < 8s old). **If no entry matches, the bot records a low-severity "unattributed" incident and takes no action against anyone.**
- Mass joins trigger a lockdown only; joiners are never punished for joining in a burst.
- Message-abuse actions apply to the message's own author (delete + 10 min timeout), skipping trusted users and members with Manage Messages.
- Anti-nuke responses (configurable `punishNukers`: none/strip/kick/ban) only run against attributed, untrusted actors below the bot in the role hierarchy. The owner, the bot and trusted users are never acted on.
- Backups snapshot roles and channels (every 6h, on join, or `/unhealing security backup`; last 10 kept). `restore` recreates what is missing. Recreated objects get **new IDs**; messages and member role assignments are not restored.
- The bot cannot act on anything above its own role. Keep the UNHEALING role high, with View Audit Log, Manage Roles/Channels/Webhooks, Kick/Ban, Moderate Members.

**Economy.** UNHEALING SHARDS are virtual with no cash value. Defaults: 500 start, 250 daily (24h), 50–150 work (1h). Change with `/unhealing admin set economy <key> <value>`.

**Casino** (free Shards, entertainment only). Published odds (`/unhealing casino odds`): coinflip 2× at 50%; slots 3 reels × 5 symbols: three of a kind 12× (4%), exactly two 1× (48%), none 0× (RTP 96%); European roulette single zero (RTP 97.3%); blackjack dealer stands on all 17s, natural pays 3:2, no splits/doubling. Multipliers include the stake. Randomness is `crypto.randomInt`. Limits: min/max bet, per-bet cooldown, daily wager cap, voluntary breaks (cannot be shortened).

**Integrity.** Every balance change runs in one PostgreSQL transaction holding a row lock on the wallet (`SELECT … FOR UPDATE`, two wallets locked in id order for transfers), writes a ledger row, and is bounds-checked (never negative, max 10^15). Cooldowns are checked under that lock, so concurrent or post-restart claims cannot duplicate. Blackjack is persisted; a payout happens only in the transaction that flips the game `ACTIVE → SETTLED`. A 3-minute timeout (scheduled task in the DB) auto-stands abandoned games. Giveaways end through an atomic `ACTIVE → ENDED` flip, entries have a composite primary key, rerolls exclude earlier winners. Scheduled tasks live in PostgreSQL and tasks interrupted by a crash are retried on boot.

## Setup

1. Discord Developer Portal → create application → Bot. Enable **Server Members Intent** and **Message Content Intent** (privileged; required for welcome/autorole, anti-nuke member events, leveling and spam detection).
2. Invite with scope `bot applications.commands` and permissions: Administrator is simplest; minimum is View Channels, Send Messages, Embed Links, Manage Roles, Manage Channels, Manage Webhooks (to delete abusive webhooks), Kick, Ban, Moderate Members, Manage Messages, View Audit Log.
3. Copy `.env.example` to `.env` and fill it in.

```bash
docker compose up -d          # local Postgres on :5433
npm install
npx prisma migrate deploy
npm run dev
npm test                      # 24 tests; DB tests skip if Postgres is not reachable
```

Set `DEV_GUILD_ID` for instant command updates while developing; without it commands register globally (can take up to an hour to appear).

## Environment variables

| Name | Required | Notes |
|---|---|---|
| `DISCORD_TOKEN` | yes | Never logged (logger redacts it and the DB URL) |
| `DISCORD_CLIENT_ID` | yes | `CLIENT_ID` accepted as an alias |
| `DATABASE_URL` | yes | Railway: `${{Postgres.DATABASE_URL}}` |
| `NODE_ENV` | yes | `production` |
| `DEV_GUILD_ID`, `LOG_LEVEL`, `PORT` | no | `PORT` is injected by Railway for the health check |

## Deploying on Railway

1. Add a **PostgreSQL** database to the project (template).
2. Create a service from this repo with **Root Directory = `unhealing`**. `railway.json` selects the Dockerfile, health check `/health`, restart policy `ALWAYS`.
3. Variables: `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `NODE_ENV=production`, `DATABASE_URL=${{Postgres.DATABASE_URL}}` (private network).
4. Deploy. `npm start` runs `prisma migrate deploy` then the bot. The bot waits (with backoff) for Postgres before connecting to Discord; `/health` returns 200 only when the gateway is ready **and** the database answers.

Resources and billing: a bot holds a permanent gateway connection, so the service must run continuously. That needs a paid Railway plan (trial credit and the free tier are limited and a service can be stopped when credit runs out). Expect roughly 150–300 MB RAM for the bot and a small Postgres volume; cost scales with the number of guilds. discord.js reconnects automatically, Railway restarts crashes, but no uptime is guaranteed (Discord or Railway outages, billing or account limits can interrupt it).

## Layout

```
prisma/            schema + migrations
src/config/        env validation, per-guild settings (zod)
src/casino/        pure game logic (unit tested)
src/services/      economy, casino, moderation, security, giveaway, leveling, community (welcome/tickets)
src/commands/      one module per command group
src/events/        gateway + interaction routing, rate limiting, error handling
src/jobs/          DB-backed scheduler (giveaway end, blackjack timeout, lockdown end, backups)
test/              unit + PostgreSQL integration tests
```

## Known limits

- Not verified against the live Discord API in development (no bot token available): gateway behaviour, audit-log timing and permission edge cases are covered by logic tests only.
- Spam / repeat / join counters are in memory (reset on restart); incidents, balances, games, giveaways and tasks are all in PostgreSQL.
- Ticket transcripts capture the last 100 messages as text.
- Rank "cards" are embeds with a progress bar, not images.

## Music restoration

The TypeScript bot has a separate Riffy 1.0.12 music service. Both `/unhealing music play query:...` and `/lowkey play query:...` use the same handlers. `unhealing!play song name`, `lowkey! play song name` and grouped text commands also work. The `/lowkey` compatibility command is music-only.

Music commands: `play`, `join`, `leave`, `pause`, `resume`, `skip`, `stop`, `queue`, `nowplaying`, `volume`, `loop`, `shuffle`, `seek`, `remove`, `move`, `clear`, `247`, `autoplay`. `queue` supports an optional page. `nowplaying` and track announcements include playback buttons. Only members in the bot's current voice channel may control its player. The queue is capped at 100 tracks and is held in memory; restarts lose sessions. Regular voice channels are supported; stage channels are not. The idle timeout is 30 seconds unless 24/7 mode is enabled. Stop/leave disconnect and clear the active session. Autoplay, track sources, audio delivery and node availability depend on Lavalink.

### Lavalink configuration

Existing Railway `LAVALINK_NODES` JSON or `LAVALINK_HOST`, `LAVALINK_PORT`, `LAVALINK_PASSWORD`, `LAVALINK_SECURE` variables take precedence. `LAVALINK_SEARCH_PLATFORM` defaults to the old bot's `ytmsearch`; `LAVALINK_REST_VERSION` defaults to `v4`. The previous bot's checked-in public node list is copied into the TypeScript build as fallback. These are third-party audio services with no guaranteed uptime; searches and voice-session connection details are sent to the selected music node. Use a trusted private node for better control. Set `LAVALINK_USE_LEGACY_NODES=false` to disable the public fallback; configure a private node instead. If no valid node is configured, the rest of UNHEALING still starts. Do not put private Lavalink passwords into GitHub. Song-name search follows the configured node's supported sources; arbitrary URLs and direct YouTube links are rejected (the old bot also blocked direct YouTube links). Spotify and SoundCloud links depend on the node's plugins. No additional database migration is needed.

### Deployment and smoke test

Keep Railway's existing source (`kok1nee/-unhealting`, branch `main`, root `/unhealing`) and `DATABASE_URL` unchanged. Give the bot Connect and Speak permission in a regular voice channel. Confirm `database ready`, `ready`, `commands registered`, and `music node connected` in runtime logs. Join a voice channel and try `/lowkey play` with a song name, `/unhealing music nowplaying`, `/unhealing music queue`, pause/resume/skip, and leave. Test `/unhealing security status` to verify the existing systems are unaffected. A working Lavalink node and live Discord credentials are required to test real audio. Do not run the bot locally with its production token.
