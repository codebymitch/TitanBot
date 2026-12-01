// database.js — facade re-exporting split modules for backward compatibility

import { pgDb } from './postgresDatabase.js';
import { logger } from './logger.js';
import { BotConfig, getDefaultApplicationQuestions } from '../config/bot.js';
import { db, getFromDb, setInDb } from './database/wrapper.js';
import {
    getGuildBirthdaysKey,
    getWelcomeConfigKey,
    getApplicationRolesKey,
    getApplicationSettingsKey,
    getUserApplicationsKey,
    getApplicationKey,
    getJoinToCreateConfigKey,
} from './database/keys.js';

export {
    db,
    initializeDatabase,
    getFromDb,
    setInDb,
    deleteFromDb,
} from './database/wrapper.js';

export {
    getGuildConfigKey,
    getGuildBirthdaysKey,
    getBirthdayLeftBackupKey,
    getBirthdayTrackingKey,
    getTicketKey,
    getTicketCounterKey,
    getInviteTrackingKey,
    getMemberInvitesKey,
    getInviteUsesKey,
    getFakeAccountKey,
    getEconomyKey,
    getEconomyPrefix,
    getAFKKey,
    getWelcomeConfigKey,
    getLevelingKey,
    getUserLevelKey,
    getUserLevelPrefix,
    getApplicationRolesKey,
    getApplicationSettingsKey,
    getUserApplicationsKey,
    getApplicationKey,
    getApplicationsPrefix,
    getJoinToCreateConfigKey,
    getJoinToCreateChannelsKey,
    getWarningsKey,
    getWarningsPrefix,
    getUserNotesKey,
    getUserNotesListKey,
    getReactionRoleKey,
    getReactionRolesPrefix,
    getServerCountersKey,
    getGiveawayEntryKey,
    getGiveawayLockKey,
    canonicalizeKey,
    getLegacyVariantsForCanonical,
} from './database/keys.js';

export {
    getTicketData,
    getOpenTicketCountForUser,
    saveTicketData,
    deleteTicketData,
    getTicketCounter,
    incrementTicketCounter,
    getGuildTicketStats,
} from './database/tickets.js';

export { pgDb };

function resolveDbClient(client) {
    if (client?.db) {
        return client.db;
    }
    if (db) {
        return db;
    }
    return null;
}

export async function insertVerificationAudit(record) {
    try {
        if (!record?.guildId) {
            return false;
        }

        if (db && !db.initialized && typeof db.initialize === 'function') {
            await db.initialize();
        }

        if (db?.isAvailable?.() && typeof pgDb.insertVerificationAudit === 'function') {
            return await pgDb.insertVerificationAudit(record);
        }

        const key = `verification:audit:${record.guildId}`;
        const existing = await getFromDb(key, []);
        const auditEntries = Array.isArray(existing) ? existing : [];
        const maxInMemoryAuditEntries = BotConfig?.verification?.maxInMemoryAuditEntries ?? 1000;

        auditEntries.push({
            ...record,
            createdAt: record.createdAt || new Date().toISOString(),
        });

        if (auditEntries.length > maxInMemoryAuditEntries) {
            auditEntries.splice(0, auditEntries.length - maxInMemoryAuditEntries);
        }

        await setInDb(key, auditEntries);
        return true;
    } catch (error) {
        logger.error('Error storing verification audit:', error);
        return false;
    }
}

export function unwrapReplitData(data) {
    if (
        typeof data === 'object' &&
        data !== null &&
        data.ok !== undefined &&
        data.value !== undefined
    ) {
        return unwrapReplitData(data.value);
    }
    return data;
}

// Guild config access: import from services/config/guildConfig.js only.
// Low-level storage lives in ./database/guildConfigStorage.js

export const getMessage = (key, replacements = {}) => {
    let message = BotConfig?.messages?.[key] || key;
    for (const [k, v] of Object.entries(replacements)) {
        message = message.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
    return message;
};

export const getColor = (path, fallback = '#000000') => {
    const parts = String(path).split('.');
    let current = BotConfig?.embeds?.colors;

    if (!current || typeof current !== 'object') {
        return fallback;
    }

    for (const part of parts) {
        if (!current || current[part] === undefined) {
            logger.warn(`Color path '${path}' not found in config, using fallback`);
            return fallback;
        }
        current = current[part];
    }

    return typeof current === 'string' ? current : fallback;
};

// ---------------------------------------------------------------------------
// Join to Create Config
// ---------------------------------------------------------------------------

const DEFAULT_JOIN_TO_CREATE_CONFIG = {
    enabled: false,
    triggerChannels: [],
    channelNameTemplate: '{username}\'s Room',
    userLimit: 0,
    bitrate: 64000,
    categoryId: null,
    channelOptions: {},
    temporaryChannels: {},
};

export async function getJoinToCreateConfig(client, guildId) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.get !== 'function' || !guildId) {
        return { ...DEFAULT_JOIN_TO_CREATE_CONFIG };
    }

    try {
        const key = getJoinToCreateConfigKey(guildId);
        const raw = await dbClient.get(key, null);
        const unwrapped = unwrapReplitData(raw);
        return {
            ...DEFAULT_JOIN_TO_CREATE_CONFIG,
            ...(unwrapped && typeof unwrapped === 'object' ? unwrapped : {}),
            triggerChannels: Array.isArray(unwrapped?.triggerChannels) ? unwrapped.triggerChannels : [],
        };
    } catch (error) {
        logger.error(`Error getting Join to Create config for guild ${guildId}:`, error);
        return { ...DEFAULT_JOIN_TO_CREATE_CONFIG };
    }
}

export async function saveJoinToCreateConfig(client, guildId, config) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.set !== 'function' || !guildId) {
        return false;
    }

    try {
        const key = getJoinToCreateConfigKey(guildId);
        const payload = {
            ...DEFAULT_JOIN_TO_CREATE_CONFIG,
            ...(config && typeof config === 'object' ? config : {}),
            triggerChannels: Array.isArray(config?.triggerChannels) ? config.triggerChannels : [],
        };
        await dbClient.set(key, payload);
        return true;
    } catch (error) {
        logger.error(`Error saving Join to Create config for guild ${guildId}:`, error);
        return false;
    }
}

export async function updateJoinToCreateConfig(client, guildId, updates = {}) {
    const current = await getJoinToCreateConfig(client, guildId);
    const next = {
        ...current,
        ...(updates && typeof updates === 'object' ? updates : {}),
    };
    await saveJoinToCreateConfig(client, guildId, next);
    return next;
}

export async function getTemporaryChannelInfo(client, guildId, channelId) {
    if (!guildId || !channelId) {
        return null;
    }
    const config = await getJoinToCreateConfig(client, guildId);
    return config?.temporaryChannels?.[channelId] || null;
}

// ---------------------------------------------------------------------------
// Welcome / Goodbye / Autorole Config
// ---------------------------------------------------------------------------

const DEFAULT_WELCOME_CONFIG = {
    enabled: false,
    channelId: null,
    welcomeMessage: null,
    welcomePing: false,
    welcomeImage: null,
    welcomeEmbed: null,
    roleIds: [],
    autoRoleDelay: 0,
    goodbyeEnabled: false,
    goodbyeChannelId: null,
    leaveMessage: null,
    goodbyePing: false,
    leaveEmbed: null,
};

export async function getWelcomeConfig(client, guildId) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.get !== 'function' || !guildId) {
        return { ...DEFAULT_WELCOME_CONFIG };
    }

    try {
        const key = getWelcomeConfigKey(guildId);
        const raw = await dbClient.get(key, null);
        const unwrapped = unwrapReplitData(raw);
        return {
            ...DEFAULT_WELCOME_CONFIG,
            ...(unwrapped && typeof unwrapped === 'object' ? unwrapped : {}),
        };
    } catch (error) {
        logger.error(`Error getting welcome config for guild ${guildId}:`, error);
        return { ...DEFAULT_WELCOME_CONFIG };
    }
}

export async function saveWelcomeConfig(client, guildId, config) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.set !== 'function' || !guildId) {
        return false;
    }

    try {
        const key = getWelcomeConfigKey(guildId);
        const payload = {
            ...DEFAULT_WELCOME_CONFIG,
            ...(config && typeof config === 'object' ? config : {}),
        };
        await dbClient.set(key, payload);
        return true;
    } catch (error) {
        logger.error(`Error saving welcome config for guild ${guildId}:`, error);
        return false;
    }
}

export async function updateWelcomeConfig(client, guildId, updates = {}) {
    const current = await getWelcomeConfig(client, guildId);
    const next = {
        ...current,
        ...(updates && typeof updates === 'object' ? updates : {}),
    };
    await saveWelcomeConfig(client, guildId, next);
    return next;
}

// ---------------------------------------------------------------------------
// Applications System
// ---------------------------------------------------------------------------

const DEFAULT_APPLICATION_SETTINGS = {
    enabled: false,
    logChannelId: null,
    managerRoles: [],
    questions: getDefaultApplicationQuestions?.() || [],
    pendingApplicationRetentionDays: 30,
    reviewedApplicationRetentionDays: 14,
};

function getApplicationRoleSettingsKey(guildId, roleId) {
    return `guild:${guildId}:application_role_settings:${roleId}`;
}

export async function getApplicationSettings(client, guildId) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.get !== 'function' || !guildId) {
        return { ...DEFAULT_APPLICATION_SETTINGS };
    }

    try {
        const raw = await dbClient.get(getApplicationSettingsKey(guildId), null);
        const unwrapped = unwrapReplitData(raw);
        return {
            ...DEFAULT_APPLICATION_SETTINGS,
            ...(unwrapped && typeof unwrapped === 'object' ? unwrapped : {}),
        };
    } catch (error) {
        logger.error(`Error getting application settings for guild ${guildId}:`, error);
        return { ...DEFAULT_APPLICATION_SETTINGS };
    }
}

export async function saveApplicationSettings(client, guildId, settings) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.set !== 'function' || !guildId) {
        return false;
    }

    try {
        const current = await getApplicationSettings(client, guildId);
        const payload = {
            ...current,
            ...(settings && typeof settings === 'object' ? settings : {}),
        };
        await dbClient.set(getApplicationSettingsKey(guildId), payload);
        return true;
    } catch (error) {
        logger.error(`Error saving application settings for guild ${guildId}:`, error);
        return false;
    }
}

export async function getApplicationRoles(client, guildId) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.get !== 'function' || !guildId) {
        return [];
    }

    try {
        const raw = await dbClient.get(getApplicationRolesKey(guildId), []);
        const unwrapped = unwrapReplitData(raw);
        return Array.isArray(unwrapped) ? unwrapped : [];
    } catch (error) {
        logger.error(`Error getting application roles for guild ${guildId}:`, error);
        return [];
    }
}

export async function saveApplicationRoles(client, guildId, roles) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.set !== 'function' || !guildId) {
        return false;
    }

    try {
        await dbClient.set(getApplicationRolesKey(guildId), Array.isArray(roles) ? roles : []);
        return true;
    } catch (error) {
        logger.error(`Error saving application roles for guild ${guildId}:`, error);
        return false;
    }
}

export async function getApplicationRoleSettings(client, guildId, roleId) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.get !== 'function' || !guildId || !roleId) {
        return {};
    }

    try {
        const raw = await dbClient.get(getApplicationRoleSettingsKey(guildId, roleId), {});
        const unwrapped = unwrapReplitData(raw);
        return unwrapped && typeof unwrapped === 'object' ? unwrapped : {};
    } catch (error) {
        logger.error(`Error getting role settings (${roleId}) for guild ${guildId}:`, error);
        return {};
    }
}

export async function saveApplicationRoleSettings(client, guildId, roleId, settings) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.set !== 'function' || !guildId || !roleId) {
        return false;
    }

    try {
        const existing = await getApplicationRoleSettings(client, guildId, roleId);
        await dbClient.set(getApplicationRoleSettingsKey(guildId, roleId), {
            ...existing,
            ...(settings && typeof settings === 'object' ? settings : {}),
        });
        return true;
    } catch (error) {
        logger.error(`Error saving role settings (${roleId}) for guild ${guildId}:`, error);
        return false;
    }
}

export async function deleteApplicationRoleSettings(client, guildId, roleId) {
    const dbClient = resolveDbClient(client);
    if (!guildId || !roleId) {
        return false;
    }

    try {
        const key = getApplicationRoleSettingsKey(guildId, roleId);
        if (typeof dbClient?.delete === 'function') {
            await dbClient.delete(key);
        } else if (typeof dbClient?.set === 'function') {
            await dbClient.set(key, null);
        }
        return true;
    } catch (error) {
        logger.error(`Error deleting role settings (${roleId}) for guild ${guildId}:`, error);
        return false;
    }
}

async function getGuildApplicationsIndex(dbClient, guildId) {
    const indexKey = `guild:${guildId}:applications:index`;
    const rawIds = await dbClient.get(indexKey, []);
    const unwrappedIds = unwrapReplitData(rawIds);
    return Array.isArray(unwrappedIds) ? unwrappedIds : [];
}

async function setGuildApplicationsIndex(dbClient, guildId, ids) {
    const indexKey = `guild:${guildId}:applications:index`;
    await dbClient.set(indexKey, Array.from(new Set(ids)));
}

export async function createApplication(client, data) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.set !== 'function' || !data?.guildId || !data?.userId) {
        throw new Error('Database client unavailable for createApplication');
    }

    const appId = data.id || `app_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const application = {
        id: appId,
        guildId: data.guildId,
        userId: data.userId,
        roleId: data.roleId || null,
        roleName: data.roleName || 'Application',
        username: data.username || 'Unknown',
        avatar: data.avatar || null,
        answers: Array.isArray(data.answers) ? data.answers : [],
        status: data.status || 'pending',
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    };

    await dbClient.set(getApplicationKey(data.guildId, appId), application);

    if (typeof dbClient.get === 'function') {
        const userKey = getUserApplicationsKey(data.guildId, data.userId);
        const rawUserApps = await dbClient.get(userKey, []);
        const userApps = Array.isArray(unwrapReplitData(rawUserApps)) ? unwrapReplitData(rawUserApps) : [];
        userApps.push(application);
        await dbClient.set(userKey, userApps);

        const ids = await getGuildApplicationsIndex(dbClient, data.guildId);
        ids.push(appId);
        await setGuildApplicationsIndex(dbClient, data.guildId, ids);
    }

    return application;
}

export async function getApplication(client, guildId, applicationId) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.get !== 'function' || !guildId || !applicationId) {
        return null;
    }

    try {
        const raw = await dbClient.get(getApplicationKey(guildId, applicationId), null);
        return unwrapReplitData(raw) || null;
    } catch (error) {
        logger.error(`Error getting application ${applicationId} in guild ${guildId}:`, error);
        return null;
    }
}

export async function updateApplication(client, guildId, applicationId, updates = {}) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.set !== 'function' || !guildId || !applicationId) {
        return null;
    }

    const existing = await getApplication(client, guildId, applicationId);
    if (!existing) {
        return null;
    }

    const updated = {
        ...existing,
        ...updates,
        updatedAt: new Date().toISOString(),
    };

    await dbClient.set(getApplicationKey(guildId, applicationId), updated);

    if (existing.userId && typeof dbClient.get === 'function') {
        const userKey = getUserApplicationsKey(guildId, existing.userId);
        const rawUserApps = await dbClient.get(userKey, []);
        const userApps = Array.isArray(unwrapReplitData(rawUserApps)) ? unwrapReplitData(rawUserApps) : [];
        const nextUserApps = userApps.map((item) => (item?.id === applicationId ? updated : item));
        await dbClient.set(userKey, nextUserApps);
    }

    return updated;
}

export async function deleteApplication(client, guildId, applicationId, userId = null) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || !guildId || !applicationId) {
        return false;
    }

    try {
        const existing = await getApplication(client, guildId, applicationId);
        const targetUserId = userId || existing?.userId;
        const appKey = getApplicationKey(guildId, applicationId);

        if (typeof dbClient.delete === 'function') {
            await dbClient.delete(appKey);
        } else if (typeof dbClient.set === 'function') {
            await dbClient.set(appKey, null);
        }

        if (targetUserId && typeof dbClient.get === 'function' && typeof dbClient.set === 'function') {
            const userKey = getUserApplicationsKey(guildId, targetUserId);
            const rawUserApps = await dbClient.get(userKey, []);
            const userApps = Array.isArray(unwrapReplitData(rawUserApps)) ? unwrapReplitData(rawUserApps) : [];
            const filtered = userApps.filter((item) => item?.id !== applicationId);
            await dbClient.set(userKey, filtered);
        }

        if (typeof dbClient.get === 'function' && typeof dbClient.set === 'function') {
            const ids = await getGuildApplicationsIndex(dbClient, guildId);
            await setGuildApplicationsIndex(
                dbClient,
                guildId,
                ids.filter((id) => id !== applicationId),
            );
        }

        return true;
    } catch (error) {
        logger.error(`Error deleting application ${applicationId} in guild ${guildId}:`, error);
        return false;
    }
}

export async function getUserApplications(client, guildId, userId) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.get !== 'function' || !guildId || !userId) {
        return [];
    }

    try {
        const raw = await dbClient.get(getUserApplicationsKey(guildId, userId), []);
        const unwrapped = unwrapReplitData(raw);
        return Array.isArray(unwrapped) ? unwrapped : [];
    } catch (error) {
        logger.error(`Error getting applications for user ${userId} in guild ${guildId}:`, error);
        return [];
    }
}

export async function getApplications(client, guildId, filters = {}) {
    const dbClient = resolveDbClient(client);
    if (!dbClient || typeof dbClient.get !== 'function' || !guildId) {
        return [];
    }

    try {
        const ids = await getGuildApplicationsIndex(dbClient, guildId);
        const list = [];

        for (const id of ids) {
            const app = await getApplication(client, guildId, id);
            if (app) {
                list.push(app);
            }
        }

        return list.filter((app) => {
            if (filters?.status && app.status !== filters.status) return false;
            if (filters?.userId && app.userId !== filters.userId) return false;
            if (filters?.roleId && app.roleId !== filters.roleId) return false;
            return true;
        });
    } catch (error) {
        logger.error(`Error listing applications in guild ${guildId}:`, error);
        return [];
    }
}

// ---------------------------------------------------------------------------
// Birthdays
// ---------------------------------------------------------------------------

export async function getGuildBirthdays(client, guildId) {
    const key = getGuildBirthdaysKey(guildId);
    const dbClient = resolveDbClient(client);

    try {
        if (!dbClient || typeof dbClient.get !== 'function') {
            logger.error('Database client is not available for getGuildBirthdays.');
            return {};
        }

        const rawData = await dbClient.get(key, {});
        return unwrapReplitData(rawData) || {};
    } catch (error) {
        logger.error(`Error retrieving birthdays for guild ${guildId}:`, error);
        return {};
    }
}

export async function setBirthday(client, guildId, userId, month, day) {
    const dbClient = resolveDbClient(client);

    try {
        if (!dbClient || typeof dbClient.set !== 'function') {
            logger.error('Database client is not available for setBirthday.');
            return false;
        }

        const key = getGuildBirthdaysKey(guildId);
        const birthdays = await getGuildBirthdays(client, guildId);
        birthdays[userId] = { month, day };
        await dbClient.set(key, birthdays);
        return true;
    } catch (error) {
        logger.error(`Error setting birthday for user ${userId} in guild ${guildId}:`, error);
        return false;
    }
}

export async function deleteBirthday(client, guildId, userId) {
    const dbClient = resolveDbClient(client);

    try {
        if (!dbClient || typeof dbClient.set !== 'function') {
            logger.error('Database client is not available for deleteBirthday.');
            return false;
        }

        const key = getGuildBirthdaysKey(guildId);
        const birthdays = await getGuildBirthdays(client, guildId);
        if (birthdays[userId]) {
            delete birthdays[userId];
            await dbClient.set(key, birthdays);
        }
        return true;
    } catch (error) {
        logger.error(`Error deleting birthday for user ${userId} in guild ${guildId}:`, error);
        return false;
    }
}

export function getMonthName(monthNum) {
    const months = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December',
    ];
    const index = Math.max(0, Math.min(monthNum - 1, 11));
    return monthNum >= 1 && monthNum <= 12 ? months[index] : 'Invalid Month';
}

// ---------------------------------------------------------------------------
// Giveaways
// ---------------------------------------------------------------------------

function isPostgresSqlReady(dbWrapper) {
    return Boolean(
        dbWrapper?.db?.pool &&
        typeof dbWrapper.db.isAvailable === 'function' &&
        dbWrapper.db.isAvailable(),
    );
}

async function getEndedGiveawaysFromKv(client) {
    const wrapper = resolveDbClient(client);
    if (!wrapper || typeof wrapper.list !== 'function' || typeof wrapper.get !== 'function') {
        return [];
    }

    const keys = await wrapper.list('guild:');
    const ended = [];
    const now = Date.now();

    for (const key of keys) {
        if (!key.endsWith(':giveaways')) {
            continue;
        }

        const guildId = key.split(':')[1];
        if (!guildId) {
            continue;
        }

        const rawGiveaways = await wrapper.get(key, {});
        const unwrapped = unwrapReplitData(rawGiveaways) || {};
        const giveaways = Array.isArray(unwrapped) ? unwrapped : Object.values(unwrapped);

        for (const giveaway of giveaways) {
            if (!giveaway?.messageId || giveaway.ended || giveaway.isEnded) {
                continue;
            }

            const endTime = giveaway.endsAt || giveaway.endTime;
            if (!endTime || now < Number(endTime)) {
                continue;
            }

            ended.push({
                id: giveaway.id || giveaway.messageId,
                guild_id: guildId,
                message_id: giveaway.messageId,
                data: giveaway,
                ends_at: new Date(Number(endTime)),
            });
        }
    }

    return ended.sort((a, b) => new Date(a.ends_at) - new Date(b.ends_at));
}

export async function getEndedGiveaways(client) {
    try {
        const wrapper = resolveDbClient(client);
        if (!wrapper || typeof wrapper.get !== 'function') {
            return [];
        }

        if (isPostgresSqlReady(wrapper)) {
            const { pgConfig } = await import('../config/database/postgres.js');

            const result = await wrapper.db.pool.query(
                `SELECT id, guild_id, message_id, data, ends_at
                 FROM ${pgConfig.tables.giveaways}
                 WHERE ends_at <= NOW()
                 AND COALESCE((data->>'ended')::boolean, false) = false
                 ORDER BY ends_at ASC`,
            );

            return result.rows || [];
        }

        if (wrapper.isDegraded?.()) {
            logger.debug('Postgres SQL unavailable for ended giveaways; scanning key-value store');
        }

        return await getEndedGiveawaysFromKv(client);
    } catch (error) {
        logger.error('Error getting ended giveaways:', error);
        try {
            return await getEndedGiveawaysFromKv(client);
        } catch {
            return [];
        }
    }
}

export async function markGiveawayEnded(client, giveawayId, endedData = {}) {
    try {
        const wrapper = resolveDbClient(client);
        if (!wrapper || typeof wrapper.get !== 'function') {
            return false;
        }

        if (isPostgresSqlReady(wrapper)) {
            const { pgConfig } = await import('../config/database/postgres.js');

            await wrapper.db.pool.query(
                `UPDATE ${pgConfig.tables.giveaways}
                 SET data = $1::jsonb, updated_at = NOW()
                 WHERE id = $2`,
                [JSON.stringify(endedData || {}), giveawayId],
            );
            return true;
        }

        return false;
    } catch (error) {
        logger.error(`Error marking giveaway ${giveawayId} as ended:`, error);
        return false;
    }
}
