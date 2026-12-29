import { readdir } from 'fs/promises';
import { join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { dirname } from 'path';
import { logger } from '../../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const interactionTypes = ['buttons', 'selectMenus', 'modals'];

async function getAllInteractionFiles(directory, fileList = []) {
  const entries = await readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    const entryPath = join(directory, entry.name);

    if (entry.isDirectory()) {
      await getAllInteractionFiles(entryPath, fileList);
    } else if (entry.name.endsWith('.js')) {
      fileList.push(entryPath);
    }
  }

  return fileList;
}

const SETUP_HANDLER_ALIASES = [
  ['setup_sync_approve', 'setup_sync_approve'],
  ['setup_sync_confirm', 'setup_sync_confirm'],
  ['setup_quick_sync', 'setup_quick_sync'],
  ['setup_sync', 'setup_sync'],
  ['setup_build', 'setup_build'],
  ['setup_customize', 'setup_customize'],
  ['setup_dismiss', 'setup_dismiss'],
  ['setup_card_dismiss', 'setup_card_dismiss'],
  ['setup_open_wizard', 'setup_open_wizard'],
  ['setup_toggle', 'setup_toggle'],
  ['setup_wiz_everyone', 'setup_wiz_everyone'],
  ['setup_wiz_all', 'setup_wiz_all'],
  ['setup_wiz_cancel', 'setup_wiz_cancel'],
  ['setup_wiz_build', 'setup_wiz_build'],
  ['setup_wizard_everyone', 'setup_wizard_everyone'],
  ['setup_wizard_all', 'setup_wizard_all'],
  ['setup_wizard_cancel', 'setup_wizard_cancel'],
  ['setup_wizard_build', 'setup_wizard_build'],
];

export function resolveButtonHandler(client, rawCustomId = '') {
  if (!client?.buttons || !rawCustomId) {
    return { handler: null, customId: rawCustomId, args: [] };
  }

  const [baseId, ...colonArgs] = String(rawCustomId).split(':');

  const exactHandler = client.buttons.get(rawCustomId);
  if (exactHandler) {
    return { handler: exactHandler, customId: rawCustomId, args: [] };
  }

  const colonHandler = client.buttons.get(baseId);
  if (colonHandler) {
    return { handler: colonHandler, customId: baseId, args: colonArgs };
  }

  if (rawCustomId.startsWith('setup_') || baseId.startsWith('setup_')) {
    const keys = [...client.buttons.keys()]
      .filter((k) => k.startsWith('setup_'))
      .sort((a, b) => b.length - a.length);

    for (const key of keys) {
      if (baseId === key || baseId.startsWith(`${key}_`)) {
        const suffix = baseId.slice(key.length).replace(/^_/, '');
        const extraArgs = suffix ? suffix.split('_') : [];
        return {
          handler: client.buttons.get(key),
          customId: key,
          args: colonArgs.length > 0 ? colonArgs : extraArgs,
        };
      }
    }

    for (const [prefix, targetName] of SETUP_HANDLER_ALIASES) {
      if (baseId.startsWith(prefix)) {
        const target = client.buttons.get(targetName);
        if (target) {
          const suffix = baseId.slice(prefix.length).replace(/^[_:]/, '');
          const extraArgs = suffix ? suffix.split(/[_:]/) : [];
          return {
            handler: target,
            customId: targetName,
            args: colonArgs.length > 0 ? colonArgs : extraArgs,
          };
        }
      }
    }
  }

  return { handler: null, customId: baseId, args: colonArgs };
}

export function resolveSelectMenuHandler(client, rawCustomId = '') {
  if (!client?.selectMenus || !rawCustomId) {
    return { handler: null, customId: rawCustomId, args: [] };
  }

  const [baseId, ...colonArgs] = String(rawCustomId).split(':');

  const exactHandler = client.selectMenus.get(rawCustomId);
  if (exactHandler) {
    return { handler: exactHandler, customId: rawCustomId, args: [] };
  }

  const colonHandler = client.selectMenus.get(baseId);
  if (colonHandler) {
    return { handler: colonHandler, customId: baseId, args: colonArgs };
  }

  if (rawCustomId.startsWith('setup_') || rawCustomId.startsWith('sync_')) {
    const keys = [...client.selectMenus.keys()]
      .filter((k) => k.startsWith('setup_') || k.startsWith('sync_'))
      .sort((a, b) => b.length - a.length);

    for (const key of keys) {
      if (baseId === key || baseId.startsWith(`${key}_`)) {
        const suffix = baseId.slice(key.length).replace(/^_/, '');
        const extraArgs = suffix ? suffix.split('_') : [];
        return {
          handler: client.selectMenus.get(key),
          customId: key,
          args: colonArgs.length > 0 ? colonArgs : extraArgs,
        };
      }
    }

    if (rawCustomId.startsWith('setup_')) {
      const wizardMenu = client.selectMenus.get('setup_wiz_select') || client.selectMenus.get('setup_wizard_select');
      if (wizardMenu) {
        return {
          handler: wizardMenu,
          customId: wizardMenu.name,
          args: colonArgs,
        };
      }
    }
  }

  return { handler: null, customId: baseId, args: colonArgs };
}

export default async (client) => {
  if (client._interactionsLoaded) {
    logger.debug('Interactions already loaded; skipping duplicate interaction load');
    return;
  }
  client._interactionsLoaded = true;

  try {
    const interactionsPath = join(__dirname, '../../interactions');

    for (const type of interactionTypes) {
      const typePath = join(interactionsPath, type);

      try {
        const interactionFiles = await getAllInteractionFiles(typePath);
        let loadedCount = 0;

        for (const filePath of interactionFiles) {
          const relativePath = filePath.slice(interactionsPath.length + 1).replace(/\\/g, '/');
          const fileName = relativePath.split('/').pop();

          try {
            const module = await import(pathToFileURL(filePath).href);
            const moduleExport = module.default;
            const interactions = Array.isArray(moduleExport) ? moduleExport : [moduleExport];

            for (const interaction of interactions) {
              if (!interaction?.name || !interaction?.execute) {
                logger.warn(`Interaction ${relativePath} in ${type} is missing required properties.`);
                continue;
              }

              client[type].set(interaction.name, interaction);
              loadedCount += 1;
              logger.info(`Loaded ${type.slice(0, -1)}: ${interaction.name} (${fileName})`);
            }
          } catch (error) {
            logger.error(`Error loading interaction ${relativePath} in ${type}:`, error);
          }
        }

        logger.info(`Loaded ${loadedCount} ${type}`);
      } catch (error) {
        if (error.code !== 'ENOENT') {
          logger.error(`Error loading ${type}:`, error);
        } else {
          logger.debug(`No ${type} directory found, skipping...`);
        }
      }
    }
  } catch (error) {
    logger.error('Error loading interactions:', error);
  }
};
