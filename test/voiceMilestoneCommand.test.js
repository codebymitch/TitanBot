import assert from 'node:assert/strict';
import test from 'node:test';

import voiceMilestoneCommand from '../src/commands/VoiceMilestone/voicemilestone.js';

test('/voicemilestone test accepts an optional preview user', () => {
  const command = voiceMilestoneCommand.data.toJSON();
  const testSubcommand = command.options.find((option) => option.name === 'test');

  assert.ok(testSubcommand);
  assert.deepEqual(
    testSubcommand.options.map((option) => option.name),
    ['hours', 'user'],
  );
  assert.equal(testSubcommand.options.find((option) => option.name === 'user').required, false);
});
