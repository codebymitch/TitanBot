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
