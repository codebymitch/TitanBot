// fileStorage.js
//
// Persistent, dependency-free key-value store backed by a single JSON file.
// It replaces the previous PostgreSQL backend while exposing the exact same
// interface used across the bot (`get`/`set`/`delete`/`list`/`exists`/
// `increment`/`decrement`), so every feature keeps working without any
// external database server.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MemoryStorage } from './memoryStorage.js';
import { logger } from './logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_STORAGE_DIR = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(__dirname, '../../data');

const DEFAULT_STORAGE_FILE = path.join(DEFAULT_STORAGE_DIR, 'storage.json');

const SAVE_DEBOUNCE_MS = 200;

class FileStorage extends MemoryStorage {
    constructor(filePath = DEFAULT_STORAGE_FILE) {
        super();
        this.filePath = filePath;
        this.loaded = false;
        this._loadPromise = null;
        this._saveTimer = null;
        this._writeChain = Promise.resolve();
        this._dirty = false;
    }

    /** Eagerly load the backing file. Safe to call multiple times. */
    async init() {
        return this._ensureLoaded();
    }

    async _ensureLoaded() {
        if (this.loaded) {
            return;
        }
        if (!this._loadPromise) {
            this._loadPromise = this._load();
        }
        await this._loadPromise;
    }

    async _load() {
        try {
            const raw = await fs.promises.readFile(this.filePath, 'utf8');
            const parsed = JSON.parse(raw);
            const entries = parsed && typeof parsed === 'object' && parsed.entries
                ? parsed.entries
                : parsed;
            const now = Date.now();

            if (entries && typeof entries === 'object') {
                for (const [key, entry] of Object.entries(entries)) {
                    if (entry && typeof entry === 'object' && 'v' in entry) {
                        const expiresAt = entry.e ?? null;
                        if (expiresAt && now > expiresAt) {
                            continue;
                        }
                        this.data.set(key, entry.v);
                        if (expiresAt) {
                            this.expirationTimes.set(key, expiresAt);
                        }
                    } else {
                        // Tolerate a legacy plain value format ({ key: value }).
                        this.data.set(key, entry);
                    }
                }
            }

            logger.info(`Loaded ${this.data.size} entries from local storage: ${this.filePath}`);
        } catch (error) {
            if (error.code === 'ENOENT') {
                logger.info(`Local storage file not found, starting fresh: ${this.filePath}`);
            } else {
                logger.error(`Failed to read local storage file ${this.filePath}:`, error);
            }
        } finally {
            this.loaded = true;
        }
    }

    _scheduleSave() {
        this._dirty = true;
        if (this._saveTimer) {
            return;
        }
        this._saveTimer = setTimeout(() => {
            this._saveTimer = null;
            this.flush().catch((error) => logger.error('Failed to persist local storage:', error));
        }, SAVE_DEBOUNCE_MS);
        this._saveTimer.unref?.();
    }

    _snapshot() {
        const entries = {};
        for (const [key, value] of this.data.entries()) {
            const expiresAt = this.expirationTimes.get(key) ?? null;
            entries[key] = expiresAt ? { v: value, e: expiresAt } : { v: value };
        }
        return { version: 1, savedAt: Date.now(), entries };
    }

    async _write(snapshot) {
        await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true });
        const tmpPath = `${this.filePath}.tmp`;
        await fs.promises.writeFile(tmpPath, JSON.stringify(snapshot), 'utf8');
        await fs.promises.rename(tmpPath, this.filePath);
    }

    /** Force any pending writes to disk (used on graceful shutdown). */
    async flush() {
        if (this._saveTimer) {
            clearTimeout(this._saveTimer);
            this._saveTimer = null;
        }
        if (!this._dirty) {
            return;
        }
        this._dirty = false;
        const snapshot = this._snapshot();
        this._writeChain = this._writeChain
            .then(() => this._write(snapshot))
            .catch((error) => {
                this._dirty = true;
                logger.error('Failed to write local storage file:', error);
            });
        return this._writeChain;
    }

    async get(key, defaultValue = null) {
        await this._ensureLoaded();
        return super.get(key, defaultValue);
    }

    async set(key, value, ttl = null) {
        await this._ensureLoaded();
        const result = await super.set(key, value, ttl);
        this._scheduleSave();
        return result;
    }

    async delete(key) {
        await this._ensureLoaded();
        const result = await super.delete(key);
        this._scheduleSave();
        return result;
    }

    async list(prefix) {
        await this._ensureLoaded();
        return super.list(prefix);
    }

    async exists(key) {
        await this._ensureLoaded();
        return super.exists(key);
    }

    async increment(key, amount = 1) {
        await this._ensureLoaded();
        const newValue = await super.increment(key, amount);
        this._scheduleSave();
        return newValue;
    }

    async decrement(key, amount = 1) {
        await this._ensureLoaded();
        const newValue = await super.decrement(key, amount);
        this._scheduleSave();
        return newValue;
    }

    async clear() {
        await this._ensureLoaded();
        await super.clear();
        this._scheduleSave();
        return true;
    }
}

export { FileStorage, DEFAULT_STORAGE_FILE, DEFAULT_STORAGE_DIR };
