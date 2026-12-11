import assert from 'node:assert/strict';
import test from 'node:test';
import helpCommand, { createInitialHelpMenu } from '../src/commands/Core/help.js';
import helpButtonInteractions from '../src/interactions/buttons/help/help.js';

test('help menu keeps 25 categories within the select limit and exposes All Commands separately', async () => {
  const commands = new Map(
    Array.from({ length: 25 }, (_, index) => [
      `command-${index}`,
      { category: `Category ${index}` },
    ]),
  );
  const help = await createInitialHelpMenu({
    user: { username: 'Manay' },
    commands,
  });

  const selectRow = help.components.find((row) =>
    row.components.some((component) => component.data.custom_id === 'help-category-select'),
  );
  const selectMenu = selectRow.components[0].toJSON();

  assert.equal(selectMenu.options.length, 25);
  assert.ok(helpButtonInteractions.some((button) => button.name === 'help-all-commands'));
  assert.ok(help.components[0].components.some(
    (component) => component.data.custom_id === 'help-all-commands',
  ));
});

test('help menu splits more than 25 categories across multiple select menus', async () => {
  const commands = new Map(
    Array.from({ length: 26 }, (_, index) => [
      `command-${index}`,
      { category: `Category ${index}` },
    ]),
  );
  const help = await createInitialHelpMenu({ user: { username: 'Manay' }, commands });

  const selectRows = help.components.filter((row) =>
    row.components.some((component) =>
      String(component.data.custom_id).startsWith('help-category-select'),
    ),
  );

  assert.equal(selectRows.length, 2);
  assert.deepEqual(
    selectRows.map((row) => row.components[0].data.custom_id),
    ['help-category-select', 'help-category-select:2'],
  );
  assert.equal(selectRows[0].components[0].toJSON().options.length, 25);
  assert.equal(selectRows[1].components[0].toJSON().options.length, 1);
  assert.ok(help.components.length <= 5, 'must not exceed the 5 action row limit');
});

test('help menu describes each category feature instead of generic browse text', async () => {
  const client = {
    user: { username: 'Manay' },
    commands: new Map([
      ['welcome', { category: 'Welcome' }],
      ['moderation', { category: 'Moderation' }],
    ]),
  };
  const help = await createInitialHelpMenu(client);
  const select = help.components
    .find((row) => row.components.some((c) => c.data.custom_id === 'help-category-select'))
    .components[0].toJSON();

  const welcome = select.options.find((option) => option.value === 'Welcome');
  const moderation = select.options.find((option) => option.value === 'Moderation');

  assert.match(welcome.description, /welcome/i);
  assert.match(welcome.description, /goodbye|perpisahan/i);
  assert.match(moderation.description, /ban/i);
});

test('help menu keeps current setup and browsing guidance', async () => {
  const help = await createInitialHelpMenu({ user: { username: 'Manay' }, commands: new Map() });
  const gettingStarted = help.embeds[0].data.fields.find((field) => field.name === '🚀 Getting Started');
  const howItWorks = help.embeds[0].data.fields.find((field) => field.name === 'ℹ️ How It Works');

  assert.ok(gettingStarted);
  assert.match(gettingStarted.value, /`\/configwizard`/);
  assert.match(gettingStarted.value, /`\/commands dashboard`/);
  assert.ok(howItWorks);
});

test('help command falls back to text when Discord rejects the interactive menu', async () => {
  let editAttempts = 0;
  let fallbackPayload;
  const interaction = {
    id: 'help-fallback-test',
    user: { id: 'help-test-user' },
    createdTimestamp: Date.now(),
    deferred: false,
    replied: false,
    async deferReply() {
      this.deferred = true;
    },
    async editReply(payload) {
      editAttempts += 1;
      if (editAttempts === 1) {
        throw new Error('Discord rejected the interactive payload');
      }
      fallbackPayload = payload;
      this.replied = true;
      return payload;
    },
  };

  await helpCommand.execute(interaction, null, {
    user: { username: 'Manay' },
    commands: new Map(),
  });

  assert.equal(editAttempts, 2);
  assert.match(fallbackPayload.content, /Menu bantuan sedang bermasalah/);
  assert.deepEqual(fallbackPayload.components, []);
});
