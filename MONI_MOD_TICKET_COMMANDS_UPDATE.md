# Ticket management commands

This update expands the existing `/ticket` command without adding a new top-level command.

- `/ticket reopen` and `/ticket unclaim` use the existing ticket lifecycle service.
- `/ticket add` and `/ticket remove` manage a member's direct channel access. The creator cannot be removed.
- `/ticket rename` changes the current ticket channel name.
- `/ticket move` moves the ticket to a selected category while keeping its current permission overwrites.
- `/ticket transcript` sends the requester a private HTML transcript.
- `/ticket notes add`, `/ticket notes list`, and `/ticket notes remove` store private notes in the ticket's existing JSON data.

Ticket-level actions require Manage Channels or the configured Ticket Staff Role. Setup and dashboard still require Manage Channels. No database migration or new package is required.
