import assert from 'node:assert/strict';
import test from 'node:test';

import { formatTicketReason } from '../src/utils/ticket/ticketReason.js';

test('separates each ticket reason into its own paragraph', () => {
  assert.equal(
    formatTicketReason('REASON TEST#1\nREASON TEST#2\nREASON TEST#3'),
    'REASON TEST#1\n\nREASON TEST#2\n\nREASON TEST#3',
  );
});

test('normalizes Windows line endings and ignores blank lines', () => {
  assert.equal(
    formatTicketReason('First reason\r\n\r\nSecond reason'),
    'First reason\n\nSecond reason',
  );
});

test('provides a fallback for an empty reason', () => {
  assert.equal(formatTicketReason(' \n '), 'No reason provided');
});
