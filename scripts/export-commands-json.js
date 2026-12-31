#!/usr/bin/env node
/**
 * scripts/export-commands-json.js
 * Extracts all slash commands (name, description, options, category) from src/commands
 * without requiring a live Discord client or root node_modules, and writes:
 *   - commands.json (repo root)
 *   - dashboard/public/commands.json (served statically at /commands.json)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

// Virtual ESM shim for discord.js & transitive bot packages so command builders run standalone
const DISCORD_SHIM_SOURCE = `
function makeBuilder(type = null) {
  const state = {
    ...(type !== null ? { type } : {}),
    name: '',
    description: '',
    options: [],
    choices: undefined,
    required: undefined,
  };
  const proxy = new Proxy(state, {
    get(target, prop) {
      if (prop === 'toJSON') {
        return () => {
          const out = {
            ...(target.type !== undefined ? { type: target.type } : {}),
            name: target.name,
            description: target.description,
            ...(target.required !== undefined ? { required: target.required } : {}),
            ...(target.choices && target.choices.length ? { choices: target.choices } : {}),
            ...(target.options && target.options.length
              ? { options: target.options.map((o) => (typeof o?.toJSON === 'function' ? o.toJSON() : o)) }
              : {}),
          };
          return out;
        };
      }
      if (prop in target) return target[prop];
      if (prop === 'setName') return (v) => { target.name = v; return proxy; };
      if (prop === 'setDescription') return (v) => { target.description = v; return proxy; };
      if (prop === 'setRequired') return (v) => { target.required = Boolean(v); return proxy; };
      if (prop === 'addChoices') return (...c) => {
        target.choices = (target.choices || []).concat(c.flat());
        return proxy;
      };
      if (prop === 'setChoices') return (...c) => {
        target.choices = c.flat();
        return proxy;
      };
      if (prop === 'addSubcommand') return (fn) => {
        const sub = makeBuilder(1);
        const res = typeof fn === 'function' ? fn(sub) : sub;
        target.options.push(res || sub);
        return proxy;
      };
      if (prop === 'addSubcommandGroup') return (fn) => {
        const grp = makeBuilder(2);
        const res = typeof fn === 'function' ? fn(grp) : grp;
        target.options.push(res || grp);
        return proxy;
      };
      const optTypes = {
        addStringOption: 3,
        addIntegerOption: 4,
        addBooleanOption: 5,
        addUserOption: 6,
        addChannelOption: 7,
        addRoleOption: 8,
        addMentionableOption: 9,
        addNumberOption: 10,
        addAttachmentOption: 11,
      };
      if (prop in optTypes) {
        return (fn) => {
          const opt = makeBuilder(optTypes[prop]);
          const res = typeof fn === 'function' ? fn(opt) : opt;
          target.options.push(res || opt);
          return proxy;
        };
      }
      return () => proxy;
    },
  });
  return proxy;
}

export class SlashCommandBuilder {
  constructor() { return makeBuilder(null); }
}

const dummyProxy = new Proxy(function () { return dummyProxy; }, {
  get(_t, p) {
    if (p === Symbol.toPrimitive) return () => 0;
    if (p === 'toJSON') return () => ({});
    return dummyProxy;
  },
  construct() { return dummyProxy; },
  apply() { return dummyProxy; },
});

export const PermissionFlagsBits = new Proxy({}, { get: (_t, p) => 1n });
export const PermissionsBitField = dummyProxy;
export const ChannelType = new Proxy({}, { get: (_t, p) => p });
export const ActivityType = new Proxy({}, { get: () => 0 });
export const MessageFlags = new Proxy({}, { get: () => 0 });
export const ButtonStyle = new Proxy({}, { get: () => 1 });
export const TextInputStyle = new Proxy({}, { get: () => 1 });
export const ComponentType = new Proxy({}, { get: () => 2 });
export const GatewayIntentBits = new Proxy({}, { get: () => 0 });
export const GatewayDispatchEvents = new Proxy({}, { get: (_t, p) => String(p) });
export const Partials = new Proxy({}, { get: () => 0 });
export const AuditLogEvent = new Proxy({}, { get: () => 0 });
export const GuildExplicitContentFilter = new Proxy({}, { get: () => 0 });
export const GuildSystemChannelFlags = new Proxy({}, { get: () => 0 });
export const GuildVerificationLevel = new Proxy({}, { get: () => 0 });
export const MessageType = new Proxy({}, { get: () => 0 });
export const Routes = new Proxy({}, { get: () => () => '' });
export const Client = dummyProxy;
export const ActionRowBuilder = dummyProxy;
export const ButtonBuilder = dummyProxy;
export const EmbedBuilder = dummyProxy;
export const StringSelectMenuBuilder = dummyProxy;
export const StringSelectMenuOptionBuilder = dummyProxy;
export const RoleSelectMenuBuilder = dummyProxy;
export const ChannelSelectMenuBuilder = dummyProxy;
export const UserSelectMenuBuilder = dummyProxy;
export const ModalBuilder = dummyProxy;
export const TextInputBuilder = dummyProxy;
export const LabelBuilder = dummyProxy;
export const CheckboxBuilder = dummyProxy;
export const RadioGroupBuilder = dummyProxy;
export const FileUploadBuilder = dummyProxy;
export const TextDisplayBuilder = dummyProxy;
export const AttachmentBuilder = dummyProxy;
export const Collection = Map;
export const Events = new Proxy({}, { get: (_t, p) => String(p) });
export const version = '14.0.0';
export default { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags, ButtonStyle, ActivityType };
`;

const GENERIC_STUB_SOURCE = `
const stub = new Proxy(function () { return stub; }, {
  get(_t, prop) {
    if (prop === Symbol.toPrimitive) return () => '';
    if (prop === 'default') return stub;
    if (prop === '__esModule') return true;
    return stub;
  },
  construct() { return stub; },
  apply() { return stub; },
});
export const z = stub;
export const pg = stub;
export const WebSocketServer = stub;
export const REST = stub;
export default stub;
`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const isBare = !specifier.startsWith('.') && !specifier.startsWith('/') && !specifier.startsWith('node:') && !specifier.startsWith('file:');
    if (isBare) {
      if (specifier === 'discord.js') {
        return { shortCircuit: true, url: 'virtual:discord.js' };
      }
      // Check if package exists in root or dashboard node_modules
      try {
        return nextResolve(specifier, context);
      } catch {
        const dashCandidate = path.join(ROOT, 'dashboard', 'node_modules', specifier);
        if (fs.existsSync(dashCandidate)) {
          try {
            return nextResolve(specifier, { ...context, parentURL: pathToFileURL(path.join(ROOT, 'dashboard', 'package.json')).href });
          } catch {}
        }
        return { shortCircuit: true, url: `virtual:stub:${encodeURIComponent(specifier)}` };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'virtual:discord.js') {
      return { shortCircuit: true, format: 'module', source: DISCORD_SHIM_SOURCE };
    }
    if (url.startsWith('virtual:stub:')) {
      return { shortCircuit: true, format: 'module', source: GENERIC_STUB_SOURCE };
    }
    return nextLoad(url, context);
  },
});

const OPTION_TYPE_NAMES = {
  1: 'SUB_COMMAND',
  2: 'SUB_COMMAND_GROUP',
  3: 'STRING',
  4: 'INTEGER',
  5: 'BOOLEAN',
  6: 'USER',
  7: 'CHANNEL',
  8: 'ROLE',
  9: 'MENTIONABLE',
  10: 'NUMBER',
  11: 'ATTACHMENT',
};

function formatOption(opt) {
  const out = {
    name: opt.name,
    description: opt.description || '',
    type: OPTION_TYPE_NAMES[opt.type] || String(opt.type || 'STRING'),
  };
  if (opt.required !== undefined) out.required = Boolean(opt.required);
  if (Array.isArray(opt.choices) && opt.choices.length > 0) {
    out.choices = opt.choices;
  }
  if (Array.isArray(opt.options) && opt.options.length > 0) {
    out.options = opt.options.map(formatOption);
  }
  return out;
}

async function run() {
  const { formatCategoryName, normalizeCategoryKey, getCategoryIcon, PROTECTED_COMMANDS } = await import(
    pathToFileURL(path.join(ROOT, 'src', 'config', 'commands', 'commandCategories.js')).href
  );

  const commandsRoot = path.join(ROOT, 'src', 'commands');
  const folders = fs.readdirSync(commandsRoot).sort();

  const commands = [];
  const categoriesMap = new Map();

  for (const folder of folders) {
    const dir = path.join(commandsRoot, folder);
    if (!fs.statSync(dir).isDirectory()) continue;

    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort();
    for (const file of files) {
      const filePath = path.join(dir, file);
      try {
        const mod = await import(pathToFileURL(filePath).href);
        const cmd = mod.default || mod;
        if (!cmd?.data) continue;

        const rawJson = typeof cmd.data.toJSON === 'function' ? cmd.data.toJSON() : cmd.data;
        if (!rawJson?.name) continue;

        const categoryKey = normalizeCategoryKey(folder);
        const categoryName = formatCategoryName(folder);
        const icon = getCategoryIcon(folder);

        const entry = {
          name: rawJson.name,
          description: rawJson.description || 'No description provided.',
          category: categoryName,
          categoryKey,
          icon,
          protected: PROTECTED_COMMANDS.has(rawJson.name.toLowerCase()),
          options: Array.isArray(rawJson.options) ? rawJson.options.map(formatOption) : [],
        };

        commands.push(entry);

        if (!categoriesMap.has(categoryKey)) {
          categoriesMap.set(categoryKey, {
            key: categoryKey,
            displayName: categoryName,
            icon,
            commands: [],
          });
        }
        categoriesMap.get(categoryKey).commands.push(entry);
      } catch (err) {
        console.warn(`Skipped ${folder}/${file}: ${err?.message || err}`);
      }
    }
  }

  commands.sort((a, b) => a.name.localeCompare(b.name));

  // Count total slash commands + subcommands
  let totalEntries = 0;
  for (const c of commands) {
    const subs = (c.options || []).filter((o) => o.type === 'SUB_COMMAND' || o.type === 'SUB_COMMAND_GROUP');
    if (subs.length === 0) {
      totalEntries += 1;
    } else {
      for (const s of subs) {
        if (s.type === 'SUB_COMMAND') totalEntries += 1;
        else totalEntries += Math.max(1, (s.options || []).length);
      }
    }
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    totalSlashCommands: commands.length,
    totalCommandEntries: totalEntries,
    categories: [...categoriesMap.values()].sort((a, b) => a.displayName.localeCompare(b.displayName)),
    commands,
  };

  const rootOut = path.join(ROOT, 'commands.json');
  const publicOut = path.join(ROOT, 'dashboard', 'public', 'commands.json');

  fs.mkdirSync(path.dirname(publicOut), { recursive: true });
  fs.writeFileSync(rootOut, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  fs.writeFileSync(publicOut, JSON.stringify(payload, null, 2) + '\n', 'utf8');

  console.log(
    `Exported ${commands.length} top-level slash commands (${totalEntries} total command entries) across ${payload.categories.length} categories.`
  );
  console.log(`  -> ${rootOut}`);
  console.log(`  -> ${publicOut}`);
}

run().catch((err) => {
  console.error('Failed to export commands.json:', err);
  process.exit(1);
});
