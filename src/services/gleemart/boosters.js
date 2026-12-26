import { logger } from '../../utils/logger.js';

// VIP uses 1576785008872657028; never assign that role for boosting.
export const BOOSTER_ROLE_ID = '1284454953502376048';

export async function syncBoosterRole(member) {
  if (!member?.guild || member.user.bot) return;
  const role = await member.guild.roles.fetch(BOOSTER_ROLE_ID);
  if (!role) throw new Error('Configured Booster role is missing');
  if (role.managed || !role.editable) return;
  const boosting = Boolean(member.premiumSince);
  const has = member.roles.cache.has(role.id);
  if (boosting && !has) await member.roles.add(role, 'Server booster');
  else if (!boosting && has) await member.roles.remove(role, 'No longer boosting');
}

export async function syncAllBoosters(client, guild) {
  const members = await guild.members.fetch();
  for (const member of members.values()) {
    if (!member.premiumSince && !member.roles.cache.has(BOOSTER_ROLE_ID)) continue;
    await syncBoosterRole(member).catch(e => logger.warn(`Booster sync failed ${member.id}: ${e.message}`));
  }
}
export const isBooster = member => Boolean(member?.roles?.cache?.has(BOOSTER_ROLE_ID));
