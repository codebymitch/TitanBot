import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

// Lock lives in the persistent data directory when one is configured (Wispbyte /
// Pterodactyl and Docker both keep DATA_DIR on a volume that survives redeploys),
// so a freshly deployed process can still see a lock held by an older process
// that the panel failed to stop. Falls back to the project root otherwise.
const LOCK_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : PROJECT_ROOT;
const LOCK_PATH = path.join(LOCK_DIR, '.bot.lock');

function isProcessAlive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        // EPERM means the process exists but is owned by another user.
        return error.code === 'EPERM';
    }
}

function readLockPid() {
    try {
        const pid = Number(fs.readFileSync(LOCK_PATH, 'utf8').trim());
        return Number.isInteger(pid) && pid > 0 ? pid : null;
    } catch {
        return null;
    }
}

// 'wx' = exclusive create: fails with EEXIST if the file already exists. Unlike a
// check-then-write (existsSync + writeFileSync), this is atomic, so two instances
// starting at the exact same instant cannot both win the lock.
function tryCreateLock() {
    const fd = fs.openSync(LOCK_PATH, 'wx');
    fs.writeSync(fd, String(process.pid));
    fs.closeSync(fd);
}

/**
 * Ensure only one bot process runs at a time. Two live instances would both
 * receive the same Discord events and reply twice.
 *
 * @returns {{ ok: boolean, pid?: number, path: string }}
 */
export function acquireSingleInstanceLock() {
    try {
        fs.mkdirSync(LOCK_DIR, { recursive: true });

        try {
            tryCreateLock();
            return { ok: true, pid: process.pid, path: LOCK_PATH };
        } catch (error) {
            if (error.code !== 'EEXIST') {
                throw error;
            }
        }

        const existingPid = readLockPid();
        if (existingPid && existingPid !== process.pid && isProcessAlive(existingPid)) {
            return { ok: false, pid: existingPid, path: LOCK_PATH };
        }

        // Stale lock (owner gone or file unreadable) — replace it.
        fs.rmSync(LOCK_PATH, { force: true });
        tryCreateLock();
        return { ok: true, pid: process.pid, path: LOCK_PATH };
    } catch (error) {
        // Never block startup because the lock cannot be managed.
        return { ok: true, pid: process.pid, path: LOCK_PATH, error };
    }
}

export function releaseSingleInstanceLock() {
    try {
        if (readLockPid() !== process.pid) return;
        fs.unlinkSync(LOCK_PATH);
    } catch {
        // Best effort only.
    }
}
