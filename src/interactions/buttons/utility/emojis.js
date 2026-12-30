import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import {
  buildEmojiGalleryPayload,
  EMOJI_PAGE_SIZE,
  formatApplicationEmojiTag,
  getApplicationEmojiList,
  getGuildEmojiLimit,
} from '../../../commands/Utility/emojis.js';
import { createGameEmbed } from '../../../commands/Fun/modules/gameUtils.js';

async function handlePageTurn(interaction, client, args, delta) {
  const ownerId = args?.[0];
  const currentPage = Number(args?.[1] ?? 0) || 0;

  if (ownerId && ownerId !== '0' && interaction.user.id !== ownerId) {
    return await interaction.reply({
      content: 'Only the user who opened this emoji browser can flip pages — run `/emojis browse` for your own gallery!',
      flags: MessageFlags.Ephemeral,
    }).catch(() => null);
  }

  await interaction.deferUpdate().catch(() => null);
  const emojis = await getApplicationEmojiList(client);
  const canInstall = Boolean(
    interaction.guild &&
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuildExpressions),
  );
  const payload = buildEmojiGalleryPayload(emojis, currentPage + delta, ownerId || interaction.user.id, canInstall);
  await interaction.editReply({
    embeds: payload.embeds,
    components: payload.components,
  }).catch(() => null);
}

const emojisPrevHandler = {
  name: 'emojis_prev',
  async execute(interaction, client, args) {
    await handlePageTurn(interaction, client, args, -1);
  },
};

const emojisNextHandler = {
  name: 'emojis_next',
  async execute(interaction, client, args) {
    await handlePageTurn(interaction, client, args, 1);
  },
};

const emojisInstallHandler = {
  name: 'emojis_install',
  async execute(interaction, client, args) {
    if (!interaction.guild) {
      return await interaction.reply({
        content: 'Run `/emojis browse` inside a server to install emojis.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuildExpressions)) {
      return await interaction.reply({
        content: 'You need the **Create Expressions / Manage Expressions** permission to add emojis to this server.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
    }

    const botMember = interaction.guild.members.me;
    if (!botMember?.permissions?.has(PermissionFlagsBits.ManageGuildExpressions)) {
      return await interaction.reply({
        content: 'I need the **Manage Expressions** permission in this server to install emojis.',
        flags: MessageFlags.Ephemeral,
      }).catch(() => null);
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => null);

    const page = Math.max(0, Number(args?.[1] ?? 0) || 0);
    const emojis = await getApplicationEmojiList(client);
    const start = page * EMOJI_PAGE_SIZE;
    const pageSlice = emojis.slice(start, start + EMOJI_PAGE_SIZE);

    await interaction.guild.emojis.fetch().catch(() => null);
    const maxSlots = getGuildEmojiLimit(interaction.guild);
    let staticCount = interaction.guild.emojis.cache.filter((e) => !e.animated).size;
    let animatedCount = interaction.guild.emojis.cache.filter((e) => e.animated).size;
    const existingNames = new Set(interaction.guild.emojis.cache.map((e) => e.name.toLowerCase()));

    const installed = [];
    const skippedExisting = [];
    const skippedNoSlots = [];
    const failed = [];

    for (const appEmoji of pageSlice) {
      if (existingNames.has(appEmoji.name.toLowerCase())) {
        skippedExisting.push(`:${appEmoji.name}:`);
        continue;
      }

      if (appEmoji.animated && animatedCount >= maxSlots) {
        skippedNoSlots.push(`:${appEmoji.name}:`);
        continue;
      }
      if (!appEmoji.animated && staticCount >= maxSlots) {
        skippedNoSlots.push(`:${appEmoji.name}:`);
        continue;
      }

      try {
        const imageUrl = appEmoji.imageURL?.({ size: 128 }) ||
          `https://cdn.discordapp.com/emojis/${appEmoji.id}.${appEmoji.animated ? 'gif' : 'png'}?size=128`;
        const created = await interaction.guild.emojis.create({
          attachment: imageUrl,
          name: appEmoji.name,
          reason: `Fallen Angel Emoji Pack installed by ${interaction.user.tag}`,
        });
        existingNames.add(appEmoji.name.toLowerCase());
        if (appEmoji.animated) animatedCount += 1;
        else staticCount += 1;
        installed.push(`${formatApplicationEmojiTag(created)} \`:${created.name}:\``);
      } catch (err) {
        failed.push(`:${appEmoji.name}: (${err?.message || 'error'})`);
      }
    }

    const lines = [];
    if (installed.length > 0) {
      lines.push(`**✅ Installed (${installed.length}):**\n${installed.join(' ')}`);
    }
    if (skippedExisting.length > 0) {
      lines.push(`**⏭️ Already in server (${skippedExisting.length}):** ${skippedExisting.slice(0, 8).join(', ')}${skippedExisting.length > 8 ? '…' : ''}`);
    }
    if (skippedNoSlots.length > 0) {
      lines.push(`**⚠️ Server Emoji Limit Reached (${skippedNoSlots.length} skipped):** Max **${maxSlots}** static / **${maxSlots}** animated slots on this server.`);
    }
    if (failed.length > 0) {
      lines.push(`**❌ Failed (${failed.length}):** ${failed.slice(0, 5).join(', ')}`);
    }
    if (lines.length === 0) {
      lines.push('No emojis were found on this page.');
    }

    const resultEmbed = createGameEmbed({
      title: `📥 Emoji Pack Installer — Page ${page + 1}`,
      description: lines.join('\n\n').slice(0, 4000),
      color: installed.length > 0 ? 0x10B981 : 0xF59E0B,
      footer: `Static: ${staticCount}/${maxSlots} • Animated: ${animatedCount}/${maxSlots}`,
    });

    await interaction.editReply({ embeds: [resultEmbed] }).catch(() => null);
  },
};

export default [emojisPrevHandler, emojisNextHandler, emojisInstallHandler];
