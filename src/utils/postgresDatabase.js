// postgresDatabase.js

import pg from 'pg';
import { pgConfig, resolvePostgresPoolConfig } from '../config/database/postgres.js';
import { logger } from './logger.js';
import { assertAllowlistedIdentifier, quoteIdentifier } from './sqlIdentifiers.js';
import {
    canonicalizeKey,
    getLegacyVariantsForCanonical,
} from './database/keys.js';
import {
    parseKey,
    isTempBackedType,
    getStructuredListPlan,
} from './database/keyParser.js';
import { runKeyMigration } from './database/keyMigration.js';
import {
    tableStatements,
    indexStatements,
    UPDATE_TIMESTAMP_FUNCTION,
    triggerDefinitions,
} from './database/schema.js';

function normalizeTimestampInput(value, fallback = new Date()) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return value;
    }

    const numericValue = typeof value === 'string' && /^[0-9]+$/.test(value)
        ? Number(value)
        : Number(value);

    if (Number.isFinite(numericValue) && numericValue >= 0) {
        const date = new Date(numericValue);
        if (!Number.isNaN(date.getTime())) {
            return date;
        }
    }

    const parsedDate = new Date(value);
    return !Number.isNaN(parsedDate.getTime()) ? parsedDate : fallback;
}

class PostgreSQLDatabase {
    constructor() {
        this.pool = null;
        this.isConnected = false;
        this.connectionPromise = null;
        this.allowedTableIdentifiers = new Set(Object.values(pgConfig.tables));
        this.allowedMigrationIdentifiers = new Set([pgConfig.migration.table]);
        this.lastFailureReason = null;
        this.lastFailureMessage = null;
    }

    async connect() {
        if (this.connectionPromise) {
            return this.connectionPromise;
        }

        this.connectionPromise = this._establishConnection();
        return this.connectionPromise;
    }

    async _establishConnection() {
        const retries = Number.isFinite(pgConfig.options.retries) ? pgConfig.options.retries : 0;
        const baseDelay = Number.isFinite(pgConfig.options.backoffBase) ? pgConfig.options.backoffBase : 100;
        const multiplier = Number.isFinite(pgConfig.options.backoffMultiplier) ? pgConfig.options.backoffMultiplier : 2;
        const attempts = Math.max(1, retries + 1);

        for (let attempt = 1; attempt <= attempts; attempt += 1) {
            try {
                await new Promise(resolve => setTimeout(resolve, 100));

                this.pool = new pg.Pool({
                    ...resolvePostgresPoolConfig(),
                    connectionTimeoutMillis: 20000,
                    idleTimeoutMillis: 20000,
                    keepAlive: true,
                    keepAliveInitialDelayMillis: 10000,
                });

                this.pool.on('error', (err) => {
                    logger.warn('Idle PG client reset (auto-recovering):', err?.message || String(err));
                });

                const client = await this.pool.connect();
                await client.query('SELECT NOW()');
                client.release();

                this.lastFailureReason = null;
                this.lastFailureMessage = null;

                this.isConnected = true;
                logger.info('PostgreSQL Database initialized successfully');

                if (pgConfig.features.autoCreateTables) {
                    await this.createTables();

                    try {
                        const columnCheck = await this.pool.query(`
                            SELECT column_name 
                            FROM information_schema.columns 
                            WHERE table_name = 'guilds' AND column_name = 'counters'
                        `);

                        if (columnCheck.rows.length === 0) {
                            await this.pool.query(`
                                ALTER TABLE ${pgConfig.tables.guilds} 
                                ADD COLUMN counters JSONB DEFAULT '[]'
                            `);
                            logger.info('Added counters column to guilds table');
                        }
                    } catch (error) {
                        logger.warn('Could not add counters column to guilds table:', error.message);
                    }
                }

                if (pgConfig.migration.enabled) {
                    const migrationCheck = await this.verifySchemaVersion();
                    if (!migrationCheck.ok) {
                        const shouldBootstrapSchema =
                            migrationCheck.reason === 'MISSING_MIGRATION_VERSION'
                            && pgConfig.features.autoMigrate;

                        if (shouldBootstrapSchema) {
                            await this.setSchemaVersion(
                                pgConfig.migration.expectedVersion,
                                pgConfig.migration.expectedLabel
                            );
                            logger.warn(
                                `No schema version found. Bootstrapped schema ledger to version ${pgConfig.migration.expectedVersion} (${pgConfig.migration.expectedLabel}).`
                            );
                            await this.runStartupKeyMigration();
                            return true;
                        }

                        const error = new Error(
                            `Schema version check failed: expected ${migrationCheck.expectedVersion} but found ${migrationCheck.currentVersion === null ? 'none' : migrationCheck.currentVersion}`
                        );
                        error.code = 'SCHEMA_VERSION_MISMATCH';
                        throw error;
                    }
                }

                await this.runStartupKeyMigration();
                return true;
            } catch (error) {
                this.lastFailureReason = error.code || 'POSTGRES_CONNECTION_FAILED';
                this.lastFailureMessage = error.message || 'Unknown PostgreSQL error';

                if (this.pool) {
                    try {
                        await this.pool.end();
                    } catch (closeError) {
                        logger.warn('Failed to close PostgreSQL pool after error:', closeError.message);
                    }
                    this.pool = null;
                }

                const isLastAttempt = attempt >= attempts;
                const isSchemaMismatch = error.code === 'SCHEMA_VERSION_MISMATCH';
                if (isLastAttempt) {
                    logger.error('Failed to initialize PostgreSQL Database:', error);
                    this.isConnected = false;
                    return false;
                }

                if (isSchemaMismatch) {
                    logger.error('Failed to initialize PostgreSQL Database:', error);
                    this.isConnected = false;
                    return false;
                }

                logger.warn(`PostgreSQL connection attempt ${attempt} failed: ${error.message}`);
                const backoff = Math.round(baseDelay * Math.pow(multiplier, attempt - 1));
                await new Promise(resolve => setTimeout(resolve, backoff));
            }
        }

        this.isConnected = false;
        return false;
    }

    async runStartupKeyMigration() {
        if (pgConfig.features.autoMigrate === false) {
            return;
        }

        try {
            const result = await runKeyMigration({ pool: this.pool, logger });
            if (result?.alreadyDone) {
                logger.debug('Key migration already applied, skipping.');
            } else if (result && (result.migrated > 0 || result.errors > 0)) {
                logger.info('Startup key migration finished', result);
            }
        } catch (error) {
            // Never block startup on key migration; legacy reads still work via fallback.
            logger.error('Startup key migration failed (continuing with legacy fallback):', error);
        }
    }

    isAvailable() {
        return this.isConnected && this.pool;
    }

    _isTransientPgError(error) {
        if (!error) return false;
        const code = String(error.code || '');
        const msg = String(error.message || '');
        return (
            code === 'ECONNRESET' ||
            code === 'ETIMEDOUT' ||
            code === 'EPIPE' ||
            code === '57P01' ||
            /ECONNRESET|Connection terminated unexpectedly|57P01|Client has encountered a connection error/i.test(msg)
        );
    }

    async _query(sql, params) {
        try {
            return await this.pool.query(sql, params);
        } catch (error) {
            if (this.pool && this._isTransientPgError(error)) {
                logger.warn(`Transient PostgreSQL error (${error.code || error.message}); retrying query once...`);
                await new Promise((resolve) => setTimeout(resolve, 150));
                return await this.pool.query(sql, params);
            }
            throw error;
        }
    }

    getLastFailure() {
        return {
            reason: this.lastFailureReason,
            message: this.lastFailureMessage
        };
    }

    async ensureMigrationLedger() {
        const migrationTable = assertAllowlistedIdentifier(
            pgConfig.migration.table,
            this.allowedMigrationIdentifiers,
            'PostgreSQL migration table identifier'
        );
        const safeMigrationTable = quoteIdentifier(migrationTable);

        await this.pool.query(`
            CREATE TABLE IF NOT EXISTS ${safeMigrationTable} (
                version INTEGER PRIMARY KEY,
                label VARCHAR(255) NOT NULL,
                applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        return safeMigrationTable;
    }

    async getLatestSchemaVersion() {
        const safeMigrationTable = await this.ensureMigrationLedger();
        const result = await this.pool.query(
            `SELECT version, label, applied_at FROM ${safeMigrationTable} ORDER BY version DESC LIMIT 1`
        );

        if (result.rows.length === 0) {
            return null;
        }

        return result.rows[0];
    }

    async setSchemaVersion(version, label) {
        const safeMigrationTable = await this.ensureMigrationLedger();
        await this.pool.query(
            `INSERT INTO ${safeMigrationTable} (version, label)
             VALUES ($1, $2)
             ON CONFLICT (version)
             DO UPDATE SET label = EXCLUDED.label, applied_at = CURRENT_TIMESTAMP`,
            [version, label]
        );
    }

    async verifySchemaVersion() {
        const latest = await this.getLatestSchemaVersion();
        const expectedVersion = Number(pgConfig.migration.expectedVersion);

        if (!latest) {
            return {
                ok: false,
                expectedVersion,
                currentVersion: null,
                reason: 'MISSING_MIGRATION_VERSION'
            };
        }

        const currentVersion = Number(latest.version);
        const isValid = currentVersion === expectedVersion;

        return {
            ok: isValid,
            expectedVersion,
            currentVersion,
            label: latest.label,
            appliedAt: latest.applied_at,
            reason: isValid ? 'OK' : 'SCHEMA_VERSION_MISMATCH'
        };
    }

    async createTables() {
        for (const table of tableStatements) {
            try {
                await this.pool.query(table);
            } catch (error) {
                logger.error('Error creating table:', error);
            }
        }
        
        logger.info('Database tables created/verified');
        
        await this.ensureGuildChannelLocksTable().catch((err) =>
            logger.warn('Could not auto-migrate guild_channel_locks columns:', err?.message)
        );
        await this.ensureReactionRolesTable().catch((err) =>
            logger.warn('Could not auto-migrate reaction_roles table:', err?.message)
        );
        await this.ensureUserLevelsColumns().catch((err) =>
            logger.warn('Could not auto-migrate user_levels columns:', err?.message)
        );
        await this.ensureGiveawaysTable().catch((err) =>
            logger.warn('Could not auto-migrate giveaways table:', err?.message)
        );
        await this.ensureGiveawaysKvTable().catch((err) =>
            logger.warn('Could not auto-create giveaways_kv table:', err?.message)
        );
        await this.ensureAutomodStrikesTable().catch((err) =>
            logger.warn('Could not auto-migrate automod_strikes table:', err?.message)
        );
        await this.ensureCustomCommandsTable().catch((err) =>
            logger.warn('Could not auto-migrate custom_commands table:', err?.message)
        );
        await this.ensureGuildSubscriptionsColumns().catch((err) =>
            logger.warn('Could not auto-migrate guild_subscriptions columns:', err?.message)
        );
        await this.ensureRealmTables().catch((err) =>
            logger.warn('Could not auto-migrate realm tables:', err?.message)
        );
        await this.createIndexes();
        await this.createAuditTriggers();
    }

    async ensureRealmTables() {
        if (!this.isAvailable()) {
            return false;
        }
        const realmTableSet = new Set([
            pgConfig.tables.realm_links,
            pgConfig.tables.realm_requests,
            pgConfig.tables.realm_councils,
        ]);
        for (const stmt of tableStatements) {
            if ([...realmTableSet].some((tbl) => stmt.includes(`EXISTS ${tbl} `))) {
                await this._query(stmt);
            }
        }
        return true;
    }

    async ensureGuildSubscriptionsColumns() {
        await this.pool.query(`
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS tier VARCHAR(20) NOT NULL DEFAULT 'mini';
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS status VARCHAR(32) NOT NULL DEFAULT 'free';
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS member_limit INTEGER DEFAULT 1000;
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS subscribed_member_limit INTEGER;
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS auto_scale_tier BOOLEAN DEFAULT TRUE;
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS grace_period_until TIMESTAMPTZ;
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS grace_target_tier VARCHAR(20);
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS grace_notified_at TIMESTAMPTZ;
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS unlock_source VARCHAR(32);
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS instagram_username TEXT;
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS expires_at BIGINT;
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS remaining_ms BIGINT NOT NULL DEFAULT 0;
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS pause_reason TEXT;
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS owner_id TEXT;
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS topgg_claimed_at BIGINT;
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS milestone_50_claimed BOOLEAN NOT NULL DEFAULT FALSE;
            ALTER TABLE ${pgConfig.tables.guild_subscriptions} ADD COLUMN IF NOT EXISTS milestone_notified_at BIGINT;
        `);
    }

    async createIndexes() {
        for (const index of indexStatements) {
            try {
                await this.pool.query(index);
            } catch (error) {
                logger.warn('Error creating index:', error.message);
            }
        }
        
        logger.info('Performance indexes created/verified');
    }

    async createAuditTriggers() {
        try {
            await this.pool.query(UPDATE_TIMESTAMP_FUNCTION);

            const triggers = triggerDefinitions;

            const allowedTriggerIdentifiers = new Set(triggers.map(trigger => trigger.name));

            for (const trigger of triggers) {
                try {
                    const safeTriggerIdentifier = assertAllowlistedIdentifier(
                        trigger.name,
                        allowedTriggerIdentifiers,
                        'Trigger identifier'
                    );
                    const safeTableIdentifier = assertAllowlistedIdentifier(
                        trigger.table,
                        this.allowedTableIdentifiers,
                        'Trigger table identifier'
                    );

                    await this.pool.query(
                        `DROP TRIGGER IF EXISTS ${quoteIdentifier(safeTriggerIdentifier)} ON ${quoteIdentifier(safeTableIdentifier)};`
                    );
                    await this.pool.query(
                        `CREATE TRIGGER ${quoteIdentifier(safeTriggerIdentifier)}
                         BEFORE UPDATE ON ${quoteIdentifier(safeTableIdentifier)}
                         FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`
                    );
                } catch (error) {
                    logger.warn(`Error creating trigger ${trigger.name} on ${trigger.table}: ${error.message}`);
                }
            }
            
            logger.info('Audit triggers created/verified');
        } catch (error) {
            logger.warn('Error creating audit triggers:', error.message);
        }
    }

    async _getTempValue(key, defaultValue = null) {
        const result = await this._query(
            `SELECT value FROM ${pgConfig.tables.temp_data} WHERE key = $1 AND (expires_at IS NULL OR expires_at > NOW())`,
            [key],
        );
        return result.rows.length > 0 ? result.rows[0].value : defaultValue;
    }

    async _getWithLegacyFallback(canonicalKey, originalKey, defaultValue) {
        let value = await this._getTempValue(canonicalKey, defaultValue);
        if (value !== defaultValue) {
            return value;
        }

        const legacyKeys = new Set([
            ...(originalKey !== canonicalKey ? [originalKey] : []),
            ...getLegacyVariantsForCanonical(canonicalKey),
        ]);

        for (const legacyKey of legacyKeys) {
            value = await this._getTempValue(legacyKey, defaultValue);
            if (value !== defaultValue) {
                return value;
            }
        }

        return defaultValue;
    }

    async get(key, defaultValue = null) {
        try {
            if (!this.isAvailable()) {
                logger.warn('PostgreSQL not available, returning default value');
                return defaultValue;
            }

            const canonicalKey = canonicalizeKey(key);
            const parsedKey = parseKey(canonicalKey);

            if (parsedKey.type === 'temp' || isTempBackedType(parsedKey.type)) {
                return await this._getWithLegacyFallback(parsedKey.fullKey, key, defaultValue);
            }

            if (parsedKey.type === 'cache') {
                const result = await this._query(
                    `SELECT value FROM ${pgConfig.tables.cache_data} WHERE key = $1 AND (expires_at IS NULL OR expires_at > NOW())`,
                    [parsedKey.fullKey],
                );
                return result.rows.length > 0 ? result.rows[0].value : defaultValue;
            }

            const structuredValue = await this.getStructuredData(parsedKey, defaultValue);
            if (structuredValue !== defaultValue) {
                return structuredValue;
            }

            if (canonicalKey !== key) {
                const legacyParsed = parseKey(key);
                if (legacyParsed.fullKey !== parsedKey.fullKey) {
                    return await this.getStructuredData(legacyParsed, defaultValue);
                }
            }

            return structuredValue;
        } catch (error) {
            logger.error(`Error getting value for key ${key}:`, error);
            return defaultValue;
        }
    }

    async set(key, value, ttl = null) {
        try {
            if (!this.isAvailable()) {
                logger.warn('PostgreSQL not available, cannot set value');
                return false;
            }

            const canonicalKey = canonicalizeKey(key);
            const parsedKey = parseKey(canonicalKey);
            const expiresAt = ttl ? new Date(Date.now() + ttl * 1000) : null;
            const jsonValue = JSON.stringify(value ?? null);

            if (parsedKey.type === 'temp' || isTempBackedType(parsedKey.type)) {
                await this._query(
                    `INSERT INTO ${pgConfig.tables.temp_data} (key, value, expires_at)
                     VALUES ($1, $2, $3)
                     ON CONFLICT (key) DO UPDATE SET value = $2, expires_at = $3`,
                    [parsedKey.fullKey, jsonValue, expiresAt],
                );
                return true;
            }

            if (parsedKey.type === 'cache') {
                await this._query(
                    `INSERT INTO ${pgConfig.tables.cache_data} (key, value, expires_at)
                     VALUES ($1, $2, $3)
                     ON CONFLICT (key) DO UPDATE SET value = $2, expires_at = $3`,
                    [parsedKey.fullKey, jsonValue, expiresAt],
                );
                return true;
            }

            return await this.setStructuredData(parsedKey, value, ttl);
        } catch (error) {
            logger.error(`Error setting value for key ${key}:`, error);
            return false;
        }
    }

    async delete(key) {
        try {
            if (!this.isAvailable()) {
                logger.warn('PostgreSQL not available, cannot delete key');
                return false;
            }

            const canonicalKey = canonicalizeKey(key);
            const parsedKey = parseKey(canonicalKey);
            let deleted = false;

            if (parsedKey.type === 'temp' || isTempBackedType(parsedKey.type)) {
                await this._query(`DELETE FROM ${pgConfig.tables.temp_data} WHERE key = $1`, [parsedKey.fullKey]);
                deleted = true;
            } else if (parsedKey.type === 'cache') {
                await this._query(`DELETE FROM ${pgConfig.tables.cache_data} WHERE key = $1`, [parsedKey.fullKey]);
                deleted = true;
            } else {
                deleted = await this.deleteStructuredData(parsedKey);
            }

            for (const legacyKey of getLegacyVariantsForCanonical(canonicalKey)) {
                await this._query(`DELETE FROM ${pgConfig.tables.temp_data} WHERE key = $1`, [legacyKey]);
            }

            if (key !== canonicalKey) {
                await this._query(`DELETE FROM ${pgConfig.tables.temp_data} WHERE key = $1`, [key]);
            }

            return deleted;
        } catch (error) {
            logger.error(`Error deleting key ${key}:`, error);
            return false;
        }
    }

    async list(prefix) {
        try {
            if (!this.isAvailable()) {
                logger.warn('PostgreSQL not available, returning empty list');
                return [];
            }

            const keys = new Set();
            const plan = getStructuredListPlan(prefix, pgConfig.tables);
            const tempPrefixes = plan.tempPrefixes ?? [prefix];

            for (const tempPrefix of tempPrefixes) {
                const tempResult = await this._query(
                    `SELECT key FROM ${pgConfig.tables.temp_data} WHERE key LIKE $1 AND (expires_at IS NULL OR expires_at > NOW())`,
                    [`${tempPrefix}%`],
                );
                for (const row of tempResult.rows) {
                    keys.add(canonicalizeKey(row.key));
                }
            }

            const cacheResult = await this._query(
                `SELECT key FROM ${pgConfig.tables.cache_data} WHERE key LIKE $1 AND (expires_at IS NULL OR expires_at > NOW())`,
                [`${prefix}%`],
            );
            for (const row of cacheResult.rows) {
                keys.add(row.key);
            }

            for (const query of plan.queries) {
                const result = await this._query(query.sql, query.params);
                for (const row of result.rows) {
                    keys.add(query.mapKey(row));
                }
            }

            for (const staticKey of plan.staticKeys ?? []) {
                if (!staticKey.startsWith(prefix)) continue;
                if (await this.exists(staticKey)) {
                    keys.add(staticKey);
                }
            }

            return [...keys];
        } catch (error) {
            logger.error(`Error listing keys with prefix ${prefix}:`, error);
            return [];
        }
    }

    async insertVerificationAudit(record) {
        try {
            if (!this.isAvailable()) {
                return false;
            }

            const {
                guildId,
                userId,
                action,
                source = null,
                moderatorId = null,
                metadata = {},
                createdAt = new Date()
            } = record;

            const timestamp = createdAt instanceof Date ? createdAt : new Date(createdAt);

            await this._query(
                `INSERT INTO ${pgConfig.tables.verification_audit} (guild_id, user_id, action, source, moderator_id, metadata, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [guildId, userId, action, source, moderatorId, metadata, timestamp]
            );

            return true;
        } catch (error) {
            logger.error('Error inserting verification audit:', error);
            return false;
        }
    }

    async exists(key) {
        try {
            if (!this.isAvailable()) {
                return false;
            }

            const value = await this.get(key);
            return value !== null;
        } catch (error) {
            logger.error(`Error checking if key exists ${key}:`, error);
            return false;
        }
    }

    async increment(key, amount = 1) {
        try {
            if (!this.isAvailable()) {
                return amount;
            }

            const currentValue = await this.get(key, 0);
            const newValue = (typeof currentValue === 'number' ? currentValue : 0) + amount;
            await this.set(key, newValue);
            return newValue;
        } catch (error) {
            logger.error(`Error incrementing key ${key}:`, error);
            return amount;
        }
    }

    async decrement(key, amount = 1) {
        try {
            if (!this.isAvailable()) {
                return -amount;
            }

            const currentValue = await this.get(key, 0);
            const newValue = (typeof currentValue === 'number' ? currentValue : 0) - amount;
            await this.set(key, newValue);
            return newValue;
        } catch (error) {
            logger.error(`Error decrementing key ${key}:`, error);
            return -amount;
        }
    }

    async getStructuredData(parsedKey, defaultValue) {
        try {
            switch (parsedKey.type) {
                case 'guild_config':
                    const guildResult = await this._query(
                        `SELECT config FROM ${pgConfig.tables.guilds} WHERE id = $1`,
                        [parsedKey.guildId]
                    );
                    return guildResult.rows.length > 0 ? guildResult.rows[0].config : defaultValue;
                
                case 'guild_birthdays':
                    const birthdayResult = await this._query(
                        `SELECT user_id, month, day FROM ${pgConfig.tables.birthdays} WHERE guild_id = $1`,
                        [parsedKey.guildId]
                    );
                    const birthdays = {};
                    birthdayResult.rows.forEach(row => {
                        birthdays[row.user_id] = { month: row.month, day: row.day };
                    });
                    return birthdays;
                
                case 'guild_giveaways': {
                    const mergedByMessageId = new Map();
                    try {
                        let giveawayResult;
                        try {
                            giveawayResult = await this._query(
                                `SELECT message_id, guild_id, channel_id, host_id, prize,
                                        winner_count, winners_count, economy_amount, ping_role_id,
                                        required_role_id, required_level, extra_entries_role_id,
                                        extra_entries_bonus, claim_time, winner_role_id,
                                        color, end_color, image_url, thumbnail_url,
                                        ended, participants, extra_config, data, ends_at
                                 FROM ${pgConfig.tables.giveaways}
                                 WHERE guild_id = $1`,
                                [parsedKey.guildId]
                            );
                        } catch (err) {
                            if (err?.code === '42P01' || err?.code === '42703') {
                                await this.ensureGiveawaysTable();
                                giveawayResult = await this._query(
                                    `SELECT message_id, guild_id, channel_id, host_id, prize,
                                            winner_count, winners_count, economy_amount, ping_role_id,
                                            required_role_id, required_level, extra_entries_role_id,
                                            extra_entries_bonus, claim_time, winner_role_id,
                                            color, end_color, image_url, thumbnail_url,
                                            ended, participants, extra_config, data, ends_at
                                     FROM ${pgConfig.tables.giveaways}
                                     WHERE guild_id = $1`,
                                    [parsedKey.guildId]
                                );
                            } else {
                                throw err;
                            }
                        }

                        for (const row of giveawayResult.rows || []) {
                            let base = {};
                            if (row.data && typeof row.data === 'object') {
                                base = { ...row.data };
                            } else if (typeof row.data === 'string') {
                                try { base = JSON.parse(row.data); } catch {}
                            }
                            let extra = {};
                            if (row.extra_config && typeof row.extra_config === 'object') {
                                extra = row.extra_config;
                            } else if (typeof row.extra_config === 'string') {
                                try { extra = JSON.parse(row.extra_config); } catch {}
                            }
                            let sqlParticipants = Array.isArray(row.participants) ? row.participants : null;
                            if (!sqlParticipants && typeof row.participants === 'string') {
                                try {
                                    const parsed = JSON.parse(row.participants);
                                    if (Array.isArray(parsed)) sqlParticipants = parsed;
                                } catch {}
                            }
                            const dataParticipants = Array.isArray(base.participants) ? base.participants : null;
                            const mergedParticipants = (dataParticipants && dataParticipants.length >= (sqlParticipants?.length || 0))
                                ? dataParticipants
                                : (sqlParticipants || []);
                            const endsAtMs = base.endsAt ?? base.endTime ?? (row.ends_at instanceof Date ? row.ends_at.getTime() : (Number(row.ends_at) || null));
                            const msgId = String(base.messageId || row.message_id || '');
                            if (!msgId) continue;

                            mergedByMessageId.set(msgId, {
                                ...extra,
                                ...base,
                                messageId: msgId,
                                guildId: base.guildId || row.guild_id || parsedKey.guildId,
                                channelId: base.channelId || row.channel_id || null,
                                hostId: base.hostId || row.host_id || null,
                                prize: base.prize || row.prize || 'Giveaway Prize',
                                winnerCount: Number(base.winnerCount ?? row.winners_count ?? row.winner_count ?? 1) || 1,
                                economyAmount: Number(base.economyAmount ?? row.economy_amount ?? 0) || 0,
                                pingRoleId: base.pingRoleId ?? row.ping_role_id ?? null,
                                requiredRoleId: base.requiredRoleId ?? row.required_role_id ?? null,
                                requiredLevel: base.requiredLevel ?? row.required_level ?? null,
                                extraEntriesRoleId: base.extraEntriesRoleId ?? row.extra_entries_role_id ?? null,
                                extraEntriesBonus: Number(base.extraEntriesBonus ?? row.extra_entries_bonus ?? 0) || 0,
                                claimTimeMs: Number(base.claimTimeMs ?? base.claimTime ?? row.claim_time ?? 0) || 0,
                                winnerRoleId: base.winnerRoleId ?? row.winner_role_id ?? null,
                                color: base.color ?? row.color ?? '#8B5CF6',
                                endColor: base.endColor ?? row.end_color ?? null,
                                imageUrl: base.imageUrl ?? row.image_url ?? null,
                                thumbnailUrl: base.thumbnailUrl ?? row.thumbnail_url ?? null,
                                ended: Boolean(base.ended ?? base.isEnded ?? row.ended),
                                isEnded: Boolean(base.isEnded ?? base.ended ?? row.ended),
                                participants: mergedParticipants,
                                participantEntries: (base.participantEntries && typeof base.participantEntries === 'object') ? base.participantEntries : {},
                                endTime: endsAtMs,
                                endsAt: endsAtMs,
                            });
                        }
                    } catch (err) {
                        const shortCode = err?.code || 'SQL_ERR';
                        console.error('[Giveaway Read SQL Error]', {
                            message: err?.message,
                            code: err?.code,
                            detail: err?.detail,
                            column: err?.column,
                            guildId: parsedKey.guildId,
                        });
                        logger.debug(`[GW_READ:${shortCode}] Legacy giveaways select failed, using giveaways_kv fallback: ${err?.message}`);
                    }

                    const kvRows = await this.getGuildGiveawaysKv(parsedKey.guildId);
                    for (const kvItem of kvRows) {
                        if (!kvItem?.messageId) continue;
                        const msgId = String(kvItem.messageId);
                        const existing = mergedByMessageId.get(msgId);
                        if (!existing) {
                            mergedByMessageId.set(msgId, kvItem);
                        } else {
                            const kvTime = Number(kvItem.updatedAtMs || kvItem.rerolledAt || kvItem.endedAt || 0);
                            const exTime = Number(existing.updatedAtMs || existing.rerolledAt || existing.endedAt || 0);
                            const kvParticipants = Array.isArray(kvItem.participants) ? kvItem.participants.length : 0;
                            const exParticipants = Array.isArray(existing.participants) ? existing.participants.length : 0;
                            if (kvTime >= exTime || kvParticipants > exParticipants || (kvItem.ended && !existing.ended)) {
                                mergedByMessageId.set(msgId, { ...existing, ...kvItem });
                            }
                        }
                    }

                    return [...mergedByMessageId.values()];
                }
                
                case 'welcome_config':
                    const welcomeResult = await this._query(
                        `SELECT config FROM ${pgConfig.tables.welcome_configs} WHERE guild_id = $1`,
                        [parsedKey.guildId]
                    );
                    return welcomeResult.rows.length > 0 ? welcomeResult.rows[0].config : defaultValue;
                
                case 'leveling_config':
                    const levelingConfigResult = await this._query(
                        `SELECT config FROM ${pgConfig.tables.leveling_configs} WHERE guild_id = $1`,
                        [parsedKey.guildId]
                    );
                    return levelingConfigResult.rows.length > 0 ? levelingConfigResult.rows[0].config : defaultValue;
                
                case 'user_level': {
                    const userLevelResult = await this._query(
                        `SELECT xp, level, total_xp, last_message, COALESCE(last_xp_at, 0) AS last_xp_at, rank FROM ${pgConfig.tables.user_levels} WHERE guild_id = $1 AND user_id = $2`,
                        [parsedKey.guildId, parsedKey.userId]
                    );
                    if (userLevelResult.rows.length === 0) return defaultValue;
                    // Map snake_case columns to the camelCase shape consumers expect
                    const levelRow = userLevelResult.rows[0];
                    const lastMsgMs = levelRow.last_message ? new Date(levelRow.last_message).getTime() : 0;
                    const lastXpAt = Number(levelRow.last_xp_at) || lastMsgMs || 0;
                    return {
                        xp: Number(levelRow.xp) || 0,
                        level: Number(levelRow.level) || 0,
                        totalXp: Number(levelRow.total_xp) || 0,
                        lastMessage: lastMsgMs || lastXpAt,
                        lastXpAt,
                        rank: Number(levelRow.rank) || 0,
                    };
                }
                
                case 'economy': {
                    const economyResult = await this._query(
                        `SELECT balance, bank, data FROM ${pgConfig.tables.economy} WHERE guild_id = $1 AND user_id = $2`,
                        [parsedKey.guildId, parsedKey.userId]
                    );
                    if (economyResult.rows.length === 0) return defaultValue;
                    const row = economyResult.rows[0];

                    if (row.data && typeof row.data === 'object' && Object.keys(row.data).length > 0) {
                        return row.data;
                    }
                    return { wallet: Number(row.balance ?? 0) || 0, bank: Number(row.bank ?? 0) || 0 };
                }
                
                case 'afk_status': {
                    const afkResult = await this._query(
                        `SELECT reason, status_at, expires_at FROM ${pgConfig.tables.afk_status} WHERE guild_id = $1 AND user_id = $2`,
                        [parsedKey.guildId, parsedKey.userId],
                    );
                    if (afkResult.rows.length === 0) return defaultValue;
                    const row = afkResult.rows[0];
                    return {
                        reason: row.reason,
                        setAt: row.status_at,
                        expiresAt: row.expires_at,
                    };
                }
                
                case 'ticket':
                    const ticketResult = await this._query(
                        `SELECT data FROM ${pgConfig.tables.tickets} WHERE guild_id = $1 AND channel_id = $2`,
                        [parsedKey.guildId, parsedKey.channelId]
                    );
                    return ticketResult.rows.length > 0 ? ticketResult.rows[0].data : defaultValue;
                
                case 'counters':
                    const counterResult = await this._query(
                        `SELECT counters FROM ${pgConfig.tables.guilds} WHERE id = $1`,
                        [parsedKey.guildId]
                    );
                    return counterResult.rows.length > 0 ? counterResult.rows[0].counters : defaultValue;
                
                default:
                    return defaultValue;
            }
        } catch (error) {
            logger.error(`Error getting structured data for ${parsedKey.fullKey}:`, error);
            return defaultValue;
        }
    }

    async setStructuredData(parsedKey, value, ttl) {
        try {
            switch (parsedKey.type) {
                case 'guild_config':
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.guilds} (id, config, updated_at) 
                         VALUES ($1, $2, CURRENT_TIMESTAMP) 
                         ON CONFLICT (id) DO UPDATE SET config = $2, updated_at = CURRENT_TIMESTAMP`,
                        [parsedKey.guildId, value]
                    );
                    return true;
                
                case 'guild_birthdays':
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.guilds} (id, created_at) 
                         VALUES ($1, CURRENT_TIMESTAMP) 
                         ON CONFLICT (id) DO NOTHING`,
                        [parsedKey.guildId]
                    );
                    
                    await this._query(`DELETE FROM ${pgConfig.tables.birthdays} WHERE guild_id = $1`, [parsedKey.guildId]);
                    
                    for (const [userId, birthday] of Object.entries(value)) {
                        await this._query(
                            `INSERT INTO ${pgConfig.tables.users} (id, created_at) 
                             VALUES ($1, CURRENT_TIMESTAMP) 
                             ON CONFLICT (id) DO NOTHING`,
                            [userId]
                        );
                        
                        await this._query(
                            `INSERT INTO ${pgConfig.tables.birthdays} (guild_id, user_id, month, day) 
                             VALUES ($1, $2, $3, $4)`,
                            [parsedKey.guildId, userId, birthday.month, birthday.day]
                        );
                    }
                    return true;
                
                case 'guild_giveaways': {
                    const giveaways = Array.isArray(value)
                        ? value
                        : (value && typeof value === 'object' ? Object.values(value) : []);

                    const keepIds = [];
                    for (const giveaway of giveaways) {
                        if (!giveaway?.messageId) continue;
                        const msgId = String(giveaway.messageId);
                        keepIds.push(msgId);
                        const ok = await this.upsertGiveaway(parsedKey.guildId, giveaway);
                        if (!ok) {
                            return false;
                        }
                    }

                    if (keepIds.length === 0) {
                        await this._query(`DELETE FROM ${pgConfig.tables.giveaways} WHERE guild_id = $1`, [parsedKey.guildId]);
                    } else {
                        await this._query(
                            `DELETE FROM ${pgConfig.tables.giveaways} WHERE guild_id = $1 AND NOT (message_id = ANY($2::text[]))`,
                            [parsedKey.guildId, keepIds]
                        );
                    }
                    return true;
                }
                
                case 'welcome_config':
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.guilds} (id, created_at) 
                         VALUES ($1, CURRENT_TIMESTAMP) 
                         ON CONFLICT (id) DO NOTHING`,
                        [parsedKey.guildId]
                    );
                    
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.welcome_configs} (guild_id, config, updated_at) 
                         VALUES ($1, $2, CURRENT_TIMESTAMP) 
                         ON CONFLICT (guild_id) DO UPDATE SET config = $2, updated_at = CURRENT_TIMESTAMP`,
                        [parsedKey.guildId, value]
                    );
                    return true;
                
                case 'leveling_config':
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.guilds} (id, created_at) 
                         VALUES ($1, CURRENT_TIMESTAMP) 
                         ON CONFLICT (id) DO NOTHING`,
                        [parsedKey.guildId]
                    );
                    
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.leveling_configs} (guild_id, config, updated_at) 
                         VALUES ($1, $2, CURRENT_TIMESTAMP) 
                         ON CONFLICT (guild_id) DO UPDATE SET config = $2, updated_at = CURRENT_TIMESTAMP`,
                        [parsedKey.guildId, value]
                    );
                    return true;
                
                case 'user_level':
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.guilds} (id, created_at) 
                         VALUES ($1, CURRENT_TIMESTAMP) 
                         ON CONFLICT (id) DO NOTHING`,
                        [parsedKey.guildId]
                    );
                    
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.users} (id, created_at) 
                         VALUES ($1, CURRENT_TIMESTAMP) 
                         ON CONFLICT (id) DO NOTHING`,
                        [parsedKey.userId]
                    );

                    const lastMessageValue = value?.lastMessage ?? value?.last_message;
                    const normalizedLastMessage = normalizeTimestampInput(lastMessageValue, new Date());
                    const lastXpAtValue = Number(value?.lastXpAt ?? value?.last_xp_at ?? (typeof lastMessageValue === 'number' ? lastMessageValue : normalizedLastMessage.getTime())) || 0;
                    
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.user_levels} (guild_id, user_id, xp, level, total_xp, last_message, last_xp_at, rank, updated_at) 
                         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP) 
                         ON CONFLICT (guild_id, user_id) DO UPDATE SET 
                         xp = $3, level = $4, total_xp = $5, last_message = $6, last_xp_at = $7, rank = $8, updated_at = CURRENT_TIMESTAMP`,
                        [parsedKey.guildId, parsedKey.userId, value.xp || 0, value.level || 0, value.totalXp || 0, normalizedLastMessage, lastXpAtValue, value.rank || 0]
                    );
                    return true;
                
                case 'economy':
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.guilds} (id, created_at) 
                         VALUES ($1, CURRENT_TIMESTAMP) 
                         ON CONFLICT (id) DO NOTHING`,
                        [parsedKey.guildId]
                    );
                    
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.users} (id, created_at) 
                         VALUES ($1, CURRENT_TIMESTAMP) 
                         ON CONFLICT (id) DO NOTHING`,
                        [parsedKey.userId]
                    );
                    
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.economy} (guild_id, user_id, balance, bank, data, updated_at) 
                         VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP) 
                         ON CONFLICT (guild_id, user_id) DO UPDATE SET 
                         balance = $3, bank = $4, data = $5, updated_at = CURRENT_TIMESTAMP`,
                        [parsedKey.guildId, parsedKey.userId, value.wallet ?? value.balance ?? 0, value.bank ?? 0, value]
                    );
                    return true;
                
                case 'afk_status':
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.guilds} (id, created_at) 
                         VALUES ($1, CURRENT_TIMESTAMP) 
                         ON CONFLICT (id) DO NOTHING`,
                        [parsedKey.guildId]
                    );
                    
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.users} (id, created_at) 
                         VALUES ($1, CURRENT_TIMESTAMP) 
                         ON CONFLICT (id) DO NOTHING`,
                        [parsedKey.userId]
                    );
                    
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.afk_status} (guild_id, user_id, reason, expires_at) 
                         VALUES ($1, $2, $3, $4) 
                         ON CONFLICT (guild_id, user_id) DO UPDATE SET 
                         reason = $3, expires_at = $4, status_at = CURRENT_TIMESTAMP`,
                        [parsedKey.guildId, parsedKey.userId, value.reason, (value.expiresAt ?? value.expires_at) ? new Date(value.expiresAt ?? value.expires_at) : null]
                    );
                    return true;
                
                case 'ticket':
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.guilds} (id, created_at) 
                         VALUES ($1, CURRENT_TIMESTAMP) 
                         ON CONFLICT (id) DO NOTHING`,
                        [parsedKey.guildId]
                    );
                    
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.tickets} (guild_id, channel_id, data, expires_at) 
                         VALUES ($1, $2, $3, $4) 
                         ON CONFLICT (channel_id) DO UPDATE SET 
                         data = $3, expires_at = $4, updated_at = CURRENT_TIMESTAMP`,
                        [parsedKey.guildId, parsedKey.channelId, value, ttl ? new Date(Date.now() + ttl * 1000) : null]
                    );
                    return true;
                
                case 'counters':
                    await this._query(
                        `INSERT INTO ${pgConfig.tables.guilds} (id, created_at) 
                         VALUES ($1, CURRENT_TIMESTAMP) 
                         ON CONFLICT (id) DO NOTHING`,
                        [parsedKey.guildId]
                    );
                    
                    const columnCheck = await this._query(`
                        SELECT column_name 
                        FROM information_schema.columns 
                        WHERE table_name = '${pgConfig.tables.guilds}' AND column_name = 'counters'
                    `);
                    
                    if (columnCheck.rows.length === 0) {
                        logger.warn('Counters column does not exist, attempting to add it...');
                        try {
                            await this._query(`
                                ALTER TABLE ${pgConfig.tables.guilds} 
                                ADD COLUMN counters JSONB DEFAULT '[]'
                            `);
                            logger.info('Added counters column to guilds table');
                        } catch (alterError) {
                            logger.error('Failed to add counters column:', alterError);
                            throw new Error(`Counters column missing and could not be created: ${alterError.message}`);
                        }
                    }
                    
                    logger.debug('Saving counter data to PostgreSQL', { type: typeof value, isArray: Array.isArray(value) });

                    const normalizedCounters = Array.isArray(value) ? value : [];
                    const jsonString = JSON.stringify(normalizedCounters);

                    try {
                        await this._query(
                            `INSERT INTO ${pgConfig.tables.guilds} (id, counters, updated_at) 
                             VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP) 
                             ON CONFLICT (id) DO UPDATE SET counters = $2::jsonb, updated_at = CURRENT_TIMESTAMP`,
                            [parsedKey.guildId, jsonString]
                        );
                    } catch (queryError) {
                        logger.error('PostgreSQL query error', { message: queryError.message, detail: queryError.detail, hint: queryError.hint });
                        throw queryError;
                    }
                    return true;
                
                default:
                    return false;
            }
        } catch (error) {
            logger.error(`Error setting structured data for ${parsedKey.fullKey}:`, error);
            return false;
        }
    }

    async deleteStructuredData(parsedKey) {
        try {
            switch (parsedKey.type) {
                case 'guild_config':
                    await this._query(`DELETE FROM ${pgConfig.tables.guilds} WHERE id = $1`, [parsedKey.guildId]);
                    return true;
                
                case 'guild_birthdays':
                    await this._query(`DELETE FROM ${pgConfig.tables.birthdays} WHERE guild_id = $1`, [parsedKey.guildId]);
                    return true;
                
                case 'guild_giveaways':
                    await this._query(`DELETE FROM ${pgConfig.tables.giveaways} WHERE guild_id = $1`, [parsedKey.guildId]);
                    return true;
                
                case 'welcome_config':
                    await this._query(`DELETE FROM ${pgConfig.tables.welcome_configs} WHERE guild_id = $1`, [parsedKey.guildId]);
                    return true;
                
                case 'leveling_config':
                    await this._query(`DELETE FROM ${pgConfig.tables.leveling_configs} WHERE guild_id = $1`, [parsedKey.guildId]);
                    return true;
                
                case 'user_level':
                    await this._query(`DELETE FROM ${pgConfig.tables.user_levels} WHERE guild_id = $1 AND user_id = $2`, [parsedKey.guildId, parsedKey.userId]);
                    return true;
                
                case 'economy':
                    await this._query(`DELETE FROM ${pgConfig.tables.economy} WHERE guild_id = $1 AND user_id = $2`, [parsedKey.guildId, parsedKey.userId]);
                    return true;
                
                case 'afk_status':
                    await this._query(`DELETE FROM ${pgConfig.tables.afk_status} WHERE guild_id = $1 AND user_id = $2`, [parsedKey.guildId, parsedKey.userId]);
                    return true;
                
                case 'ticket':
                    await this._query(`DELETE FROM ${pgConfig.tables.tickets} WHERE guild_id = $1 AND channel_id = $2`, [parsedKey.guildId, parsedKey.channelId]);
                    return true;

                case 'counters':
                    await this._query(
                        `UPDATE ${pgConfig.tables.guilds} SET counters = '[]'::jsonb, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
                        [parsedKey.guildId],
                    );
                    return true;
                
                default:
                    return false;
            }
        } catch (error) {
            logger.error(`Error deleting structured data for ${parsedKey.fullKey}:`, error);
            return false;
        }
    }

    async disconnect() {
        try {
            if (this.pool) {
                await this.pool.end();
                logger.info('PostgreSQL connection closed');
            }
        } catch (error) {
            logger.error('Error closing PostgreSQL connection:', error);
        }
    }

    async saveTicketTranscript(record) {
        try {
            if (!this.isAvailable()) {
                return false;
            }
            const {
                guildId,
                channelId,
                ticketNumber = null,
                channelName = null,
                ownerUserId = null,
                closedById = null,
                htmlContent,
                textContent,
                messageCount = 0,
            } = record;

            await this._query(
                `INSERT INTO ${pgConfig.tables.ticket_transcripts}
                 (guild_id, channel_id, ticket_number, channel_name, owner_user_id, closed_by_id, html_content, text_content, message_count)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                 ON CONFLICT (guild_id, channel_id) DO UPDATE SET
                   ticket_number = EXCLUDED.ticket_number,
                   channel_name = EXCLUDED.channel_name,
                   owner_user_id = COALESCE(EXCLUDED.owner_user_id, ${pgConfig.tables.ticket_transcripts}.owner_user_id),
                   closed_by_id = COALESCE(EXCLUDED.closed_by_id, ${pgConfig.tables.ticket_transcripts}.closed_by_id),
                   html_content = EXCLUDED.html_content,
                   text_content = EXCLUDED.text_content,
                   message_count = EXCLUDED.message_count`,
                [guildId, channelId, ticketNumber, channelName, ownerUserId, closedById, htmlContent, textContent, messageCount]
            );
            return true;
        } catch (error) {
            logger.error('Error saving ticket transcript:', error);
            return false;
        }
    }

    async isGuildProActive(guildId) {
        if (!this.isAvailable() || !guildId) return false;
        try {
            const res = await this._query(
                `SELECT tier, status, grace_period_until, current_period_end
                 FROM ${pgConfig.tables.guild_subscriptions}
                 WHERE guild_id = $1 LIMIT 1`,
                [guildId]
            );
            const row = res.rows[0];
            if (!row || !row.tier || row.tier === 'free') return false;
            const now = Date.now();
            if (row.status === 'active') {
                const endMs = row.current_period_end ? new Date(row.current_period_end).getTime() : 0;
                return !endMs || endMs > now - 86_400_000;
            }
            if (row.status === 'grace_period') {
                const graceMs = row.grace_period_until ? new Date(row.grace_period_until).getTime() : 0;
                return graceMs > now;
            }
            return false;
        } catch {
            return false;
        }
    }

    async listTicketTranscripts(guildId, { ownerUserId = null, limit = 25, offset = 0 } = {}) {
        try {
            if (!this.isAvailable()) {
                return [];
            }
            const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
            const safeOffset = Math.max(Number(offset) || 0, 0);
            const isPro = await this.isGuildProActive(guildId);
            const retentionClause = isPro ? '' : `AND created_at >= NOW() - INTERVAL '30 days'`;

            if (ownerUserId) {
                const res = await this._query(
                    `SELECT id, guild_id, channel_id, ticket_number, channel_name, owner_user_id, closed_by_id, message_count, created_at
                     FROM ${pgConfig.tables.ticket_transcripts}
                     WHERE guild_id = $1 AND owner_user_id = $2 ${retentionClause}
                     ORDER BY created_at DESC
                     LIMIT $3 OFFSET $4`,
                    [guildId, ownerUserId, safeLimit, safeOffset]
                );
                return res.rows;
            }

            const res = await this._query(
                `SELECT id, guild_id, channel_id, ticket_number, channel_name, owner_user_id, closed_by_id, message_count, created_at
                 FROM ${pgConfig.tables.ticket_transcripts}
                 WHERE guild_id = $1 ${retentionClause}
                 ORDER BY created_at DESC
                 LIMIT $2 OFFSET $3`,
                [guildId, safeLimit, safeOffset]
            );
            return res.rows;
        } catch (error) {
            logger.error('Error listing ticket transcripts:', error);
            return [];
        }
    }

    async getTicketTranscript(guildId, channelId, ownerUserId = null) {
        try {
            if (!this.isAvailable()) {
                return null;
            }
            const isPro = await this.isGuildProActive(guildId);
            const retentionClause = isPro ? '' : `AND created_at >= NOW() - INTERVAL '30 days'`;

            if (ownerUserId) {
                const res = await this._query(
                    `SELECT * FROM ${pgConfig.tables.ticket_transcripts}
                     WHERE guild_id = $1 AND channel_id = $2 AND owner_user_id = $3 ${retentionClause}
                     LIMIT 1`,
                    [guildId, channelId, ownerUserId]
                );
                return res.rows[0] || null;
            }
            const res = await this._query(
                `SELECT * FROM ${pgConfig.tables.ticket_transcripts}
                 WHERE guild_id = $1 AND channel_id = $2 ${retentionClause}
                 LIMIT 1`,
                [guildId, channelId]
            );
            return res.rows[0] || null;
        } catch (error) {
            logger.error('Error getting ticket transcript:', error);
            return null;
        }
    }

    async getTopUserLevels(guildId, limit = 50) {
        try {
            if (!this.isAvailable()) {
                return null;
            }
            const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
            const res = await this._query(
                `SELECT user_id, xp, level, total_xp, last_message, rank
                 FROM ${pgConfig.tables.user_levels}
                 WHERE guild_id = $1 AND (total_xp > 0 OR level > 0)
                 ORDER BY total_xp DESC, level DESC
                 LIMIT $2`,
                [guildId, safeLimit]
            );
            return res.rows.map((row, index) => ({
                userId: row.user_id,
                xp: Number(row.xp) || 0,
                level: Number(row.level) || 0,
                totalXp: Number(row.total_xp) || 0,
                lastMessage: Number(row.last_message) || 0,
                rank: index + 1,
            }));
        } catch (error) {
            logger.error('Error fetching top user levels:', error);
            return null;
        }
    }

    async getTopEconomy(guildId, limit = 50) {
        try {
            if (!this.isAvailable()) {
                return null;
            }
            const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
            const res = await this._query(
                `SELECT user_id, balance, bank, data
                 FROM ${pgConfig.tables.economy}
                 WHERE guild_id = $1
                 ORDER BY (balance + bank) DESC
                 LIMIT $2`,
                [guildId, safeLimit]
            );
            return res.rows.map((row, index) => {
                const wallet = Number(row.data?.wallet ?? row.balance ?? 0);
                const bank = Number(row.data?.bank ?? row.bank ?? 0);
                return {
                    userId: row.user_id,
                    wallet,
                    bank,
                    netWorth: wallet + bank,
                    level: Number(row.data?.level ?? 1),
                    rank: index + 1,
                };
            });
        } catch (error) {
            logger.error('Error fetching top economy:', error);
            return null;
        }
    }

    async ensureUserLevelsColumns() {
        if (!this.isAvailable()) {
            return false;
        }
        await this._query(
            `ALTER TABLE ${pgConfig.tables.user_levels} ADD COLUMN IF NOT EXISTS last_xp_at BIGINT DEFAULT 0`
        );
        return true;
    }

    async ensureGiveawaysTable() {
        if (!this.isAvailable()) {
            return false;
        }
        const table = pgConfig.tables.giveaways;
        await this._query(`
            CREATE TABLE IF NOT EXISTS ${table} (
                id SERIAL PRIMARY KEY,
                guild_id VARCHAR(20),
                message_id VARCHAR(20) NOT NULL,
                channel_id VARCHAR(20),
                host_id VARCHAR(20),
                prize TEXT,
                winners JSONB NOT NULL DEFAULT '[]',
                winner_count INTEGER DEFAULT 1,
                winners_count INTEGER DEFAULT 1,
                economy_amount BIGINT DEFAULT 0,
                ping_role_id VARCHAR(20),
                required_role_id VARCHAR(20),
                required_level INTEGER,
                extra_entries JSONB NOT NULL DEFAULT '{}',
                extra_entries_role_id VARCHAR(20),
                extra_entries_bonus INTEGER DEFAULT 0,
                claim_time BIGINT DEFAULT 0,
                winner_role_id VARCHAR(20),
                color VARCHAR(32),
                end_color VARCHAR(32),
                image_url TEXT,
                thumbnail_url TEXT,
                ended BOOLEAN DEFAULT false,
                participants JSONB NOT NULL DEFAULT '[]',
                extra_config JSONB NOT NULL DEFAULT '{}',
                data JSONB NOT NULL DEFAULT '{}',
                ends_at TIMESTAMP,
                end_time BIGINT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (guild_id) REFERENCES ${pgConfig.tables.guilds}(id) ON DELETE CASCADE,
                UNIQUE(guild_id, message_id)
            )
        `);
        const extraColumns = [
            'message_id VARCHAR(20)',
            'guild_id VARCHAR(20)',
            'channel_id VARCHAR(20)',
            'host_id VARCHAR(20)',
            'prize TEXT',
            "winners JSONB DEFAULT '[]'",
            'winner_count INTEGER DEFAULT 1',
            'winners_count INTEGER DEFAULT 1',
            'ends_at TIMESTAMP',
            'end_time BIGINT',
            'ended BOOLEAN DEFAULT false',
            'economy_amount BIGINT DEFAULT 0',
            'ping_role_id VARCHAR(20)',
            'required_role_id VARCHAR(20)',
            'required_level INTEGER',
            "extra_entries JSONB DEFAULT '{}'",
            'extra_entries_role_id VARCHAR(20)',
            'extra_entries_bonus INTEGER DEFAULT 0',
            'claim_time BIGINT DEFAULT 0',
            'winner_role_id VARCHAR(20)',
            'color VARCHAR(32)',
            'end_color VARCHAR(32)',
            'image_url TEXT',
            'thumbnail_url TEXT',
            "participants JSONB DEFAULT '[]'",
            "extra_config JSONB DEFAULT '{}'",
            "data JSONB DEFAULT '{}'",
            'created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
            'updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ];
        for (const colDef of extraColumns) {
            try {
                await this._query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${colDef}`);
            } catch (colErr) {
                logger.warn(`Giveaways column migration warning (${colDef}): ${colErr?.message}`);
            }
        }

        const nullableColumns = [
            'guild_id',
            'channel_id',
            'host_id',
            'prize',
            'winners',
            'winner_count',
            'winners_count',
            'ends_at',
            'end_time',
            'ended',
            'economy_amount',
            'ping_role_id',
            'required_role_id',
            'required_level',
            'extra_entries',
            'extra_entries_role_id',
            'extra_entries_bonus',
            'claim_time',
            'winner_role_id',
            'color',
            'end_color',
            'image_url',
            'thumbnail_url',
            'participants',
            'extra_config',
            'data',
            'created_at',
            'updated_at',
            'title',
            'description',
            'duration',
            'duration_ms',
        ];
        for (const colName of nullableColumns) {
            try {
                await this._query(`
                    DO $$ BEGIN
                        ALTER TABLE ${table} ALTER COLUMN ${colName} DROP NOT NULL;
                    EXCEPTION WHEN undefined_column THEN NULL;
                    END $$;
                `);
            } catch (dropErr) {
                logger.warn(`Giveaways DROP NOT NULL warning (${colName}): ${dropErr?.message}`);
            }
        }

        await this._query(
            `CREATE UNIQUE INDEX IF NOT EXISTS idx_giveaways_guild_message_unique ON ${table}(guild_id, message_id)`
        ).catch((idxErr) => {
            logger.warn(`Could not ensure unique index on ${table}(guild_id, message_id): ${idxErr?.message}`);
        });

        let colInfo = await this._query(
            `SELECT column_name, data_type, is_nullable, column_default
             FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = $1`,
            [table]
        ).catch(() => ({ rows: [] }));
        if (!colInfo.rows?.length) {
            colInfo = await this._query(
                `SELECT column_name, data_type, is_nullable, column_default
                 FROM information_schema.columns
                 WHERE table_name = $1`,
                [table]
            ).catch(() => ({ rows: [] }));
        }

        const findCol = (name) => (colInfo.rows || []).find((r) => r.column_name === name);
        const isNumericType = (dt) => ['bigint', 'integer', 'smallint', 'numeric', 'double precision', 'real'].includes(String(dt || '').toLowerCase());
        const isJsonType = (dt) => ['json', 'jsonb'].includes(String(dt || '').toLowerCase());
        const isArrayType = (dt) => String(dt || '').toLowerCase() === 'array';

        const endsAtCol = findCol('ends_at');
        const endTimeCol = findCol('end_time');
        const winnersCol = findCol('winners');
        const participantsCol = findCol('participants');
        const extraEntriesCol = findCol('extra_entries');
        const extraConfigCol = findCol('extra_config');
        const dataCol = findCol('data');
        const createdAtCol = findCol('created_at');
        const idCol = findCol('id');

        this._giveawaysSchemaInfo = {
            endsAtIsNumeric: isNumericType(endsAtCol?.data_type),
            endTimeIsNumeric: endTimeCol ? isNumericType(endTimeCol.data_type) : true,
            winnersIsNumeric: isNumericType(winnersCol?.data_type),
            winnersIsJson: !winnersCol || isJsonType(winnersCol?.data_type),
            winnersIsArray: isArrayType(winnersCol?.data_type),
            participantsIsJson: !participantsCol || isJsonType(participantsCol?.data_type),
            participantsIsArray: isArrayType(participantsCol?.data_type),
            extraEntriesIsNumeric: isNumericType(extraEntriesCol?.data_type),
            extraEntriesIsJson: !extraEntriesCol || isJsonType(extraEntriesCol?.data_type),
            extraConfigIsJson: !extraConfigCol || isJsonType(extraConfigCol?.data_type),
            dataIsJson: !dataCol || isJsonType(dataCol?.data_type),
            createdAtIsNumeric: isNumericType(createdAtCol?.data_type),
            idNeedsExplicitText: Boolean(
                idCol &&
                idCol.is_nullable === 'NO' &&
                !idCol.column_default &&
                !isNumericType(idCol.data_type)
            ),
        };
        return true;
    }

    async ensureGiveawaysKvTable() {
        if (!this.isAvailable()) {
            return false;
        }
        const table = pgConfig.tables.giveaways_kv;
        await this._query(`
            CREATE TABLE IF NOT EXISTS ${table} (
                id VARCHAR(64) PRIMARY KEY,
                guild_id VARCHAR(32) NOT NULL,
                message_id VARCHAR(32) NOT NULL,
                ends_at BIGINT NOT NULL DEFAULT 0,
                ended BOOLEAN NOT NULL DEFAULT false,
                payload JSONB NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(guild_id, message_id)
            )
        `);
        await this._query(`CREATE INDEX IF NOT EXISTS idx_giveaways_kv_guild_id ON ${table}(guild_id)`).catch(() => {});
        await this._query(`CREATE INDEX IF NOT EXISTS idx_giveaways_kv_ended_ends_at ON ${table}(ended, ends_at)`).catch(() => {});
        return true;
    }

    _logGiveawaySqlError(stage, err, context = {}) {
        const shortCode = err?.code || 'SQL_ERR';
        const errPayload = {
            message: err?.message || String(err),
            code: err?.code || null,
            detail: err?.detail || null,
            column: err?.column || null,
            constraint: err?.constraint || null,
            ...context,
        };
        console.error(`[Giveaway ${stage} SQL Error]`, errPayload);
        logger.error(`Giveaway ${stage} DB Error [${shortCode}]: ${errPayload.message}`, errPayload);
        logger.debug(`[GW_DB:${shortCode}] stage=${stage} col=${errPayload.column || 'n/a'} detail=${errPayload.detail || 'n/a'}`);
        return shortCode;
    }

    async upsertGiveawayKv(guildId, giveaway) {
        if (!this.isAvailable() || !guildId || !giveaway?.messageId) {
            return false;
        }
        const messageId = String(giveaway.messageId);
        const endsAtMs = Math.max(0, Math.floor(Number(giveaway.endsAt ?? giveaway.endTime ?? 0) || 0));
        const ended = Boolean(giveaway.ended || giveaway.isEnded);
        const payloadObj = {
            ...giveaway,
            guildId: String(guildId),
            messageId,
            endsAt: endsAtMs,
            endTime: endsAtMs,
            ended,
            isEnded: ended,
            updatedAtMs: Date.now(),
        };

        const runKvUpsert = async () => {
            await this._query(
                `INSERT INTO ${pgConfig.tables.giveaways_kv}
                    (id, guild_id, message_id, ends_at, ended, payload, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6::jsonb, CURRENT_TIMESTAMP)
                 ON CONFLICT (id) DO UPDATE SET
                    guild_id = EXCLUDED.guild_id,
                    message_id = EXCLUDED.message_id,
                    ends_at = EXCLUDED.ends_at,
                    ended = EXCLUDED.ended,
                    payload = EXCLUDED.payload,
                    updated_at = CURRENT_TIMESTAMP`,
                [messageId, String(guildId), messageId, endsAtMs, ended, JSON.stringify(payloadObj)]
            );
        };

        try {
            await runKvUpsert();
            return true;
        } catch (err) {
            if (err?.code === '42P01' || err?.code === '42703') {
                await this.ensureGiveawaysKvTable();
                await runKvUpsert();
                return true;
            }
            this._logGiveawaySqlError('KV_UPSERT', err, { guildId, messageId });
            return false;
        }
    }

    async getGiveawayKv(guildId, messageId) {
        if (!this.isAvailable() || !messageId) return null;
        try {
            const res = guildId
                ? await this._query(
                    `SELECT payload FROM ${pgConfig.tables.giveaways_kv} WHERE guild_id = $1 AND message_id = $2 LIMIT 1`,
                    [String(guildId), String(messageId)]
                )
                : await this._query(
                    `SELECT payload FROM ${pgConfig.tables.giveaways_kv} WHERE message_id = $1 OR id = $1 LIMIT 1`,
                    [String(messageId)]
                );
            return res.rows?.[0]?.payload || null;
        } catch (err) {
            if (err?.code === '42P01') {
                await this.ensureGiveawaysKvTable().catch(() => {});
                return null;
            }
            this._logGiveawaySqlError('KV_GET', err, { guildId, messageId });
            return null;
        }
    }

    async getGuildGiveawaysKv(guildId) {
        if (!this.isAvailable() || !guildId) return [];
        try {
            const res = await this._query(
                `SELECT payload FROM ${pgConfig.tables.giveaways_kv} WHERE guild_id = $1`,
                [String(guildId)]
            );
            return (res.rows || []).map((r) => r.payload).filter(Boolean);
        } catch (err) {
            if (err?.code === '42P01') {
                await this.ensureGiveawaysKvTable().catch(() => {});
                return [];
            }
            this._logGiveawaySqlError('KV_LIST', err, { guildId });
            return [];
        }
    }

    async getEndedGiveawaysKv(now = Date.now()) {
        if (!this.isAvailable()) return [];
        try {
            const res = await this._query(
                `SELECT id, guild_id, message_id, ends_at, payload
                 FROM ${pgConfig.tables.giveaways_kv}
                 WHERE ended = false AND ends_at > 0 AND ends_at <= $1
                 ORDER BY ends_at ASC`,
                [Math.floor(Number(now) || Date.now())]
            );
            return (res.rows || []).map((row) => ({
                id: row.id || row.message_id,
                guild_id: row.guild_id,
                message_id: row.message_id,
                data: row.payload,
                ends_at: new Date(Number(row.ends_at)),
            }));
        } catch (err) {
            if (err?.code === '42P01') {
                await this.ensureGiveawaysKvTable().catch(() => {});
                return [];
            }
            this._logGiveawaySqlError('KV_ENDED', err);
            return [];
        }
    }

    async markGiveawayEndedKv(giveawayId, endedData = {}) {
        if (!this.isAvailable() || !giveawayId) return false;
        try {
            const existing = await this.getGiveawayKv(endedData?.guildId || null, String(giveawayId));
            const merged = {
                ...(existing || {}),
                ...(endedData || {}),
                messageId: String(endedData?.messageId || existing?.messageId || giveawayId),
                ended: true,
                isEnded: true,
                updatedAtMs: Date.now(),
            };
            const guildId = String(merged.guildId || endedData?.guildId || '');
            if (guildId) {
                return await this.upsertGiveawayKv(guildId, merged);
            }
            await this._query(
                `UPDATE ${pgConfig.tables.giveaways_kv}
                 SET ended = true, payload = $1::jsonb, updated_at = CURRENT_TIMESTAMP
                 WHERE message_id = $2 OR id = $2`,
                [JSON.stringify(merged), String(giveawayId)]
            );
            return true;
        } catch (err) {
            this._logGiveawaySqlError('KV_MARK_ENDED', err, { giveawayId });
            return false;
        }
    }

    async deleteGiveawayKv(guildId, messageId) {
        if (!this.isAvailable() || !messageId) return false;
        try {
            const res = guildId
                ? await this._query(
                    `DELETE FROM ${pgConfig.tables.giveaways_kv} WHERE guild_id = $1 AND message_id = $2`,
                    [String(guildId), String(messageId)]
                )
                : await this._query(
                    `DELETE FROM ${pgConfig.tables.giveaways_kv} WHERE message_id = $1 OR id = $1`,
                    [String(messageId)]
                );
            return (res.rowCount || 0) > 0;
        } catch (err) {
            if (err?.code === '42P01') return false;
            this._logGiveawaySqlError('KV_DELETE', err, { guildId, messageId });
            return false;
        }
    }

    async upsertGiveaway(guildId, giveaway) {
        if (!this.isAvailable() || !guildId || !giveaway?.messageId) {
            return false;
        }

        const runUpsert = async () => {
            if (!this._giveawaysSchemaInfo) {
                await this.ensureGiveawaysTable();
            }
            const schemaInfo = this._giveawaysSchemaInfo || {};
            await this._query(
                `INSERT INTO ${pgConfig.tables.guilds} (id, created_at)
                 VALUES ($1, CURRENT_TIMESTAMP)
                 ON CONFLICT (id) DO NOTHING`,
                [guildId]
            );

            const endsAtMs = giveaway.endsAt || giveaway.endTime || null;
            const endsAtNumeric = endsAtMs ? Math.floor(Number(endsAtMs)) : null;
            const endsAtTimestamp = endsAtMs ? normalizeTimestampInput(endsAtMs, null) : null;
            const endsAtValue = endsAtMs
                ? (schemaInfo.endsAtIsNumeric ? endsAtNumeric : endsAtTimestamp)
                : null;
            const endTimeValue = endsAtMs
                ? (schemaInfo.endTimeIsNumeric ? endsAtNumeric : endsAtTimestamp)
                : null;

            const createdAtMs = giveaway.createdAt ? new Date(giveaway.createdAt).getTime() : Date.now();
            const createdAtValue = schemaInfo.createdAtIsNumeric
                ? Math.floor(Number.isFinite(createdAtMs) ? createdAtMs : Date.now())
                : normalizeTimestampInput(giveaway.createdAt || Date.now(), new Date());

            const participants = Array.isArray(giveaway.participants) ? giveaway.participants.map(String) : [];
            const winnersArr = Array.isArray(giveaway.winners) ? giveaway.winners.map(String) : [];
            const winnerCount = Number(giveaway.winnerCount ?? giveaway.winnersCount ?? 1) || 1;
            const winnersValue = schemaInfo.winnersIsNumeric
                ? winnerCount
                : (schemaInfo.winnersIsArray ? winnersArr : JSON.stringify(winnersArr));
            const participantsValue = schemaInfo.participantsIsArray
                ? participants
                : JSON.stringify(participants);

            const extraEntriesObj = giveaway.extraEntriesRoleId
                ? {
                    roleId: giveaway.extraEntriesRoleId,
                    bonus: Number(giveaway.extraEntriesBonus) || 1,
                }
                : {};
            const extraEntriesValue = schemaInfo.extraEntriesIsNumeric
                ? (Number(giveaway.extraEntriesBonus) || 0)
                : JSON.stringify(extraEntriesObj);

            const extraConfig = {
                requiredRoleId: giveaway.requiredRoleId || null,
                requiredLevel: giveaway.requiredLevel || null,
                extraEntriesRoleId: giveaway.extraEntriesRoleId || null,
                extraEntriesBonus: Number(giveaway.extraEntriesBonus) || 0,
                claimTimeMs: Number(giveaway.claimTimeMs ?? giveaway.claimTime) || 0,
                winnerRoleId: giveaway.winnerRoleId || null,
                color: giveaway.color || null,
                endColor: giveaway.endColor || null,
                imageUrl: giveaway.imageUrl || null,
                thumbnailUrl: giveaway.thumbnailUrl || null,
                participantEntries: (giveaway.participantEntries && typeof giveaway.participantEntries === 'object') ? giveaway.participantEntries : {},
                winners: winnersArr,
            };

            const columns = [
                'guild_id', 'message_id', 'channel_id', 'host_id', 'prize',
                'winners', 'winner_count', 'winners_count', 'economy_amount', 'ping_role_id',
                'required_role_id', 'required_level', 'extra_entries', 'extra_entries_role_id',
                'extra_entries_bonus', 'claim_time', 'winner_role_id',
                'color', 'end_color', 'image_url', 'thumbnail_url',
                'ended', 'participants', 'extra_config', 'data', 'ends_at', 'end_time', 'created_at',
            ];
            const params = [
                String(guildId),
                String(giveaway.messageId),
                giveaway.channelId ? String(giveaway.channelId) : null,
                giveaway.hostId ? String(giveaway.hostId) : null,
                giveaway.prize || null,
                winnersValue,
                winnerCount,
                winnerCount,
                Math.max(0, Math.floor(Number(giveaway.economyAmount) || 0)),
                giveaway.pingRoleId || null,
                giveaway.requiredRoleId || null,
                giveaway.requiredLevel ? Number(giveaway.requiredLevel) : null,
                extraEntriesValue,
                giveaway.extraEntriesRoleId || null,
                Number(giveaway.extraEntriesBonus) || 0,
                Math.max(0, Math.floor(Number(giveaway.claimTimeMs ?? giveaway.claimTime) || 0)),
                giveaway.winnerRoleId || null,
                giveaway.color || null,
                giveaway.endColor || null,
                giveaway.imageUrl || null,
                giveaway.thumbnailUrl || null,
                Boolean(giveaway.ended || giveaway.isEnded),
                participantsValue,
                JSON.stringify(extraConfig),
                JSON.stringify(giveaway),
                endsAtValue,
                endTimeValue,
                createdAtValue,
            ];

            if (schemaInfo.idNeedsExplicitText) {
                columns.push('id');
                params.push(String(giveaway.messageId));
            }

            const placeholders = params.map((_, idx) => {
                const col = columns[idx];
                if (col === 'participants' && schemaInfo.participantsIsJson) {
                    return `$${idx + 1}::jsonb`;
                }
                if (col === 'extra_config' && schemaInfo.extraConfigIsJson) {
                    return `$${idx + 1}::jsonb`;
                }
                if (col === 'data' && schemaInfo.dataIsJson) {
                    return `$${idx + 1}::jsonb`;
                }
                if (col === 'winners' && schemaInfo.winnersIsJson) {
                    return `$${idx + 1}::jsonb`;
                }
                if (col === 'extra_entries' && schemaInfo.extraEntriesIsJson) {
                    return `$${idx + 1}::jsonb`;
                }
                return `$${idx + 1}`;
            });

            const updateAssignments = columns
                .filter((col) => col !== 'guild_id' && col !== 'message_id' && col !== 'created_at' && col !== 'id')
                .map((col) => `${col} = EXCLUDED.${col}`);
            updateAssignments.push('updated_at = CURRENT_TIMESTAMP');

            try {
                await this._query(
                    `INSERT INTO ${pgConfig.tables.giveaways} (${columns.join(', ')})
                     VALUES (${placeholders.join(', ')})
                     ON CONFLICT (guild_id, message_id) DO UPDATE SET
                     ${updateAssignments.join(', ')}`,
                    params
                );
            } catch (conflictErr) {
                if (conflictErr?.code === '42P10' || conflictErr?.code === '23505') {
                    const directUpdateAssignments = columns
                        .map((col, idx) => ({ col, ph: placeholders[idx] }))
                        .filter(({ col }) => col !== 'guild_id' && col !== 'message_id' && col !== 'created_at' && col !== 'id')
                        .map(({ col, ph }) => `${col} = ${ph}`);
                    directUpdateAssignments.push('updated_at = CURRENT_TIMESTAMP');

                    const upd = await this._query(
                        `UPDATE ${pgConfig.tables.giveaways}
                         SET ${directUpdateAssignments.join(', ')}
                         WHERE guild_id = $1 AND message_id = $2`,
                        params
                    );
                    if (!upd.rowCount) {
                        await this._query(
                            `INSERT INTO ${pgConfig.tables.giveaways} (${columns.join(', ')})
                             VALUES (${placeholders.join(', ')})`,
                            params
                        );
                    }
                } else {
                    throw conflictErr;
                }
            }
        };

        try {
            await runUpsert();
            await this.upsertGiveawayKv(guildId, giveaway).catch(() => false);
            return true;
        } catch (err) {
            this._logGiveawaySqlError('Start', err, { guildId, messageId: giveaway?.messageId });
            if (err?.code === '42P01' || err?.code === '42703' || err?.code === '23502' || err?.code === '42804' || err?.code === '22P02') {
                try {
                    this._giveawaysSchemaInfo = null;
                    await this.ensureGiveawaysTable();
                    await runUpsert();
                    await this.upsertGiveawayKv(guildId, giveaway).catch(() => false);
                    return true;
                } catch (retryErr) {
                    this._logGiveawaySqlError('Start_Retry', retryErr, { guildId, messageId: giveaway?.messageId });
                }
            }
            const kvSaved = await this.upsertGiveawayKv(guildId, giveaway);
            if (kvSaved) {
                logger.warn(`[GW_FALLBACK] Saved giveaway ${giveaway?.messageId} to giveaways_kv after legacy table error.`);
                return true;
            }
            return false;
        }
    }

    async deleteGiveawayRow(guildId, messageId) {
        if (!this.isAvailable() || !guildId || !messageId) {
            return false;
        }
        let deletedPrimary = false;
        try {
            const res = await this._query(
                `DELETE FROM ${pgConfig.tables.giveaways} WHERE guild_id = $1 AND message_id = $2`,
                [guildId, String(messageId)]
            );
            deletedPrimary = (res.rowCount || 0) > 0;
        } catch (err) {
            this._logGiveawaySqlError('Delete', err, { guildId, messageId });
        }
        const deletedKv = await this.deleteGiveawayKv(guildId, messageId).catch(() => false);
        return deletedPrimary || deletedKv;
    }

    async ensureAutomodStrikesTable() {
        if (!this.isAvailable()) {
            return false;
        }
        const table = pgConfig.tables.automod_strikes;
        await this._query(`
            CREATE TABLE IF NOT EXISTS ${table} (
                guild_id VARCHAR(20) NOT NULL,
                user_id VARCHAR(20) NOT NULL,
                strikes INTEGER NOT NULL DEFAULT 0,
                total_offenses INTEGER NOT NULL DEFAULT 0,
                last_reason TEXT,
                last_offense_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (guild_id, user_id),
                FOREIGN KEY (guild_id) REFERENCES ${pgConfig.tables.guilds}(id) ON DELETE CASCADE
            )
        `);
        const extraColumns = [
            'strikes INTEGER NOT NULL DEFAULT 0',
            'total_offenses INTEGER NOT NULL DEFAULT 0',
            'last_reason TEXT',
            'last_offense_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ];
        for (const colDef of extraColumns) {
            await this._query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${colDef}`);
        }
        await this._query(
            `CREATE INDEX IF NOT EXISTS idx_automod_strikes_guild_user ON ${table}(guild_id, user_id)`
        );
        return true;
    }

    async incrementAutomodStrike(guildId, userId, reason = 'Violation') {
        if (!this.isAvailable() || !guildId || !userId) {
            return null;
        }
        const runUpsert = async () => {
            await this._query(
                `INSERT INTO ${pgConfig.tables.guilds} (id, created_at)
                 VALUES ($1, CURRENT_TIMESTAMP)
                 ON CONFLICT (id) DO NOTHING`,
                [guildId]
            );
            const res = await this._query(
                `INSERT INTO ${pgConfig.tables.automod_strikes}
                    (guild_id, user_id, strikes, total_offenses, last_reason, last_offense_at, updated_at)
                 VALUES ($1, $2, 1, 1, $3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                 ON CONFLICT (guild_id, user_id) DO UPDATE SET
                    strikes = ${pgConfig.tables.automod_strikes}.strikes + 1,
                    total_offenses = ${pgConfig.tables.automod_strikes}.total_offenses + 1,
                    last_reason = EXCLUDED.last_reason,
                    last_offense_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
                 RETURNING strikes, total_offenses, last_reason, last_offense_at`,
                [guildId, userId, reason]
            );
            return res.rows[0] || null;
        };
        try {
            return await runUpsert();
        } catch (error) {
            if (error?.code === '42P01' || error?.code === '42703') {
                await this.ensureAutomodStrikesTable();
                return await runUpsert();
            }
            logger.error(`Error incrementing automod strike for ${guildId}/${userId}:`, error);
            return null;
        }
    }

    async getAutomodStrikes(guildId, userId) {
        if (!this.isAvailable() || !guildId || !userId) {
            return null;
        }
        try {
            const res = await this._query(
                `SELECT strikes, total_offenses, last_reason, last_offense_at
                 FROM ${pgConfig.tables.automod_strikes}
                 WHERE guild_id = $1 AND user_id = $2
                 LIMIT 1`,
                [guildId, userId]
            );
            return res.rows[0] || null;
        } catch (error) {
            if (error?.code === '42P01' || error?.code === '42703') {
                await this.ensureAutomodStrikesTable();
                return null;
            }
            logger.error(`Error fetching automod strikes for ${guildId}/${userId}:`, error);
            return null;
        }
    }

    async resetAutomodStrikes(guildId, userId) {
        if (!this.isAvailable() || !guildId || !userId) {
            return false;
        }
        try {
            await this._query(
                `UPDATE ${pgConfig.tables.automod_strikes}
                 SET strikes = 0, updated_at = CURRENT_TIMESTAMP
                 WHERE guild_id = $1 AND user_id = $2`,
                [guildId, userId]
            );
            return true;
        } catch (error) {
            if (error?.code === '42P01') return true;
            logger.error(`Error resetting automod strikes for ${guildId}/${userId}:`, error);
            return false;
        }
    }

    async ensureReactionRolesTable() {
        if (!this.isAvailable()) {
            return false;
        }
        const table = pgConfig.tables.reaction_roles;
        await this._query(`
            CREATE TABLE IF NOT EXISTS ${table} (
                id SERIAL PRIMARY KEY,
                guild_id VARCHAR(20) NOT NULL,
                channel_id VARCHAR(20) NOT NULL,
                message_id VARCHAR(20) NOT NULL,
                emoji VARCHAR(128) NOT NULL,
                role_id VARCHAR(20) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(guild_id, message_id, emoji),
                FOREIGN KEY (guild_id) REFERENCES ${pgConfig.tables.guilds}(id) ON DELETE CASCADE
            )
        `);
        await this._query(
            `CREATE INDEX IF NOT EXISTS idx_reaction_roles_guild_message ON ${table}(guild_id, message_id)`
        );
        return true;
    }

    async upsertReactionRole({ guildId, channelId, messageId, emoji, roleId }) {
        if (!this.isAvailable() || !guildId || !messageId || !emoji || !roleId) {
            return null;
        }
        const runQuery = async () => {
            await this._query(
                `INSERT INTO ${pgConfig.tables.guilds} (id, created_at)
                 VALUES ($1, CURRENT_TIMESTAMP)
                 ON CONFLICT (id) DO NOTHING`,
                [guildId]
            );
            const res = await this._query(
                `INSERT INTO ${pgConfig.tables.reaction_roles} (guild_id, channel_id, message_id, emoji, role_id, updated_at)
                 VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
                 ON CONFLICT (guild_id, message_id, emoji) DO UPDATE SET
                    channel_id = EXCLUDED.channel_id,
                    role_id = EXCLUDED.role_id,
                    updated_at = CURRENT_TIMESTAMP
                 RETURNING id, guild_id, channel_id, message_id, emoji, role_id`,
                [guildId, channelId || '', messageId, emoji, roleId]
            );
            return res.rows[0] || null;
        };
        try {
            return await runQuery();
        } catch (error) {
            if (error?.code === '42P01') {
                await this.ensureReactionRolesTable();
                return await runQuery();
            }
            logger.error(`Error upserting reaction_role for ${guildId}/${messageId}:`, error);
            return null;
        }
    }

    async getReactionRolesByMessage(guildId, messageId) {
        if (!this.isAvailable() || !guildId || !messageId) {
            return [];
        }
        const runQuery = async () => {
            const res = await this._query(
                `SELECT id, guild_id, channel_id, message_id, emoji, role_id
                 FROM ${pgConfig.tables.reaction_roles}
                 WHERE guild_id = $1 AND message_id = $2`,
                [guildId, messageId]
            );
            return res.rows || [];
        };
        try {
            return await runQuery();
        } catch (error) {
            if (error?.code === '42P01') {
                await this.ensureReactionRolesTable();
                return await runQuery();
            }
            logger.error(`Error fetching reaction_roles for ${guildId}/${messageId}:`, error);
            return [];
        }
    }

    async getReactionRolesByGuild(guildId) {
        if (!this.isAvailable() || !guildId) {
            return [];
        }
        try {
            const res = await this._query(
                `SELECT id, guild_id, channel_id, message_id, emoji, role_id
                 FROM ${pgConfig.tables.reaction_roles}
                 WHERE guild_id = $1`,
                [guildId]
            );
            return res.rows || [];
        } catch (error) {
            if (error?.code === '42P01') {
                await this.ensureReactionRolesTable();
                return [];
            }
            logger.error(`Error fetching guild reaction_roles for ${guildId}:`, error);
            return [];
        }
    }

    async deleteReactionRolesForMessage(guildId, messageId) {
        if (!this.isAvailable() || !guildId || !messageId) {
            return false;
        }
        try {
            await this._query(
                `DELETE FROM ${pgConfig.tables.reaction_roles} WHERE guild_id = $1 AND message_id = $2`,
                [guildId, messageId]
            );
            return true;
        } catch (error) {
            if (error?.code === '42P01') return true;
            logger.error(`Error deleting reaction_roles for ${guildId}/${messageId}:`, error);
            return false;
        }
    }

    async ensureGuildChannelLocksTable() {
        if (!this.isAvailable()) {
            return false;
        }
        const table = pgConfig.tables.guild_channel_locks;
        await this._query(`
            CREATE TABLE IF NOT EXISTS ${table} (
                guild_id VARCHAR(20) PRIMARY KEY,
                category_id VARCHAR(20),
                economy_channel_id VARCHAR(20),
                crime_channel_id VARCHAR(20),
                games_channel_id VARCHAR(20),
                puzzle_channel_id VARCHAR(20),
                party_channel_id VARCHAR(20),
                events_channel_id VARCHAR(20),
                giveaways_channel_id VARCHAR(20),
                ticket_channel_id VARCHAR(20),
                transcripts_channel_id VARCHAR(20),
                staff_channel_id VARCHAR(20),
                mod_logs_channel_id VARCHAR(20),
                member_logs_channel_id VARCHAR(20),
                members_counter_channel_id VARCHAR(20),
                status_channel_id VARCHAR(20),
                welcome_channel_id VARCHAR(20),
                rules_channel_id VARCHAR(20),
                boosts_channel_id VARCHAR(20),
                level_channel_id VARCHAR(20),
                selfroles_channel_id VARCHAR(20),
                birthdays_channel_id VARCHAR(20),
                activity_info_channel_id VARCHAR(20),
                economy_info_channel_id VARCHAR(20),
                casino_channel_id VARCHAR(20),
                music_channel_id VARCHAR(20),
                jtc_channel_id VARCHAR(20),
                rules_message_id VARCHAR(20),
                selfroles_message_id VARCHAR(20),
                birthday_panel_message_id VARCHAR(20),
                ticket_panel_message_id VARCHAR(20),
                wanted_board_message_id VARCHAR(20),
                crime_rules_message_id VARCHAR(20),
                casino_rules_message_id VARCHAR(20),
                activity_info_message_id VARCHAR(20),
                economy_info_message_id VARCHAR(20),
                music_guide_message_id VARCHAR(20),
                ping_role_ids JSONB DEFAULT '{}',
                auto_panel_messages JSONB DEFAULT '{}',
                panel_hashes JSONB DEFAULT '{}',
                level_tier_roles JSONB DEFAULT '{}',
                achievement_roles JSONB DEFAULT '{}',
                created_ids JSONB DEFAULT '{}',
                created_channel_ids JSONB DEFAULT '[]',
                created_category_ids JSONB DEFAULT '[]',
                created_role_ids JSONB DEFAULT '[]',
                last_synced_version INTEGER NOT NULL DEFAULT 0,
                last_prompted_version INTEGER NOT NULL DEFAULT 0,
                last_notified_setup_hash VARCHAR(64),
                last_setup_dm_id VARCHAR(20),
                last_setup_channel_id VARCHAR(20),
                enforce_channels BOOLEAN NOT NULL DEFAULT true,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (guild_id) REFERENCES ${pgConfig.tables.guilds}(id) ON DELETE CASCADE
            )
        `);
        const extraColumns = [
            'puzzle_channel_id VARCHAR(20)',
            'party_channel_id VARCHAR(20)',
            'events_channel_id VARCHAR(20)',
            'giveaways_channel_id VARCHAR(20)',
            'ticket_channel_id VARCHAR(20)',
            'transcripts_channel_id VARCHAR(20)',
            'staff_channel_id VARCHAR(20)',
            'mod_logs_channel_id VARCHAR(20)',
            'member_logs_channel_id VARCHAR(20)',
            'members_counter_channel_id VARCHAR(20)',
            'status_channel_id VARCHAR(20)',
            'welcome_channel_id VARCHAR(20)',
            'rules_channel_id VARCHAR(20)',
            'boosts_channel_id VARCHAR(20)',
            'level_channel_id VARCHAR(20)',
            'selfroles_channel_id VARCHAR(20)',
            'birthdays_channel_id VARCHAR(20)',
            'activity_info_channel_id VARCHAR(20)',
            'economy_info_channel_id VARCHAR(20)',
            'casino_channel_id VARCHAR(20)',
            'music_channel_id VARCHAR(20)',
            'jtc_channel_id VARCHAR(20)',
            'rules_message_id VARCHAR(20)',
            'selfroles_message_id VARCHAR(20)',
            'birthday_panel_message_id VARCHAR(20)',
            'ticket_panel_message_id VARCHAR(20)',
            'wanted_board_message_id VARCHAR(20)',
            'crime_rules_message_id VARCHAR(20)',
            'casino_rules_message_id VARCHAR(20)',
            'activity_info_message_id VARCHAR(20)',
            'economy_info_message_id VARCHAR(20)',
            'music_guide_message_id VARCHAR(20)',
            "ping_role_ids JSONB DEFAULT '{}'",
            "auto_panel_messages JSONB DEFAULT '{}'",
            "panel_hashes JSONB DEFAULT '{}'",
            "level_tier_roles JSONB DEFAULT '{}'",
            "achievement_roles JSONB DEFAULT '{}'",
            "created_ids JSONB DEFAULT '{}'",
            "created_channel_ids JSONB DEFAULT '[]'",
            "created_category_ids JSONB DEFAULT '[]'",
            "created_role_ids JSONB DEFAULT '[]'",
            'last_synced_version INTEGER NOT NULL DEFAULT 0',
            'last_prompted_version INTEGER NOT NULL DEFAULT 0',
            'last_notified_setup_hash VARCHAR(64)',
            'last_setup_dm_id VARCHAR(20)',
            'last_setup_channel_id VARCHAR(20)',
        ];
        for (const colDef of extraColumns) {
            await this._query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${colDef}`);
        }
        return true;
    }

    _mapGuildChannelLockRow(row) {
        if (!row) return null;
        return {
            guildId: row.guild_id,
            categoryId: row.category_id || null,
            economyChannelId: row.economy_channel_id || null,
            crimeChannelId: row.crime_channel_id || null,
            gamesChannelId: row.games_channel_id || null,
            puzzleChannelId: row.puzzle_channel_id || null,
            partyChannelId: row.party_channel_id || null,
            eventsChannelId: row.events_channel_id || null,
            giveawaysChannelId: row.giveaways_channel_id || null,
            ticketChannelId: row.ticket_channel_id || null,
            transcriptsChannelId: row.transcripts_channel_id || null,
            staffChannelId: row.staff_channel_id || null,
            modLogsChannelId: row.mod_logs_channel_id || null,
            memberLogsChannelId: row.member_logs_channel_id || null,
            membersCounterChannelId: row.members_counter_channel_id || null,
            statusChannelId: row.status_channel_id || null,
            welcomeChannelId: row.welcome_channel_id || null,
            rulesChannelId: row.rules_channel_id || null,
            boostsChannelId: row.boosts_channel_id || null,
            levelChannelId: row.level_channel_id || null,
            selfrolesChannelId: row.selfroles_channel_id || null,
            birthdaysChannelId: row.birthdays_channel_id || null,
            activityInfoChannelId: row.activity_info_channel_id || null,
            economyInfoChannelId: row.economy_info_channel_id || null,
            casinoChannelId: row.casino_channel_id || null,
            musicChannelId: row.music_channel_id || null,
            jtcChannelId: row.jtc_channel_id || null,
            rulesMessageId: row.rules_message_id || null,
            selfrolesMessageId: row.selfroles_message_id || null,
            birthdayPanelMessageId: row.birthday_panel_message_id || null,
            ticketPanelMessageId: row.ticket_panel_message_id || null,
            wantedBoardMessageId: row.wanted_board_message_id || null,
            crimeRulesMessageId: row.crime_rules_message_id || null,
            casinoRulesMessageId: row.casino_rules_message_id || null,
            activityInfoMessageId: row.activity_info_message_id || null,
            economyInfoMessageId: row.economy_info_message_id || null,
            musicGuideMessageId: row.music_guide_message_id || null,
            pingRoleIds: row.ping_role_ids && typeof row.ping_role_ids === 'object' ? row.ping_role_ids : {},
            autoPanelMessages: row.auto_panel_messages && typeof row.auto_panel_messages === 'object' ? row.auto_panel_messages : {},
            panelHashes: row.panel_hashes && typeof row.panel_hashes === 'object' ? row.panel_hashes : {},
            levelTierRoles: row.level_tier_roles && typeof row.level_tier_roles === 'object' ? row.level_tier_roles : {},
            achievementRoles: row.achievement_roles && typeof row.achievement_roles === 'object' ? row.achievement_roles : {},
            createdIds: row.created_ids && typeof row.created_ids === 'object' ? row.created_ids : {},
            createdChannelIds: Array.isArray(row.created_channel_ids) ? row.created_channel_ids : [],
            createdCategoryIds: Array.isArray(row.created_category_ids) ? row.created_category_ids : [],
            createdRoleIds: Array.isArray(row.created_role_ids) ? row.created_role_ids : [],
            lastSyncedVersion: Number(row.last_synced_version) || 0,
            lastPromptedVersion: Number(row.last_prompted_version) || 0,
            lastNotifiedSetupHash: row.last_notified_setup_hash || null,
            lastSetupDmId: row.last_setup_dm_id || null,
            lastSetupChannelId: row.last_setup_channel_id || null,
            enforceChannels: row.enforce_channels !== false,
            createdAt: row.created_at || null,
            updatedAt: row.updated_at || null,
        };
    }

    async getGuildChannelLocks(guildId) {
        if (!this.isAvailable() || !guildId) {
            return null;
        }
        const query = `
            SELECT guild_id, category_id, economy_channel_id, crime_channel_id, games_channel_id, puzzle_channel_id,
                   party_channel_id, events_channel_id, giveaways_channel_id, ticket_channel_id,
                   transcripts_channel_id, staff_channel_id, mod_logs_channel_id, member_logs_channel_id,
                   members_counter_channel_id, status_channel_id,
                   welcome_channel_id, rules_channel_id, boosts_channel_id, level_channel_id, selfroles_channel_id, birthdays_channel_id,
                   activity_info_channel_id, economy_info_channel_id, casino_channel_id, music_channel_id, jtc_channel_id,
                   rules_message_id, selfroles_message_id, birthday_panel_message_id, ticket_panel_message_id,
                   wanted_board_message_id, crime_rules_message_id, casino_rules_message_id,
                   activity_info_message_id, economy_info_message_id, music_guide_message_id,
                   ping_role_ids, auto_panel_messages, panel_hashes, level_tier_roles, achievement_roles,
                   created_ids, created_channel_ids, created_category_ids, created_role_ids,
                   last_synced_version, last_prompted_version, last_notified_setup_hash, last_setup_dm_id, last_setup_channel_id,
                   enforce_channels, created_at, updated_at
            FROM ${pgConfig.tables.guild_channel_locks}
            WHERE guild_id = $1
            LIMIT 1
        `;
        try {
            const res = await this._query(query, [guildId]);
            return res.rows.length > 0 ? this._mapGuildChannelLockRow(res.rows[0]) : null;
        } catch (error) {
            if (error?.code === '42P01' || error?.code === '42703') {
                await this.ensureGuildChannelLocksTable();
                const retry = await this._query(query, [guildId]);
                return retry.rows.length > 0 ? this._mapGuildChannelLockRow(retry.rows[0]) : null;
            }
            logger.error(`Error fetching guild_channel_locks for ${guildId}:`, error);
            return null;
        }
    }

    async upsertGuildChannelLocks(guildId, lockData = {}) {
        if (!this.isAvailable() || !guildId) {
            return null;
        }
        const runUpsert = async () => {
            await this._query(
                `INSERT INTO ${pgConfig.tables.guilds} (id, created_at)
                 VALUES ($1, CURRENT_TIMESTAMP)
                 ON CONFLICT (id) DO NOTHING`,
                [guildId]
            );
            const res = await this._query(
                `INSERT INTO ${pgConfig.tables.guild_channel_locks}
                    (guild_id, category_id, economy_channel_id, crime_channel_id, games_channel_id, puzzle_channel_id,
                     party_channel_id, events_channel_id, giveaways_channel_id, ticket_channel_id,
                     transcripts_channel_id, staff_channel_id, mod_logs_channel_id, member_logs_channel_id,
                     members_counter_channel_id, status_channel_id,
                     welcome_channel_id, rules_channel_id, boosts_channel_id, level_channel_id, selfroles_channel_id, birthdays_channel_id,
                     activity_info_channel_id, economy_info_channel_id, casino_channel_id, music_channel_id, jtc_channel_id,
                     rules_message_id, selfroles_message_id, birthday_panel_message_id, ticket_panel_message_id,
                     wanted_board_message_id, crime_rules_message_id, casino_rules_message_id,
                     activity_info_message_id, economy_info_message_id, music_guide_message_id,
                     ping_role_ids, auto_panel_messages, panel_hashes, level_tier_roles, achievement_roles,
                     created_ids, created_channel_ids, created_category_ids, created_role_ids,
                     last_synced_version, last_setup_dm_id, last_setup_channel_id,
                     enforce_channels, last_prompted_version, last_notified_setup_hash, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37, $38, $39, $40, $41, $42, $43, $44, $45, $46, $47, $48, $49, $50, $51, $52, CURRENT_TIMESTAMP)
                 ON CONFLICT (guild_id) DO UPDATE SET
                    category_id = EXCLUDED.category_id,
                    economy_channel_id = EXCLUDED.economy_channel_id,
                    crime_channel_id = EXCLUDED.crime_channel_id,
                    games_channel_id = EXCLUDED.games_channel_id,
                    puzzle_channel_id = EXCLUDED.puzzle_channel_id,
                    party_channel_id = EXCLUDED.party_channel_id,
                    events_channel_id = EXCLUDED.events_channel_id,
                    giveaways_channel_id = EXCLUDED.giveaways_channel_id,
                    ticket_channel_id = EXCLUDED.ticket_channel_id,
                    transcripts_channel_id = EXCLUDED.transcripts_channel_id,
                    staff_channel_id = EXCLUDED.staff_channel_id,
                    mod_logs_channel_id = EXCLUDED.mod_logs_channel_id,
                    member_logs_channel_id = EXCLUDED.member_logs_channel_id,
                    members_counter_channel_id = EXCLUDED.members_counter_channel_id,
                    status_channel_id = EXCLUDED.status_channel_id,
                    welcome_channel_id = EXCLUDED.welcome_channel_id,
                    rules_channel_id = EXCLUDED.rules_channel_id,
                    boosts_channel_id = EXCLUDED.boosts_channel_id,
                    level_channel_id = EXCLUDED.level_channel_id,
                    selfroles_channel_id = EXCLUDED.selfroles_channel_id,
                    birthdays_channel_id = EXCLUDED.birthdays_channel_id,
                    activity_info_channel_id = EXCLUDED.activity_info_channel_id,
                    economy_info_channel_id = EXCLUDED.economy_info_channel_id,
                    casino_channel_id = EXCLUDED.casino_channel_id,
                    music_channel_id = EXCLUDED.music_channel_id,
                    jtc_channel_id = EXCLUDED.jtc_channel_id,
                    rules_message_id = EXCLUDED.rules_message_id,
                    selfroles_message_id = EXCLUDED.selfroles_message_id,
                    birthday_panel_message_id = EXCLUDED.birthday_panel_message_id,
                    ticket_panel_message_id = EXCLUDED.ticket_panel_message_id,
                    wanted_board_message_id = EXCLUDED.wanted_board_message_id,
                    crime_rules_message_id = EXCLUDED.crime_rules_message_id,
                    casino_rules_message_id = EXCLUDED.casino_rules_message_id,
                    activity_info_message_id = EXCLUDED.activity_info_message_id,
                    economy_info_message_id = EXCLUDED.economy_info_message_id,
                    music_guide_message_id = EXCLUDED.music_guide_message_id,
                    ping_role_ids = EXCLUDED.ping_role_ids,
                    auto_panel_messages = EXCLUDED.auto_panel_messages,
                    panel_hashes = EXCLUDED.panel_hashes,
                    level_tier_roles = EXCLUDED.level_tier_roles,
                    achievement_roles = EXCLUDED.achievement_roles,
                    created_ids = EXCLUDED.created_ids,
                    created_channel_ids = EXCLUDED.created_channel_ids,
                    created_category_ids = EXCLUDED.created_category_ids,
                    created_role_ids = EXCLUDED.created_role_ids,
                    last_synced_version = EXCLUDED.last_synced_version,
                    last_prompted_version = EXCLUDED.last_prompted_version,
                    last_notified_setup_hash = EXCLUDED.last_notified_setup_hash,
                    last_setup_dm_id = EXCLUDED.last_setup_dm_id,
                    last_setup_channel_id = EXCLUDED.last_setup_channel_id,
                    enforce_channels = EXCLUDED.enforce_channels,
                    updated_at = CURRENT_TIMESTAMP
                 RETURNING guild_id, category_id, economy_channel_id, crime_channel_id, games_channel_id, puzzle_channel_id,
                           party_channel_id, events_channel_id, giveaways_channel_id, ticket_channel_id,
                           transcripts_channel_id, staff_channel_id, mod_logs_channel_id, member_logs_channel_id,
                           members_counter_channel_id, status_channel_id,
                           welcome_channel_id, rules_channel_id, boosts_channel_id, level_channel_id, selfroles_channel_id, birthdays_channel_id,
                           activity_info_channel_id, economy_info_channel_id, casino_channel_id, music_channel_id, jtc_channel_id,
                           rules_message_id, selfroles_message_id, birthday_panel_message_id, ticket_panel_message_id,
                           wanted_board_message_id, crime_rules_message_id, casino_rules_message_id,
                           activity_info_message_id, economy_info_message_id, music_guide_message_id,
                           ping_role_ids, auto_panel_messages, panel_hashes, level_tier_roles, achievement_roles,
                           created_ids, created_channel_ids, created_category_ids, created_role_ids,
                           last_synced_version, last_prompted_version, last_notified_setup_hash, last_setup_dm_id, last_setup_channel_id,
                           enforce_channels, created_at, updated_at`,
                [
                    guildId,
                    lockData.categoryId ?? null,
                    lockData.economyChannelId ?? null,
                    lockData.crimeChannelId ?? null,
                    lockData.gamesChannelId ?? null,
                    lockData.puzzleChannelId ?? null,
                    lockData.partyChannelId ?? null,
                    lockData.eventsChannelId ?? null,
                    lockData.giveawaysChannelId ?? null,
                    lockData.ticketChannelId ?? null,
                    lockData.transcriptsChannelId ?? null,
                    lockData.staffChannelId ?? null,
                    lockData.modLogsChannelId ?? null,
                    lockData.memberLogsChannelId ?? null,
                    lockData.membersCounterChannelId ?? null,
                    lockData.statusChannelId ?? null,
                    lockData.welcomeChannelId ?? null,
                    lockData.rulesChannelId ?? null,
                    lockData.boostsChannelId ?? null,
                    lockData.levelChannelId ?? null,
                    lockData.selfrolesChannelId ?? null,
                    lockData.birthdaysChannelId ?? null,
                    lockData.activityInfoChannelId ?? null,
                    lockData.economyInfoChannelId ?? null,
                    lockData.casinoChannelId ?? null,
                    lockData.musicChannelId ?? null,
                    lockData.jtcChannelId ?? null,
                    lockData.rulesMessageId ?? null,
                    lockData.selfrolesMessageId ?? null,
                    lockData.birthdayPanelMessageId ?? null,
                    lockData.ticketPanelMessageId ?? null,
                    lockData.wantedBoardMessageId ?? null,
                    lockData.crimeRulesMessageId ?? null,
                    lockData.casinoRulesMessageId ?? null,
                    lockData.activityInfoMessageId ?? null,
                    lockData.economyInfoMessageId ?? null,
                    lockData.musicGuideMessageId ?? null,
                    lockData.pingRoleIds && typeof lockData.pingRoleIds === 'object' ? lockData.pingRoleIds : {},
                    lockData.autoPanelMessages && typeof lockData.autoPanelMessages === 'object' ? lockData.autoPanelMessages : {},
                    lockData.panelHashes && typeof lockData.panelHashes === 'object' ? lockData.panelHashes : {},
                    lockData.levelTierRoles && typeof lockData.levelTierRoles === 'object' ? lockData.levelTierRoles : {},
                    lockData.achievementRoles && typeof lockData.achievementRoles === 'object' ? lockData.achievementRoles : {},
                    lockData.createdIds && typeof lockData.createdIds === 'object' ? lockData.createdIds : {},
                    JSON.stringify(Array.isArray(lockData.createdChannelIds) ? lockData.createdChannelIds : []),
                    JSON.stringify(Array.isArray(lockData.createdCategoryIds) ? lockData.createdCategoryIds : []),
                    JSON.stringify(Array.isArray(lockData.createdRoleIds) ? lockData.createdRoleIds : []),
                    Number(lockData.lastSyncedVersion) || 0,
                    lockData.lastSetupDmId ?? null,
                    lockData.lastSetupChannelId ?? null,
                    lockData.enforceChannels !== false,
                    Number(lockData.lastPromptedVersion) || 0,
                    lockData.lastNotifiedSetupHash ?? null,
                ]
            );
            return this._mapGuildChannelLockRow(res.rows[0]);
        };

        try {
            return await runUpsert();
        } catch (error) {
            if (error?.code === '42P01' || error?.code === '42703') {
                await this.ensureGuildChannelLocksTable();
                return await runUpsert();
            }
            logger.error(`Error upserting guild_channel_locks for ${guildId}:`, error);
            return null;
        }
    }

    async setGuildChannelEnforcement(guildId, enforceChannels) {
        if (!this.isAvailable() || !guildId) {
            return null;
        }
        try {
            const res = await this._query(
                `UPDATE ${pgConfig.tables.guild_channel_locks}
                 SET enforce_channels = $2, updated_at = CURRENT_TIMESTAMP
                 WHERE guild_id = $1
                 RETURNING guild_id, category_id, economy_channel_id, crime_channel_id, games_channel_id, puzzle_channel_id,
                           party_channel_id, events_channel_id, giveaways_channel_id, ticket_channel_id,
                           transcripts_channel_id, staff_channel_id, mod_logs_channel_id, member_logs_channel_id,
                           members_counter_channel_id, status_channel_id,
                           welcome_channel_id, rules_channel_id, boosts_channel_id, level_channel_id, selfroles_channel_id, birthdays_channel_id,
                           activity_info_channel_id, economy_info_channel_id, casino_channel_id, music_channel_id, jtc_channel_id,
                           rules_message_id, selfroles_message_id, birthday_panel_message_id, ticket_panel_message_id,
                           wanted_board_message_id, crime_rules_message_id, casino_rules_message_id,
                           activity_info_message_id, economy_info_message_id, music_guide_message_id,
                           ping_role_ids, auto_panel_messages, panel_hashes, level_tier_roles, achievement_roles,
                           created_ids, created_channel_ids, created_category_ids, created_role_ids,
                           last_synced_version, last_prompted_version, last_notified_setup_hash, last_setup_dm_id, last_setup_channel_id,
                           enforce_channels, created_at, updated_at`,
                [guildId, Boolean(enforceChannels)]
            );
            return res.rows.length > 0 ? this._mapGuildChannelLockRow(res.rows[0]) : null;
        } catch (error) {
            if (error?.code === '42P01' || error?.code === '42703') {
                await this.ensureGuildChannelLocksTable();
                return null;
            }
            logger.error(`Error updating enforce_channels for ${guildId}:`, error);
            return null;
        }
    }

    async deleteGuildChannelLocks(guildId) {
        if (!this.isAvailable() || !guildId) {
            return false;
        }
        try {
            await this._query(
                `DELETE FROM ${pgConfig.tables.guild_channel_locks} WHERE guild_id = $1`,
                [guildId]
            );
            return true;
        } catch (error) {
            if (error?.code === '42P01') {
                return true;
            }
            logger.error(`Error deleting guild_channel_locks for ${guildId}:`, error);
            return false;
        }
    }

    async getGuildCriminals(guildId, limit = 25) {
        if (!this.isAvailable() || !guildId) {
            return [];
        }
        const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
        try {
            const res = await this._query(
                `SELECT user_id, balance, bank, data
                 FROM ${pgConfig.tables.economy}
                 WHERE guild_id = $1
                   AND (
                     COALESCE((data->>'criminalRecord')::int, 0) > 0
                     OR COALESCE((data->>'jailedUntil')::bigint, 0) > $2
                   )
                 ORDER BY
                   CASE WHEN COALESCE((data->>'jailedUntil')::bigint, 0) > $2 THEN 0 ELSE 1 END,
                   COALESCE((data->>'criminalRecord')::int, 0) DESC,
                   COALESCE((data->>'bailAmount')::bigint, 0) DESC
                 LIMIT $3`,
                [guildId, Date.now(), safeLimit]
            );
            return res.rows.map((row) => ({
                userId: row.user_id,
                wallet: Number(row.data?.wallet ?? row.balance ?? 0) || 0,
                bank: Number(row.data?.bank ?? row.bank ?? 0) || 0,
                criminalRecord: Number(row.data?.criminalRecord ?? 0) || 0,
                jailedUntil: Number(row.data?.jailedUntil ?? 0) || 0,
                bailAmount: Number(row.data?.bailAmount ?? 0) || 0,
                lastCrimeType: row.data?.lastCrimeType || null,
                lastBustedAt: Number(row.data?.lastBustedAt ?? 0) || 0,
            }));
        } catch (error) {
            logger.warn(`Error fetching guild criminals for ${guildId}:`, error?.message || error);
            return [];
        }
    }

    async ensureCustomCommandsTable() {
        if (!this.isAvailable()) {
            return false;
        }
        const table = pgConfig.tables.custom_commands;
        await this._query(`
            CREATE TABLE IF NOT EXISTS ${table} (
                guild_id VARCHAR(20) NOT NULL,
                name VARCHAR(64) NOT NULL,
                response TEXT NOT NULL,
                title VARCHAR(256),
                created_by VARCHAR(20),
                uses INTEGER DEFAULT 0,
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW(),
                PRIMARY KEY (guild_id, name)
            )
        `);
        return true;
    }

    async upsertCustomCommand({ guildId, name, response, title = null, createdBy = null }) {
        if (!this.isAvailable() || !guildId || !name) return null;
        await this.ensureCustomCommandsTable();
        const table = pgConfig.tables.custom_commands;
        const res = await this._query(
            `INSERT INTO ${table} (guild_id, name, response, title, created_by, updated_at)
             VALUES ($1, $2, $3, $4, $5, NOW())
             ON CONFLICT (guild_id, name) DO UPDATE SET
               response = EXCLUDED.response,
               title = EXCLUDED.title,
               created_by = COALESCE(EXCLUDED.created_by, ${table}.created_by),
               updated_at = NOW()
             RETURNING guild_id, name, response, title, created_by, uses, created_at, updated_at`,
            [guildId, name, response, title, createdBy]
        );
        return res.rows[0] || null;
    }

    async getCustomCommand(guildId, name) {
        if (!this.isAvailable() || !guildId || !name) return null;
        await this.ensureCustomCommandsTable();
        const res = await this._query(
            `SELECT guild_id, name, response, title, created_by, uses, created_at, updated_at
             FROM ${pgConfig.tables.custom_commands}
             WHERE guild_id = $1 AND name = $2
             LIMIT 1`,
            [guildId, name]
        );
        if (!res.rows[0]) return null;
        const r = res.rows[0];
        return {
            guildId: r.guild_id,
            name: r.name,
            response: r.response,
            title: r.title,
            createdBy: r.created_by,
            uses: Number(r.uses || 0),
            createdAt: r.created_at,
            updatedAt: r.updated_at,
        };
    }

    async listCustomCommands(guildId) {
        if (!this.isAvailable() || !guildId) return [];
        await this.ensureCustomCommandsTable();
        const res = await this._query(
            `SELECT guild_id, name, response, title, created_by, uses, created_at, updated_at
             FROM ${pgConfig.tables.custom_commands}
             WHERE guild_id = $1
             ORDER BY name ASC`,
            [guildId]
        );
        return res.rows.map((r) => ({
            guildId: r.guild_id,
            name: r.name,
            response: r.response,
            title: r.title,
            createdBy: r.created_by,
            uses: Number(r.uses || 0),
            createdAt: r.created_at,
            updatedAt: r.updated_at,
        }));
    }

    async deleteCustomCommand(guildId, name) {
        if (!this.isAvailable() || !guildId || !name) return false;
        await this.ensureCustomCommandsTable();
        const res = await this._query(
            `DELETE FROM ${pgConfig.tables.custom_commands}
             WHERE guild_id = $1 AND name = $2`,
            [guildId, name]
        );
        return (res.rowCount || 0) > 0;
    }

    async incrementCustomCommandUses(guildId, name) {
        if (!this.isAvailable() || !guildId || !name) return false;
        await this.ensureCustomCommandsTable();
        await this._query(
            `UPDATE ${pgConfig.tables.custom_commands}
             SET uses = COALESCE(uses, 0) + 1, updated_at = NOW()
             WHERE guild_id = $1 AND name = $2`,
            [guildId, name]
        );
        return true;
    }

    async getInfo() {
        try {
            if (!this.isAvailable()) {
                return null;
            }

            const result = await this._query('SELECT version()');
            return {
                version: result.rows[0].version,
                connected: this.isConnected,
                poolSize: this.pool.totalCount,
                idleCount: this.pool.idleCount,
                waitingCount: this.pool.waitingCount
            };
        } catch (error) {
            logger.error('Error getting PostgreSQL info:', error);
            return null;
        }
    }
}

const pgDb = new PostgreSQLDatabase();

export { PostgreSQLDatabase, pgDb };