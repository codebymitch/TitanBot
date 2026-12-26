import { logger } from '../logger.js';
import { db, getFromDb } from './wrapper.js';
import { getTicketCounterKey, getTicketKey } from './keys.js';

export { getTicketKey, getTicketCounterKey } from './keys.js';

export async function getTicketData(guildId, channelId) {
    if (!db.initialized) {
        await db.initialize();
    }

    const key = getTicketKey(guildId, channelId);
    return await db.get(key);
}

export async function getOpenTicketCountForUser(guildId, userId, guild = null) {
    try {
        if (!db.initialized) {
            await db.initialize();
        }

        if (db.db?.pool && typeof db.db.isAvailable === 'function' && db.db.isAvailable()) {
            const { pgConfig } = await import('../../config/database/postgres.js');
            const result = await db.db.pool.query(
                `SELECT data FROM ${pgConfig.tables.tickets}
                 WHERE guild_id = $1
                   AND data->>'userId' = $2
                   AND data->>'status' = 'open'`,
                [guildId, userId],
            );

            let count = 0;
            for (const row of result.rows || []) {
                const ticket = row.data;
                if (!ticket) continue;

                if (guild && ticket.id) {
                    const channelExists = guild.channels.cache.has(ticket.id)
                        || Boolean(await guild.channels.fetch(ticket.id).catch(() => null));

                    if (!channelExists) {
                        await deleteTicketData(guildId, ticket.id).catch((cleanupError) => {
                            logger.warn(`Could not remove stale ticket record ${ticket.id} for guild ${guildId}: ${cleanupError.message}`);
                        });
                        logger.warn(`Removed stale open ticket record ${ticket.id}; the Discord channel no longer exists.`);
                        continue;
                    }
                }

                count += 1;
            }

            return count;
        }

        if (typeof db.list === 'function') {
            const ticketKeys = await db.list(`guild:${guildId}:ticket:`);
            let count = 0;

            for (const key of ticketKeys) {
                if (key.endsWith(':counter')) continue;
                const ticket = await getFromDb(key, null);
                if (ticket && ticket.userId === userId && ticket.status === 'open') {
                    if (guild && ticket.id) {
                        const channelExists = guild.channels.cache.has(ticket.id)
                            || Boolean(await guild.channels.fetch(ticket.id).catch(() => null));

                        if (!channelExists) {
                            await deleteTicketData(guildId, ticket.id).catch((cleanupError) => {
                                logger.warn(`Could not remove stale ticket record ${ticket.id} for guild ${guildId}: ${cleanupError.message}`);
                            });
                            logger.warn(`Removed stale open ticket record ${ticket.id}; the Discord channel no longer exists.`);
                            continue;
                        }
                    }

                    count += 1;
                }
            }

            return count;
        }

        return 0;
    } catch (error) {
        logger.error(`Error counting open tickets for user ${userId} in guild ${guildId}:`, error);
        return 0;
    }
}

export async function saveTicketData(guildId, channelId, data) {
    if (!db.initialized) {
        await db.initialize();
    }

    const key = getTicketKey(guildId, channelId);
    await db.set(key, data);
}

export async function deleteTicketData(guildId, channelId) {
    if (!db.initialized) {
        await db.initialize();
    }

    const key = getTicketKey(guildId, channelId);
    await db.delete(key);
}

export async function getTicketCounter(guildId) {
    if (!db.initialized) {
        await db.initialize();
    }

    const key = getTicketCounterKey(guildId);
    const counter = await db.get(key);
    return counter || 0;
}

export async function incrementTicketCounter(guildId) {
    if (!db.initialized) {
        await db.initialize();
    }

    const key = getTicketCounterKey(guildId);
    const currentCounter = await getTicketCounter(guildId);
    const nextCounter = currentCounter + 1;

    await db.set(key, nextCounter);

    return nextCounter.toString().padStart(3, '0');
}

async function listGuildTickets(guildId) {
    if (!db.initialized) {
        await db.initialize();
    }

    if (db.db?.pool && typeof db.db.isAvailable === 'function' && db.db.isAvailable()) {
        const { pgConfig } = await import('../../config/database/postgres.js');
        const result = await db.db.pool.query(
            `SELECT data FROM ${pgConfig.tables.tickets} WHERE guild_id = $1`,
            [guildId],
        );
        return result.rows.map((row) => row.data).filter(Boolean);
    }

    if (typeof db.list !== 'function') {
        return [];
    }

    const ticketKeys = await db.list(`guild:${guildId}:ticket:`);
    const tickets = [];

    for (const key of ticketKeys) {
        if (key.endsWith(':counter')) continue;
        const ticket = await getFromDb(key, null);
        if (ticket) tickets.push(ticket);
    }

    return tickets;
}

export async function getGuildTicketStats(guildId) {
    try {
        const tickets = await listGuildTickets(guildId);
        let openCount = 0;
        let closedCount = 0;
        let totalCloseMs = 0;
        let closeSamples = 0;
        let feedbackCount = 0;
        let ratingSum = 0;

        for (const ticket of tickets) {
            if (ticket.status === 'open') {
                openCount += 1;
            } else if (ticket.status === 'closed') {
                closedCount += 1;
                if (ticket.createdAt && ticket.closedAt) {
                    const duration = new Date(ticket.closedAt) - new Date(ticket.createdAt);
                    if (Number.isFinite(duration) && duration >= 0) {
                        totalCloseMs += duration;
                        closeSamples += 1;
                    }
                }
            }

            const rating = ticket.feedback?.rating;
            if (rating != null && Number.isFinite(Number(rating))) {
                feedbackCount += 1;
                ratingSum += Number(rating);
            }
        }

        return {
            openCount,
            closedCount,
            avgCloseTimeMs: closeSamples > 0 ? Math.round(totalCloseMs / closeSamples) : null,
            feedbackCount,
            avgRating: feedbackCount > 0 ? Math.round((ratingSum / feedbackCount) * 10) / 10 : null,
        };
    } catch (error) {
        logger.error(`Error computing ticket stats for guild ${guildId}:`, error);
        return {
            openCount: 0,
            closedCount: 0,
            avgCloseTimeMs: null,
            feedbackCount: 0,
            avgRating: null,
        };
    }
}
