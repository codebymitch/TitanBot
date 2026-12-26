import { locked, requireThat } from './commissionLedger.js';

export async function referral(pool, guild, { actor, owner, action, user, customer, reference, dollars, verified }) {
  requireThat(owner && actor === owner, 'Only the server owner can manage referral credits.');
  requireThat(user && !user.bot, 'Select a real member.');
  const ref = reference?.trim().toLowerCase();
  if (action !== 'balance') requireThat(/^[a-z0-9_-]{1,80}$/.test(ref || ''), 'Use an order ID with letters, numbers, underscores or dashes.');
  return locked(pool, guild, async db => {
    await db.query(`CREATE TABLE IF NOT EXISTS gm_referrals (
      guild text NOT NULL, member_id text NOT NULL, customer text, reference text NOT NULL,
      amount integer NOT NULL, actor text NOT NULL, recorded_at timestamptz DEFAULT now(),
      reversed_by text, reversed_at timestamptz,
      PRIMARY KEY(guild,reference), UNIQUE(guild,customer),
      CHECK ((customer IS NULL AND amount < 0) OR (customer IS NOT NULL AND customer <> member_id AND amount = 1))
    )`);
    const balance = async () => Number((await db.query(
      'SELECT coalesce(sum(amount),0) AS total FROM gm_referrals WHERE guild=$1 AND member_id=$2 AND reversed_at IS NULL',
      [guild,user.id])).rows[0].total);
    if (action === 'balance') return balance();
    if (action === 'reverse') {
      const result = await db.query(
        'UPDATE gm_referrals SET reversed_by=$4,reversed_at=now() WHERE guild=$1 AND member_id=$2 AND reference=$3 AND reversed_at IS NULL RETURNING reference',
        [guild,user.id,ref,actor]);
      requireThat(result.rows.length, 'No matching active entry.');
    } else {
      requireThat(verified === true, 'Verify eligibility before recording.');
      const award = action === 'award';
      if (award) requireThat(customer?.id && !customer.bot && customer.id !== user.id, 'Select a different real customer.');
      else requireThat(action === 'redeem-uber' && Number.isSafeInteger(dollars) && dollars > 0 && dollars <= await balance(), 'Invalid redemption or insufficient credit.');
      const result = await db.query(
        'INSERT INTO gm_referrals(guild,member_id,customer,reference,amount,actor) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING reference',
        [guild,user.id,award ? customer.id : null,ref,award ? 1 : -dollars,actor]);
      requireThat(result.rows.length, 'Customer or order already recorded.');
    }
    return balance();
  });
}
