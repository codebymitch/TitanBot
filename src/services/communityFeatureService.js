/** Shared durable state for community commands that do not have their own tables. */
export function communityKey(guildId, feature) {
    return `community:${guildId}:${feature}`;
}

export async function getCommunityState(client, guildId, feature, fallback = {}) {
    if (!client?.db || !guildId) return structuredClone(fallback);
    const value = await client.db.get(communityKey(guildId, feature), fallback);
    return value && typeof value === 'object' ? value : structuredClone(fallback);
}

export async function saveCommunityState(client, guildId, feature, value) {
    if (!client?.db || !guildId) throw new Error('Persistent database is unavailable.');
    await client.db.set(communityKey(guildId, feature), value);
    return value;
}

export function canManageCommunity(interaction) {
    return Boolean(interaction.memberPermissions?.has('ManageGuild'));
}

export function requireManageCommunity(interaction) {
    if (!canManageCommunity(interaction)) {
        throw new Error('You need the **Manage Server** permission to use this subcommand.');
    }
}
