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

test('help menu describes Emoji Manager through its dashboard command', async () => {
  const help = await createInitialHelpMenu({ user: { username: 'Manay' }, commands: new Map() });
  const feature = help.embeds[0].data.fields.find((field) => field.name === '😀 Emoji Manager');

  assert.ok(feature);
  assert.match(feature.value, /`\/emojimanager`/);
  assert.match(feature.value, /copy, upload, list, delete, or rename emojis/i);
  assert.match(feature.value, /Manage Expressions/);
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
