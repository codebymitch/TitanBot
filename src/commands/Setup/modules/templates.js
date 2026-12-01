// Server setup templates
//
// Setiap template mendeskripsikan struktur server yang berbeda: roles,
// categories, text/voice channels dan permission-nya. Provisioner
// (provisioner.js) yang mengeksekusi pembuatannya, jadi file ini hanya berisi
// data. Channel "readonly" hanya bisa dibaca @everyone; channel "private"
// disembunyikan dari @everyone dan hanya dibuka untuk role tertentu.

import { PermissionFlagsBits } from 'discord.js';

const P = PermissionFlagsBits;

/**
 * @typedef {Object} TemplateRole
 * @property {string} name
 * @property {string} color
 * @property {boolean} [hoist]
 * @property {boolean} [mentionable]
 * @property {bigint[]} [permissions]
 *
 * @typedef {Object} TemplateChannel
 * @property {string} name
 * @property {'text'|'voice'|'announcement'|'forum'} type
 * @property {boolean} [readonly]
 * @property {boolean} [private]
 * @property {string[]} [allowRoles]  Role names allowed when `private`
 * @property {string} [topic]
 * @property {number} [userLimit]
 *
 * @typedef {Object} TemplateCategory
 * @property {string} name
 * @property {TemplateChannel[]} channels
 *
 * @typedef {Object} ServerTemplate
 * @property {string} id
 * @property {string} label
 * @property {string} emoji
 * @property {string} summary
 * @property {TemplateRole[]} roles
 * @property {TemplateCategory[]} categories
 */

/** @type {ServerTemplate[]} */
export const serverTemplates = [
  {
    id: 'community',
    label: 'Community Server',
    emoji: '👥',
    summary: 'A welcoming general-purpose hub with info, chat, voice and staff areas.',
    roles: [
      { name: 'Founder', color: '#ff88d7', hoist: true, mentionable: true, permissions: [P.Administrator] },
      { name: 'Administrator', color: '#e74c3c', hoist: true, permissions: [P.ManageGuild, P.ManageRoles, P.ManageChannels, P.KickMembers, P.BanMembers] },
      { name: 'Moderator', color: '#3498db', hoist: true, permissions: [P.ManageMessages, P.KickMembers, P.ModerateMembers, P.ViewAuditLog] },
      { name: 'Member', color: '#99aab5', permissions: [] },
      { name: 'Bots', color: '#5865f2', permissions: [] },
    ],
    categories: [
      {
        name: 'Information',
        channels: [
          { name: 'welcome', type: 'text', readonly: true, topic: 'Welcome to the community! Please introduce yourself.' },
          { name: 'rules', type: 'text', readonly: true, topic: 'Read the rules before chatting.' },
          { name: 'announcements', type: 'announcement', readonly: true, topic: 'Official server announcements.' },
        ],
      },
      {
        name: 'Community',
        channels: [
          { name: 'general', type: 'text', topic: 'General chat for everyone.' },
          { name: 'introductions', type: 'text', topic: 'Tell us a bit about yourself.' },
          { name: 'suggestions', type: 'text', topic: 'Share ideas to improve the server.' },
        ],
      },
      {
        name: 'Voice Channels',
        channels: [
          { name: 'General VC', type: 'voice' },
          { name: 'Community Lounge', type: 'voice', userLimit: 10 },
        ],
      },
      {
        name: 'Staff',
        channels: [
          { name: 'staff-chat', type: 'text', private: true, allowRoles: ['Administrator', 'Moderator'] },
        ],
      },
    ],
  },
  {
    id: 'gaming',
    label: 'Gaming Server',
    emoji: '🎮',
    summary: 'Squad up with game hubs, voice lobbies, tournaments and clip channels.',
    roles: [
      { name: 'Server Owner', color: '#e91e63', hoist: true, mentionable: true, permissions: [P.Administrator] },
      { name: 'Admin', color: '#e67e22', hoist: true, permissions: [P.ManageGuild, P.ManageChannels, P.KickMembers, P.BanMembers] },
      { name: 'Moderator', color: '#3498db', hoist: true, permissions: [P.ManageMessages, P.ModerateMembers, P.ViewAuditLog] },
      { name: 'Pro Gamer', color: '#9b59b6', hoist: true, permissions: [] },
      { name: 'Gamer', color: '#57f287', permissions: [] },
      { name: 'Bots', color: '#5865f2', permissions: [] },
    ],
    categories: [
      {
        name: 'Welcome',
        channels: [
          { name: 'welcome', type: 'text', readonly: true, topic: 'Welcome to the squad!' },
          { name: 'rules', type: 'text', readonly: true, topic: 'House rules for a fair game.' },
          { name: 'announcements', type: 'announcement', readonly: true, topic: 'Patch notes and events.' },
        ],
      },
      {
        name: 'Game Hub',
        channels: [
          { name: 'general', type: 'text', topic: 'Talk about anything gaming.' },
          { name: 'looking-for-group', type: 'text', topic: 'Find teammates for your next match.' },
          { name: 'game-clips', type: 'text', topic: 'Post your best plays.' },
        ],
      },
      {
        name: 'Voice Lobbies',
        channels: [
          { name: 'General VC', type: 'voice' },
          { name: 'Gaming VC 1', type: 'voice', userLimit: 5 },
          { name: 'Gaming VC 2', type: 'voice', userLimit: 5 },
          { name: 'AFK', type: 'voice' },
        ],
      },
      {
        name: 'Tournaments',
        channels: [
          { name: 'tournament-info', type: 'text', readonly: true, topic: 'Upcoming tournaments and sign-ups.' },
          { name: 'match-results', type: 'text', topic: 'Post and discuss results.' },
        ],
      },
    ],
  },
  {
    id: 'social',
    label: 'Social Server',
    emoji: '💬',
    summary: 'A casual hangout with meme, media and always-on voice rooms.',
    roles: [
      { name: 'Host', color: '#ff88d7', hoist: true, mentionable: true, permissions: [P.ManageGuild, P.ManageChannels] },
      { name: 'Moderator', color: '#3498db', hoist: true, permissions: [P.ManageMessages, P.ModerateMembers] },
      { name: 'VIP', color: '#f1c40f', hoist: true, permissions: [] },
      { name: 'Member', color: '#99aab5', permissions: [] },
      { name: 'Bots', color: '#5865f2', permissions: [] },
    ],
    categories: [
      {
        name: 'Start Here',
        channels: [
          { name: 'welcome', type: 'text', readonly: true, topic: 'Say hi and make yourself at home.' },
          { name: 'rules', type: 'text', readonly: true, topic: 'Keep the vibes friendly.' },
          { name: 'announcements', type: 'announcement', readonly: true, topic: 'News and events.' },
        ],
      },
      {
        name: 'Hangout',
        channels: [
          { name: 'general', type: 'text', topic: 'Chill and talk about anything.' },
          { name: 'memes', type: 'text', topic: 'Only the freshest memes.' },
          { name: 'media', type: 'text', topic: 'Share photos, art and videos.' },
        ],
      },
      {
        name: 'Voice Rooms',
        channels: [
          { name: 'Hangout VC', type: 'voice' },
          { name: 'Music VC', type: 'voice' },
          { name: 'Chill VC', type: 'voice' },
        ],
      },
    ],
  },
  {
    id: 'music',
    label: 'Music Server',
    emoji: '🎵',
    summary: 'Listening rooms, song requests and karaoke for music lovers.',
    roles: [
      { name: 'Station Manager', color: '#9b59b6', hoist: true, mentionable: true, permissions: [P.ManageGuild, P.ManageChannels] },
      { name: 'DJ', color: '#e67e22', hoist: true, permissions: [P.MuteMembers, P.MoveMembers, P.PrioritySpeaker] },
      { name: 'Moderator', color: '#3498db', hoist: true, permissions: [P.ManageMessages, P.ModerateMembers] },
      { name: 'Listener', color: '#57f287', permissions: [] },
      { name: 'Bots', color: '#5865f2', permissions: [] },
    ],
    categories: [
      {
        name: 'Info',
        channels: [
          { name: 'welcome', type: 'text', readonly: true, topic: 'Welcome to the station!' },
          { name: 'rules', type: 'text', readonly: true, topic: 'Respect the DJs and the queue.' },
          { name: 'announcements', type: 'announcement', readonly: true, topic: 'Events, releases and updates.' },
        ],
      },
      {
        name: 'Music',
        channels: [
          { name: 'general', type: 'text', topic: 'Talk music with everyone.' },
          { name: 'song-requests', type: 'text', topic: 'Drop your song requests here.' },
          { name: 'now-playing', type: 'text', readonly: true, topic: 'Currently playing tracks.' },
        ],
      },
      {
        name: 'Stage',
        channels: [
          { name: 'Music VC', type: 'voice' },
          { name: 'Karaoke VC', type: 'voice', userLimit: 8 },
          { name: 'Waiting Room', type: 'voice' },
        ],
      },
    ],
  },
  {
    id: 'anime',
    label: 'Anime Server',
    emoji: '⛩️',
    summary: 'Anime talk, manga, cosplay and watch-party voice rooms.',
    roles: [
      { name: 'Sensei', color: '#ff88d7', hoist: true, mentionable: true, permissions: [P.ManageGuild, P.ManageChannels] },
      { name: 'Moderator', color: '#3498db', hoist: true, permissions: [P.ManageMessages, P.ModerateMembers] },
      { name: 'Otaku', color: '#9b59b6', hoist: true, permissions: [] },
      { name: 'Weeb', color: '#57f287', permissions: [] },
      { name: 'Bots', color: '#5865f2', permissions: [] },
    ],
    categories: [
      {
        name: 'Info',
        channels: [
          { name: 'welcome', type: 'text', readonly: true, topic: 'Welcome, nakama!' },
          { name: 'rules', type: 'text', readonly: true, topic: 'No spoilers without tags.' },
          { name: 'announcements', type: 'announcement', readonly: true, topic: 'Simulcast and event news.' },
        ],
      },
      {
        name: 'Anime',
        channels: [
          { name: 'general', type: 'text', topic: 'General anime chat.' },
          { name: 'anime-talk', type: 'text', topic: 'Discuss the latest episodes.' },
          { name: 'manga', type: 'text', topic: 'Manga and light novels.' },
          { name: 'cosplay', type: 'text', topic: 'Show off your cosplay.' },
        ],
      },
      {
        name: 'Watch Party',
        channels: [
          { name: 'Anime VC', type: 'voice' },
          { name: 'Watch Party', type: 'voice', userLimit: 12 },
        ],
      },
    ],
  },
  {
    id: 'support',
    label: 'Support Server',
    emoji: '🛠️',
    summary: 'FAQ, ticket intake and dedicated staff coordination for product support.',
    roles: [
      { name: 'Support Lead', color: '#e74c3c', hoist: true, mentionable: true, permissions: [P.ManageGuild, P.ManageChannels, P.ManageMessages] },
      { name: 'Support Team', color: '#3498db', hoist: true, permissions: [P.ManageMessages, P.ModerateMembers] },
      { name: 'Moderator', color: '#9b59b6', hoist: true, permissions: [P.ManageMessages, P.KickMembers, P.ModerateMembers] },
      { name: 'Member', color: '#99aab5', permissions: [] },
      { name: 'Bots', color: '#5865f2', permissions: [] },
    ],
    categories: [
      {
        name: 'Info',
        channels: [
          { name: 'welcome', type: 'text', readonly: true, topic: 'Welcome! How can we help?' },
          { name: 'rules', type: 'text', readonly: true, topic: 'Read before opening a ticket.' },
          { name: 'announcements', type: 'announcement', readonly: true, topic: 'Status updates and maintenance.' },
        ],
      },
      {
        name: 'Support',
        channels: [
          { name: 'general', type: 'text', topic: 'General help and community answers.' },
          { name: 'faq', type: 'text', readonly: true, topic: 'Answers to common questions.' },
          { name: 'create-a-ticket', type: 'text', readonly: true, topic: 'React or run the ticket command to get help.' },
        ],
      },
      {
        name: 'Voice',
        channels: [
          { name: 'Support VC', type: 'voice' },
          { name: 'Waiting Room', type: 'voice' },
        ],
      },
      {
        name: 'Staff',
        channels: [
          { name: 'staff-chat', type: 'text', private: true, allowRoles: ['Support Lead', 'Support Team', 'Moderator'] },
          { name: 'staff-logs', type: 'text', private: true, allowRoles: ['Support Lead'] },
        ],
      },
    ],
  },
  {
    id: 'marketplace',
    label: 'Marketplace Server',
    emoji: '🛒',
    summary: 'Buy, sell and trade with listings, vouches and a trade voice room.',
    roles: [
      { name: 'Owner', color: '#e74c3c', hoist: true, mentionable: true, permissions: [P.Administrator] },
      { name: 'Middleman', color: '#f1c40f', hoist: true, permissions: [P.ManageMessages, P.ModerateMembers] },
      { name: 'Moderator', color: '#3498db', hoist: true, permissions: [P.ManageMessages, P.KickMembers, P.ModerateMembers] },
      { name: 'Verified Seller', color: '#57f287', hoist: true, permissions: [] },
      { name: 'Buyer', color: '#99aab5', permissions: [] },
      { name: 'Bots', color: '#5865f2', permissions: [] },
    ],
    categories: [
      {
        name: 'Info',
        channels: [
          { name: 'welcome', type: 'text', readonly: true, topic: 'Welcome to the marketplace!' },
          { name: 'rules', type: 'text', readonly: true, topic: 'Trade safely and follow the rules.' },
          { name: 'announcements', type: 'announcement', readonly: true, topic: 'Store updates and featured deals.' },
        ],
      },
      {
        name: 'Marketplace',
        channels: [
          { name: 'general', type: 'text', topic: 'General marketplace chat.' },
          { name: 'buy-sell', type: 'text', topic: 'Post what you are buying or selling.' },
          { name: 'listings', type: 'text', topic: 'Browse current listings.' },
          { name: 'vouches', type: 'text', topic: 'Leave a vouch after a trade.' },
        ],
      },
      {
        name: 'Voice',
        channels: [
          { name: 'Trade VC', type: 'voice' },
          { name: 'Support VC', type: 'voice', userLimit: 4 },
        ],
      },
    ],
  },
];

/** Look up a template by its id. */
export function getTemplate(id) {
  return serverTemplates.find((template) => template.id === id) || null;
}

/** All channel specs of a template, flattened with their parent category name. */
export function listTemplateChannels(template) {
  const entries = [];
  for (const category of template.categories) {
    for (const channel of category.channels) {
      entries.push({ category: category.name, ...channel });
    }
  }
  return entries;
}
