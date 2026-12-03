import assert from 'node:assert/strict';
import test from 'node:test';
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { DEFAULT_GUILD_CONFIG } from '../src/utils/constants.js';
import { normalizeGuildConfig, validateGuildConfigOrThrow } from '../src/utils/schemas.js';
import { isVoice247Channel } from '../src/services/voice247Service.js';
import join247Command from '../src/commands/Utility/join247.js';
import leave247Command from '../src/commands/Utility/leave247.js';
import { createInitialHelpMenu } from '../src/commands/Core/help.js';
import { HELP_MENU_TIMEOUT_MS } from '../src/handlers/help/helpComponents.js';
import { helpCloseButton } from '../src/handlers/help/helpButtons.js';

test('24/7 voice settings default off and survive config validation', () => {
  const defaults = normalizeGuildConfig({}, DEFAULT_GUILD_CONFIG);
  assert.deepEqual(defaults.voice247, { enabled: false, channelId: null });

  const config = normalizeGuildConfig({
    voice247: { enabled: true, channelId: '123456789012345678' },
  }, DEFAULT_GUILD_CONFIG);
  const validated = validateGuildConfigOrThrow(config);

  assert.deepEqual(validated.voice247, {
    enabled: true,
    channelId: '123456789012345678',
  });
});

test('only standard guild voice channels are accepted', () => {
  assert.equal(isVoice247Channel({ type: ChannelType.GuildVoice }), true);
  assert.equal(isVoice247Channel({ type: ChannelType.GuildStageVoice }), false);
  assert.equal(isVoice247Channel(null), false);
});

test('join247 and leave247 are guild-only Manage Server commands', () => {
  for (const command of [join247Command, leave247Command]) {
    const data = command.data.toJSON();
    assert.equal(data.dm_permission, false);
    assert.equal(data.default_member_permissions, String(PermissionFlagsBits.ManageGuild));
  }

  assert.equal(join247Command.data.name, 'join247');
  assert.equal(leave247Command.data.name, 'leave247');
});

test('help landing page explains how to enable and disable 24/7 voice', async () => {
  const help = await createInitialHelpMenu({
    user: { username: 'Manay' },
    commands: new Map([['join247', { category: 'Utility' }]]),
  });
  const feature = help.embeds[0].data.fields.find((field) => field.name.includes('24/7 Voice'));

  assert.ok(feature);
  assert.match(feature.value, /`\/join247`/);
  assert.match(feature.value, /`\/leave247`/);
  assert.match(feature.value, /Manage Server/);
  assert.match(feature.value, /View Channel/);
  assert.match(feature.value, /Connect/);
  assert.ok(help.components[0].components.some(
    (component) => component.data.custom_id === 'help-close',
  ));
  assert.equal(HELP_MENU_TIMEOUT_MS, 5 * 60 * 1000);
});

test('help close button acknowledges and deletes the help reply', async () => {
  const calls = [];
  const interaction = {
    deferred: false,
    replied: false,
    async deferUpdate() {
      calls.push('deferUpdate');
    },
    async deleteReply() {
      calls.push('deleteReply');
    },
  };

  await helpCloseButton.execute(interaction);
  assert.deepEqual(calls, ['deferUpdate', 'deleteReply']);
});
