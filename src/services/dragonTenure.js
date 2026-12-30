import { PermissionFlagsBits } from 'discord.js';
import { logger } from '../utils/logger.js';
export const ranks = [
 ['1492219451054096554','1507929401310842954',0],
 ['1495568844515966996','1507929465198743673',1],
 ['1492217600879624353','1507928604154003456',2],
 ['1492224262810112010','1507928604154003456',4],
 ['1495576457617870969','1507928604154003456',8],
];
const protectedIds = ['1492225496107450468','1507927781923749910'];
const ids = [...new Set(ranks.flatMap(r => r.slice(0,2)))];
let running = false;
export function eligible(joined, now = Date.now()) {
 return ranks.reduce((best, r, i) => {
  const d = new Date(joined); const day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth()+r[2]);
  const end = new Date(d); end.setUTCMonth(end.getUTCMonth()+1); end.setUTCDate(0);
  d.setUTCDate(Math.min(day,end.getUTCDate()));
  return d.getTime() <= now ? i : best;
 },0);
}
export async function syncDragonTenure(client) {
 const mode = process.env.DRAGON_TENURE_MODE?.trim();
 console.log('[DragonTenure] Scan requested; mode: ' + (['preview','live'].includes(mode) ? mode : 'missing or invalid'));
 if (!['preview','live'].includes(mode) || running || !client.isReady()) { console.log('[DragonTenure] Scan skipped: disabled, busy, or client not ready'); return; }
 running = true;
 try {
  const guild = client.guilds.cache.get(process.env.DRAGON_TENURE_GUILD_ID);
  if (!guild) throw new Error('Set DRAGON_TENURE_GUILD_ID to the Dragon Sect server ID');
  await guild.roles.fetch();
  const me = await guild.members.fetchMe();
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles) || ids.some(id => !guild.roles.cache.get(id)?.editable)) throw new Error('Missing or unmanageable Dragon Sect roles');
  const members = await guild.members.fetch();
  let candidates = 0, changes = 0;
  console.log(`[DragonTenure] Fetched ${members.size} members`);
  for (const member of members.values()) {
   if (member.user.bot || !member.joinedTimestamp || !member.manageable || member.permissions.has(PermissionFlagsBits.Administrator) || protectedIds.some(id=>member.roles.cache.has(id))) continue;
   const current = ranks.reduce((n,r,i)=>member.roles.cache.has(r[0])?i:n,-1);
   // Only confirmed guild members with an existing hierarchy role are eligible.
   if (current < 0) continue;
   candidates++;
   const target = Math.max(current,eligible(member.joinedTimestamp));
   const desired = ranks[target].slice(0,2);
   const add = desired.filter(id=>!member.roles.cache.has(id));
   const remove = ids.filter(id=>!desired.includes(id)&&member.roles.cache.has(id));
   if (!add.length && !remove.length) continue;
   changes++;
   try {
    logger.info(`Dragon tenure ${mode}: ${member.id} rank ${current} -> ${target}`);
    if (mode === 'live') {
     for (const id of add) await member.roles.add(id,'Dragon Sect tenure promotion');
     for (const id of remove) await member.roles.remove(id,'Dragon Sect obsolete hierarchy role');
    }
   } catch(error) { logger.error(`Dragon tenure member ${member.id}: ${error.message}`); }
  }
  console.log(`[DragonTenure] Scan complete: ${members.size} scanned, ${candidates} eligible members, ${changes} proposed role changes; mode=${mode}`);
 } catch(error) { console.error(`[DragonTenure] Scan failed: ${error.message}`); logger.error(`Dragon tenure: ${error.message}`); }
 finally { running = false; }
}
