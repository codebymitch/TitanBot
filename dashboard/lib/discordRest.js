// dashboard/lib/discordRest.js — Direct Discord v10 REST API client (replaces Railway Bot Gateway)

const DISCORD_API = 'https://discord.com/api/v10';

const PERM_ADMINISTRATOR = 0x8n;
const PERM_MANAGE_GUILD = 0x20n;
const PERM_MANAGE_ROLES = 0x10000000n;
const PERM_MANAGE_CHANNELS = 0x10n;
const PERM_MANAGE_WEBHOOKS = 0x20000000n;
const PERM_BAN_MEMBERS = 0x4n;
const PERM_KICK_MEMBERS = 0x2n;
const PERM_VIEW_CHANNEL = 0x400n;
const PERM_SEND_MESSAGES = 0x800n;

const DANGEROUS_PERM_MASK =
  PERM_ADMINISTRATOR |
  PERM_MANAGE_GUILD |
  PERM_MANAGE_ROLES |
  PERM_MANAGE_CHANNELS |
  PERM_MANAGE_WEBHOOKS |
  PERM_BAN_MEMBERS |
  PERM_KICK_MEMBERS;

const circuit = {
  failures: 0,
  openedAt: 0,
  threshold: 8,
  resetMs: 15_000,
};

let botGuildIdsCache = { ids: null, expiresAt: 0 };
let botUserCache = { user: null, expiresAt: 0 };
const guildLiveCache = new Map();
const GUILD_LIVE_TTL_MS = 60_000;

export function invalidateGuildLiveCache(guildId) {
  if (guildId) {
    for (const key of guildLiveCache.keys()) {
      if (key.startsWith(`${guildId}:`)) guildLiveCache.delete(key);
    }
  } else {
    guildLiveCache.clear();
  }
}

export function getBotToken() {
  return (process.env.DISCORD_TOKEN || process.env.DISCORD_BOT_TOKEN || '').trim();
}

export async function discordFetch(pathOrUrl, options = {}, { timeoutMs = 15000 } = {}) {
  if (circuit.openedAt > 0) {
    if (Date.now() - circuit.openedAt < circuit.resetMs) {
      const err = new Error('Discord API temporarily unavailable (circuit open).');
      err.statusCode = 503;
      throw err;
    }
    circuit.openedAt = 0;
    circuit.failures = 0;
  }

  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${DISCORD_API}${pathOrUrl}`;
  const signal = AbortSignal.timeout(timeoutMs);

  const response = await fetch(url, { ...options, signal });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!response.ok) {
    if (response.status === 429 || response.status >= 500) {
      circuit.failures += 1;
      if (circuit.failures >= circuit.threshold) {
        circuit.openedAt = Date.now();
      }
    }
    const msg =
      data && typeof data === 'object' && data.message
        ? `Discord API ${response.status}: ${data.message}`
        : `Discord API ${response.status}`;
    const err = new Error(msg);
    err.statusCode = response.status;
    err.discordCode = data?.code || null;
    throw err;
  }

  circuit.failures = 0;
  return data;
}

export async function botRest(path, options = {}, timeoutMs = 15000) {
  const token = getBotToken();
  if (!token) {
    const err = new Error('DISCORD_TOKEN is not configured in environment variables.');
    err.statusCode = 503;
    throw err;
  }
  const headers = {
    Authorization: `Bot ${token}`,
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };
  return discordFetch(path, { ...options, headers }, { timeoutMs });
}

export async function fetchBotUser() {
  if (botUserCache.user && Date.now() < botUserCache.expiresAt) {
    return botUserCache.user;
  }
  const token = getBotToken();
  if (!token) return null;
  try {
    const user = await botRest('/users/@me');
    botUserCache = { user, expiresAt: Date.now() + 300_000 };
    return user;
  } catch {
    return null;
  }
}

export async function fetchBotGuildIds({ bypassCache = false } = {}) {
  const token = getBotToken();
  if (!token) return new Set();

  if (!bypassCache && botGuildIdsCache.ids && Date.now() < botGuildIdsCache.expiresAt) {
    return botGuildIdsCache.ids;
  }

  const ids = new Set();
  let after = null;
  try {
    for (let page = 0; page < 10; page++) {
      const qs = after ? `?limit=200&after=${encodeURIComponent(after)}` : '?limit=200';
      const batch = await botRest(`/users/@me/guilds${qs}`);
      if (!Array.isArray(batch) || batch.length === 0) break;
      for (const g of batch) {
        if (g?.id) ids.add(String(g.id));
      }
      if (batch.length < 200) break;
      after = batch[batch.length - 1]?.id;
      if (!after) break;
    }
    botGuildIdsCache = { ids, expiresAt: Date.now() + 15_000 };
    return ids;
  } catch {
    return botGuildIdsCache.ids || new Set();
  }
}

export async function checkBotInGuild(guildId) {
  const token = getBotToken();
  if (!token) return false;
  try {
    await botRest(`/guilds/${encodeURIComponent(guildId)}`, {}, 4000);
    return true;
  } catch {
    return false;
  }
}

export async function fetchMemberPermissions(guildId, userId, guildObj = null, rolesList = null) {
  const token = getBotToken();
  if (!token) return null;
  try {
    const [guild, member, roles] = await Promise.all([
      guildObj ? Promise.resolve(guildObj) : botRest(`/guilds/${encodeURIComponent(guildId)}`),
      botRest(`/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}`),
      rolesList ? Promise.resolve(rolesList) : botRest(`/guilds/${encodeURIComponent(guildId)}/roles`),
    ]);

    const isOwner = String(guild.owner_id) === String(userId);
    const roleMap = new Map((Array.isArray(roles) ? roles : []).map((r) => [String(r.id), r]));
    const everyone = roleMap.get(String(guildId));

    let perms = everyone ? BigInt(everyone.permissions || '0') : 0n;
    let highestPos = everyone ? Number(everyone.position || 0) : 0;

    for (const rid of member.roles || []) {
      const role = roleMap.get(String(rid));
      if (!role) continue;
      perms |= BigInt(role.permissions || '0');
      if (Number(role.position || 0) > highestPos) {
        highestPos = Number(role.position || 0);
      }
    }

    const isAdmin = isOwner || (perms & PERM_ADMINISTRATOR) === PERM_ADMINISTRATOR;
    const canManageGuild = isAdmin || (perms & PERM_MANAGE_GUILD) === PERM_MANAGE_GUILD;

    return {
      installed: true,
      inGuild: true,
      isOwner,
      isAdmin,
      canManageGuild,
      highestRolePosition: highestPos,
      permissions: perms.toString(),
      displayName: member.nick || member.user?.global_name || member.user?.username || 'Member',
      avatar: member.avatar || member.user?.avatar || null,
      member,
    };
  } catch (err) {
    if (err?.statusCode === 404) {
      return { installed: true, inGuild: false, isOwner: false, isAdmin: false, canManageGuild: false };
    }
    return null;
  }
}

function computeChannelBotCanSend(channel, guildId, botMember, roleMap, isBotAdmin) {
  if (channel.type !== 0 && channel.type !== 5) return false;
  if (isBotAdmin) return true;
  if (!botMember) return true;

  let base = 0n;
  const everyone = roleMap.get(String(guildId));
  if (everyone) base |= BigInt(everyone.permissions || '0');
  for (const rid of botMember.roles || []) {
    const r = roleMap.get(String(rid));
    if (r) base |= BigInt(r.permissions || '0');
  }

  const overwrites = Array.isArray(channel.permission_overwrites) ? channel.permission_overwrites : [];
  const everyoneOw = overwrites.find((o) => String(o.id) === String(guildId));
  if (everyoneOw) {
    base &= ~BigInt(everyoneOw.deny || '0');
    base |= BigInt(everyoneOw.allow || '0');
  }

  let roleAllow = 0n;
  let roleDeny = 0n;
  for (const rid of botMember.roles || []) {
    const ow = overwrites.find((o) => String(o.id) === String(rid));
    if (ow) {
      roleAllow |= BigInt(ow.allow || '0');
      roleDeny |= BigInt(ow.deny || '0');
    }
  }
  base = (base & ~roleDeny) | roleAllow;

  const memberOw = overwrites.find((o) => String(o.id) === String(botMember.user?.id));
  if (memberOw) {
    base = (base & ~BigInt(memberOw.deny || '0')) | BigInt(memberOw.allow || '0');
  }

  return (base & (PERM_VIEW_CHANNEL | PERM_SEND_MESSAGES)) === (PERM_VIEW_CHANNEL | PERM_SEND_MESSAGES);
}

export async function fetchGuildLiveMetadata(guildId, actorUserId = null, guildConfig = {}) {
  const cacheKey = `${guildId}:${actorUserId || 'anon'}`;
  const cached = guildLiveCache.get(cacheKey);
  let snapshot = null;
  if (cached && Date.now() < cached.expiresAt) {
    snapshot = cached.data;
  } else {
    const botUser = await fetchBotUser();
    const [guild, rawChannels, rawRoles, rawEmojis] = await Promise.all([
      botRest(`/guilds/${encodeURIComponent(guildId)}?with_counts=true`),
      botRest(`/guilds/${encodeURIComponent(guildId)}/channels`),
      botRest(`/guilds/${encodeURIComponent(guildId)}/roles`),
      botRest(`/guilds/${encodeURIComponent(guildId)}/emojis`).catch(() => []),
    ]);

    const roleMap = new Map((Array.isArray(rawRoles) ? rawRoles : []).map((r) => [String(r.id), r]));

    const [botPermInfo, actorPermInfo] = await Promise.all([
      botUser?.id ? fetchMemberPermissions(guildId, botUser.id, guild, rawRoles) : Promise.resolve(null),
      actorUserId ? fetchMemberPermissions(guildId, actorUserId, guild, rawRoles) : Promise.resolve(null),
    ]);

    const botHighestPos = botPermInfo?.highestRolePosition ?? 999;
    const isBotAdmin = Boolean(botPermInfo?.isAdmin);
    const isOwner = actorUserId ? String(guild.owner_id) === String(actorUserId) : false;
    const actorHighestPos = actorPermInfo?.highestRolePosition ?? 0;

    const channels = [...(Array.isArray(rawChannels) ? rawChannels : [])]
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((ch) => ({
        id: ch.id,
        name: ch.name,
        type: ch.type,
        parentId: ch.parent_id || null,
        position: ch.position ?? 0,
        isText: ch.type === 0 || ch.type === 5,
        isVoice: ch.type === 2 || ch.type === 13,
        isCategory: ch.type === 4,
        botCanSend: computeChannelBotCanSend(ch, guildId, botPermInfo?.member, roleMap, isBotAdmin),
      }));

    const roles = [...(Array.isArray(rawRoles) ? rawRoles : [])]
      .filter((r) => String(r.id) !== String(guildId))
      .sort((a, b) => (b.position ?? 0) - (a.position ?? 0))
      .map((r) => {
        const perms = BigInt(r.permissions || '0');
        const isDangerous = (perms & DANGEROUS_PERM_MASK) !== 0n;
        const hexColor = r.color ? `#${Number(r.color).toString(16).padStart(6, '0')}` : '#000000';
        return {
          id: r.id,
          name: r.name,
          color: hexColor,
          position: r.position ?? 0,
          managed: Boolean(r.managed),
          isDangerous,
          botAssignable: !r.managed && (r.position ?? 0) < botHighestPos,
          actorAssignable: isOwner || (r.position ?? 0) < actorHighestPos,
        };
      });

    const emojis = [...(Array.isArray(rawEmojis) ? rawEmojis : [])].slice(0, 200).map((e) => ({
      id: e.id,
      name: e.name,
      animated: Boolean(e.animated),
      url: `https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? 'gif' : 'png'}`,
      identifier: e.animated ? `<a:${e.name}:${e.id}>` : `<:${e.name}:${e.id}>`,
    }));

    snapshot = {
      guild: {
        id: guild.id,
        name: guild.name,
        icon: guild.icon || null,
        ownerId: guild.owner_id || null,
        memberCount: guild.approximate_member_count || guild.member_count || 0,
        botHighestRolePosition: botHighestPos,
        actorHighestRolePosition: actorHighestPos,
        isOwner,
      },
      channels,
      roles,
      emojis,
    };
    guildLiveCache.set(cacheKey, { data: snapshot, expiresAt: Date.now() + GUILD_LIVE_TTL_MS });
  }

  const { guild: cachedGuild, channels, roles, emojis } = snapshot;

  // Check panel message existence non-blockingly
  let ticketPanelExists = false;
  let ticketMessageUrl = null;
  if (guildConfig?.ticketPanelChannelId && guildConfig?.ticketPanelMessageId) {
    try {
      await botRest(
        `/channels/${encodeURIComponent(guildConfig.ticketPanelChannelId)}/messages/${encodeURIComponent(guildConfig.ticketPanelMessageId)}`,
        {},
        2500
      );
      ticketPanelExists = true;
      ticketMessageUrl = `https://discord.com/channels/${guildId}/${guildConfig.ticketPanelChannelId}/${guildConfig.ticketPanelMessageId}`;
    } catch {
      ticketPanelExists = false;
    }
  }

  let verifyPanelExists = false;
  let verifyMessageUrl = null;
  if (guildConfig?.verification?.channelId && guildConfig?.verification?.messageId) {
    try {
      await botRest(
        `/channels/${encodeURIComponent(guildConfig.verification.channelId)}/messages/${encodeURIComponent(guildConfig.verification.messageId)}`,
        {},
        2500
      );
      verifyPanelExists = true;
      verifyMessageUrl = `https://discord.com/channels/${guildId}/${guildConfig.verification.channelId}/${guildConfig.verification.messageId}`;
    } catch {
      verifyPanelExists = false;
    }
  }

  return {
    guild: cachedGuild,
    channels,
    roles,
    emojis,
    panels: {
      ticket: {
        exists: ticketPanelExists,
        reason: ticketPanelExists ? null : 'not_deployed',
        messageUrl: ticketMessageUrl,
      },
      verification: {
        exists: verifyPanelExists,
        reason: verifyPanelExists ? null : 'not_deployed',
        messageUrl: verifyMessageUrl,
      },
    },
    musicState: {
      connected: false,
      playing: false,
      paused: false,
      volume: guildConfig?.music?.defaultVolume ?? 75,
      loop: 'none',
      twentyFourSeven: Boolean(guildConfig?.music?.twentyFourSeven),
      voiceChannelId: null,
      currentTrack: null,
      queueLength: 0,
    },
  };
}

export function hexToInt(hex, fallback = 0x2563eb) {
  if (!hex || typeof hex !== 'string') return fallback;
  const cleaned = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return fallback;
  return parseInt(cleaned, 16);
}

export async function sendOrEditMessage(channelId, payload, existingMessageId = null) {
  if (existingMessageId) {
    try {
      return await botRest(
        `/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(existingMessageId)}`,
        { method: 'PATCH', body: JSON.stringify(payload) }
      );
    } catch (err) {
      if (err?.statusCode !== 404) throw err;
    }
  }
  return botRest(`/channels/${encodeURIComponent(channelId)}/messages`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteDiscordMessage(channelId, messageId) {
  try {
    await botRest(`/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`, {
      method: 'DELETE',
    });
    return true;
  } catch (err) {
    if (err?.statusCode === 404) return false;
    throw err;
  }
}

export async function createDiscordChannel(guildId, payload) {
  return botRest(`/guilds/${encodeURIComponent(guildId)}/channels`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function patchDiscordChannel(channelId, payload) {
  return botRest(`/channels/${encodeURIComponent(channelId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteDiscordChannel(channelId) {
  try {
    await botRest(`/channels/${encodeURIComponent(channelId)}`, { method: 'DELETE' });
    return true;
  } catch (err) {
    if (err?.statusCode === 404) return false;
    throw err;
  }
}

export async function createDiscordRole(guildId, payload) {
  return botRest(`/guilds/${encodeURIComponent(guildId)}/roles`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function executeModActionRest(guildId, action, targetUserId, reason, durationMinutes = 10, deleteDays = 0) {
  const auditHeaders = { 'X-Audit-Log-Reason': encodeURIComponent(String(reason || 'Dashboard action').slice(0, 200)) };

  switch (action) {
    case 'timeout': {
      const ms = Math.min(Math.max(1, Number(durationMinutes) || 10), 40320) * 60_000;
      const until = new Date(Date.now() + ms).toISOString();
      await botRest(`/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(targetUserId)}`, {
        method: 'PATCH',
        headers: auditHeaders,
        body: JSON.stringify({ communication_disabled_until: until }),
      });
      return { actionLabel: 'Member Timed Out', duration: `${durationMinutes}m` };
    }
    case 'untimeout': {
      await botRest(`/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(targetUserId)}`, {
        method: 'PATCH',
        headers: auditHeaders,
        body: JSON.stringify({ communication_disabled_until: null }),
      });
      return { actionLabel: 'Member Untimeouted', duration: null };
    }
    case 'kick': {
      await botRest(`/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(targetUserId)}`, {
        method: 'DELETE',
        headers: auditHeaders,
      });
      return { actionLabel: 'Member Kicked', duration: null };
    }
    case 'ban': {
      await botRest(`/guilds/${encodeURIComponent(guildId)}/bans/${encodeURIComponent(targetUserId)}`, {
        method: 'PUT',
        headers: auditHeaders,
        body: JSON.stringify({ delete_message_seconds: Math.min(7, Math.max(0, Number(deleteDays) || 0)) * 86400 }),
      });
      return { actionLabel: 'Member Banned', duration: null };
    }
    case 'unban': {
      await botRest(`/guilds/${encodeURIComponent(guildId)}/bans/${encodeURIComponent(targetUserId)}`, {
        method: 'DELETE',
        headers: auditHeaders,
      });
      return { actionLabel: 'Member Unbanned', duration: null };
    }
    case 'warn':
    default:
      return { actionLabel: 'User Warned', duration: null };
  }
}

export async function patchGuildBotProfile(guildId, { nick, avatar, banner, bio } = {}) {
  const payload = {};
  if (nick !== undefined) payload.nick = nick ? String(nick).slice(0, 32) : null;
  if (avatar !== undefined) payload.avatar = avatar || null;
  if (banner !== undefined) payload.banner = banner || null;
  if (bio !== undefined) payload.bio = bio ? String(bio).slice(0, 190) : null;

  const updated = await botRest(`/guilds/${encodeURIComponent(guildId)}/members/@me`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  invalidateGuildLiveCache(guildId);
  return updated;
}

export async function sendOwnerDmRest(userId, contentOrEmbed) {
  if (!userId) return null;
  const dmChannel = await botRest('/users/@me/channels', {
    method: 'POST',
    body: JSON.stringify({ recipient_id: String(userId) }),
  });
  if (!dmChannel?.id) return null;
  const body = typeof contentOrEmbed === 'string'
    ? { content: contentOrEmbed }
    : contentOrEmbed;
  return botRest(`/channels/${encodeURIComponent(dmChannel.id)}/messages`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

function mapDiscordEmoji(emoji) {
  const id = String(emoji?.id || '');
  const animated = Boolean(emoji?.animated);
  const ext = animated ? 'gif' : 'png';
  return {
    id,
    name: String(emoji?.name || 'emoji'),
    animated,
    available: emoji?.available !== false,
    managed: Boolean(emoji?.managed),
    requireColons: emoji?.require_colons !== false,
    url: id ? `https://cdn.discordapp.com/emojis/${id}.${ext}?size=128&quality=lossless` : null,
  };
}

export async function fetchGuildEmojisRest(guildId) {
  const rows = await botRest(`/guilds/${encodeURIComponent(guildId)}/emojis`, {}, 6000);
  return (Array.isArray(rows) ? rows : []).map(mapDiscordEmoji);
}

export async function createGuildEmojiRest(guildId, { name, imageDataUri, roles = [] }) {
  const created = await botRest(`/guilds/${encodeURIComponent(guildId)}/emojis`, {
    method: 'POST',
    body: JSON.stringify({ name, image: imageDataUri, roles }),
  }, 10_000);
  invalidateGuildLiveCache(guildId);
  return mapDiscordEmoji(created);
}

export async function renameGuildEmojiRest(guildId, emojiId, name) {
  const updated = await botRest(`/guilds/${encodeURIComponent(guildId)}/emojis/${encodeURIComponent(emojiId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  }, 6000);
  invalidateGuildLiveCache(guildId);
  return mapDiscordEmoji(updated);
}

export async function deleteGuildEmojiRest(guildId, emojiId) {
  await botRest(`/guilds/${encodeURIComponent(guildId)}/emojis/${encodeURIComponent(emojiId)}`, {
    method: 'DELETE',
  }, 6000);
  invalidateGuildLiveCache(guildId);
  return { deleted: true, id: String(emojiId) };
}

export async function fetchApplicationEmojisRest(applicationId) {
  if (!applicationId) return [];
  const data = await botRest(`/applications/${encodeURIComponent(applicationId)}/emojis`, {}, 8000);
  const items = Array.isArray(data?.items) ? data.items : (Array.isArray(data) ? data : []);
  return items.map(mapDiscordEmoji);
}

export async function createApplicationEmojiRest(applicationId, { name, imageDataUri }) {
  const created = await botRest(`/applications/${encodeURIComponent(applicationId)}/emojis`, {
    method: 'POST',
    body: JSON.stringify({ name, image: imageDataUri }),
  }, 10_000);
  return mapDiscordEmoji(created);
}

export async function deleteApplicationEmojiRest(applicationId, emojiId) {
  await botRest(`/applications/${encodeURIComponent(applicationId)}/emojis/${encodeURIComponent(emojiId)}`, {
    method: 'DELETE',
  }, 6000);
  return { deleted: true, id: String(emojiId) };
}

export async function fetchEmojiDataUriFromCdn(emojiId, animated = false) {
  const exts = animated ? ['gif', 'png'] : ['png', 'gif'];
  for (const ext of exts) {
    const cdnUrl = `https://cdn.discordapp.com/emojis/${encodeURIComponent(emojiId)}.${ext}?size=128&quality=lossless`;
    const res = await fetch(cdnUrl, { signal: AbortSignal.timeout(6000) }).catch(() => null);
    if (!res?.ok) continue;
    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength > 260_000) continue;
    const mime = ext === 'gif' ? 'image/gif' : 'image/png';
    return `data:${mime};base64,${Buffer.from(arrayBuf).toString('base64')}`;
  }
  const err = new Error('Could not fetch emoji image from Discord CDN.');
  err.statusCode = 502;
  throw err;
}

