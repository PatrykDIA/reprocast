import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import { Script } from 'node:vm';
import { demoReport } from '../src/demo.mjs';

test('the proposed fix restores the replacement ID even when the count stays at one', () => {
  // Compile only the hand-written, checked-in example. No provider output enters this test.
  const [, snippet] = demoReport.fix.match(/```ts\n([\s\S]+?)\n```/);
  const code = stripTypeScriptTypes(snippet).replace(/^export /gm, '');
  const script = new Script(code + '\n({ isSaved, toggleSaved })');
  const store = new Map();
  // A reload discards all module state while preserving the browser's storage.
  const reload = (storage = store) => script.runInNewContext({
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
    },
  });
  const first = 'lago-di-braies', second = 'lake-misurina';
  const savedIDs = page => [first, second].filter(id => page.isSaved(id));
  const initial = reload();
  initial.toggleSaved(first);
  const before = reload();
  assert.deepEqual(savedIDs(before), [first]);
  const staleStorage = new Map(store);
  before.toggleSaved(first);
  before.toggleSaved(second);
  const after = reload();
  const replacement = savedIDs(after);
  assert.deepEqual(replacement, [second]);
  // Simulate a stale read. A count-only check would also pass for the wrong item.
  const stale = savedIDs(reload(staleStorage));
  assert.equal(stale.length, replacement.length);
  assert.deepEqual(stale, [first]);
  assert.notDeepEqual(stale, replacement);
  after.toggleSaved(second);
  assert.deepEqual(savedIDs(reload()), []);
});
