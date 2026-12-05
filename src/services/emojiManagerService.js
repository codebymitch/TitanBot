import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { PermissionFlagsBits } from 'discord.js';
import { extractEmojiZip, MAX_EMOJI_ZIP_BYTES } from './emojiZip.js';

export const MAX_EMOJI_BYTES = 256 * 1024;
export const MAX_EMOJI_BATCH = 100;
export const EMOJI_UPLOAD_DELAY_MS = 750;
const COPY_PREVIEW_TTL_MS = 5 * 60 * 1000;
const guildUploadQueues = new Map();
const pendingCopies = new Map();
const pendingBatches = new Map();

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
const EMOJI_MENTION_PATTERN = /^<(a?):([a-zA-Z0-9_]{2,32}):(\d{15,22})>$/;
const EMOJI_ID_PATTERN = /^\d{15,22}$/;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasPermission(permissions, flag) {
  try {
    return Boolean(permissions?.has(flag));
  } catch {
    return false;
  }
}

export async function assertEmojiManagerAccess(interaction) {
  const guild = interaction.guild;
  if (!guild || !interaction.member) {
    throw new Error('Emoji Manager hanya dapat digunakan di dalam server.');
  }

  const userPermissions = interaction.memberPermissions ?? interaction.member.permissions;
  const isAuthorized = hasPermission(userPermissions, PermissionFlagsBits.Administrator)
    || hasPermission(userPermissions, PermissionFlagsBits.ManageGuildExpressions);
  if (!isAuthorized) {
    throw new Error('Perlu izin **Manage Expressions** atau **Administrator** untuk menggunakan Emoji Manager.');
  }

  let botMember = guild.members.me;
  if (!botMember && typeof guild.members.fetchMe === 'function') {
    botMember = await guild.members.fetchMe().catch(() => null);
  }
  if (!hasPermission(botMember?.permissions, PermissionFlagsBits.ManageGuildExpressions)) {
    throw new Error('Bot memerlukan izin **Manage Expressions** di server ini.');
  }

  return guild;
}

function getImageInfo(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) {
    return { extension: 'png', animated: false, contentType: 'image/png' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
    return { extension: 'jpg', animated: false, contentType: 'image/jpeg' };
  }
  if (buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.toString('ascii', 0, 6))) {
    return { extension: 'gif', animated: true, contentType: 'image/gif' };
  }
  if (
    buffer.length >= 12
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const animated = buffer.includes(Buffer.from('ANIM'));
    return { extension: 'webp', animated, contentType: 'image/webp' };
  }
  return null;
}

export function sanitizeEmojiName(value, fallback = 'emoji') {
  const name = String(value || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const normalized = name.length >= 2 ? name : `${fallback}_${name}`.slice(0, 32);
  return normalized || 'emoji';
}

function validateImageBuffer(buffer, name, maxBytes = MAX_EMOJI_BYTES) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('File kosong atau tidak dapat dibaca.');
  }
  if (buffer.length > maxBytes) {
    throw new Error(`File melebihi batas ${Math.floor(maxBytes / 1024)} KB.`);
  }
  const image = getImageInfo(buffer);
  if (!image) throw new Error('Format harus PNG, JPG, GIF, atau WEBP.');
  return {
    name: sanitizeEmojiName(name),
    buffer,
    ...image,
  };
}

function isPrivateHostname(hostname) {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    normalized === 'localhost'
    || normalized.endsWith('.localhost')
    || normalized.endsWith('.local')
  ) return true;

  const version = isIP(normalized);
  if (version === 4) {
    const [a, b] = normalized.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168);
  }
  if (version === 6) {
    return normalized === '::1'
      || normalized === '::'
      || normalized.startsWith('fc')
      || normalized.startsWith('fd')
      || normalized.startsWith('fe80:');
  }
  return false;
}

function validateDownloadUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('URL tidak valid.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || isPrivateHostname(url.hostname)) {
    throw new Error('Gunakan URL HTTPS publik untuk file emoji.');
  }
  return url;
}

async function readResponseBody(response, maxBytes) {
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > maxBytes) {
    throw new Error(`File melebihi batas ${Math.floor(maxBytes / 1024)} KB.`);
  }
  if (!response.body) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) throw new Error('Ukuran file melebihi batas.');
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`File melebihi batas ${Math.floor(maxBytes / 1024)} KB.`);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}

export async function downloadPublicFile(rawUrl, maxBytes = MAX_EMOJI_BYTES) {
  let url = validateDownloadUrl(rawUrl);

  for (let redirects = 0; redirects <= 3; redirects += 1) {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
      headers: { 'user-agent': 'ManayBot-EmojiManager/1.0' },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => {});
      if (!location || redirects === 3) throw new Error('Terlalu banyak redirect saat mengambil file.');
      url = validateDownloadUrl(new URL(location, url).href);
      continue;
    }
    if (!response.ok) throw new Error(`Gagal mengambil file (HTTP ${response.status}).`);
    return readResponseBody(response, maxBytes);
  }
  throw new Error('Gagal mengambil file dari URL.');
}

function splitValues(value) {
  return String(value || '')
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function getSourceNameFromUrl(url) {
  try {
    const pathName = new URL(url).pathname.split('/').pop() || '';
    return pathName.replace(/\.[^.]+$/, '') || 'emoji';
  } catch {
    return 'emoji';
  }
}

async function downloadEmojiSource(source) {
  const mention = EMOJI_MENTION_PATTERN.exec(source);
  if (mention) {
    const [, animatedMark, emojiName, id] = mention;
    const extension = animatedMark ? 'gif' : 'png';
    const buffer = await downloadPublicFile(`https://cdn.discordapp.com/emojis/${id}.${extension}`);
    return validateImageBuffer(buffer, emojiName);
  }

  if (EMOJI_ID_PATTERN.test(source)) {
    let lastError;
    for (const extension of ['gif', 'png']) {
      try {
        const buffer = await downloadPublicFile(`https://cdn.discordapp.com/emojis/${source}.${extension}`);
        return validateImageBuffer(buffer, `emoji_${source.slice(-8)}`);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error('Emoji ID tidak dapat diunduh.');
  }

  const unwrapped = source.replace(/^<|>$/g, '');
  const url = validateDownloadUrl(unwrapped);
  const buffer = await downloadPublicFile(url.href);
  return validateImageBuffer(buffer, getSourceNameFromUrl(url.href));
}

export async function prepareEmojiCopies(sourceText, renameTo = null) {
  const sources = splitValues(sourceText);
  if (sources.length === 0) throw new Error('Masukkan emoji mention, ID, atau URL gambar.');
  if (sources.length > MAX_EMOJI_BATCH) {
    throw new Error(`Maksimum ${MAX_EMOJI_BATCH} emoji per proses.`);
  }
  if (renameTo && sources.length > 1) {
    throw new Error('Nama khusus hanya bisa dipakai untuk satu emoji. Untuk banyak emoji, nama dibaca dari sumber.');
  }

  const items = [];
  const failures = [];
  for (let index = 0; index < sources.length; index += 1) {
    const source = sources[index];
    try {
      const item = await downloadEmojiSource(source);
      if (renameTo) item.name = sanitizeEmojiName(renameTo);
      items.push(item);
    } catch (error) {
      failures.push({ name: source.slice(0, 60), error: error.message });
    }
  }
  return { items, failures };
}

function extensionFromFileName(name) {
  const extension = String(name || '').split('.').pop()?.toLowerCase();
  return IMAGE_EXTENSIONS.has(extension) ? extension : null;
}

async function attachmentToItem(attachment) {
  const name = attachment?.name || 'emoji';
  if (!attachment?.url) throw new Error('Attachment tidak memiliki URL.');
  const extension = extensionFromFileName(name);
  if (!extension) throw new Error('Format file harus PNG, JPG, GIF, atau WEBP.');
  if (Number(attachment.size) > MAX_EMOJI_BYTES) {
    throw new Error(`File melebihi batas ${MAX_EMOJI_BYTES / 1024} KB.`);
  }
  const buffer = await downloadPublicFile(attachment.url);
  return validateImageBuffer(buffer, name);
}

export async function prepareImageAttachments(attachments) {
  const items = [];
  for (const attachment of attachments) {
    try {
      items.push(await attachmentToItem(attachment));
    } catch (error) {
      items.push({ name: sanitizeEmojiName(attachment?.name), error: error.message });
    }
  }
  return items;
}

function getPrefixAttachments(interaction) {
  const attachments = interaction.sourceMessage?.attachments;
  if (!attachments) return [];
  return [...attachments.values()];
}

export function getUploadedModalFiles(interaction, customId) {
  const uploaded = interaction.fields?.getUploadedFiles?.(customId);
  if (!uploaded) return [];
  if (typeof uploaded.values === 'function') return [...uploaded.values()];
  if (typeof uploaded.first === 'function') {
    const first = uploaded.first();
    return first ? [first] : [];
  }
  return [];
}

export async function prepareImageUploads(interaction, attachmentOptionNames = [], urlOptionNames = ['urls']) {
  const attachments = interaction._isPrefixCommand ? getPrefixAttachments(interaction) : [];
  if (!interaction._isPrefixCommand) {
    for (const optionName of attachmentOptionNames) {
      try {
        const attachment = interaction.options.getAttachment(optionName);
        if (attachment) attachments.push(attachment);
      } catch {
        // Prefix adapters and optional slash fields may not expose this option.
      }
    }
  }

  const urls = [];
  for (const optionName of urlOptionNames) {
    try {
      const value = interaction.options.getString(optionName);
      if (value) urls.push(...splitValues(value));
    } catch {
      // This option is not present on every command.
    }
  }
  if (interaction._isPrefixCommand) {
    for (const optionName of attachmentOptionNames) {
      try {
        const value = interaction.options.getString(optionName);
        if (value) urls.push(...splitValues(value));
      } catch {
        // Ignore options not mapped by the prefix parser.
      }
    }
  }

  if (attachments.length + urls.length === 0) {
    throw new Error('Lampirkan file gambar atau berikan URL gambar.');
  }
  if (attachments.length + urls.length > MAX_EMOJI_BATCH) {
    throw new Error(`Maksimum ${MAX_EMOJI_BATCH} file per proses.`);
  }

  const items = await prepareImageAttachments(attachments);
  for (const url of urls) {
    try {
      const buffer = await downloadPublicFile(url);
      items.push(validateImageBuffer(buffer, getSourceNameFromUrl(url)));
    } catch (error) {
      items.push({ name: sanitizeEmojiName(getSourceNameFromUrl(url)), error: error.message });
    }
  }
  return items;
}

export async function prepareZipUploads(attachment) {
  if (!attachment?.url) throw new Error('Lampirkan file ZIP terlebih dahulu.');
  if (Number(attachment.size) > MAX_EMOJI_ZIP_BYTES) {
    throw new Error(`Ukuran ZIP melebihi batas ${MAX_EMOJI_ZIP_BYTES / 1024 / 1024} MB.`);
  }
  const buffer = await downloadPublicFile(attachment.url, MAX_EMOJI_ZIP_BYTES);
  return extractEmojiZip(buffer).map((entry) => {
    if (entry.error) {
      return { name: sanitizeEmojiName(entry.name), error: entry.error };
    }
    try {
      return validateImageBuffer(entry.buffer, entry.name);
    } catch (error) {
      return { name: sanitizeEmojiName(entry.name), error: error.message };
    }
  });
}

function maxEmojisPerType(guild) {
  const limitsByTier = [50, 100, 150, 250];
  return limitsByTier[Math.min(Math.max(Number(guild.premiumTier) || 0, 0), 3)];
}

async function refreshEmojiCache(guild) {
  try {
    await guild.emojis.fetch();
  } catch {
    // Continue with the cache if Discord's list endpoint is temporarily unavailable.
  }
}

function countEmojiTypes(guild) {
  let animated = 0;
  let staticCount = 0;
  for (const emoji of guild.emojis.cache.values()) {
    if (emoji.animated) animated += 1;
    else staticCount += 1;
  }
  return { animated, static: staticCount };
}

function capacityError(guild, item) {
  const counts = countEmojiTypes(guild);
  const limit = maxEmojisPerType(guild);
  const animated = Boolean(item.animated);
  const used = animated ? counts.animated : counts.static;
  if (used >= limit) {
    return `${animated ? 'Animated' : 'Static'} emoji capacity penuh (${used}/${limit}).`;
  }
  return null;
}

async function runInGuildQueue(guildId, operation) {
  const previous = guildUploadQueues.get(guildId) || Promise.resolve();
  let release;
  const currentLock = new Promise((resolve) => { release = resolve; });
  const tail = previous.catch(() => {}).then(() => currentLock);
  guildUploadQueues.set(guildId, tail);
  await previous.catch(() => {});
  try {
    return await operation();
  } finally {
    release();
    if (guildUploadQueues.get(guildId) === tail) guildUploadQueues.delete(guildId);
  }
}

function progressContent(total, completed, success, failures, latestFailure = null) {
  const remaining = total - completed;
  const percent = total ? Math.floor((completed / total) * 100) : 100;
  const lines = [
    `📤 **Progress Upload Emoji: ${percent}% (${completed}/${total})**`,
    `Total: **${total}** · Berhasil: **${success}** · Gagal: **${failures.length}** · Tersisa: **${remaining}**`,
  ];
  if (latestFailure) lines.push(`❌ **${latestFailure.name}:** ${latestFailure.error}`);
  if (completed === total && failures.length) {
    lines.push('', ...failures.slice(-12).map((failure) => `• **${failure.name}:** ${failure.error}`));
    if (failures.length > 12) lines.push(`…dan ${failures.length - 12} kegagalan lainnya.`);
  }
  return lines.join('\n').slice(0, 1950);
}

export async function uploadEmojiBatch(interaction, items) {
  const guild = await assertEmojiManagerAccess(interaction);
  if (!Array.isArray(items) || items.length === 0) throw new Error('Tidak ada emoji untuk diunggah.');
  if (items.length > MAX_EMOJI_BATCH) throw new Error(`Maksimum ${MAX_EMOJI_BATCH} emoji per proses.`);

  return runInGuildQueue(guild.id, async () => {
    await refreshEmojiCache(guild);
    let success = 0;
    const failures = [];
    let completed = 0;

    await interaction.editReply({
      content: progressContent(items.length, completed, success, failures),
      embeds: [],
      components: [],
    });

    for (const item of items) {
      let failure = null;
      if (item.error) {
        failure = { name: item.name || 'emoji', error: item.error };
      } else {
        const limitError = capacityError(guild, item);
        if (limitError) {
          failure = { name: item.name, error: limitError };
        } else {
          try {
            await guild.emojis.create({
              attachment: item.buffer,
              name: sanitizeEmojiName(item.name),
              reason: `Emoji Manager upload by ${interaction.user.tag || interaction.user.id}`,
            });
            success += 1;
          } catch (error) {
            failure = {
              name: item.name || 'emoji',
              error: String(error?.rawError?.message || error?.message || 'Discord API menolak upload.')
                .replace(/\s+/g, ' ')
                .slice(0, 180),
            };
          }
        }
      }

      if (failure) failures.push(failure);
      completed += 1;
      await interaction.editReply({
        content: progressContent(items.length, completed, success, failures, failure),
        embeds: [],
        components: [],
      }).catch(() => {});
      if (completed < items.length) await sleep(EMOJI_UPLOAD_DELAY_MS);
    }

    return { total: items.length, success, failures, remaining: 0 };
  });
}

function findEmoji(guild, target) {
  const value = String(target || '').trim();
  const mention = EMOJI_MENTION_PATTERN.exec(value);
  const id = mention?.[3] || (EMOJI_ID_PATTERN.test(value) ? value : null);
  if (id) return guild.emojis.cache.get(id) || null;
  return guild.emojis.cache.find((emoji) => emoji.name.toLowerCase() === value.toLowerCase()) || null;
}

export async function deleteGuildEmojis(interaction, rawTargets) {
  const guild = await assertEmojiManagerAccess(interaction);
  await refreshEmojiCache(guild);
  const targets = splitValues(rawTargets);
  if (targets.length === 0) throw new Error('Masukkan nama, ID, atau mention emoji yang ingin dihapus.');
  if (targets.length > MAX_EMOJI_BATCH) throw new Error(`Maksimum ${MAX_EMOJI_BATCH} emoji per proses.`);

  const results = [];
  for (const target of targets) {
    const emoji = findEmoji(guild, target);
    if (!emoji) {
      results.push({ name: target, error: 'Emoji tidak ditemukan di server ini.' });
      continue;
    }
    try {
      await emoji.delete(`Emoji Manager delete by ${interaction.user.tag || interaction.user.id}`);
      results.push({ name: emoji.name, success: true });
    } catch (error) {
      results.push({ name: emoji.name, error: error?.rawError?.message || error?.message || 'Gagal menghapus emoji.' });
    }
  }
  return results;
}

export async function renameGuildEmoji(interaction, target, rawName) {
  const guild = await assertEmojiManagerAccess(interaction);
  await refreshEmojiCache(guild);
  const emoji = findEmoji(guild, target);
  if (!emoji) throw new Error('Emoji tidak ditemukan di server ini.');
  const name = sanitizeEmojiName(rawName);
  const updated = await emoji.edit({
    name,
    reason: `Emoji Manager rename by ${interaction.user.tag || interaction.user.id}`,
  });
  return { previousName: emoji.name, name: updated.name, emoji: updated };
}

export async function listGuildEmojis(guild) {
  await refreshEmojiCache(guild);
  return [...guild.emojis.cache.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((emoji) => ({
      id: emoji.id,
      name: emoji.name,
      animated: Boolean(emoji.animated),
      mention: emoji.toString(),
      url: emoji.imageURL(),
    }));
}

export function createPendingCopy(guildId, userId, items) {
  const token = randomBytes(6).toString('hex');
  pendingCopies.set(token, {
    guildId,
    userId,
    items,
    expiresAt: Date.now() + COPY_PREVIEW_TTL_MS,
  });
  return token;
}

export function consumePendingCopy(token, guildId, userId) {
  const pending = pendingCopies.get(token);
  if (!pending) return null;
  if (pending.expiresAt < Date.now()) {
    pendingCopies.delete(token);
    return null;
  }
  if (pending.guildId !== guildId || pending.userId !== userId) return null;
  pendingCopies.delete(token);
  return pending.items;
}

export function cancelPendingCopy(token, guildId, userId) {
  const pending = pendingCopies.get(token);
  if (!pending || pending.expiresAt < Date.now()) {
    pendingCopies.delete(token);
    return false;
  }
  if (pending.guildId !== guildId || pending.userId !== userId) return false;
  pendingCopies.delete(token);
  return true;
}

export function createPendingBatch(guildId, userId, items) {
  const token = randomBytes(6).toString('hex');
  pendingBatches.set(token, {
    guildId,
    userId,
    items,
    expiresAt: Date.now() + COPY_PREVIEW_TTL_MS,
  });
  return token;
}

export function consumePendingBatch(token, guildId, userId) {
  const pending = pendingBatches.get(token);
  if (!pending) return null;
  if (pending.expiresAt < Date.now()) {
    pendingBatches.delete(token);
    return null;
  }
  if (pending.guildId !== guildId || pending.userId !== userId) return null;
  pendingBatches.delete(token);
  return pending.items;
}

export function getPendingBatch(token, guildId, userId) {
  const pending = pendingBatches.get(token);
  if (!pending || pending.expiresAt < Date.now()) {
    pendingBatches.delete(token);
    return null;
  }
  if (pending.guildId !== guildId || pending.userId !== userId) return null;
  return pending.items;
}

export function cancelPendingBatch(token, guildId, userId) {
  const pending = pendingBatches.get(token);
  if (!pending || pending.expiresAt < Date.now()) {
    pendingBatches.delete(token);
    return false;
  }
  if (pending.guildId !== guildId || pending.userId !== userId) return false;
  pendingBatches.delete(token);
  return true;
}

export function makeUploadItemsFromFiles(files) {
  return files.map((file) => {
    try {
      return validateImageBuffer(file.buffer, file.name);
    } catch (error) {
      return { name: sanitizeEmojiName(file.name), error: error.message };
    }
  });
}

export function getEmojiUploadLimits(guild) {
  const limit = maxEmojisPerType(guild);
  const counts = countEmojiTypes(guild);
  return {
    static: { used: counts.static, limit, remaining: Math.max(0, limit - counts.static) },
    animated: { used: counts.animated, limit, remaining: Math.max(0, limit - counts.animated) },
  };
}
