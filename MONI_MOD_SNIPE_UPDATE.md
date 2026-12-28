# Moni Mod Snipe Update

This update adds one slash command with two subcommands:

- `/snipe deleted` shows the latest deleted message in the current channel.
- `/snipe edited` shows the before and after text for the latest edited message in the current channel.

The command is restricted to members with **Manage Messages** and replies privately. It keeps the latest deleted message and latest edited message per channel in memory for up to 24 hours, capped at 1,000 channels per cache. Restarting the bot clears these snapshots. No database migration or new package is required.

After merging these files into the project, restart or redeploy the bot. Global slash-command updates may take a little while to appear in Discord.
