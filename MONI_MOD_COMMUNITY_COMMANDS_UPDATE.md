# Moni Mod Community Commands

This update adds the command families listed in Bleed's Community category. It keeps Moni Mod's own handlers and database keys.

## Commands included

- `/confess message [server]`
- `/confessions config`, `block`, `unblock`, `delete`, `author`, `reset`
- `/clownboard config`
- `/levels leaderboard view`, `rank`, `roles`, `config`, `sync`, `messages`, `cleanup`, `reset`, `setxp`, `setlevel`, `removexp`, `import`
- `/starboard config`
- `/giveaways start`, `end`, `cancel`, `reroll`, `menu`
- `/suggest create`, `reply`, `consider`, `reset`, `progress`, `deny`, `approve`, `config`
- `/birthday view`, `set`, `list`, `config` (keeps Moni Mod's existing `info`, `remove`, `next`, and `setchannel` commands too)
- `/tags use`, `add`, `random`, `search`, `remove`, `menu`
- `/bumpreminder config`

The config commands display the saved settings available to the bot. Confessions, suggestions, and tags use the existing database wrapper, so their records persist when PostgreSQL is connected. `/levels messages` stores and honors a per-member opt-out for level-up announcements. Giveaway lifecycle commands call Moni Mod's existing giveaway handlers.

## Permissions

Confession management and level administration require **Manage Server**. Suggestion replies and status changes require **Manage Messages**. Giveaway operations keep the permissions enforced by Moni Mod's existing handlers. Members can submit suggestions, post confessions, and add/use tags.

## Notes

The Community command set has 45 entries when subcommands are counted. The three `config` commands for Clownboard, Starboard, and Bump Reminder report the current saved settings; their corresponding automatic posting services are not configured by these commands.
