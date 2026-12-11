const recentBans = new Map();
const BAN_WINDOW_MS = 15_000;

function keyFor(guildId, userId) {
    return `${guildId}:${userId}`;
}

export function markRecentBan(guildId, userId) {
    const key = keyFor(guildId, userId);
    const expiresAt = Date.now() + BAN_WINDOW_MS;
    recentBans.set(key, expiresAt);
    const timeout = setTimeout(() => {
        if (recentBans.get(key) === expiresAt) recentBans.delete(key);
    }, BAN_WINDOW_MS);
    timeout.unref?.();
}

export function wasRecentlyBanned(guildId, userId) {
    const key = keyFor(guildId, userId);
    const expiresAt = recentBans.get(key);
    if (!expiresAt) return false;
    if (expiresAt <= Date.now()) {
        recentBans.delete(key);
        return false;
    }
    return true;
}
