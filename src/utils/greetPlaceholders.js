// Placeholder engine for welcome / goodbye / ban / booster messages.
//
// Every message and embed field can contain tokens such as {user.mention} or
// {server.name}. Tokens that are unknown or whose value is unavailable are
// replaced with an empty string so the raw "{token}" text is never shown to
// members.

// Only tokens matching this shape are treated as placeholders. Anything else
// (e.g. a literal "{hello world}") is left untouched.
const TOKEN_PATTERN = /\{([a-zA-Z0-9_.]+)\}/g;

// Handy reference for the dashboard "Placeholders" page.
export const PLACEHOLDER_GROUPS = [
    {
        label: 'Member',
        tokens: ['{user}', '{user.mention}', '{user.name}', '{user.id}', '{user.avatar}', '{user.tag}'],
    },
    {
        label: 'Server',
        tokens: ['{server.name}', '{server.id}', '{server.membercount}', '{server.icon}', '{server.boostcount}', '{server.boostlevel}'],
    },
    {
        label: 'Time',
        tokens: ['{date}', '{time}', '{datetime}'],
    },
    {
        label: 'Moderation',
        tokens: ['{moderator}', '{moderator.mention}', '{reason}', '{channel}'],
    },
    {
        label: 'Welcome',
        tokens: ['{user.createdat}', '{user.joinedat}'],
    },
    {
        label: 'Goodbye',
        tokens: ['{user.leftat}', '{server.membercount}'],
    },
    {
        label: 'Ban',
        tokens: ['{ban.reason}', '{ban.moderator}', '{ban.date}'],
    },
    {
        label: 'Booster',
        tokens: ['{booster}', '{booster.mention}', '{server.boostcount}'],
    },
];

function timestamp(value, style = 'D') {
    if (!value) return '';
    const ms = value instanceof Date ? value.getTime() : Number(value);
    if (!Number.isFinite(ms)) return '';
    return `<t:${Math.floor(ms / 1000)}:${style}>`;
}

function safeString(value) {
    if (value === undefined || value === null) return '';
    return String(value);
}

function mentionOf(entity) {
    if (!entity) return '';
    if (entity.id) return `<@${entity.id}>`;
    return safeString(entity);
}

/**
 * Build the lookup table of token -> value from the caller's context object.
 * `data` may include any of: user, member, guild, channel, moderator, reason,
 * ban, booster, and optional counters (boostCount, boostLevel, totalBoosts).
 */
export function buildPlaceholderContext(data = {}) {
    const user = data.user || data.member?.user || null;
    const member = data.member || null;
    const guild = data.guild || null;
    const channel = data.channel || null;
    const moderator = data.moderator || null;
    const reason = data.reason ?? null;
    const ban = data.ban || null;
    const booster = data.booster || user;
    const now = new Date();

    const avatar = member?.displayAvatarURL
        ? member.displayAvatarURL({ dynamic: true })
        : user?.displayAvatarURL
          ? user.displayAvatarURL({ dynamic: true })
          : '';

    const boostCount = data.boostCount ?? guild?.premiumSubscriptionCount ?? 0;
    const boostLevel = data.boostLevel ?? guild?.premiumTier ?? 0;

    const tokens = {
        // Member
        user: mentionOf(user) || safeString(user?.username),
        username: safeString(user?.username),
        'user.mention': mentionOf(user),
        'user.id': safeString(user?.id),
        'user.name': safeString(user?.username),
        'user.username': safeString(user?.username),
        'user.tag': safeString(user?.tag),
        'user.discriminator': safeString(user?.discriminator),
        'user.avatar': avatar,
        'user.createdat': timestamp(user?.createdTimestamp),
        'user.created': timestamp(user?.createdTimestamp),
        'user.joinedat': timestamp(member?.joinedTimestamp),
        'user.joined': timestamp(member?.joinedTimestamp),
        'user.leftat': timestamp(member?.leftTimestamp || Date.now()),

        // Server
        server: safeString(guild?.name),
        'server.name': safeString(guild?.name),
        'server.id': safeString(guild?.id),
        'server.membercount': safeString(guild?.memberCount),
        'server.count': safeString(guild?.memberCount),
        'server.icon': guild?.iconURL ? guild.iconURL({ dynamic: true }) : '',
        'server.boostcount': safeString(boostCount),
        'server.boostlevel': safeString(boostLevel),
        'server.boosttier': safeString(boostLevel),
        membercount: safeString(guild?.memberCount),
        'guild.name': safeString(guild?.name),
        'guild.id': safeString(guild?.id),
        'guild.membercount': safeString(guild?.memberCount),
        'guild.memberCount': safeString(guild?.memberCount),

        // Channel
        channel: channel?.id ? `<#${channel.id}>` : '',
        'channel.name': safeString(channel?.name),

        // Moderation / ban
        moderator: safeString(moderator?.username) || mentionOf(moderator),
        'moderator.mention': mentionOf(moderator),
        'moderator.name': safeString(moderator?.username),
        reason: safeString(reason),
        'ban.reason': safeString(ban?.reason ?? reason),
        'ban.moderator': safeString((ban?.moderator || moderator)?.username) || mentionOf(ban?.moderator || moderator),
        'ban.moderator.mention': mentionOf(ban?.moderator || moderator),
        'ban.date': timestamp(ban?.date || Date.now()),
        'ban.id': safeString(ban?.userId || user?.id),

        // Booster
        booster: mentionOf(booster) || safeString(booster?.username),
        'booster.mention': mentionOf(booster),
        'booster.name': safeString(booster?.username),
        'booster.count': safeString(boostCount),

        // Time
        date: timestamp(now),
        time: timestamp(now, 't'),
        datetime: timestamp(now, 'F'),
    };

    return tokens;
}

/**
 * Replace every known placeholder in `input`. Unknown or empty tokens become an
 * empty string so raw "{token}" text is never displayed.
 */
export function applyGreetPlaceholders(input, data = {}) {
    if (typeof input !== 'string' || !input) return '';
    const tokens = buildPlaceholderContext(data);
    return input.replace(TOKEN_PATTERN, (_match, key) => {
        const lower = String(key).toLowerCase();
        const direct = tokens[key] ?? tokens[lower];
        if (direct === undefined || direct === null) return '';
        return safeString(direct);
    });
}

// Backwards-compatible alias so older callers can keep using the same name.
export const formatGreetText = applyGreetPlaceholders;

export default applyGreetPlaceholders;
