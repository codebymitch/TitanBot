import { botConfig, getColor } from '../../config/bot.js';
import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, EmbedBuilder } from 'discord.js';
import { createEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { getGuildConfig, setGuildConfig } from '../../services/config/guildConfig.js';
import { withErrorHandling, createError, ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { removeVerification, verifyUser } from '../../services/verificationService.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getWelcomeConfig } from '../../utils/database.js';
import verificationDashboard from './modules/verification_dashboard.js';
import { getGleeMartVerificationGate, setGleeMartVerificationGate } from '../../services/gleemart/verificationGate.js';

export default {
    data: new SlashCommandBuilder()
        .setName("verification")
        .setDescription("Manage the server verification system")
        .addSubcommand(subcommand =>
            subcommand
                .setName("setup")
                .setDescription("Set up the verification system")
                .addChannelOption(option =>
                    option
                        .setName("verification_channel")
                        .setDescription("Channel where verification messages will be sent")
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true)
                )
                .addRoleOption(option =>
                    option
                        .setName("verified_role")
                        .setDescription("Role to give to verified users")
                        .setRequired(true)
                )
                .addStringOption(option =>
                    option
                        .setName("message")
                        .setDescription("Custom verification message")
                        .setMaxLength(2000)
                        .setRequired(false)
                )
                .addStringOption(option =>
                    option
                        .setName("button_text")
                        .setDescription("Text for the verification button")
                        .setMaxLength(80)
                        .setRequired(false)
                )
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName("gleemart_setup")
                .setDescription("Create GleeMart's branded verification category, channel, and access gate")
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName("remove")
                .setDescription("Remove verification from a user")
                .addUserOption(option =>
                    option
                        .setName("user")
                        .setDescription("User to remove verification from")
                        .setRequired(true)
                )
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName("dashboard")
                .setDescription("Open the verification system configuration dashboard")
        ),

    async execute(interaction, config, client) {
        const wrappedExecute = withErrorHandling(async () => {
            const subcommand = interaction.options.getSubcommand();
            const guild = interaction.guild;

            if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
                throw createError(
                    'Missing ManageGuild permission for verification admin subcommand',
                    ErrorTypes.PERMISSION,
                    'You need the **Manage Server** permission to use this verification subcommand.',
                    { subcommand, requiredPermission: 'ManageGuild', userId: interaction.user.id }
                );
            }

            switch (subcommand) {
                case "setup":
                    return await handleSetup(interaction, guild, client);
                case "gleemart_setup":
                    return await handleGleeMartSetup(interaction, guild, client);
                case "remove":
                    return await handleRemove(interaction, guild, client);
                case "dashboard":
                    return await verificationDashboard.execute(interaction, config, client);
                default:
                    throw createError(
                        `Unknown subcommand: ${subcommand}`,
                        ErrorTypes.VALIDATION,
                        "Please select a valid subcommand.",
                        { subcommand }
                    );
            }
        }, { command: 'verification', subcommand: interaction.options.getSubcommand() });

        return await wrappedExecute(interaction, config, client);
    }
};


async function handleGleeMartSetup(interaction, guild, client) {
    const existingGate = await getGleeMartVerificationGate(client, guild.id);
    if (existingGate?.enabled && guild.channels.cache.has(existingGate.channelId)) {
        return await InteractionHelper.safeReply(interaction, {
            embeds: [infoEmbed('GleeMart Verification Already Set Up', `The verification channel is already configured: <#${existingGate.channelId}>. I did not create duplicates.`)],
            flags: MessageFlags.Ephemeral
        });
    }

    const botMember = guild.members.me;
    if (!botMember?.permissions.has([PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles])) {
        throw createError(
            'Missing setup permissions',
            ErrorTypes.PERMISSION,
            'GleeMart needs **Manage Channels** and **Manage Roles** to create the verification gate.',
            { guildId: guild.id }
        );
    }

    const guildConfig = await getGuildConfig(client, guild.id);
    const welcomeConfig = await getWelcomeConfig(client, guild.id);
    if (guildConfig.verification?.autoVerify?.enabled || guildConfig.autoRole ||
        (Array.isArray(welcomeConfig.roleIds) && welcomeConfig.roleIds.length > 0)) {
        throw createError(
            'Conflicting onboarding automation',
            ErrorTypes.CONFIGURATION,
            'Disable existing AutoVerify and AutoRole settings before creating the GleeMart verification gate. No channels or roles were changed.',
            { guildId: guild.id, suppressErrorLog: true }
        );
    }

    await InteractionHelper.safeDefer(interaction);

    let unverifiedRole = guild.roles.cache.find(role => role.name === 'Unverified');
    if (!unverifiedRole) {
        unverifiedRole = await guild.roles.create({
            name: 'Unverified',
            color: '#8E8E93',
            reason: 'GleeMart verification gate'
        });
    }

    let verifiedRole = guild.roles.cache.find(role => role.name === 'Verified');
    if (!verifiedRole) {
        verifiedRole = await guild.roles.create({
            name: 'Verified',
            color: '#7B61FF',
            reason: 'GleeMart verification gate'
        });
    }

    if (unverifiedRole.position >= botMember.roles.highest.position ||
        verifiedRole.position >= botMember.roles.highest.position) {
        throw createError(
            'Role hierarchy error',
            ErrorTypes.PERMISSION,
            'Move GleeMart’s highest role above the **Unverified** and **Verified** roles, then run this command again.',
            { guildId: guild.id }
        );
    }

    const everyone = guild.roles.everyone;
    const category = await guild.channels.create({
        name: '🔐 VERIFICATION',
        type: ChannelType.GuildCategory,
        permissionOverwrites: [
            { id: everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
            { id: unverifiedRole.id, allow: [PermissionFlagsBits.ViewChannel] },
            { id: verifiedRole.id, allow: [PermissionFlagsBits.ViewChannel] },
            { id: botMember.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory] }
        ],
        reason: 'Create GleeMart verification category'
    });

    const channel = await guild.channels.create({
        name: 'verify',
        type: ChannelType.GuildText,
        parent: category.id,
        permissionOverwrites: [
            { id: everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
            { id: unverifiedRole.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessages] },
            { id: verifiedRole.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] },
            { id: botMember.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory] }
        ],
        reason: 'Create GleeMart verification channel'
    });

    // Gate all existing categories/channels for the Unverified role only.
    // Existing members and their current roles are not modified.
    for (const existingChannel of guild.channels.cache.values()) {
        if (existingChannel.id === category.id || existingChannel.id === channel.id) continue;
        if (![ChannelType.GuildCategory, ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildStageVoice, ChannelType.GuildForum].includes(existingChannel.type)) continue;
        await existingChannel.permissionOverwrites.edit(unverifiedRole, {
            ViewChannel: false,
            Connect: false,
            SendMessages: false,
            SendMessagesInThreads: false,
            CreatePublicThreads: false,
            CreatePrivateThreads: false
        }, { reason: 'Keep unverified members in the GleeMart verification channel' });
    }

    const avatar = client.user.displayAvatarURL({ size: 1024, extension: 'png' });
    const panel = new EmbedBuilder()
        .setColor('#7B2CFF')
        .setAuthor({ name: 'GleeMart • Server Verification', iconURL: avatar })
        .setTitle('Welcome to GleeMart!')
        .setDescription('To access the server, please verify that you are a member.\n\nPress the button below to complete verification and unlock the server.')
        .setThumbnail(avatar)
        .setFooter({ text: 'GleeMart • Secure member access', iconURL: avatar });

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('verify_user')
            .setLabel('Verify & Unlock Server')
            .setStyle(ButtonStyle.Success)
            .setEmoji('✅')
    );
    const panelMessage = await channel.send({ embeds: [panel], components: [row] });

    await setGleeMartVerificationGate(client, guild.id, {
        enabled: true,
        categoryId: category.id,
        channelId: channel.id,
        unverifiedRoleId: unverifiedRole.id,
        verifiedRoleId: verifiedRole.id
    });

    guildConfig.verification = {
        ...(guildConfig.verification || {}),
        enabled: true,
        channelId: channel.id,
        messageId: panelMessage.id,
        roleId: verifiedRole.id,
        message: 'Welcome to GleeMart! Verify to unlock the server.',
        buttonText: 'Verify & Unlock Server',
        autoVerify: { ...(guildConfig.verification?.autoVerify || {}), enabled: false }
    };
    await setGuildConfig(client, guild.id, guildConfig);

    await InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed(
            'GleeMart Verification Created',
            [
                `Category: ${category.name}`,
                `Channel: ${channel}`,
                `Unverified role: ${unverifiedRole}`,
                `Verified role: ${verifiedRole}`,
                '',
                'New members will be restricted to the verification channel until they verify. Existing members were not assigned or removed from any roles.'
            ].join('\n')
        )]
    });
}

async function handleSetup(interaction, guild, client) {
    const verificationChannel = interaction.options.getChannel("verification_channel");
    const verifiedRole = interaction.options.getRole("verified_role");
    const message = interaction.options.getString("message") || botConfig.verification.defaultMessage;
    const buttonText = interaction.options.getString("button_text") || botConfig.verification.defaultButtonText;
    const botMember = guild.members.me;

    if (!botMember) {
        throw createError(
            'Bot member not found in guild cache',
            ErrorTypes.CONFIGURATION,
            'I could not verify my permissions in this server. Please try again in a moment.',
            { guildId: guild.id }
        );
    }

    const requiredChannelPermissions = [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks
    ];
    const missingChannelPerms = requiredChannelPermissions.filter(perm => 
        !verificationChannel.permissionsFor(botMember).has(perm)
    );
    
    if (missingChannelPerms.length > 0) {
        throw createError(
            `Missing channel permissions: ${missingChannelPerms.join(', ')}`,
            ErrorTypes.PERMISSION,
            'I need **View Channel**, **Send Messages**, and **Embed Links** in the verification channel.',
            { missingPermissions: missingChannelPerms, channel: verificationChannel.id }
        );
    }

    if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
        throw createError(
            "Missing ManageRoles permission",
            ErrorTypes.PERMISSION,
            "I need the 'Manage Roles' permission to give verified roles.",
            { missingPermission: "ManageRoles" }
        );
    }

    if (verifiedRole.id === guild.id || verifiedRole.managed) {
        throw createError(
            'Invalid verified role selected',
            ErrorTypes.VALIDATION,
            'Please choose a normal assignable role (not @everyone or an integration-managed role).',
            { roleId: verifiedRole.id, managed: verifiedRole.managed }
        );
    }

    const botRole = botMember.roles.highest;
    if (verifiedRole.position >= botRole.position) {
        throw createError(
            "Role hierarchy error",
            ErrorTypes.PERMISSION,
            "The verified role must be below my highest role in the server role hierarchy.",
            { rolePosition: verifiedRole.position, botRolePosition: botRole.position }
        );
    }

    const guildConfig = await getGuildConfig(client, guild.id);
    const welcomeConfig = await getWelcomeConfig(client, guild.id);
    const hasAutoVerifyEnabled = Boolean(guildConfig.verification?.autoVerify?.enabled);
    const hasAutoRoleConfigured = Boolean(guildConfig.autoRole) || (Array.isArray(welcomeConfig.roleIds) && welcomeConfig.roleIds.length > 0);

    if (hasAutoVerifyEnabled || hasAutoRoleConfigured) {
        throw createError(
            'Verification setup blocked by conflicting onboarding system',
            ErrorTypes.CONFIGURATION,
            'You cannot enable the verification system while **AutoVerify** or **AutoRole** is configured. Disable those first.',
            {
                guildId: guild.id,
                hasAutoVerifyEnabled,
                hasAutoRoleConfigured,
                expected: true,
                suppressErrorLog: true
            }
        );
    }

    await InteractionHelper.safeDefer(interaction);

    const verifyEmbed = createEmbed({
        title: "Server Verification",
        description: message,
        color: getColor('success')
    });

    const verifyButton = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("verify_user")
            .setLabel(buttonText)
            .setStyle(ButtonStyle.Success)
            .setEmoji("✅")
    );

    const verifyMessage = await verificationChannel.send({
        embeds: [verifyEmbed],
        components: [verifyButton]
    });

    guildConfig.verification = {
        enabled: true,
        channelId: verificationChannel.id,
        messageId: verifyMessage.id,
        roleId: verifiedRole.id,
        message: message,
        buttonText: buttonText
    };

    await setGuildConfig(client, guild.id, guildConfig);

    await InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed(
            'Verification System Updated',
            [
                `Channel: ${verificationChannel}`,
                `Verified Role: ${verifiedRole}`,
                `Button Text: ${buttonText}`
            ].join('\n')
        )]
    });
}

async function handleRemove(interaction, guild, client) {
    const targetUser = interaction.options.getUser("user");

    const result = await removeVerification(client, guild.id, targetUser.id, {
        moderatorId: interaction.user.id,
        reason: 'admin_removal'
    });

    if (result.status === 'not_verified') {
        return await InteractionHelper.safeReply(interaction, {
            embeds: [infoEmbed('Not Verified', `${targetUser.tag} does not currently have the verified role.`)],
            flags: MessageFlags.Ephemeral
        });
    }

    logger.info('Verification removed via command', {
        guildId: guild.id,
        targetUserId: targetUser.id,
        moderatorId: interaction.user.id
    });

    return await InteractionHelper.safeReply(interaction, {
        embeds: [successEmbed('Verification Removed', `Verification removed from ${targetUser.tag}.`)]
    });
}