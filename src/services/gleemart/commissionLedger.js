export class LedgerError extends Error {}
export function requireThat(ok, message) {
  if (!ok) throw new LedgerError(message);
}

export function cents(value, signed = false) {
  requireThat(
    typeof value === 'string' && /^-?\d{1,7}(\.\d{1,2})?$/.test(value) && (signed || !value.startsWith('-')),
    'Enter dollars and up to two decimal places.',
  );
  const [whole, part = ''] = value.replace('-', '').split('.');
  return (value.startsWith('-') ? -1 : 1) * (Number(whole) * 100 + Number(part.padEnd(2, '0')));
}

export function rate(service, original) {
  requireThat(Number.isSafeInteger(original), 'Invalid amount.');
  if (service === 'uber') {
    requireThat(original >= 3000, 'Uber Eats minimum is $30.');
    return original <= 5000 ? 500 : 800;
  }
  requireThat(service === 'lyft' && original >= 1500, 'Lyft minimum is $15.');
  return original < 2500 ? 150 : original < 4000 ? 300 : 500;
}

export function authorize(action, owner, staff, self) {
  const personal = ['balance', 'history', 'record'].includes(action) && self;
  requireThat(
    owner || (staff && personal),
    'Only the server owner or authorized staff for their own entries can do that.',
  );
}

// Serialize mutations per guild. Always derive balances from open entries.
export async function locked(pool, guild, fn) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['glee-commission:' + guild]);
    const result = await fn(db);
    await db.query('COMMIT');
    return result;
  } catch (e) {
    await db.query('ROLLBACK');
    if (e.code === '23505') throw new LedgerError('Duplicate reference or correction. Nothing changed.');
    throw e;
  } finally {
    db.release();
  }
}

export async function balance(db, guild, staff) {
  const { rows } = await db.query(
    'SELECT COALESCE(sum(due),0) AS total FROM gm_commissions WHERE guild=$1 AND staff=$2 AND paid_at IS NULL',
    [guild, staff],
  );
  return rows[0].total;
}

export function reference(raw) {
  const ref = raw.trim().toUpperCase();
  requireThat(
    /^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(ref),
    'Use a unique order reference of 1–64 letters, digits, dots, underscores or dashes.',
  );
  return ref;
}

export async function mutate(db, x) {
  const { guild, actor, action, owner, staff, channel } = x;
  authorize(action, owner, x.isStaff, actor === staff);
  let row;
  if (action === 'record') {
    const original = cents(x.original),
      customer = cents(x.customer);
    const fee = rate(x.service, original);
    requireThat(customer <= original, 'Customer total exceeds original total.');
    const result = await db.query(
      `INSERT INTO gm_commissions
      (guild,staff,reference,service,original,customer,fee,due,recorded_by,channel)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9) RETURNING *`,
      [guild, staff, reference(x.reference), x.service, original, customer, fee, actor, channel],
    );
    row = result.rows[0];
  } else if (action === 'adjust') {
    const delta = cents(x.delta, true);
    requireThat(delta && x.reason.trim(), 'Provide a nonzero correction and a reason.');
    const result = await db.query(
      `UPDATE gm_commissions SET due=due+$3, dirty=true
      WHERE guild=$1 AND reference=$2 AND paid_at IS NULL AND due+$3 BETWEEN 0 AND 999999999 RETURNING *`,
      [guild, reference(x.reference), delta],
    );
    row = result.rows[0];
    requireThat(
      row,
      'Check the reference, unpaid status and resulting amount. Negative balances are forbidden.',
    );
    await db.query(
      'INSERT INTO gm_commission_adjustments(request,entry,delta,reason,actor) VALUES ($1,$2,$3,$4,$5)',
      [x.request, row.id, delta, x.reason.trim(), actor],
    );
  } else {
    requireThat(action === 'settle', 'Unknown action.');
    const result = await db.query(
      `UPDATE gm_commissions SET paid_by=$5, paid_at=clock_timestamp(), dirty=true
      WHERE guild=$1 AND id=$2 AND channel=$3 AND message=$4 AND paid_at IS NULL AND due=$6 AND due>0 RETURNING *`,
      [guild, x.id, channel, x.message, actor, x.expected],
    );
    row = result.rows[0];
    requireThat(row, 'Already paid, corrected or invalid. Check the latest notification.');
  }
  return row;
}
