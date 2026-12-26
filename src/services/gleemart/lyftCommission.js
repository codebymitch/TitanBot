import { LedgerError, locked, mutate, requireThat } from './commissionLedger.js';
import { publish } from './commissions.js';

// Called inside updateState's per-guild mutex. Recheck the current ticket, not the earlier button snapshot.
export function markBooked(ticket, actor) {
  if (
    ticket?.status !== 'payment_confirmed' ||
    !ticket.paymentConfirmedAt ||
    ticket.bookedAt ||
    !ticket.quote?.ok ||
    !Number.isFinite(ticket.quote.amount) ||
    !Number.isFinite(ticket.quote.total)
  ) {
    return null;
  }
  ticket.status = 'awaiting_vouch';
  ticket.bookedAt = new Date().toISOString();
  ticket.bookedBy = actor;
  return ticket;
}

export async function recordBookedLyft(i, pool, ticket) {
  const ref = 'LYFT-' + i.channelId;
  let saved;
  try {
    const { guild, user } = i;
    requireThat(
      ticket.status === 'awaiting_vouch' &&
        ticket.bookedAt &&
        ticket.bookedBy === user.id &&
        ticket.paymentConfirmedAt &&
        ticket.quote?.ok,
      'Missing paid booking.',
    );
    saved = await locked(pool, guild.id, async (db) => {
      const {
        rows: [config],
      } = await db.query('SELECT channel,staff_role FROM gm_commission_settings WHERE guild=$1', [guild.id]);
      requireThat(config, 'Owner must run /commission setup.');
      const owner = user.id === guild.ownerId;
      const isStaff = config.staff_role !== guild.id && i.member?.roles?.cache?.has(config.staff_role);
      requireThat(owner || isStaff, 'Check the commission staff role.');
      const {
        rows: [prior],
      } = await db.query('SELECT * FROM gm_commissions WHERE guild=$1 AND reference=$2', [guild.id, ref]);
      if (prior) {
        requireThat(
          prior.service === 'lyft' && prior.staff === user.id,
          'Reference already assigned. Check history.',
        );
        return prior;
      }
      return mutate(db, {
        guild: guild.id,
        channel: config.channel,
        actor: user.id,
        staff: user.id,
        owner,
        isStaff,
        action: 'record',
        service: 'lyft',
        reference: ref,
        original: String(ticket.quote.amount),
        customer: String(ticket.quote.total),
      });
    });
    await publish(pool, guild, saved.id);
    return 'Commission logged • ' + ref + ' • $' + (saved.due / 100).toFixed(2);
  } catch (error) {
    console.warn('Lyft commission needs review', ref, error.code || error.name);
    if (saved) return 'Commission saved. Owner can retry delivery with /commission setup.';
    const detail = error instanceof LedgerError ? error.message : 'Check history before recording manually.';
    return 'Commission needs review • ' + ref + ' • ' + detail;
  }
}
