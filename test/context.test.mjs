import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  collectContext, prepareContext, MAX_FILES, MAX_FILE_BYTES, MAX_CONTEXT_BYTES
} from '../src/context.mjs';

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'triage-context-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'repo');
  await mkdir(join(root, 'src'), { recursive: true });
  const write = (path, data) => writeFile(join(root, path), data);
  const git = (...args) => execFileSync('git', args, { cwd: root, windowsHide: true });
  return { base, root, write, git };
}

test('normalizes relative names, rejects duplicates and leaves ordinary text intact', () => {
  assert.deepEqual(prepareContext([]), []);
  const content = 'export function ok() { return true; }';
  assert.deepEqual(prepareContext([{ path: '.\\src\\a.ts', content, extra: 1 }]), [{ path: 'src/a.ts', content }]);
  assert.throws(() => prepareContext([{ path: 'a.ts', content }, { path: 'A.ts', content }]), /Duplicate/);
});

test('rejects unsupported inputs, absolute paths, traversal, binary text and sensitive files', () => {
  for (const path of [
    '', 3, '../private.js', 'src\\..\\foo.js', '/a/b.js', 'C:\\src\\a.js', 'NUL.js', 'src/a.js:data.js',
    '.env', '.git/config.js', 'assets/a.png', 'dist/app.js', 'node_modules/a/b.js', 'app.min.js',
    'secrets.json', 'aws-credentials.yaml', 'service_account.json', 'package-lock.json'
  ]) assert.throws(() => prepareContext([{ path, content: 'data' }]), /relative path/);
  for (const content of [undefined, ' \r\n', 'a\x00b', '\ufffd', '-----BEGIN RSA PRIVATE KEY-----']) {
    assert.throws(() => prepareContext([{ path: 'a.txt', content }]), /UTF-8|private key/);
  }
});

test('masks common secrets in config and source files', () => {
  const text = [
    'const apiKey = "example secret";', '{"password": "example-secret"}', 'Bearer example-secret',
    'https://user:example-secret@example.com/path', 'sk-proj-example-secret-goes-here',
    'ghp_0123456789abcdefghij', 'AKIA0123456789ABCDEF', 'export const field = 42;'
  ].join('\n');
  const [{ content }] = prepareContext([{ path: 'app.ts', content: text }]);
  assert.doesNotMatch(content, /example[- ]secret|ghp_|AKIA|sk-proj/);
  assert.match(content, /\[REDACTED\]@example\.com/);
  assert.match(content, /export const field = 42;/);
});

test('enforces count and UTF-8 byte limits for files and combined context', () => {
  const atLimit = 'é'.repeat(MAX_FILE_BYTES / 2);
  const file = { path: 'a.md', content: atLimit };
  assert.deepEqual(prepareContext([file]), [file]);
  assert.throws(() => prepareContext([{ ...file, content: atLimit + 'a' }]), /64 KiB/);
  assert.throws(() => prepareContext(Array(MAX_FILES + 1).fill(file)), /up to/);
  const files = Array.from({ length: MAX_CONTEXT_BYTES / MAX_FILE_BYTES }, (_, i) => ({
    path: i + '.md', content: atLimit
  }));
  assert.deepEqual(prepareContext(files), files);
  assert.throws(() => prepareContext([...files, file]), /256 KiB/);
});

test('automatic selection reads working files in Git and excludes ignored, untracked and unsuitable data', async t => {
  const { root, write, git } = await fixture(t);
  git('init', '-q');
  await write('src/app.js', 'original');
  await write('README.md', 'my project');
  await write('ignore.js', 'previously tracked');
  await write('secret.json', 'private');
  await write('invalid.txt', Buffer.from([0x80]));
  await write('big.txt', 'a'.repeat(MAX_FILE_BYTES + 1));
  git('add', '--force', '.');
  await write('.gitignore', 'ignore.js\n');
  await write('untracked.js', 'local');
  await write('src/app.js', 'latest');
  assert.deepEqual(await collectContext(root), [
    { path: 'README.md', content: 'my project' },
    { path: 'src/app.js', content: 'latest' }
  ]);
  assert.deepEqual(await collectContext(root, ['untracked.js']), [{ path: 'untracked.js', content: 'local' }]);
});

test('explicit input requires a directory and cannot read outside it through traversal or a link', async t => {
  const { root, base, write } = await fixture(t);
  await write('src/app.js', 'data');
  await writeFile(join(base, 'escaped.js'), 'unrelated');
  await assert.rejects(collectContext(undefined), /directory/);
  await assert.rejects(collectContext(root, ['../escaped.js']), /relative path/);
  await assert.rejects(collectContext(root, ['missing.js']), /Missing/);
  await symlink(base, join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(collectContext(root, ['linked/escaped.js']), /linked/);
});
