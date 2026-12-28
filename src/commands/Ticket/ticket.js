import { getColor } from '../../config/bot.js';
import { SlashCommandBuilder, PermissionFlagsBits, PermissionsBitField, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { createEmbed, successEmbed, infoEmbed, warningEmbed } from '../../utils/embeds.js';
import { getGuildConfig, setGuildConfig } from '../../services/config/guildConfig.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logger } from '../../utils/logger.js';
import { handleInteractionError, replyUserError, ErrorTypes } from '../../utils/errorHandler.js';

import { reopenTicket, unclaimTicket, createTicketTranscript } from '../../services/ticket.js';
import { getTicketData, saveTicketData } from '../../utils/database.js';
import { getTicketPermissionContext } from '../../utils/ticket/ticketPermissions.js';
import ticketConfig from './modules/ticket_dashboard.js';

export default {
    data: new SlashCommandBuilder()
        .setName("ticket")
        .setDescription("Manages the server's ticket system.")
        .addSubcommand((subcommand) =>
            subcommand
                .setName("setup")
                .setDescription(
                    "Sets up the ticket creation panel in a specified channel.",
                )
                .addChannelOption((option) =>
                    option
.setName("panel_channel")
                        .setDescription(
                            "The channel where the ticket panel will be sent.",
                        )
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true),
                )

                .addStringOption((option) =>
                    option
                        .setName("panel_message")
                        .setDescription(
                            "The main message/description for the ticket panel.",
                        )
                        .setRequired(true),
                )
                .addStringOption((option) =>
                    option
                        .setName("button_label")
                        .setDescription(
                            "The label for the ticket creation button (default: Create Ticket)",
                        )
                        .setRequired(false),
                )
                .addChannelOption((option) =>
                    option
                        .setName("category")
                        .setDescription(
                            "The category where new tickets will be created (optional).",
                        )
                        .addChannelTypes(ChannelType.GuildCategory)
                        .setRequired(false),
                )
                .addChannelOption((option) =>
                    option
                        .setName("closed_category")
                        .setDescription(
                            "The category where closed tickets will be moved (optional).",
                        )
                        .addChannelTypes(ChannelType.GuildCategory)
                        .setRequired(false),
                )
                .addRoleOption((option) =>
                    option
                        .setName("staff_role")
                        .setDescription(
                            "The role that can access tickets (optional).",
                        )
                        .setRequired(false),
                )
                .addIntegerOption((option) =>
                    option
                        .setName("max_tickets_per_user")
                        .setDescription("Maximum number of tickets a user can create (default: 3)")
                        .setMinValue(1)
                        .setMaxValue(10)
                        .setRequired(false),
                )
                .addBooleanOption((option) =>
                    option
                        .setName("dm_on_close")
                        .setDescription("Send DM to user when their ticket is closed (default: true)")
                        .setRequired(false),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("dashboard")
                .setDescription("Open the interactive ticket system dashboard"),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("reopen")
                .setDescription("Reopen the current closed ticket"),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("unclaim")
                .setDescription("Remove the current staff claim from this ticket"),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("add")
                .setDescription("Give a member access to this ticket")
                .addUserOption((option) =>
                    option.setName("member").setDescription("Member to add").setRequired(true),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("remove")
                .setDescription("Remove a member's access to this ticket")
                .addUserOption((option) =>
                    option.setName("member").setDescription("Member to remove").setRequired(true),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("rename")
                .setDescription("Rename this ticket channel")
                .addStringOption((option) =>
                    option.setName("name").setDescription("New ticket channel name").setMinLength(1).setMaxLength(90).setRequired(true),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("move")
                .setDescription("Move this ticket to another category")
                .addChannelOption((option) =>
                    option.setName("category").setDescription("Category to move this ticket into").addChannelTypes(ChannelType.GuildCategory).setRequired(true),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("transcript")
                .setDescription("Download an HTML transcript of this ticket"),
        )
        .addSubcommandGroup((group) =>
            group
                .setName("notes")
                .setDescription("Manage private staff notes for this ticket")
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName("add")
                        .setDescription("Add a private note to this ticket")
                        .addStringOption((option) =>
                            option.setName("text").setDescription("Note for staff").setMinLength(1).setMaxLength(1000).setRequired(true),
                        ),
                )
                .addSubcommand((subcommand) =>
                    subcommand.setName("list").setDescription("View private staff notes for this ticket"),
                )
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName("remove")
                        .setDescription("Remove one private staff note")
                        .addIntegerOption((option) =>
                            option.setName("note_id").setDescription("ID shown in the staff notes list").setMinValue(1).setRequired(true),
                        ),
                ),
        ),
    category: "ticket",

    async execute(interaction, config, client) {
        const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        if (!deferred) {
            return;
        }

        const subcommand = interaction.options.getSubcommand();
        const subcommandGroup = interaction.options.getSubcommandGroup(false);
        const isConfigurationAction = !subcommandGroup && (subcommand === "setup" || subcommand === "dashboard");

        if (isConfigurationAction && !interaction.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
            logger.warn('Ticket command permission denied', {
                userId: interaction.user.id,
                guildId: interaction.guildId,
                commandName: 'ticket'
            });
            return await replyUserError(interaction, { type: ErrorTypes.PERMISSION, message: 'You need the `Manage Channels` permission for ticket setup and dashboard actions.' });
        }

        if (subcommand === "dashboard") {
            return ticketConfig.execute(interaction, config, client);
        }

        if (subcommand === "setup") {
            const existingConfig = await getGuildConfig(client, interaction.guildId);
            if (existingConfig?.ticketPanelChannelId) {
                return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: `This server already has a ticket system set up (panel in <#${existingConfig.ticketPanelChannelId}>).\n\nOnly one ticket system is supported per server. Use \`/ticket dashboard\` to edit or update the existing setup, or select **Delete System** from the dashboard to remove it and start fresh.` });
            }

            const panelChannel =
                interaction.options.getChannel("panel_channel");
            const categoryChannel = interaction.options.getChannel("category");
            const closedCategoryChannel = interaction.options.getChannel("closed_category");
            const staffRole = interaction.options.getRole("staff_role");
const panelMessage = interaction.options.getString("panel_message") || "Click the button below to create a support ticket.";
            const buttonLabel =
                interaction.options.getString("button_label") ||
"Create Ticket";
            const maxTicketsPerUser = interaction.options.getInteger("max_tickets_per_user") || 3;
const dmOnClose = interaction.options.getBoolean("dm_on_close") !== false;

            const setupEmbed = createEmbed({ 
                title: "Support Tickets", 
description: panelMessage,
                color: getColor('info')
            });

            const ticketButton = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId("create_ticket")
.setLabel(buttonLabel)
                    .setStyle(ButtonStyle.Primary)
                    .setEmoji("📩"),
            );

            try {
                const sentPanel = await panelChannel.send({
                    embeds: [setupEmbed],
                    components: [ticketButton],
                });

                if (client.db && interaction.guildId) {
                    const currentConfig = existingConfig;
                    currentConfig.ticketCategoryId = categoryChannel ? categoryChannel.id : null;
                    currentConfig.ticketClosedCategoryId = closedCategoryChannel ? closedCategoryChannel.id : null;
                    currentConfig.ticketStaffRoleId = staffRole ? staffRole.id : null;
                    currentConfig.ticketPanelChannelId = panelChannel.id;
                    currentConfig.ticketPanelMessageId = sentPanel?.id || null;
                    currentConfig.ticketPanelMessage = panelMessage;
                    currentConfig.ticketButtonLabel = buttonLabel;
                    currentConfig.maxTicketsPerUser = maxTicketsPerUser;
                    currentConfig.dmOnClose = dmOnClose;

                    await setGuildConfig(client, interaction.guildId, currentConfig);
                    logger.info('Ticket configuration saved', {
                        guildId: interaction.guildId,
                        categoryId: categoryChannel?.id,
                        closedCategoryId: closedCategoryChannel?.id,
                        staffRoleId: staffRole?.id,
                        maxTickets: maxTicketsPerUser,
                        dmOnClose: dmOnClose,
                    });
                } else {
                    logger.error('Ticket setup: database unavailable, panel sent but configuration was NOT saved', {
                        guildId: interaction.guildId,
                    });
                }

                let successMessage = `The ticket creation panel has been sent to ${panelChannel}.`;
                
                if (categoryChannel) {
                    successMessage += `New tickets will be created in the **${categoryChannel.name}** category.`;
                } else {
                    successMessage += 'New tickets will be created in a new "Tickets" category.';
                }
                
                if (closedCategoryChannel) {
                    successMessage += `Closed tickets will be moved to **${closedCategoryChannel.name}**.`;
                }
                
                if (staffRole) {
                    successMessage += `**${staffRole.name}** role will have access to tickets.`;
                }
                
                successMessage += `\n\n**Max Tickets Per User:** ${maxTicketsPerUser}\n**DM on Close:** ${dmOnClose ? 'Enabled' : 'Disabled'}`;

                await InteractionHelper.safeEditReply(interaction, {
                    embeds: [
                        successEmbed(
                            "Ticket Panel Set Up",
                            successMessage,
                        ),
                    ],
                });

                logger.info('Ticket panel setup completed', {
                    userId: interaction.user.id,
                    userTag: interaction.user.tag,
                    guildId: interaction.guildId,
                    panelChannelId: panelChannel.id,
                    categoryId: categoryChannel?.id,
                    closedCategoryId: closedCategoryChannel?.id,
                    staffRoleId: staffRole?.id,
                    maxTickets: maxTicketsPerUser,
                    dmOnClose: dmOnClose,
                    commandName: 'ticket_setup'
                });

                const logEmbed = createEmbed({
                    title: "Ticket System Setup (Configuration Log)",
                    description: `The ticket panel was set up in ${panelChannel} by ${interaction.user}.`,
                    color: getColor('warning')
                })
                    .addFields(
                        {
                            name: "Panel Channel",
                            value: panelChannel.toString(),
                            inline: true,
                        },
                        {
                            name: "Ticket Category",
                            value: categoryChannel
                                ? categoryChannel.toString()
                                : "None specified.",
                            inline: true,
                        },
                        {
                            name: "Closed Category",
                            value: closedCategoryChannel
                                ? closedCategoryChannel.toString()
                                : "None specified.",
                            inline: true,
                        },
                        {
                            name: "Staff Role",
                            value: staffRole
                                ? staffRole.toString()
                                : "None specified.",
                            inline: true,
                        },
                        {
                            name: "Max Tickets Per User",
                            value: maxTicketsPerUser.toString(),
                            inline: true,
                        },
                        {
                            name: "DM on Close",
                            value: dmOnClose ? 'Enabled' : 'Disabled',
                            inline: true,
                        },
                        {
                            name: "Moderator",
                            value: `${interaction.user.tag} (${interaction.user.id})`,
                            inline: false,
                        },
                    );

            } catch (error) {
                logger.error('Ticket setup error', {
                    error: error.message,
                    stack: error.stack,
                    userId: interaction.user.id,
                    guildId: interaction.guildId,
                    commandName: 'ticket_setup'
                });
                if (interaction.deferred || interaction.replied) {
                    await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Could not send the ticket panel or save configuration. Check the bot\'s permissions (especially the ability to send messages in the target channel) and database connection.' }).catch(err => {
                        logger.error('Failed to send error reply', {
                            error: err.message,
                            guildId: interaction.guildId
                        });
                    });
                } else {
                    await handleInteractionError(interaction, error, {
                        commandName: 'ticket_setup',
                        source: 'ticket_setup_command'
                    });
                }
            }
        }
        if (subcommand === "setup") {
            return;
        }

        const permissionContext = await getTicketPermissionContext({ client, interaction });
        if (!permissionContext.ticketData) {
            return await replyUserError(interaction, {
                type: ErrorTypes.VALIDATION,
                message: 'This command can only be used inside a valid ticket channel.',
            });
        }

        if (!permissionContext.canManageTicket) {
            return await replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: 'You need Manage Channels or the configured Ticket Staff Role to manage this ticket.',
            });
        }

        const ticketData = permissionContext.ticketData;
        const channel = interaction.channel;

        if (subcommandGroup === "notes") {
            const notes = Array.isArray(ticketData.staffNotes) ? ticketData.staffNotes : [];

            if (subcommand === "add") {
                const content = interaction.options.getString("text", true).trim();
                const noteId = Number(ticketData.nextStaffNoteId || 0) + 1;
                ticketData.nextStaffNoteId = noteId;
                ticketData.staffNotes = [...notes, {
                    id: noteId,
                    authorId: interaction.user.id,
                    createdAt: new Date().toISOString(),
                    content,
                }].slice(-100);
                await saveTicketData(interaction.guildId, channel.id, ticketData);
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed("Staff Note Added", "Saved a private note for the ticket team.")],
                });
            }

            if (subcommand === "list") {
                const visibleNotes = notes.slice(-10).reverse();
                const description = visibleNotes.length
                    ? visibleNotes.map((note) => {
                        const createdAt = Math.floor(new Date(note.createdAt).getTime() / 1000);
                        return "**#" + note.id + "** · <@" + note.authorId + "> · <t:" + createdAt + ":R>\n" + String(note.content || "").slice(0, 300);
                    }).join("\n\n")
                    : "No staff notes have been added to this ticket.";
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: "Private Ticket Staff Notes",
                        description: description.slice(0, 4000),
                        color: getColor("info"),
                    })],
                    allowedMentions: { parse: [] },
                });
            }

            if (subcommand === "remove") {
                const noteId = interaction.options.getInteger("note_id", true);
                const remainingNotes = notes.filter((note) => Number(note.id) !== noteId);
                if (remainingNotes.length === notes.length) {
                    return await replyUserError(interaction, {
                        type: ErrorTypes.VALIDATION,
                        message: "That staff note ID was not found. Use /ticket notes list to view note IDs.",
                    });
                }
                ticketData.staffNotes = remainingNotes;
                await saveTicketData(interaction.guildId, channel.id, ticketData);
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed("Staff Note Removed", "The selected private note was removed.")],
                });
            }
        }

        if (subcommand === "reopen") {
            const result = await reopenTicket(channel, interaction.user);
            const note = result?.openCategoryMoveFailed
                ? " The ticket reopened, but the configured open category could not be applied."
                : "";
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed("Ticket Reopened", "This ticket is open again." + note)],
            });
        }

        if (subcommand === "unclaim") {
            await unclaimTicket(channel, interaction.member);
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed("Ticket Unclaimed", "The current staff claim was removed.")],
            });
        }

        if (subcommand === "add" || subcommand === "remove") {
            const member = interaction.options.getMember("member");
            if (!member) {
                return await replyUserError(interaction, {
                    type: ErrorTypes.VALIDATION,
                    message: "I could not find that server member.",
                });
            }

            if (subcommand === "add") {
                if (ticketData.status !== "open") {
                    return await replyUserError(interaction, {
                        type: ErrorTypes.VALIDATION,
                        message: "Reopen the ticket before adding another member.",
                    });
                }
                await channel.permissionOverwrites.edit(member.id, {
                    ViewChannel: true,
                    SendMessages: true,
                    ReadMessageHistory: true,
                    AttachFiles: true,
                }, "Ticket access added by " + interaction.user.tag);
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed("Member Added", member.toString() + " can now view and reply in this ticket.")],
                    allowedMentions: { parse: [] },
                });
            }

            if (member.id === ticketData.userId) {
                return await replyUserError(interaction, {
                    type: ErrorTypes.VALIDATION,
                    message: "The ticket creator cannot be removed from their own ticket.",
                });
            }
            if (!channel.permissionOverwrites.cache.has(member.id)) {
                return await replyUserError(interaction, {
                    type: ErrorTypes.VALIDATION,
                    message: "That member does not have a direct access override in this ticket.",
                });
            }
            await channel.permissionOverwrites.delete(member.id, "Ticket access removed by " + interaction.user.tag);
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed("Member Removed", member.toString() + " no longer has a direct access override for this ticket.")],
                allowedMentions: { parse: [] },
            });
        }

        if (subcommand === "rename") {
            const requestedName = interaction.options.getString("name", true).trim().toLowerCase();
            const safeName = requestedName
                .replace(/[^a-z0-9_-]/g, "-")
                .replace(/-+/g, "-")
                .replace(/^-|-$/g, "")
                .slice(0, 90);
            if (!safeName) {
                return await replyUserError(interaction, {
                    type: ErrorTypes.VALIDATION,
                    message: "Use letters, numbers, hyphens, or underscores for the new channel name.",
                });
            }
            await channel.setName(safeName, "Ticket renamed by " + interaction.user.tag);
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed("Ticket Renamed", "This channel is now named **#" + safeName + "**.")],
            });
        }

        if (subcommand === "move") {
            const category = interaction.options.getChannel("category", true);
            if (channel.parentId === category.id) {
                return await replyUserError(interaction, {
                    type: ErrorTypes.VALIDATION,
                    message: "This ticket is already in that category.",
                });
            }
            await channel.setParent(category.id, {
                lockPermissions: false,
                reason: "Ticket moved by " + interaction.user.tag,
            });
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed("Ticket Moved", "Moved this ticket to **" + category.name + "**.")],
            });
        }

        if (subcommand === "transcript") {
            const transcript = await createTicketTranscript(channel);
            if (!transcript) {
                return await replyUserError(interaction, {
                    type: ErrorTypes.UNKNOWN,
                    message: "I could not build the transcript. Check that I can read the ticket history.",
                });
            }
            return InteractionHelper.safeEditReply(interaction, {
                content: "Here is the ticket transcript. Only you can see this file.",
                files: [transcript],
            });
        }
    }
};