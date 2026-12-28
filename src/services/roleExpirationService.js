import { PermissionFlagsBits } from 'discord.js';
import { logger } from '../utils/logger.js';

let interval = null;
let sweeping = false;

export async function sweepExpiredRoles(client) {
    if (sweeping) return;
    sweeping = true;
    try {
        const listed = await client.db.list('temp:role-duration:');
        const keys = Array.isArray(listed) ? listed : Array.isArray(listed?.value) ? listed.value : [];
        for (const key of keys) {
            const record = await client.db.get(key);
            if (!record?.expiresAt || record.expiresAt > Date.now()) continue;
            const guild = client.guilds.cache.get(record.guildId);
            const role = guild?.roles.cache.get(record.roleId);
            const bot = guild?.members.me;
            if (guild && role && bot?.permissions.has(PermissionFlagsBits.ManageRoles) && role.position < bot.roles.highest.position) {
                const member = await guild.members.fetch(record.userId).catch(() => null);
                if (member?.roles.cache.has(role.id)) await member.roles.remove(role, 'Timed role expired');
            }
            await client.db.delete(key);
        }
    } catch (error) {
        logger.warn('Timed role cleanup failed:', error);
    } finally {
        sweeping = false;
    }
}

export function startRoleExpirationService(client) {
    if (interval) return;
    void sweepExpiredRoles(client);
    interval = setInterval(() => void sweepExpiredRoles(client), 60_000);
    interval.unref?.();
}
