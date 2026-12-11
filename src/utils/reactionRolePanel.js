import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    StringSelectMenuBuilder,
} from 'discord.js';
import { getColor } from '../config/bot.js';
import { normalizeReactionRolePanel } from '../services/reactionRoleService.js';

export function getPanelEmojiKey(emoji) {
    const value = String(emoji ?? '').trim();
    const customEmoji = value.match(/^<(a?):[^:>]+:(\d+)>$/) || value.match(/^[^:]+:(\d+)$/);
    return customEmoji ? `custom:${customEmoji[2]}` : `unicode:${value}`;
}

export function getReactionEmojiIdentifier(emoji) {
    const value = String(emoji ?? '').trim();
    const customEmoji = value.match(/^<a?:([^:>]+):(\d+)>$/) || value.match(/^([^:]+):(\d+)$/);
    return customEmoji ? `${customEmoji[1]}:${customEmoji[2]}` : value;
}

function parseEmbedColor(color) {
    if (typeof color === 'number' && Number.isInteger(color) && color >= 0 && color <= 0xffffff) {
        return color;
    }

    if (typeof color === 'string' && /^#?[0-9a-f]{6}$/i.test(color.trim())) {
        return Number.parseInt(color.trim().replace(/^#/, ''), 16);
    }

    return getColor('info');
}

function setOptionalEmoji(component, emoji) {
    if (!emoji) return component;
    try {
        component.setEmoji(emoji);
    } catch {
        // Emoji tersimpan yang tidak valid tidak boleh menggagalkan render panel.
    }
    return component;
}

export function buildReactionRolePanelPayload(panelData, guild) {
    const panel = normalizeReactionRolePanel(panelData);
    const roles = panel.roles
        .map((roleId) => guild.roles.cache.get(roleId))
        .filter(Boolean);
    const embed = new EmbedBuilder()
        .setTitle(panel.title || 'Reaction Roles')
        .setDescription(panel.description || 'Choose the roles you want from the options below.')
        .setColor(parseEmbedColor(panel.color));

    if (panel.authorName) {
        embed.setAuthor(
            panel.authorIconUrl
                ? { name: panel.authorName.slice(0, 256), iconURL: panel.authorIconUrl }
                : { name: panel.authorName.slice(0, 256) },
        );
    }

    if (panel.thumbnail) {
        embed.setThumbnail(panel.thumbnail);
    }

    if (panel.image) {
        embed.setImage(panel.image);
    }

    if (panel.showRoleList !== false && roles.length > 0) {
        embed.addFields({
            name: 'Available Roles',
            value: roles.map((role) => `<@&${role.id}>`).join('\n'),
        });
    }

    const selectionHint = panel.selectionMode === 'single'
        ? 'Choose one role. Choosing another replaces it.'
        : 'Choose or toggle the roles you want.';
    let footerText = panel.mode === 'reaction'
        ? `React to this message to get or remove a role. ${selectionHint}`
        : selectionHint;
    if (panel.footerText) footerText = panel.footerText.slice(0, 2048);
    embed.setFooter(
        panel.footerIconUrl
            ? { text: footerText, iconURL: panel.footerIconUrl }
            : { text: footerText },
    );

    if (panel.mode === 'button') {
        const rows = [];
        for (let index = 0; index < roles.length; index += 5) {
            const row = new ActionRowBuilder().addComponents(
                roles.slice(index, index + 5).map((role) => {
                    const setting = panel.roleSettings[role.id];
                    const button = new ButtonBuilder()
                        .setCustomId(`reaction_role_button:${role.id}`)
                        .setLabel((setting.label || role.name).slice(0, 80))
                        .setStyle(ButtonStyle.Primary);
                    return setOptionalEmoji(button, setting.emoji);
                }),
            );
            rows.push(row);
        }
        return { embeds: [embed], components: rows };
    }

    if (panel.mode === 'dropdown') {
        const select = new StringSelectMenuBuilder()
            .setCustomId('reaction_roles')
            .setPlaceholder(panel.selectionMode === 'single' ? 'Choose one role' : 'Choose your roles')
            .setMinValues(0)
            .setMaxValues(panel.selectionMode === 'single' ? 1 : Math.max(1, roles.length))
            .addOptions(
                roles.map((role) => {
                    const setting = panel.roleSettings[role.id];
                    const option = {
                        label: (setting.label || role.name).slice(0, 100),
                        description: `Toggle the ${role.name} role`.slice(0, 100),
                        value: role.id,
                    };
                    if (setting.emoji) option.emoji = setting.emoji;
                    return option;
                }),
            );
        return {
            embeds: [embed],
            components: roles.length > 0 ? [new ActionRowBuilder().addComponents(select)] : [],
        };
    }

    return { embeds: [embed], components: [] };
}

export async function syncReactionRoleReactions(message, panelData) {
    const panel = normalizeReactionRolePanel(panelData);
    const botId = message.client.user.id;
    if (panel.mode !== 'reaction') {
        for (const reaction of message.reactions.cache.values()) {
            if (reaction.me) {
                await reaction.users.remove(botId).catch(() => {});
            }
        }
        return;
    }

    const desiredEmojiKeys = new Set(
        panel.roles.map((roleId) => getPanelEmojiKey(panel.roleSettings[roleId]?.emoji)),
    );
    for (const reaction of message.reactions.cache.values()) {
        const reactionEmoji = reaction.emoji.id
            ? `<:${reaction.emoji.name}:${reaction.emoji.id}>`
            : reaction.emoji.name;
        if (reaction.me && !desiredEmojiKeys.has(getPanelEmojiKey(reactionEmoji))) {
            await reaction.users.remove(botId).catch(() => {});
        }
    }

    for (const roleId of panel.roles) {
        const emoji = panel.roleSettings[roleId]?.emoji;
        if (!emoji) continue;
        await message.react(getReactionEmojiIdentifier(emoji));
    }
}
