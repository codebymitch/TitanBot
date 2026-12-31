import { ActivityType, Events } from "discord.js";
import { logger, startupLog } from "../utils/logger.js";
import { registerCommands } from "../handlers/loaders/commandLoader.js";

import { reconcileReactionRoleMessages } from "../services/reactionRoleService.js";
import {
  reconcileTicketPanels,
  reconcileVerificationPanels,
  reconcileReactionRolePanelHealth,
} from "../services/panelHealthService.js";
import { reconcileLevelRoles } from "../services/leveling/levelRoleSyncService.js";
import { reconcileConfiguredGuildsOnStartup } from "../services/channelSetupService.js";
import { checkGiveaways } from "../services/giveawayService.js";
import { initRiffyAfterReady } from "../services/music/riffySetup.js";

export default {
  name: Events.ClientReady,
  once: true,

  async execute(client) {
    try {
      const getActivities = () => [
        { name: `whispers across ${client.guilds.cache.size} servers`, type: ActivityType.Listening },
        { name: 'Guardian of the Fallen • /help', type: ActivityType.Playing },
        { name: 'Server Defense', type: ActivityType.Competing },
      ];

      let index = 0;
      const updatePresence = () => {
        if (client._musicPresenceActive) {
          return;
        }
        const activities = getActivities();
        client.user.setPresence({
          activities: [activities[index % activities.length]],
          status: 'online',
        });
        index++;
      };

      client._resetDefaultPresence = () => {
        client._musicPresenceActive = false;
        updatePresence();
      };

      updatePresence();
      setInterval(updatePresence, 45_000);

      if (client.application?.emojis?.fetch) {
        const fetchedEmojis = await client.application.emojis.fetch().catch((err) => {
          logger.warn('Failed to fetch Application Emojis on ClientReady:', err?.message || err);
          return null;
        });
        if (fetchedEmojis) {
          startupLog(`Cached ${fetchedEmojis.size} Application Emoji(s)`);
        }
      }

      const loadedCommandNames = Array.from(client.commands.keys()).sort((a, b) => a.localeCompare(b));
      const funCommandNames = Array.from(client.commands.values())
        .filter((cmd) => cmd.category?.toLowerCase() === 'fun')
        .map((cmd) => cmd.data?.name)
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b));

      startupLog(`Ready! Logged in as ${client.user.tag}`);
      startupLog(`Serving ${client.guilds.cache.size} guild(s)`);
      startupLog(`Loaded ${client.commands.size} commands: [${loadedCommandNames.join(', ')}]`);
      startupLog(`Fun/Mini-Game commands (${funCommandNames.length}): [${funCommandNames.join(', ')}]`);

      // Register slash commands globally with Discord using the authenticated bot user ID
      await registerCommands(client, {
        clientId: client.user.id,
      });

      startupLog("Slash commands registered successfully.");

      if (client.config?.features?.music) {
        initRiffyAfterReady(client);
      }

      const reconciliationSummary =
        await reconcileReactionRoleMessages(client);

      startupLog(
        `Reaction role reconciliation: scanned ${reconciliationSummary.scannedMessages}, removed ${reconciliationSummary.removedMessages}, errors ${reconciliationSummary.errors}`
      );

      const ticketPanelSummary =
        await reconcileTicketPanels(client);

      startupLog(
        `Ticket panel health: scanned ${ticketPanelSummary.scannedGuilds} guilds, healthy ${ticketPanelSummary.healthyPanels}, deleted ${ticketPanelSummary.deletedPanels}, missing channel ${ticketPanelSummary.missingChannels}, recovered ${ticketPanelSummary.recoveredIds}, errors ${ticketPanelSummary.errors}`
      );

      const verificationPanelSummary =
        await reconcileVerificationPanels(client);

      startupLog(
        `Verification panel health: scanned ${verificationPanelSummary.scannedGuilds} guilds, healthy ${verificationPanelSummary.healthyPanels}, deleted ${verificationPanelSummary.deletedPanels}, missing channel ${verificationPanelSummary.missingChannels}, recovered ${verificationPanelSummary.recoveredIds}, errors ${verificationPanelSummary.errors}`
      );

      const reactionRolePanelSummary =
        await reconcileReactionRolePanelHealth(client);

      startupLog(
        `Reaction role panel health: scanned ${reactionRolePanelSummary.scannedPanels} panels, healthy ${reactionRolePanelSummary.healthyPanels}, deleted ${reactionRolePanelSummary.deletedPanels}, missing channel ${reactionRolePanelSummary.missingChannels}, recovered ${reactionRolePanelSummary.recoveredIds}, errors ${reactionRolePanelSummary.errors}`
      );

      const levelRoleSummary =
        await reconcileLevelRoles(client);

      startupLog(
        `Level role sync: scanned ${levelRoleSummary.scannedGuilds} guilds, pruned ${levelRoleSummary.prunedRewardEntries} stale rewards, re-awarded ${levelRoleSummary.rolesReAwarded} roles, errors ${levelRoleSummary.errors}`
      );

      const setupSyncSummary = await reconcileConfiguredGuildsOnStartup(client);
      startupLog(
        `Setup update prompts (hash ${String(setupSyncSummary.setupHash || '').slice(0, 12)}): scanned ${setupSyncSummary.scanned} guilds, prompted ${setupSyncSummary.prompted || 0}, dmsSent ${setupSyncSummary.dmsSent || 0}, skipped ${setupSyncSummary.skippedAlreadyPrompted || 0}, errors ${setupSyncSummary.errors}`
      );

      await checkGiveaways(client).catch((err) => {
        logger.warn("Startup giveaway recovery check failed:", err?.message || err);
      });

      import("../services/premiumService.js")
        .then(async ({ checkAndNotifyMilestone50 }) => {
          for (const g of client.guilds.cache.values()) {
            if (Number(g.memberCount || 0) >= 50) {
              await checkAndNotifyMilestone50(client, g).catch(() => {});
            }
          }
        })
        .catch(() => {});
    } catch (error) {
      logger.error("Error in ready event:", error);
    }
  },
};