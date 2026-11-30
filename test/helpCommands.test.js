import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatCategoryName,
  getCategoryIcon,
  getCommandCategories,
} from '../src/config/commands/commandCategories.js';
import {
  buildHelpEntries,
  formatHelpCommandLine,
  groupHelpEntriesByCategory,
} from '../src/handlers/help/helpSelectMenus.js';

test('category labels and icons are consistent across case and separators', () => {
  assert.equal(formatCategoryName('Reaction_roles'), 'Reaction Roles');
  assert.equal(formatCategoryName('ChatLeaderboard'), 'Chat Leaderboard');
  assert.equal(getCategoryIcon('notify'), '🔔');
  assert.equal(getCategoryIcon('ChatLeaderboard'), '🏆');
});

test('help categories come from loaded commands and hide owner category when requested', () => {
  const client = {
    commands: new Map([
      ['weather', { category: 'Utility' }],
      ['chat', { category: 'ChatLeaderboard' }],
      ['owner', { category: 'Owner' }],
      ['broken', {}],
    ]),
  };

  assert.deepEqual(getCommandCategories(client, { includeOwner: false }), [
    'ChatLeaderboard',
    'Utility',
  ]);
  assert.deepEqual(getCommandCategories(client, { includeOwner: true }), [
    'ChatLeaderboard',
    'Owner',
    'Utility',
  ]);
});

test('help entries include every registered subcommand and its description', () => {
  const command = {
    data: {
      name: 'notify',
      description: 'Manage notifications',
      options: [
        { type: 1, name: 'setup', description: 'Configure a notification channel' },
        {
          type: 2,
          name: 'video',
          description: 'Video notification settings',
          options: [
            { type: 1, name: 'add', description: 'Add a video notification' },
          ],
        },
      ],
    },
  };

  assert.deepEqual(buildHelpEntries(command, 'Notify'), [
    {
      baseName: 'notify',
      displayName: 'notify setup',
      description: 'Configure a notification channel',
      category: 'Notify',
    },
    {
      baseName: 'notify',
      displayName: 'notify video add',
      description: 'Add a video notification',
      category: 'Notify',
    },
  ]);
});

test('all commands entry shows a usable slash mention, category and feature description', () => {
  const line = formatHelpCommandLine({
    baseName: 'autoreply',
    displayName: 'autoreply add',
    category: 'Utility',
    description: 'Create an automatic reply rule.',
  }, { id: '123456789012345678' });

  assert.equal(
    line,
    '</autoreply add:123456789012345678> · **Utility**\nCreate an automatic reply rule.',
  );
});

test('all commands can be grouped under category headings in category order', () => {
  const groups = groupHelpEntriesByCategory([
    { category: 'Fun', displayName: 'fun truth', description: 'Truth or dare' },
    { category: 'Fun', displayName: 'fun count', description: 'Counting game' },
    { category: 'Economy', displayName: 'economy daily', description: 'Daily reward' },
  ]);

  assert.deepEqual(groups, [
    {
      category: 'Fun',
      commands: [
        { category: 'Fun', displayName: 'fun count', description: 'Counting game' },
        { category: 'Fun', displayName: 'fun truth', description: 'Truth or dare' },
      ],
    },
    {
      category: 'Economy',
      commands: [
        { category: 'Economy', displayName: 'economy daily', description: 'Daily reward' },
      ],
    },
  ]);
});
