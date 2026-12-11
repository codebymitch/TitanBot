import assert from 'node:assert/strict';
import test from 'node:test';

import { formatProviderErrorSources } from '../src/platforms/tiktok/builtinProvider.js';

test('formats per-source TikTok errors and redacts URL queries and bearer tokens', () => {
  const error = new Error('Failed to retrieve live status from all sources.');
  class InvalidResponseError extends Error {}
  error.config = {
    requestErrs: [
      new InvalidResponseError('blocked at https://tiktok.com/live?cookie=secret'),
      new Error('Authorization: Bearer secret-token'),
    ],
  };

  const details = formatProviderErrorSources(error);
  assert.match(details, /InvalidResponseError: blocked at https:\/\/tiktok\.com\/live\?\[redacted\]/);
  assert.match(details, /Bearer \[redacted\]/);
  assert.doesNotMatch(details, /secret/);
});

test('returns an empty summary when no source causes are available', () => {
  assert.equal(formatProviderErrorSources(new Error('failure')), '');
});
