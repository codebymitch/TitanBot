# Expanded Moni Mod ticket commands

This update maps the remaining Bleed-style ticket workflows onto Moni Mod's existing `/ticket` command. It keeps the current single ticket panel design and adds:

- `/ticket closerequest`: send the ticket creator approve or keep-open buttons; the request expires after 24 hours.
- `/ticket delete` and `/ticket reason`: schedule transcript-backed deletion and update the stored action reason.
- `/ticket allow`, `/ticket deny`, and `/ticket access list|set`: manage member or role channel overrides.
- `/ticket list` and `/ticket stats`: review ticket records and server or staff totals.
- `/ticket menu` and `/ticket resend`: open the dashboard or repost the configured panel.
- `/ticket forms add|list|remove`: configure up to four extra ticket intake questions.
- `/ticket blacklist add|remove|list`: block members and roles from opening tickets.
- `/ticket profile set|clear|view` and `/ticket profiles list|remove`: manage staff claim profiles.

Existing `/claim` and `/close` commands cover the corresponding ticket claim and close actions. The commands use Moni Mod's existing ticket records and guild configuration; no database migration or package is required.
