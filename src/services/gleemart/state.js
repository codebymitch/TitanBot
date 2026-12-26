import { Mutex } from '../../utils/mutex.js';

// Own storage keys; the ticket DB/config records are never read or written here.
const key = (guildId) => `gleemart:${guildId}:state`;
const fresh = () => ({ channels: {}, roles: {}, status: 'open', vip: {}, vipRequests: {}, lyftTickets: {} });

export async function getState(client, guildId) {
  const s = (await client.db.get(key(guildId))) || {};
  return { ...fresh(), ...s };
}

/** Read-modify-write under a per-guild lock. `fn` mutates and may return a value. */
export function updateState(client, guildId, fn) {
  return Mutex.runExclusive(key(guildId), async () => {
    const s = await getState(client, guildId);
    const out = await fn(s);
    await client.db.set(key(guildId), s);
    return out;
  });
}
