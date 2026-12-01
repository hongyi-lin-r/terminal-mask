import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCommand } from '../../src/shared/commands.js';

test('command parser handles :, /, numeric refs, exclude, themes, refs, and errors', () => {
  assert.deepEqual(parseCommand(':mode tui'), { type: 'mode', value: 'tui' });
  assert.deepEqual(parseCommand(':dom'), { type: 'mode', value: 'dom' });
  assert.deepEqual(parseCommand(':theme crt'), { type: 'theme', value: 'crt' });
  assert.deepEqual(parseCommand(':img ascii'), { type: 'imageMode', value: 'ascii' });
  assert.deepEqual(parseCommand(':exclude'), { type: 'exclude', pattern: '' });
  assert.deepEqual(parseCommand(':exclude https://Figma.com/'), { type: 'exclude', pattern: 'figma.com' });
  assert.deepEqual(parseCommand(':unexclude figma.com'), { type: 'unexclude', pattern: 'figma.com' });
  assert.deepEqual(parseCommand(':12'), { type: 'open-ref', ref: 12 });
  assert.deepEqual(parseCommand(':open 7'), { type: 'open-ref', ref: 7 });
  assert.deepEqual(parseCommand(':open example.com'), { type: 'navigate', url: 'https://example.com' });
  assert.deepEqual(parseCommand(':disguise on'), { type: 'disguise', value: true });
  assert.deepEqual(parseCommand(':refs on'), { type: 'refs', value: true });
  assert.deepEqual(parseCommand(':refs off'), { type: 'refs', value: false });
  assert.deepEqual(parseCommand(':refs'), { type: 'refs', value: 'toggle' });
  assert.deepEqual(parseCommand(':q'), { type: 'off' });
  assert.deepEqual(parseCommand('/hello world'), { type: 'search', query: 'hello world' });
  assert.equal(parseCommand(':unknowncmd').type, 'error');
});
