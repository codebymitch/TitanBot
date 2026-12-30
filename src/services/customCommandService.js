import { pgDb } from '../utils/postgresDatabase.js';
import { logger } from '../utils/logger.js';

const KV_PREFIX = 'custom_commands:';

export function normalizeCustomCommandName(rawName) {
  return String(rawName || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32);
}

async function getKvMap(client, guildId) {
  if (!client?.db?.get || !guildId) return {};
  const stored = await client.db.get(`${KV_PREFIX}${guildId}`, {}).catch(() => ({}));
  return stored && typeof stored === 'object' ? { ...stored } : {};
}

async function setKvMap(client, guildId, map) {
  if (!client?.db?.set || !guildId) return false;
  await client.db.set(`${KV_PREFIX}${guildId}`, map).catch(() => {});
  return true;
}

export async function listCustomCommands(client, guildId) {
  if (!guildId) return [];
  if (pgDb.isAvailable()) {
    try {
      const rows = await pgDb.listCustomCommands(guildId);
      if (Array.isArray(rows)) return rows;
    } catch (error) {
      logger.warn(`Failed listing custom commands from PostgreSQL for ${guildId}:`, error?.message || error);
    }
  }
  const map = await getKvMap(client, guildId);
  return Object.values(map).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getCustomCommand(client, guildId, rawName) {
  const name = normalizeCustomCommandName(rawName);
  if (!guildId || !name) return null;

  if (pgDb.isAvailable()) {
    try {
      const row = await pgDb.getCustomCommand(guildId, name);
      if (row) return row;
    } catch (error) {
      logger.warn(`Failed fetching custom command "${name}" from PostgreSQL:`, error?.message || error);
    }
  }
  const map = await getKvMap(client, guildId);
  return map[name] || null;
}

export async function createCustomCommand(client, guildId, { name, response, title = null, createdBy = null }) {
  const normalized = normalizeCustomCommandName(name);
  if (!normalized) {
    throw new Error('Command name must contain at least one letter, number, hyphen, or underscore.');
  }
  const cleanResponse = String(response || '').trim();
  if (!cleanResponse) {
    throw new Error('Response text cannot be empty.');
  }

  const record = {
    guildId,
    name: normalized,
    title: title ? String(title).trim().slice(0, 200) : null,
    response: cleanResponse.slice(0, 3500),
    createdBy: createdBy || null,
    uses: 0,
    updatedAt: new Date().toISOString(),
  };

  if (pgDb.isAvailable()) {
    await pgDb.upsertCustomCommand(record);
  }
  const map = await getKvMap(client, guildId);
  const existingUses = Number(map[normalized]?.uses || 0);
  map[normalized] = { ...record, uses: existingUses };
  await setKvMap(client, guildId, map);

  return map[normalized];
}

export async function deleteCustomCommand(client, guildId, rawName) {
  const normalized = normalizeCustomCommandName(rawName);
  if (!guildId || !normalized) return false;

  let deleted = false;
  if (pgDb.isAvailable()) {
    deleted = await pgDb.deleteCustomCommand(guildId, normalized);
  }
  const map = await getKvMap(client, guildId);
  if (map[normalized]) {
    delete map[normalized];
    await setKvMap(client, guildId, map);
    deleted = true;
  }
  return deleted;
}

export async function recordCustomCommandUse(client, guildId, rawName) {
  const normalized = normalizeCustomCommandName(rawName);
  if (!guildId || !normalized) return;

  if (pgDb.isAvailable()) {
    await pgDb.incrementCustomCommandUses(guildId, normalized).catch(() => {});
  }
  const map = await getKvMap(client, guildId);
  if (map[normalized]) {
    map[normalized].uses = Number(map[normalized].uses || 0) + 1;
    await setKvMap(client, guildId, map);
  }
}
