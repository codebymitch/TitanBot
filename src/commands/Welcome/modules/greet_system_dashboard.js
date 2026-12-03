import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelSelectMenuBuilder,
    ChannelType,
    EmbedBuilder,
    FileUploadBuilder,
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    PermissionFlagsBits,
    StringSelectMenuBuilder,
    TextDisplayBuilder,
    TextInputBuilder,
    TextInputStyle,
} from 'discord.js';
import { getWelcomeConfig, saveWelcomeConfig } from '../../../utils/database.js';
import { getColor } from '../../../config/bot.js';
import { buildGreetEmbed, createDefaultGreetFeature, formatGreetText, getGreetAssetFiles, getGreetFeature, GREET_FEATURES } from '../../../services/greetFeatureService.js';

const PALETTE = [
    ['Blue', '#5865F2'], ['Green', '#57F287'], ['Yellow', '#FEE75C'],
    ['Red', '#ED4245'], ['Purple', '#9B59B6'], ['Orange', '#E67E22'],
    ['Teal', '#1ABC9C'], ['White', '#FFFFFF'], ['Dark', '#23272A'],
];

function safeUrl(value) {
    if (!value) return '';
    try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol) ? value : '';
    } catch {
        return '';
    }
}

function ensureSystems(config) {
    const systems = { ...(config.greetSystems || {}) };
    for (const name of Object.keys(GREET_FEATURES)) {
        systems[name] = { ...getGreetFeature(config, name), ...(systems[name] || {}) };
        systems[name].embed = { ...getGreetFeature(config, name).embed, ...(systems[name].embed || {}) };
    }
    return systems;
}

function previewFor(feature, cfg, guild, user) {
    const mockUser = user;
    const mockGuild = guild;
    const context = { user: mockUser, guild: mockGuild, moderator: user, reason: 'Contoh alasan ban' };
    const title = `${GREET_FEATURES[feature].label} Preview`;
    if (cfg.type === 'embed') {
        const embed = buildGreetEmbed(cfg, context);
        if (!embed.data.description && !embed.data.title && !embed.data.author) {
            embed.setDescription('Embed belum memiliki konten. Gunakan editor untuk menambahkan bagian.');
        }
        const files = getGreetAssetFiles(cfg);
        return { embeds: [embed.setTitle(embed.data.title || title)], ...(files.length ? { files } : {}) };
    }
    return {
        content: formatGreetText(cfg.text || 'Belum ada pesan. Edit pesan untuk memulai.', context).slice(0, 2000),
        allowedMentions: { parse: [] },
    };
}

function buildComponents(feature, cfg) {
    const section = new StringSelectMenuBuilder()
        .setCustomId('greet:feature')
        .setPlaceholder('Pilih fitur untuk dikonfigurasi')
        .addOptions(Object.entries(GREET_FEATURES).map(([value, item]) => ({
            label: item.label,
            value,
            default: value === feature,
        })));

    const editor = new StringSelectMenuBuilder()
        .setCustomId('greet:edit')
        .setPlaceholder(cfg.type === 'embed' ? 'Edit bagian embed...' : 'Edit pesan atau bagian...')
        .addOptions([
            { label: 'Pesan teks', value: 'text' },
            { label: 'Warna embed', value: 'color' },
            { label: 'Author dan judul', value: 'author' },
            { label: 'Deskripsi', value: 'description' },
            { label: 'Thumbnail dan gambar', value: 'media' },
            { label: 'Unggah gambar dari perangkat', value: 'media_upload' },
            { label: 'Footer dan timestamp', value: 'footer' },
            { label: 'Tambah field embed', value: 'field_add' },
            ...(feature !== 'ban' ? [{ label: 'Ubah ping member', value: 'toggle_ping' }] : []),
            ...PALETTE.map(([label, value]) => ({ label: `Warna: ${label}`, value: `color:${value}` })),
        ].slice(0, 25));

    const fieldMenu = (cfg.embed?.fields || []).length
        ? new StringSelectMenuBuilder()
            .setCustomId('greet:field')
            .setPlaceholder('Pilih field untuk diedit atau dihapus')
            .addOptions(cfg.embed.fields.slice(0, 25).map((field, index) => ({
                label: `Field ${index + 1}: ${String(field.name || 'Tanpa nama').slice(0, 75)}`,
                description: 'Edit field; kosongkan nama dan nilai untuk menghapusnya',
                value: `field_edit:${index}`,
            })))
        : null;

    const channel = new ChannelSelectMenuBuilder()
        .setCustomId('greet:channel')
        .setPlaceholder(cfg.channelId ? 'Pilih channel tujuan (saat ini: channel terpilih)' : 'Pilih channel tujuan')
        .setChannelTypes(ChannelType.GuildText)
        .setMaxValues(1);

    return [
        new ActionRowBuilder().addComponents(section),
        new ActionRowBuilder().addComponents(editor),
        new ActionRowBuilder().addComponents(channel),
        ...(fieldMenu ? [new ActionRowBuilder().addComponents(fieldMenu)] : []),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('greet:toggle').setLabel(cfg.enabled ? 'Nonaktifkan' : 'Aktifkan').setStyle(cfg.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
            new ButtonBuilder().setCustomId('greet:format').setLabel(`Format: ${cfg.type === 'embed' ? 'Embed' : 'Text'}`).setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId('greet:preview').setLabel('Preview').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId('greet:reset').setLabel('Reset fitur').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId('greet:save').setLabel('Simpan konfigurasi').setStyle(ButtonStyle.Success),
        ),
    ];
}

function dashboardEmbed(feature, cfg, guild) {
    const name = GREET_FEATURES[feature].label;
    return new EmbedBuilder()
        .setColor(getColor('info'))
        .setTitle(`Pengaturan ${name}`)
        .setDescription(`Konfigurasi **${name}** untuk **${guild.name}**. Perubahan adalah draft sampai tombol Simpan ditekan.\n\nChannel: ${cfg.channelId ? `<#${cfg.channelId}>` : 'Belum dipilih'}\nStatus: ${cfg.enabled ? 'Aktif' : 'Nonaktif'}\nFormat: ${cfg.type === 'embed' ? 'Embed' : 'Text Message'}${feature !== 'ban' ? `\nPing: ${cfg.ping ? 'Aktif' : 'Nonaktif'}` : ''}`)
        .addFields({ name: 'Variabel tersedia', value: '`{user}`, `{user.mention}`, `{user.id}`, `{user.avatar}`, `{server.name}`, `{server.memberCount}`, `{server.icon}`' + (feature === 'ban' ? ', `{moderator}`, `{reason}`' : '') })
        .setFooter({ text: 'Pilih editor untuk mengubah bagian secara terpisah, lalu simpan.' });
}

async function showEditorModal(interaction, feature, cfg, action) {
    const modal = new ModalBuilder().setCustomId(`greet:modal:${action}`).setTitle('Edit pengaturan');
    const addInput = (id, label, value = '', style = TextInputStyle.Short, max = 1024) => {
        const input = new TextInputBuilder().setCustomId(id).setStyle(style).setMaxLength(max).setRequired(false);
        if (value) input.setValue(String(value).slice(0, max));
        return new LabelBuilder().setLabel(label).setTextInputComponent(input);
    };
    const embed = cfg.embed || {};

    if (action === 'text') {
        modal.addLabelComponents(addInput('text', 'Pesan', cfg.text, TextInputStyle.Paragraph, 2000));
    } else if (action === 'color') {
        modal.addLabelComponents(addInput('color', 'Warna HEX (contoh #5865F2)', `#${Number(embed.color || 0x5865f2).toString(16).padStart(6, '0')}`, TextInputStyle.Short, 7));
    } else if (action === 'author') {
        modal.addLabelComponents(
            addInput('author_name', 'Nama author', embed.author?.name),
            addInput('author_icon', 'URL ikon author', embed.author?.icon),
            addInput('title', 'Judul', embed.title),
            addInput('title_url', 'URL judul', embed.titleUrl),
        );
    } else if (action === 'description') {
        modal.addLabelComponents(addInput('description', 'Deskripsi', embed.description, TextInputStyle.Paragraph, 4000));
    } else if (action === 'media') {
        modal.addLabelComponents(
            addInput('thumbnail', 'URL thumbnail', embed.thumbnail),
            addInput('image', 'URL gambar utama', embed.image),
        );
        modal.addTextDisplayComponents(new TextDisplayBuilder().setContent('Pilih target gambar. File dari galeri perangkat akan disimpan sebagai lampiran Discord dan dapat digunakan kembali.'));
    } else if (action === 'footer') {
        modal.addLabelComponents(
            addInput('footer', 'Teks footer', embed.footer),
            addInput('footer_icon', 'URL ikon footer', embed.footerIcon),
            addInput('timestamp', 'Timestamp? ketik true atau false', embed.timestamp ? 'true' : 'false'),
        );
    } else if (action === 'media_upload') {
        modal.addLabelComponents(
            addInput('media_target', 'Target (thumbnail/image/author_icon/footer_icon)', 'image'),
            addInput('media_url', 'URL gambar (opsional)', ''),
            new LabelBuilder().setLabel('Unggah gambar dari perangkat').setFileUploadComponent(new FileUploadBuilder().setCustomId('media_file').setMaxValues(1).setRequired(false)),
        );
    } else if (action.startsWith('field_')) {
        const index = Number(action.split(':')[1]);
        const field = action.startsWith('field_edit') ? embed.fields?.[index] : {};
        modal.addLabelComponents(
            addInput('field_name', 'Nama field', field?.name),
            addInput('field_value', 'Nilai field', field?.value, TextInputStyle.Paragraph, 1024),
            addInput('field_inline', 'Inline? ketik true atau false', field?.inline ? 'true' : 'false'),
        );
        modal.setCustomId(`greet:modal:${action}`);
    }

    await interaction.showModal(modal);
}

export default {
    async execute(interaction, client) {
        const guildId = interaction.guild.id;
        const config = await getWelcomeConfig(client, guildId);
        let systems = ensureSystems(config);
        let feature = 'welcome';
        await interaction.reply({ ...viewPayload(feature, systems[feature], interaction.guild, interaction.user), flags: MessageFlags.Ephemeral });
        const message = await interaction.fetchReply();
        const collector = message.createMessageComponentCollector({
            time: 600_000,
            filter: i => i.user.id === interaction.user.id && i.customId.startsWith('greet:'),
        });

        const refresh = async () => interaction.editReply(viewPayload(feature, systems[feature], interaction.guild, interaction.user));

        collector.on('collect', async component => {
            let modalSubmission = null;
            try {
                const cfg = systems[feature];
                if (component.customId === 'greet:feature') {
                    feature = component.values[0];
                    await component.deferUpdate();
                    await refresh();
                    return;
                }
                if (component.customId === 'greet:channel') {
                    const selectedChannel = component.channels.first();
                    const botMember = interaction.guild.members.me;
                    const permissions = selectedChannel && botMember ? selectedChannel.permissionsFor(botMember) : null;
                    const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];
                    if (cfg.type === 'embed') needed.push(PermissionFlagsBits.EmbedLinks);
                    if (!permissions?.has(needed)) {
                        await component.reply({ content: 'Bot memerlukan izin melihat channel dan mengirim pesan' + (cfg.type === 'embed' ? ' serta menyematkan embed' : '') + '.', flags: MessageFlags.Ephemeral });
                        return;
                    }
                    cfg.channelId = selectedChannel.id;
                    await component.deferUpdate();
                    await refresh();
                    return;
                }
                if (component.customId === 'greet:field') {
                    const action = component.values[0];
                    await showEditorModal(component, feature, cfg, action);
                    modalSubmission = await component.awaitModalSubmit({ time: 120_000, filter: i => i.user.id === interaction.user.id && i.customId === `greet:modal:${action}` }).catch(() => null);
                    if (!modalSubmission) return;
                    await applyModal(modalSubmission, cfg, action);
                    await modalSubmission.reply({ content: 'Draft diperbarui. Nama dan nilai yang dikosongkan akan menghapus field tersebut.', flags: MessageFlags.Ephemeral });
                    await refresh();
                    return;
                }
                if (component.customId === 'greet:toggle') cfg.enabled = !cfg.enabled;
                else if (component.customId === 'greet:format') cfg.type = cfg.type === 'embed' ? 'text' : 'embed';
                else if (component.customId === 'greet:preview') {
                    await component.reply({ ...previewFor(feature, cfg, interaction.guild, interaction.user), flags: MessageFlags.Ephemeral });
                    return;
                } else if (component.customId === 'greet:reset') {
                    systems[feature] = createDefaultGreetFeature({}, feature);
                } else if (component.customId === 'greet:save') {
                    await component.deferReply({ flags: MessageFlags.Ephemeral });
                    const saved = await saveWelcomeConfig(client, guildId, syncLegacyConfig(config, systems));
                    if (!saved) throw new Error('database rejected the configuration');
                    await component.editReply({ content: `Pengaturan ${GREET_FEATURES[feature].label} berhasil disimpan.` });
                    return;
                } else if (component.customId === 'greet:edit') {
                    const selected = component.values[0];
                    if (selected === 'toggle_ping') {
                        cfg.ping = !cfg.ping;
                        await component.deferUpdate();
                        await refresh();
                        return;
                    }
                    if (selected.startsWith('color:#')) {
                        cfg.embed.color = Number.parseInt(selected.slice(7), 16);
                        await component.deferUpdate();
                        await refresh();
                        return;
                    }
                    const action = selected.startsWith('field_edit:') ? selected : selected;
                    await showEditorModal(component, feature, cfg, action);
                    modalSubmission = await component.awaitModalSubmit({ time: 120_000, filter: i => i.user.id === interaction.user.id && i.customId === `greet:modal:${action}` }).catch(() => null);
                    if (!modalSubmission) return;
                    await applyModal(modalSubmission, cfg, action);
                    await modalSubmission.reply({ content: 'Draft diperbarui. Preview menampilkan perubahan; tekan Simpan konfigurasi untuk menyimpan.', flags: MessageFlags.Ephemeral });
                    await refresh();
                    return;
                }
                await component.deferUpdate();
                await refresh();
            } catch (error) {
                if (component.deferred && !component.replied) {
                    await component.editReply({ content: `Gagal memperbarui pengaturan: ${error.message}` }).catch(() => {});
                    return;
                }
                if (modalSubmission && !modalSubmission.replied && !modalSubmission.deferred) {
                    await modalSubmission.reply({ content: `Perubahan tidak diterapkan: ${error.message}`, flags: MessageFlags.Ephemeral }).catch(() => {});
                    return;
                }
                if (!component.replied && !component.deferred) {
                    await component.reply({ content: `Gagal memperbarui pengaturan: ${error.message}`, flags: MessageFlags.Ephemeral }).catch(() => {});
                }
            }
        });
        collector.on('end', async () => {
            await interaction.editReply({ components: [] }).catch(() => {});
        });
    },
};

function viewPayload(feature, cfg, guild, user) {
    const preview = previewFor(feature, cfg, guild, user);
    return {
        content: cfg.type === 'text' ? `**Live preview:**\n${preview.content || '(pesan kosong)'}` : null,
        embeds: [dashboardEmbed(feature, cfg, guild), ...(preview.embeds || [])],
        ...(preview.files?.length ? { files: preview.files } : {}),
        components: buildComponents(feature, cfg),
    };
}

function syncLegacyConfig(config, systems) {
    const next = { ...config, greetSystems: systems };
    for (const [name, meta] of Object.entries(GREET_FEATURES)) {
        const feature = systems[name];
        const embed = feature.embed || {};
        next[meta.legacyEnabled] = feature.enabled;
        next[meta.legacyChannel] = feature.channelId;
        next[meta.legacyMessage] = feature.text;
        next[meta.legacyEmbed] = {
            title: embed.title || '',
            description: embed.description || feature.text,
            color: embed.color,
            thumbnail: Boolean(embed.thumbnail || embed.assets?.thumbnail),
            image: embed.image || null,
            footer: embed.footer || '',
            fields: embed.fields || [],
        };
        if (name === 'welcome') next.welcomePing = Boolean(feature.ping);
        if (name === 'goodbye') next.goodbyePing = Boolean(feature.ping);
    }
    return next;
}

async function applyModal(submitted, cfg, action) {
    const value = id => submitted.fields.getTextInputValue(id)?.trim() || '';
    const embed = cfg.embed;
    if (action === 'text') cfg.text = value('text');
    else if (action === 'color') {
        const color = value('color');
        if (!/^#?[0-9a-f]{6}$/i.test(color)) throw new Error('warna harus berupa kode HEX enam digit');
        embed.color = Number.parseInt(color.replace('#', ''), 16);
    } else if (action === 'author') {
        embed.assets ||= {};
        delete embed.assets.author_icon;
        embed.author = { name: value('author_name'), icon: safeUrl(value('author_icon')) };
        embed.title = value('title');
        embed.titleUrl = safeUrl(value('title_url'));
    } else if (action === 'description') embed.description = value('description');
    else if (action === 'media') {
        embed.assets ||= {};
        delete embed.assets.thumbnail;
        delete embed.assets.image;
        embed.thumbnail = safeUrl(value('thumbnail'));
        embed.image = safeUrl(value('image'));
    } else if (action === 'footer') {
        embed.assets ||= {};
        delete embed.assets.footer_icon;
        embed.footer = value('footer');
        embed.footerIcon = safeUrl(value('footer_icon'));
        embed.timestamp = value('timestamp').toLowerCase() === 'true';
    } else if (action === 'media_upload') {
        const target = value('media_target');
        if (!['thumbnail', 'image', 'author_icon', 'footer_icon'].includes(target)) throw new Error('target gambar tidak valid');
        const file = submitted.fields.getUploadedFiles('media_file')?.first();
        const suppliedUrl = value('media_url');
        const url = safeUrl(suppliedUrl);
        if (suppliedUrl && !url) throw new Error('URL gambar harus http/https');
        embed.assets ||= {};
        if (file) {
            embed.assets[target] = await downloadImageAsset(file.url);
            if (target === 'author_icon') {
                embed.author ||= { name: '', icon: '' };
                embed.author.icon = '';
            } else if (target === 'footer_icon') embed.footerIcon = '';
            else embed[target] = '';
        } else {
            delete embed.assets[target];
            if (target === 'author_icon') {
                embed.author ||= { name: '', icon: '' };
                embed.author.icon = url;
            } else if (target === 'footer_icon') embed.footerIcon = url;
            else embed[target] = url;
        }
    } else if (action.startsWith('field_')) {
        const fields = embed.fields || (embed.fields = []);
        const field = { name: value('field_name'), value: value('field_value'), inline: value('field_inline').toLowerCase() === 'true' };
        const isEdit = action.startsWith('field_edit:');
        const index = Number(action.split(':')[1]);
        if (isEdit && !field.name && !field.value) {
            fields.splice(index, 1);
            return;
        }
        if (!field.name || !field.value) throw new Error('nama dan nilai field wajib diisi');
        if (isEdit) fields[index] = field;
        else if (fields.length < 25) fields.push(field);
        else throw new Error('maksimum 25 fields');
    }
}

async function downloadImageAsset(url) {
    const validUrl = safeUrl(url);
    if (!validUrl) throw new Error('Lampiran gambar tidak valid');
    const hostname = new URL(validUrl).hostname;
    if (!['cdn.discordapp.com', 'media.discordapp.net'].includes(hostname)) {
        throw new Error('Gambar upload harus berasal dari lampiran Discord');
    }
    const response = await fetch(validUrl);
    if (!response.ok) throw new Error('Tidak dapat mengunduh gambar yang diunggah');
    const contentType = response.headers.get('content-type')?.split(';')[0]?.toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(contentType)) {
        throw new Error('Gunakan gambar PNG, JPEG, GIF, atau WebP');
    }
    const contentLength = Number(response.headers.get('content-length'));
    if (contentLength > 2 * 1024 * 1024) throw new Error('Ukuran gambar maksimum 2 MiB');
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > 2 * 1024 * 1024) throw new Error('Ukuran gambar maksimum 2 MiB');
    return { contentType, data: buffer.toString('base64') };
}
