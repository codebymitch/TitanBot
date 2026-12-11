import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Lock lives in the project root so a second `node src/app.js` started from the
// same checkout (regardless of the current working directory) can detect it.
const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const LOCK_PATH = path.join(PROJECT_ROOT, '.bot.lock');

function isProcessAlive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        // EPERM means the process exists but is owned by another user.
        return error.code === 'EPERM';
    }
}

/**
 * Ensure only one bot process runs at a time. Two live instances would both
 * receive the same Discord events and reply twice.
 *
 * @returns {{ ok: boolean, pid?: number, path: string }}
 */
export function acquireSingleInstanceLock() {
    try {
        if (fs.existsSync(LOCK_PATH)) {
            const existingPid = Number(fs.readFileSync(LOCK_PATH, 'utf8').trim());
            if (
                Number.isInteger(existingPid) &&
                existingPid > 0 &&
                existingPid !== process.pid &&
                isProcessAlive(existingPid)
            ) {
                return { ok: false, pid: existingPid, path: LOCK_PATH };
            }
        }

        fs.writeFileSync(LOCK_PATH, String(process.pid), 'utf8');
        return { ok: true, pid: process.pid, path: LOCK_PATH };
    } catch (error) {
        // Never block startup because the lock cannot be managed.
        return { ok: true, pid: process.pid, path: LOCK_PATH, error };
    }
}

export function releaseSingleInstanceLock() {
    try {
        if (!fs.existsSync(LOCK_PATH)) return;
        const lockPid = Number(fs.readFileSync(LOCK_PATH, 'utf8').trim());
        if (lockPid === process.pid) {
            fs.unlinkSync(LOCK_PATH);
        }
    } catch {
        // Best effort only.
    }
}
