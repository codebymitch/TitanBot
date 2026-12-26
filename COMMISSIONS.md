# Staff commissions

Merge and deploy the bot with its existing persistent PostgreSQL database. The shared tableStatements run on startup with auto-create enabled. The existing migration path also reads these definitions. No new secrets or ticket hooks are required.

1. Run `/staffrules setup` with Manage Channels to refresh the posted rules.
2. As server owner, run `/commission setup role:@Staff` with the actual staff role. Omitting the role reuses the saved role or the ticket staff role. Setup configures 💰・commission-logs under Staff (also recognizes 🔒 STAFF), replacing that channel's overwrites. The bot needs channel and overwrite management, view, message history and send permissions. Staff can see all notifications. Keep this role restricted.
3. Paid Uber Eats tickets now record automatically when staff submit tracking through Order Placed. The responsible staff member is the submitter. The reference is `UE-<ticket channel ID>`. Closing a ticket alone never charges a fee. Lyft records automatically at Ride Booked after payment confirmation. For a missed authorized entry, check history first, then enter its stable reference exactly once. Example for a staff member recording their own order — `/commission record service:Uber Eats reference:UE-123 original:50.01 customer:27.00`. The owner can add `staff:@Member`. Use dollars without currency symbols. References are case-insensitive and unique across services in a server. Prefix with service if necessary. Recording time is the transaction date. There is no historical backfill or external payment validation.
4. Confirm only after independently receiving payment. The server owner clicks **Commission Fee Confirmed** on that entry. This records settlement without moving money. Each message shows the balance as of its last update.
5. Staff use `/commission balance` and `/commission history`. Owner history covers everyone unless filtered by staff. Owner reports include `/commission staff staff:@Member`, `/commission leaderboard` and `/commission summary`. History and leaderboard accept a page number.
6. Owner corrections apply to one unpaid reference. Example — `/commission adjust reference:UE-123 delta:-1.50 reason:Approved correction`. Positive deltas increase the fee. Zeroing a fee clears it without counting a payment. Paid records are immutable. Each separate adjustment command is a new intentional correction. Check history before resubmitting.
7. If Discord delivery fails, rerun setup to retry up to 20 pending messages per run. The database is authoritative. Delivery can repeat after an extended outage if Discord accepted a message before its ID was saved. Only the stored message and current amount can settle the entry.

## Local verification

Run `node --test tests/commission.test.js` for the fast checks. For the file-backed PostgreSQL test, install the optional test dependency with `npm install --no-save --package-lock=false @electric-sql/pglite@0.6.3`, then run `COMMISSION_PGLITE=1 node --test tests/commission.test.js`. The test simulates a failed Discord send and intentionally logs one error. It uses a temporary database and mocked Discord interactions.

In a staging guild, verify staff visibility, both mentions, owner-only settlement, and receipt editing. Check that existing ticket commands still open and close tickets before production rollout.

## Automatic Lyft fees

After staff confirm payment, Ride Booked records the original ride quote and discounted customer total for the staff member who books it. Use the same staff role for commission setup. The staff member also needs existing Lyft ticket permissions. The ledger uses LYFT- followed by the ticket channel ID. Closing the channel alone creates no fee. If the private response reports a pending message, rerun setup. For a missing entry verify history first, then use the same reference for manual recovery. No backfill.

Run the Lyft tests with COMMISSION_PGLITE=1 node --test tests/lyftCommission.test.js after installing the optional test dependency above.
