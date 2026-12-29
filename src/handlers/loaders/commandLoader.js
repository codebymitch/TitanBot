import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { Collection, Routes } from 'discord.js';
import { logger } from '../../utils/logger.js';
import botConfig from '../../config/bot.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MAX_COMMANDS = 100;
const COMMAND_COUNT_WARN_THRESHOLD = 90;

function getSubcommandInfo(commandData) {
    const subcommands = [];
    
    if (commandData.options) {
        for (const option of commandData.options) {
if (option.type === 1) {
                subcommands.push(option.name);
} else if (option.type === 2) {
                if (option.options) {
                    for (const subOption of option.options) {
if (subOption.type === 1) {
                            subcommands.push(`${option.name}/${subOption.name}`);
                        }
                    }
                }
            }
        }
    }
    
    return subcommands;
}

async function getAllFiles(directory, fileList = []) {
    const files = await fs.readdir(directory, { withFileTypes: true });
    
    for (const file of files) {
        const filePath = path.join(directory, file.name);
        
        if (file.isDirectory()) {
            if (file.name === 'modules') {
                continue;
            }
            await getAllFiles(filePath, fileList);
        } else if (file.name.endsWith('.js')) {
            fileList.push(filePath);
        }
    }
    
    return fileList;
}

export async function loadCommands(client) {
    client.commands = new Collection();
    const commandsPath = path.join(__dirname, '../../commands');
    const commandFiles = (await getAllFiles(commandsPath)).sort((a, b) => a.localeCompare(b));
    
    logger.info(`Found ${commandFiles.length} command files to load`);
    
    const uniqueCommandNames = new Set();
    
    for (const filePath of commandFiles) {
        try {
            const normalizedPath = filePath.replace(/\\/g, '/');
            
            const commandDir = path.dirname(filePath);
            const category = path.basename(commandDir);
            
            const commandModule = await import(pathToFileURL(filePath).href);
            const command = commandModule.default || commandModule;
            
            if (!command?.data || typeof command.execute !== 'function') {
                logger.warn(`Command at ${filePath} is missing required "data" or "execute" property.`);
                continue;
            }
            
            command.category = category;
            command.filePath = normalizedPath;
            
            const primaryCommandName = command.data.name;
            
            if (!uniqueCommandNames.has(primaryCommandName)) {
                uniqueCommandNames.add(primaryCommandName);
                client.commands.set(primaryCommandName, command);
            } else {
                logger.warn(`Duplicate command name detected: "${primaryCommandName}" at ${normalizedPath}`);
            }
            
            const subcommands = getSubcommandInfo(command.data.toJSON());
            
            logger.info(`Loaded command: ${primaryCommandName} from ${normalizedPath} (category: ${category})`);
            
            if (subcommands.length > 0) {
                logger.info(`  - Subcommands: ${subcommands.join(', ')}`);
            }
            
        } catch (error) {
            logger.error(`Error loading command from ${filePath}:`, error);
        }
    }
    
    const sortedLoadedNames = Array.from(client.commands.keys()).sort((a, b) => a.localeCompare(b));
    const funCommandNames = Array.from(client.commands.values())
        .filter((cmd) => cmd.category?.toLowerCase() === 'fun')
        .map((cmd) => cmd.data.name)
        .sort((a, b) => a.localeCompare(b));

    logger.info(`Loaded ${sortedLoadedNames.length} commands: [${sortedLoadedNames.join(', ')}]`);
    logger.info(`Loaded Fun/Mini-Game commands (${funCommandNames.length}): [${funCommandNames.join(', ')}]`);
    return client.commands;
}

function collectCommandPayloads(client) {
    const commands = [];
    let totalSubcommands = 0;
    const registeredNames = new Set();

    for (const command of client.commands.values()) {
        if (!command.data || typeof command.data.toJSON !== 'function') {
            logger.warn(`Command missing data or toJSON method: ${command}`);
            continue;
        }

        const commandName = command.data.name;
        logger.debug(`Processing command for registration: ${commandName}`);

        if (registeredNames.has(commandName)) {
            logger.debug(`Skipping duplicate command: ${commandName}`);
            continue;
        }

        registeredNames.add(commandName);
        const commandJson = command.data.toJSON();
        commands.push(commandJson);
        totalSubcommands += getSubcommandInfo(commandJson).length;

        if (process.env.NODE_ENV !== 'production') {
            logger.debug(`Registering command: ${commandName}`);
        }
    }

    return { commands, totalSubcommands };
}

function validateCommands(commands) {
    const validationErrors = [];

    for (const cmd of commands) {
        if (typeof cmd.name !== 'string' || !cmd.name.trim()) {
            validationErrors.push('Command is missing a valid non-empty "name" field');
        } else if (cmd.name.length > 32) {
            validationErrors.push(`Command ${cmd.name} has name longer than 32 chars: "${cmd.name}" (${cmd.name.length} chars)`);
        }

        const isChatInput = !cmd.type || cmd.type === 1;
        if (isChatInput && (typeof cmd.description !== 'string' || !cmd.description.trim())) {
            validationErrors.push(`Command ${cmd.name || '<unknown>'} is missing a valid non-empty "description" field`);
        } else if (cmd.description && cmd.description.length > 100) {
            validationErrors.push(`Command ${cmd.name} has description longer than 100 chars: "${cmd.description}" (${cmd.description.length} chars)`);
        }

        if (!cmd.options) {
            continue;
        }

        for (const option of cmd.options) {
            if (typeof option.name !== 'string' || !option.name.trim()) {
                validationErrors.push(`Command ${cmd.name} has an option missing a valid "name" field`);
            } else if (option.name.length > 32) {
                validationErrors.push(`Command ${cmd.name} option ${option.name} has name longer than 32 chars: "${option.name}" (${option.name.length} chars)`);
            }
            if (typeof option.description !== 'string' || !option.description.trim()) {
                validationErrors.push(`Command ${cmd.name} option ${option.name || '<unknown>'} is missing a valid "description" field`);
            } else if (option.description.length > 100) {
                validationErrors.push(`Command ${cmd.name} option ${option.name} has description longer than 100 chars: "${option.description}" (${option.description.length} chars)`);
            }

            if (option.choices) {
                for (const choice of option.choices) {
                    if (choice.name && choice.name.length > 100) {
                        validationErrors.push(`Command ${cmd.name} option ${option.name} choice ${choice.name} has name longer than 100 chars: "${choice.name}" (${choice.name.length} chars)`);
                    }
                    if (typeof choice.value === 'string' && choice.value.length > 100) {
                        validationErrors.push(`Command ${cmd.name} option ${option.name} choice ${choice.name} has value longer than 100 chars: "${choice.value}" (${choice.value.length} chars)`);
                    }
                }
            }

            if (!option.options) {
                continue;
            }

            for (const subOption of option.options) {
                if (typeof subOption.name !== 'string' || !subOption.name.trim()) {
                    validationErrors.push(`Command ${cmd.name} subcommand ${option.name} has an option missing a valid "name" field`);
                } else if (subOption.name.length > 32) {
                    validationErrors.push(`Command ${cmd.name} subcommand ${option.name} option ${subOption.name} has name longer than 32 chars: "${subOption.name}" (${subOption.name.length} chars)`);
                }
                if (typeof subOption.description !== 'string' || !subOption.description.trim()) {
                    validationErrors.push(`Command ${cmd.name} subcommand ${option.name} option ${subOption.name || '<unknown>'} is missing a valid "description" field`);
                } else if (subOption.description.length > 100) {
                    validationErrors.push(`Command ${cmd.name} subcommand ${option.name} option ${subOption.name} has description longer than 100 chars: "${subOption.description}" (${subOption.description.length} chars)`);
                }

                if (!subOption.choices) {
                    continue;
                }

                for (const choice of subOption.choices) {
                    if (choice.name && choice.name.length > 100) {
                        validationErrors.push(`Command ${cmd.name} subcommand ${option.name} option ${subOption.name} choice ${choice.name} has name longer than 100 chars: "${choice.name}" (${choice.name.length} chars)`);
                    }
                    if (typeof choice.value === 'string' && choice.value.length > 100) {
                        validationErrors.push(`Command ${cmd.name} subcommand ${option.name} option ${subOption.name} choice ${choice.name} has value longer than 100 chars: "${choice.value}" (${choice.value.length} chars)`);
                    }
                }
            }
        }
    }

    if (validationErrors.length > 0) {
        logger.error('Command validation failed. Errors:');
        validationErrors.forEach((error) => logger.error(`  - ${error}`));
        throw new Error(`Command validation failed with ${validationErrors.length} errors`);
    }
}

function prepareCommandsForRegistration(commands, maxLimit = MAX_COMMANDS) {
    const effectiveLimit = Math.max(0, Math.min(MAX_COMMANDS, maxLimit));

    if (commands.length >= COMMAND_COUNT_WARN_THRESHOLD) {
        logger.warn(`Command count (${commands.length}) is near Discord's ${MAX_COMMANDS} global command limit (available slash slots: ${effectiveLimit})`);
    }

    if (commands.length <= effectiveLimit) {
        return commands;
    }

    logger.warn(`Command count (${commands.length}) exceeds available limit (${effectiveLimit}), truncating...`);
    const truncated = commands.slice(0, effectiveLimit);
    logger.info(`Truncated to ${truncated.length} commands for registration`);
    return truncated;
}

let activeRegistrationPromise = null;

async function clearStaleGuildDuplicateCommands(client, applicationId) {
    const guilds = Array.from(client.guilds?.cache?.values() || []);
    if (guilds.length === 0) {
        return;
    }

    for (const guild of guilds) {
        try {
            const existingGuildCommands = await client.rest.get(
                Routes.applicationGuildCommands(applicationId, guild.id)
            );
            // type 4 (PRIMARY_ENTRY_POINT) commands belong ONLY to global applicationCommands.
            const nonEntryPointGuildCommands = Array.isArray(existingGuildCommands)
                ? existingGuildCommands.filter((cmd) => cmd?.type !== 4)
                : [];

            if (nonEntryPointGuildCommands.length > 0) {
                await client.rest.put(
                    Routes.applicationGuildCommands(applicationId, guild.id),
                    { body: [] }
                );
                logger.info(`Cleared ${nonEntryPointGuildCommands.length} stale guild-only duplicate command(s) in guild ${guild.id}`);
            }
        } catch (error) {
            logger.warn(`Could not check/clear guild commands for guild ${guild.id}:`, error?.message || error);
        }
    }
}

async function registerGlobalCommands(client, clientId, commands, totalSubcommands) {
    const applicationId = client.user?.id || clientId;
    if (!applicationId) {
        throw new Error('Application ID (client.user.id or CLIENT_ID) is required for slash command registration');
    }

    if (!client.rest) {
        throw new Error('Discord REST client is not available for slash command registration');
    }

    logger.info(`Preparing to register ${totalSubcommands + commands.length} commands globally`);
    logger.info('Validating commands before registration...');
    validateCommands(commands);
    logger.info('Command validation passed');

    // Fetch existing global commands so any Discord Activity Entry Point (type === 4) command is preserved.
    let entryPointCommands = [];
    try {
        const existingGlobalCommands = await client.rest.get(Routes.applicationCommands(applicationId));
        entryPointCommands = Array.isArray(existingGlobalCommands)
            ? existingGlobalCommands.filter((cmd) => cmd?.type === 4)
            : [];
        if (entryPointCommands.length > 0) {
            logger.info(`Preserving ${entryPointCommands.length} global Entry Point command(s) (type 4): [${entryPointCommands.map((c) => c.name).join(', ')}]`);
        }
    } catch (fetchError) {
        logger.warn('Failed to fetch existing global commands before registration:', fetchError?.message || fetchError);
    }

    const entryPointNames = new Set(entryPointCommands.map((cmd) => cmd.name));
    const filteredSlashCommands = commands.filter((cmd) => !entryPointNames.has(cmd.name));
    const availableSlashCapacity = Math.max(0, MAX_COMMANDS - entryPointCommands.length);
    const commandsToRegister = prepareCommandsForRegistration(filteredSlashCommands, availableSlashCapacity);

    if (botConfig.commands?.deleteCommands) {
        logger.info('Clearing existing global slash commands while preserving Entry Point commands...');
        await client.rest.put(Routes.applicationCommands(applicationId), { body: entryPointCommands });
    }

    const body = [...commandsToRegister, ...entryPointCommands];
    logger.info(`Registering ${commandsToRegister.length} global slash commands (+ ${entryPointCommands.length} Entry Point = ${body.length}/${MAX_COMMANDS}) for application ${applicationId}...`);
    const registeredResponse = await client.rest.put(Routes.applicationCommands(applicationId), { body });
    const registeredNames = Array.isArray(registeredResponse)
        ? registeredResponse.filter((cmd) => cmd?.type !== 4).map((cmd) => cmd.name).sort((a, b) => a.localeCompare(b))
        : commandsToRegister.map((cmd) => cmd.name).sort((a, b) => a.localeCompare(b));
    logger.info(`Successfully registered ${registeredNames.length} global slash commands: [${registeredNames.join(', ')}]`);
    logger.info('Global commands may take up to an hour to appear in all servers on first deploy');

    await clearStaleGuildDuplicateCommands(client, applicationId);
}

export async function registerCommands(client, options = {}) {
    const { clientId = null } = options;

    if (activeRegistrationPromise) {
        logger.debug('Slash command registration already in progress; awaiting existing registration.');
        return activeRegistrationPromise;
    }

    activeRegistrationPromise = (async () => {
        try {
            const { commands, totalSubcommands } = collectCommandPayloads(client);
            await registerGlobalCommands(client, clientId, commands, totalSubcommands);
        } catch (error) {
            logger.error('Error registering commands:', error);
            throw error;
        } finally {
            activeRegistrationPromise = null;
        }
    })();

    return activeRegistrationPromise;
}

export async function reloadCommand(client, commandName) {
    const command = client.commands.get(commandName);
    
    if (!command) {
        return { success: false, message: `Command "${commandName}" not found` };
    }
    
    try {
        const commandPath = path.resolve(command.filePath);
        const moduleUrl = pathToFileURL(commandPath);
        moduleUrl.searchParams.set('t', Date.now().toString());

        const newCommand = (await import(moduleUrl.href)).default;
        
        client.commands.set(commandName, newCommand);
        
        logger.info(`Reloaded command: ${commandName}`);
        return { success: true, message: `Successfully reloaded command "${commandName}"` };
    } catch (error) {
        logger.error(`Error reloading command "${commandName}":`, error);
        return { success: false, message: `Error reloading command: ${error.message}` };
    }
}