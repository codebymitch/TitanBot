import test from 'node:test';
import assert from 'node:assert/strict';
const { PGlite } = await import('@electric-sql/pglite').catch(() => ({}));
import { referral } from '../src/services/gleemart/referrals.js';

test('owner verified awards, duplicates, redemption and refund', { skip: !PGlite }, async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const pool = { connect: async () => ({ query: sqlQuery, release() {} }) };
  function sqlQuery(sql, params) { return db.query(sql, params); }
  const run = opts => referral(pool, 'guild', { actor:'a', owner:'a', user:{id:'u'}, action:'award',
    reference:'first', customer:{id:'c'}, verified:true, ...opts });
  await assert.rejects(run({actor:'b'}), /owner/);
  await assert.rejects(run({verified:false}), /Verify/);
  await assert.rejects(run({customer:{id:'u'}}), /different/);
  assert.equal(await run({}), 1);
  await assert.rejects(run({reference:'another'}), /already/);
  await assert.rejects(run({customer:{id:'d'}}), /already/);
  assert.equal(await run({customer:{id:'d'},reference:'second'}), 2);
  await assert.rejects(run({action:'lyft',reference:'ride',dollars:1}), /Invalid/);
  assert.equal(await run({action:'redeem-uber',reference:'food',dollars:1}), 1);
  assert.equal(await run({action:'reverse'}), 0);
  await assert.rejects(run({action:'reverse'}), /No matching/);
  await assert.rejects(run({action:'redeem-uber',reference:'extra',dollars:1}), /insufficient/);
  assert.equal(await run({action:'balance'}), 0);
});
