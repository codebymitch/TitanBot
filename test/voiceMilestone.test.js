import assert from 'node:assert/strict';
import test from 'node:test';

import { formatMilestoneReference } from '../src/services/voiceMilestoneService.js';

test('voice milestone references use configured role mentions', () => {
  assert.equal(
    formatMilestoneReference({
      hours: 100,
      label: 'Manay Insider',
      roleId: '1574369585350578187',
    }, 'hours'),
    '<@&1574369585350578187>',
  );
  assert.equal(
    formatMilestoneReference({
      hours: 200,
      label: 'Inner Circle',
      roleId: '1574685725839065108',
    }),
    '<@&1574685725839065108>',
  );
});

test('voice milestone reference falls back to tier text without a configured role', () => {
  assert.equal(
    formatMilestoneReference({ hours: 200, label: 'Inner Circle' }),
    'Inner Circle (200 jam)',
  );
});
