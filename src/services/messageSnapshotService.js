const MAX_SNAPSHOTS = 1000;
const SNAPSHOT_TTL_MS = 24 * 60 * 60 * 1000;

const deletedMessages = new Map();
const editedMessages = new Map();

function getChannelKey(message) {
  if (!message?.guildId || !message?.channelId) {
    return null;
  }

  return `${message.guildId}:${message.channelId}`;
}

function getAttachments(message) {
  return Array.from(message?.attachments?.values?.() || [])
    .slice(0, 3)
    .map((attachment) => ({
      name: attachment.name || 'Attachment',
      url: attachment.url,
    }))
    .filter((attachment) => attachment.url);
}

function snapshotMessage(message) {
  return {
    id: message.id || null,
    authorId: message.author?.id || null,
    authorTag: message.author?.tag || message.author?.username || 'Unknown user',
    authorAvatar: message.author?.displayAvatarURL?.({ size: 128 }) || null,
    content: typeof message.content === 'string' ? message.content : '',
    createdTimestamp: Number(message.createdTimestamp) || Date.now(),
    attachments: getAttachments(message),
  };
}

function remember(map, key, value) {
  map.delete(key);
  map.set(key, value);

  while (map.size > MAX_SNAPSHOTS) {
    map.delete(map.keys().next().value);
  }
}

function getRecent(map, guildId, channelId) {
  const key = `${guildId}:${channelId}`;
  const snapshot = map.get(key);

  if (!snapshot) {
    return null;
  }

  if (Date.now() - snapshot.capturedAt > SNAPSHOT_TTL_MS) {
    map.delete(key);
    return null;
  }

  return snapshot;
}

export function rememberDeletedMessage(message) {
  const key = getChannelKey(message);
  if (!key || !message.author || message.author.bot) {
    return;
  }

  remember(deletedMessages, key, {
    ...snapshotMessage(message),
    capturedAt: Date.now(),
  });
}

export function rememberEditedMessage(oldMessage, newMessage) {
  const key = getChannelKey(newMessage);
  if (!key || !newMessage.author || newMessage.author.bot) {
    return;
  }

  const before = typeof oldMessage?.content === 'string' ? oldMessage.content : '';
  const after = typeof newMessage.content === 'string' ? newMessage.content : '';
  if (before === after) {
    return;
  }

  remember(editedMessages, key, {
    ...snapshotMessage(newMessage),
    before,
    after,
    capturedAt: Date.now(),
  });
}

export function getLastDeletedMessage(guildId, channelId) {
  return getRecent(deletedMessages, guildId, channelId);
}

export function getLastEditedMessage(guildId, channelId) {
  return getRecent(editedMessages, guildId, channelId);
}
