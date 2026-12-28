import { getColor } from '../../config/bot.js';
import { SlashCommandBuilder, PermissionFlagsBits, PermissionsBitField, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { createEmbed, successEmbed, infoEmbed, warningEmbed } from '../../utils/embeds.js';
import { getGuildConfig, setGuildConfig } from '../../services/config/guildConfig.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logger } from '../../utils/logger.js';
import { handleInteractionError, replyUserError, ErrorTypes } from '../../utils/errorHandler.js';

import { reopenTicket, unclaimTicket, createTicketTranscript, deleteTicket, closeTicket } from '../../services/ticket.js';
import { getTicketData, saveTicketData, getGuildTickets, getGuildTicketStats } from '../../utils/database.js';
import { getTicketPermissionContext } from '../../utils/ticket/ticketPermissions.js';
import ticketConfig from './modules/ticket_dashboard.js';

function getSelectedTarget(interaction) {
    const user = interaction.options.getUser('member');
    const role = interaction.options.getRole('role');
    if (Boolean(user) === Boolean(role)) return null;
    return role
        ? { id: role.id, name: role.name, mention: role.toString(), isRole: true }
        : { id: user.id, name: user.tag || user.username, mention: user.toString(), isRole: false };
}

function isTicketStaff(interaction, guildConfig) {
    return Boolean(
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ||
        (guildConfig.ticketStaffRoleId && interaction.member?.roles?.cache?.has(guildConfig.ticketStaffRoleId))
    );
}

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
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("closerequest")
                .setDescription("Ask the ticket creator whether this ticket can be closed")
                .addStringOption((option) =>
                    option.setName("reason").setDescription("Reason for requesting closure").setMaxLength(500).setRequired(false),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("delete")
                .setDescription("Permanently delete this ticket after saving its transcript")
                .addStringOption((option) =>
                    option.setName("reason").setDescription("Reason for deleting the ticket").setMaxLength(500).setRequired(false),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("reason")
                .setDescription("Update the stored reason for this ticket")
                .addStringOption((option) =>
                    option.setName("text").setDescription("New ticket action reason").setMinLength(1).setMaxLength(1000).setRequired(true),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("deny")
                .setDescription("Deny a member or role access to this ticket")
                .addUserOption((option) => option.setName("member").setDescription("Member to deny").setRequired(false))
                .addRoleOption((option) => option.setName("role").setDescription("Role to deny").setRequired(false)),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("allow")
                .setDescription("Allow a member or role to access this ticket")
                .addUserOption((option) => option.setName("member").setDescription("Member to allow").setRequired(false))
                .addRoleOption((option) => option.setName("role").setDescription("Role to allow").setRequired(false)),
        )
        .addSubcommandGroup((group) =>
            group
                .setName("access")
                .setDescription("Inspect or set ticket access permissions")
                .addSubcommand((subcommand) =>
                    subcommand.setName("list").setDescription("List direct access overrides for this ticket"),
                )
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName("set")
                        .setDescription("Set view and reply access for a member or role")
                        .addStringOption((option) => option.setName("level").setDescription("Access level").setRequired(true).addChoices(
                            { name: "View only", value: "view" },
                            { name: "View and reply", value: "reply" },
                            { name: "Deny access", value: "deny" },
                        ))
                        .addUserOption((option) => option.setName("member").setDescription("Member to update").setRequired(false))
                        .addRoleOption((option) => option.setName("role").setDescription("Role to update").setRequired(false)),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("list")
                .setDescription("List this server's tickets")
                .addStringOption((option) => option.setName("status").setDescription("Tickets to show").setRequired(false).addChoices(
                    { name: "Open", value: "open" },
                    { name: "Closed", value: "closed" },
                    { name: "Deleted", value: "deleted" },
                    { name: "All", value: "all" },
                )),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("stats")
                .setDescription("Show server ticket statistics or a staff member's totals")
                .addUserOption((option) => option.setName("member").setDescription("Staff member to summarize").setRequired(false)),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("menu")
                .setDescription("Open the ticket system dashboard"),
        )
        .addSubcommandGroup((group) =>
            group
                .setName("forms")
                .setDescription("Manage questions shown when members open a ticket")
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName("add")
                        .setDescription("Add a ticket intake question")
                        .addStringOption((option) => option.setName("question").setDescription("Question shown to members").setMaxLength(45).setRequired(true))
                        .addBooleanOption((option) => option.setName("required").setDescription("Require an answer").setRequired(false)),
                )
                .addSubcommand((subcommand) => subcommand.setName("list").setDescription("List the current ticket intake questions"))
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName("remove")
                        .setDescription("Remove a ticket intake question")
                        .addIntegerOption((option) => option.setName("number").setDescription("Question number from the list").setMinValue(1).setMaxValue(4).setRequired(true)),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("resend")
                .setDescription("Send the configured ticket panel again"),
        )
        .addSubcommandGroup((group) =>
            group
                .setName("blacklist")
                .setDescription("Manage members and roles that cannot open tickets")
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName("add")
                        .setDescription("Block a member or role from opening tickets")
                        .addUserOption((option) => option.setName("member").setDescription("Member to block").setRequired(false))
                        .addRoleOption((option) => option.setName("role").setDescription("Role to block").setRequired(false)),
                )
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName("remove")
                        .setDescription("Remove a member or role from the ticket blacklist")
                        .addUserOption((option) => option.setName("member").setDescription("Member to unblock").setRequired(false))
                        .addRoleOption((option) => option.setName("role").setDescription("Role to unblock").setRequired(false)),
                )
                .addSubcommand((subcommand) => subcommand.setName("list").setDescription("List blocked members and roles")),
        )
        .addSubcommandGroup((group) =>
            group
                .setName("profile")
                .setDescription("Manage your ticket claim profile")
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName("set")
                        .setDescription("Set the profile shown when you claim a ticket")
                        .addStringOption((option) => option.setName("text").setDescription("Short staff profile").setMaxLength(200).setRequired(true)),
                )
                .addSubcommand((subcommand) => subcommand.setName("clear").setDescription("Clear your ticket claim profile"))
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName("view")
                        .setDescription("View a staff member's ticket claim profile")
                        .addUserOption((option) => option.setName("member").setDescription("Staff member to view").setRequired(false)),
                ),
        )
        .addSubcommandGroup((group) =>
            group
                .setName("profiles")
                .setDescription("Manage staff ticket claim profiles")
                .addSubcommand((subcommand) => subcommand.setName("list").setDescription("List saved staff claim profiles"))
                .addSubcommand((subcommand) =>
                    subcommand
                        .setName("remove")
                        .setDescription("Remove a staff member's claim profile")
                        .addUserOption((option) => option.setName("member").setDescription("Staff member").setRequired(true)),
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
        const isConfigurationAction = !subcommandGroup && (subcommand === "setup" || subcommand === "dashboard" || subcommand === "menu");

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

        const isGuildAction = ["list", "stats", "menu", "resend"].includes(subcommand) ||
            ["forms", "blacklist", "profile", "profiles"].includes(subcommandGroup);

        if (isGuildAction) {
            const guildConfig = await getGuildConfig(client, interaction.guildId);
            const isStaff = isTicketStaff(interaction, guildConfig);
            const isAdminAction = ["menu", "resend"].includes(subcommand) ||
                ["forms", "blacklist", "profiles"].includes(subcommandGroup);
            const isManageChannels = Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels));

            if (!isStaff || (isAdminAction && !isManageChannels)) {
                return await replyUserError(interaction, {
                    type: ErrorTypes.PERMISSION,
                    message: isAdminAction
                        ? "You need Manage Channels to change ticket system settings."
                        : "You need Manage Channels or the configured Ticket Staff Role to view ticket information.",
                });
            }

            if (subcommand === "menu") {
                return ticketConfig.execute(interaction, config, client);
            }

            if (subcommand === "resend") {
                if (!guildConfig.ticketPanelChannelId) {
                    return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: "Set up a ticket panel before resending it." });
                }
                const panelChannel = await client.channels.fetch(guildConfig.ticketPanelChannelId).catch(() => null);
                if (!panelChannel?.isSendable?.()) {
                    return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: "The configured ticket panel channel is missing or cannot receive messages." });
                }
                const panel = await panelChannel.send({
                    embeds: [createEmbed({
                        title: "Support Tickets",
                        description: guildConfig.ticketPanelMessage || "Click the button below to create a support ticket.",
                        color: getColor("info"),
                    })],
                    components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId("create_ticket")
                            .setLabel(guildConfig.ticketButtonLabel || "Create Ticket")
                            .setStyle(ButtonStyle.Primary)
                            .setEmoji("📩"),
                    )],
                });
                guildConfig.ticketPanelMessageId = panel.id;
                await setGuildConfig(client, interaction.guildId, guildConfig);
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed("Ticket Panel Resent", "Posted a fresh ticket panel in " + panelChannel.toString() + ".")],
                    allowedMentions: { parse: [] },
                });
            }

            if (subcommand === "list") {
                const status = interaction.options.getString("status") || "open";
                const allTickets = await getGuildTickets(interaction.guildId);
                const selected = allTickets
                    .filter((ticket) => status === "all" || ticket.status === status)
                    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
                    .slice(0, 15);
                const description = selected.length
                    ? selected.map((ticket) => {
                        const state = ticket.status === "open" ? "🟢 Open" : ticket.status === "closed" ? "🔴 Closed" : "🗑️ Deleted";
                        return "<#" + ticket.id + "> · " + state + " · opener <@" + ticket.userId + ">";
                    }).join("\n")
                    : "No tickets matched that status.";
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({ title: "Server Tickets", description, color: getColor("info") })],
                    allowedMentions: { parse: [] },
                });
            }

            if (subcommand === "stats") {
                const selectedUser = interaction.options.getUser("member");
                const tickets = await getGuildTickets(interaction.guildId);
                if (selectedUser) {
                    const opened = tickets.filter((ticket) => ticket.userId === selectedUser.id).length;
                    const claimed = tickets.filter((ticket) => ticket.claimedBy === selectedUser.id).length;
                    const closed = tickets.filter((ticket) => ticket.closedBy === selectedUser.id).length;
                    return InteractionHelper.safeEditReply(interaction, {
                        embeds: [createEmbed({
                            title: "Ticket Staff Stats",
                            description: selectedUser.toString() + "\nClaimed: **" + claimed + "**\nClosed: **" + closed + "**\nOpened: **" + opened + "**",
                            color: getColor("info"),
                        })],
                        allowedMentions: { parse: [] },
                    });
                }
                const stats = await getGuildTicketStats(interaction.guildId);
                const average = stats.avgCloseTimeMs == null ? "Not enough data" : Math.round(stats.avgCloseTimeMs / 60000) + " min";
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [createEmbed({
                        title: "Ticket Stats",
                        description: "Open: **" + stats.openCount + "**\nClosed: **" + stats.closedCount + "**\nAverage close time: **" + average + "**\nFeedback responses: **" + stats.feedbackCount + "**\nAverage rating: **" + (stats.avgRating ?? "N/A") + "**",
                        color: getColor("info"),
                    })],
                });
            }

            if (subcommandGroup === "forms") {
                const questions = Array.isArray(guildConfig.ticketFormQuestions) ? guildConfig.ticketFormQuestions : [];
                if (subcommand === "add") {
                    if (questions.length >= 4) {
                        return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: "The ticket form supports up to four extra questions." });
                    }
                    const question = interaction.options.getString("question", true).trim();
                    guildConfig.ticketFormQuestions = [...questions, {
                        id: Date.now().toString(36),
                        question,
                        required: interaction.options.getBoolean("required") === true,
                    }];
                    await setGuildConfig(client, interaction.guildId, guildConfig);
                    return InteractionHelper.safeEditReply(interaction, {
                        embeds: [successEmbed("Form Question Added", "Members will see this question when they open a ticket.")],
                    });
                }
                if (subcommand === "list") {
                    const description = questions.length
                        ? questions.map((item, index) => "**" + (index + 1) + ".** " + item.question + (item.required ? " *(required)*" : " *(optional)*")).join("\n")
                        : "No extra questions are configured. The standard ticket reason question is still shown.";
                    return InteractionHelper.safeEditReply(interaction, {
                        embeds: [createEmbed({ title: "Ticket Form Questions", description, color: getColor("info") })],
                    });
                }
                if (subcommand === "remove") {
                    const number = interaction.options.getInteger("number", true);
                    if (number > questions.length) {
                        return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: "That question number is not in the form." });
                    }
                    const removed = questions[number - 1];
                    guildConfig.ticketFormQuestions = questions.filter((_, index) => index !== number - 1);
                    await setGuildConfig(client, interaction.guildId, guildConfig);
                    return InteractionHelper.safeEditReply(interaction, {
                        embeds: [successEmbed("Form Question Removed", "Removed: " + removed.question)],
                    });
                }
            }

            if (subcommandGroup === "blacklist") {
                const blacklist = Array.isArray(guildConfig.ticketBlacklistIds) ? guildConfig.ticketBlacklistIds : [];
                if (subcommand === "list") {
                    const description = blacklist.length
                        ? blacklist.map((item) => {
                            const [kind, id] = String(item).split(":");
                            return kind === "role" ? "<@&" + id + ">" : "<@" + id + ">";
                        }).join("\n")
                        : "The ticket blacklist is empty.";
                    return InteractionHelper.safeEditReply(interaction, {
                        embeds: [createEmbed({ title: "Ticket Blacklist", description, color: getColor("info") })],
                        allowedMentions: { parse: [] },
                    });
                }
                const target = getSelectedTarget(interaction);
                if (!target) {
                    return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: "Choose exactly one member or role." });
                }
                const key = (target.isRole ? "role:" : "user:") + target.id;
                if (subcommand === "add") {
                    if (blacklist.includes(key)) {
                        return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: "That member or role is already blocked from opening tickets." });
                    }
                    guildConfig.ticketBlacklistIds = [...blacklist, key];
                } else {
                    if (!blacklist.includes(key)) {
                        return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: "That member or role is not on the ticket blacklist." });
                    }
                    guildConfig.ticketBlacklistIds = blacklist.filter((item) => item !== key);
                }
                await setGuildConfig(client, interaction.guildId, guildConfig);
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed(subcommand === "add" ? "Ticket Access Blocked" : "Ticket Access Restored", target.mention + (subcommand === "add" ? " cannot open tickets now." : " can open tickets again."))],
                    allowedMentions: { parse: [] },
                });
            }

            if (subcommandGroup === "profile") {
                const profiles = { ...(guildConfig.ticketClaimProfiles || {}) };
                if (subcommand === "set") {
                    profiles[interaction.user.id] = interaction.options.getString("text", true).trim();
                    guildConfig.ticketClaimProfiles = profiles;
                    await setGuildConfig(client, interaction.guildId, guildConfig);
                    return InteractionHelper.safeEditReply(interaction, {
                        embeds: [successEmbed("Claim Profile Saved", "Your short profile will appear when you claim a ticket.")],
                    });
                }
                if (subcommand === "clear") {
                    delete profiles[interaction.user.id];
                    guildConfig.ticketClaimProfiles = profiles;
                    await setGuildConfig(client, interaction.guildId, guildConfig);
                    return InteractionHelper.safeEditReply(interaction, {
                        embeds: [successEmbed("Claim Profile Cleared", "Your ticket claim profile was removed.")],
                    });
                }
                if (subcommand === "view") {
                    const member = interaction.options.getUser("member") || interaction.user;
                    const profile = profiles[member.id];
                    return InteractionHelper.safeEditReply(interaction, {
                        embeds: [createEmbed({
                            title: "Ticket Claim Profile",
                            description: profile ? member.toString() + "\n" + profile : member.toString() + " has no saved claim profile.",
                            color: getColor("info"),
                        })],
                        allowedMentions: { parse: [] },
                    });
                }
            }

            if (subcommandGroup === "profiles") {
                const profiles = guildConfig.ticketClaimProfiles || {};
                if (subcommand === "list") {
                    const entries = Object.entries(profiles).slice(0, 20);
                    const description = entries.length
                        ? entries.map(([userId, profile]) => "<@" + userId + "> — " + String(profile).slice(0, 200)).join("\n")
                        : "No staff claim profiles are saved.";
                    return InteractionHelper.safeEditReply(interaction, {
                        embeds: [createEmbed({ title: "Staff Claim Profiles", description: description.slice(0, 4000), color: getColor("info") })],
                        allowedMentions: { parse: [] },
                    });
                }
                const member = interaction.options.getUser("member", true);
                if (!profiles[member.id]) {
                    return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: "That member has no saved ticket claim profile." });
                }
                delete profiles[member.id];
                guildConfig.ticketClaimProfiles = profiles;
                await setGuildConfig(client, interaction.guildId, guildConfig);
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed("Claim Profile Removed", "Removed " + member.toString() + "'s ticket profile.")],
                    allowedMentions: { parse: [] },
                });
            }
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

        if (subcommand === "closerequest") {
            if (ticketData.status !== "open") {
                return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: "Only an open ticket can receive a close request." });
            }
            if (ticketData.closeRequest?.expiresAt && Number(ticketData.closeRequest.expiresAt) > Date.now()) {
                return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: "A close request is already waiting for the ticket creator." });
            }
            const reason = interaction.options.getString("reason")?.trim() || "Staff asked to close this ticket.";
            const requestMessage = await channel.send({
                content: "<@" + ticketData.userId + ">, staff asked whether this ticket can be closed.",
                embeds: [createEmbed({ title: "Close Request", description: "Choose **Approve** to close the ticket, or **Keep Open** if you still need help.\n\nReason: " + reason, color: getColor("info") })],
                components: [new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId("ticket_close_request:accept").setLabel("Approve Close").setStyle(ButtonStyle.Danger),
                    new ButtonBuilder().setCustomId("ticket_close_request:keep_open").setLabel("Keep Open").setStyle(ButtonStyle.Secondary),
                )],
                allowedMentions: { users: [ticketData.userId] },
            });
            ticketData.closeRequest = {
                messageId: requestMessage.id,
                requestedBy: interaction.user.id,
                reason,
                expiresAt: Date.now() + (24 * 60 * 60 * 1000),
            };
            await saveTicketData(interaction.guildId, channel.id, ticketData);
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed("Close Request Sent", "The ticket creator has 24 hours to approve or decline the request.")],
            });
        }

        if (subcommand === "delete") {
            const reason = interaction.options.getString("reason")?.trim();
            if (reason) {
                ticketData.deleteReason = reason;
                ticketData.deletedBy = interaction.user.id;
                await saveTicketData(interaction.guildId, channel.id, ticketData);
            }
            await deleteTicket(channel, interaction.member);
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed("Ticket Deletion Scheduled", "The channel will be deleted after its transcript is saved.")],
            });
        }

        if (subcommand === "reason") {
            const reason = interaction.options.getString("text", true).trim();
            if (ticketData.status === "closed") {
                ticketData.closeReason = reason;
            } else {
                ticketData.reason = reason;
            }
            ticketData.reasonUpdatedBy = interaction.user.id;
            ticketData.reasonUpdatedAt = new Date().toISOString();
            await saveTicketData(interaction.guildId, channel.id, ticketData);
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed("Ticket Reason Updated", "Saved the new reason for this ticket action.")],
            });
        }

        if (subcommandGroup === "access" && subcommand === "list") {
            const overrides = [...channel.permissionOverwrites.cache.values()]
                .filter((overwrite) => overwrite.id !== interaction.guildId)
                .slice(0, 20);
            const description = overrides.length
                ? overrides.map((overwrite) => {
                    const isRole = interaction.guild.roles.cache.has(overwrite.id);
                    const target = isRole ? "<@&" + overwrite.id + ">" : "<@" + overwrite.id + ">";
                    const view = overwrite.allow.has(PermissionFlagsBits.ViewChannel)
                        ? "allowed"
                        : overwrite.deny.has(PermissionFlagsBits.ViewChannel) ? "denied" : "inherited";
                    const reply = overwrite.allow.has(PermissionFlagsBits.SendMessages)
                        ? "allowed"
                        : overwrite.deny.has(PermissionFlagsBits.SendMessages) ? "denied" : "inherited";
                    return target + " — view: " + view + ", reply: " + reply;
                }).join("\n")
                : "There are no direct member or role access overrides.";
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({ title: "Ticket Access", description, color: getColor("info") })],
                allowedMentions: { parse: [] },
            });
        }

        if (subcommand === "allow" || subcommand === "deny" || (subcommandGroup === "access" && subcommand === "set")) {
            const target = getSelectedTarget(interaction);
            if (!target) {
                return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: "Choose exactly one member or role." });
            }
            const level = subcommandGroup === "access"
                ? interaction.options.getString("level", true)
                : subcommand === "deny" ? "deny" : "reply";
            if (level === "deny" && !target.isRole && target.id === ticketData.userId) {
                return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: "The ticket creator cannot be denied access to their own ticket." });
            }
            const permissions = level === "deny"
                ? { ViewChannel: false, SendMessages: false, ReadMessageHistory: false }
                : level === "view"
                    ? { ViewChannel: true, SendMessages: false, ReadMessageHistory: true }
                    : { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true };
            await channel.permissionOverwrites.edit(target.id, permissions, "Ticket access changed by " + interaction.user.tag);
            const resultText = level === "deny" ? "was denied access" : level === "view" ? "can view this ticket" : "can view and reply in this ticket";
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed("Ticket Access Updated", target.mention + " " + resultText + ".")],
                allowedMentions: { parse: [] },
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
