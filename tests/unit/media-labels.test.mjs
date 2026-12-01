import assert from 'node:assert/strict';
import test from 'node:test';
import { compactUriLabel, extractDisplayName, formatMediaLabel } from '../../src/shared/media-labels.js';

test('media labels strip noisy prefixes/extensions and compact raw URIs', () => {
  assert.equal(
    formatMediaLabel('IMG', '', 'https://upload.wikimedia.org/330px-Windows_Terminal_v1.0.png'),
    '[IMG: Windows Terminal v1.0]'
  );
  assert.equal(formatMediaLabel('VIDEO', 'Demo Talk', ''), '[VID: Demo Talk]');
  assert.equal(
    compactUriLabel('https://www.example.com/very/long/documentation/path?utm_source=abc'),
    'example.com/very/long/documenta...'
  );
  assert.equal(extractDisplayName('', 'https://cdn.example.com/assets/diagram.png?v=2'), 'diagram.png');
});
