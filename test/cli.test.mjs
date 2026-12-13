import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import pkg from '../package.json' with { type: 'json' };

const executable = fileURLToPath(new URL('../bin/repro.mjs', import.meta.url));

function cli(args, { cwd, failure = false } = {}) {
  const result = spawnSync(process.execPath, [executable, ...args], {
    cwd, windowsHide: true, encoding: 'utf8', timeout: 10_000,
    env: { ...process.env, OPENAI_API_KEY: '' },
  });
  assert.ifError(result.error);
  assert.equal(result.status, failure ? 1 : 0, result.stderr || result.stdout);
  if (failure) {
    assert.equal(result.stdout, '');
    assert.doesNotMatch(result.stderr, /\n\s+at /);
    return result.stderr;
  }
  return result.stdout;
}

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'reprocast-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('help is the default action and documents the data sent', () => {
  const help = cli([]);
  assert.match(help, /--dry-run/);
  assert.match(help, /OPENAI_API_KEY/);
  assert.equal(cli(['--help']), help);
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(cli(['--version']).trim(), pkg.version);
});

test('demo produces Markdown or machine-readable JSON without a key', () => {
  const report = JSON.parse(cli(['demo', '--format', 'json']));
  assert.ok(report.title);
  assert.ok(Array.isArray(report.steps));
  assert.ok(cli(['demo']).includes(report.title));
});

test('the CLI puts the two-destination scenario in regression tests only', () => {
  const { tests, ...report } = JSON.parse(cli(['demo', '--format', 'json']));
  assert.doesNotMatch(JSON.stringify(report), /Lake Misurina/);
  const swap = tests.find(line => line.includes('count is still 1'));
  assert.match(swap, /only Lake Misurina is saved/);
  assert.match(swap, /Lago di Braies is absent/);
  const [observations, checks] = cli(['demo']).split('## Regression tests');
  assert.match(observations, /00:08.*count is back to 0/);
  assert.doesNotMatch(observations, /Lake Misurina/);
  assert.ok(checks.includes(swap));
});

test('file output is exclusive and preflight checks run before analysis', t => {
  const cwd = workspace(t);
  const path = join(cwd, 'my report.md');
  assert.equal(cli(['demo', '-o', path], { cwd }), '');
  const previous = readFileSync(path, 'utf8');
  assert.ok(previous.trim());
  assert.match(cli(['--notes', 'bug', '--output', path], { cwd, failure: true }), /overwrite/);
  assert.equal(readFileSync(path, 'utf8'), previous);
});

test('dry run previews recording metadata and only explicitly selected context', t => {
  const cwd = workspace(t);
  writeFileSync(join(cwd, 'cart.js'), 'function checkout() { return 17 }');
  writeFileSync(join(cwd, 'cart.css'), '.cart { color: green }');
  writeFileSync(join(cwd, 'other.js'), 'doNotSend()');
  // Valid mono PCM WAV with a single silent sample.
  const wav = Buffer.from('524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000', 'hex');
  writeFileSync(join(cwd, 'note.wav'), wav);
  const args = ['note.wav', '--notes', 'café', '--repo', '.', '-f', 'cart.js',
    '--file', 'cart.css', '--mode', 'fix', '--dry-run'];
  const text = cli(args, { cwd });
  assert.match(text, /Nothing sent/);
  assert.match(text, /cart\.js/);
  assert.doesNotMatch(text, /other\.js|return 17|green|café/);
  const json = cli(['analyze', ...args, '--format=json'], { cwd });
  assert.doesNotMatch(json, /return 17|green|café/);
  const preview = JSON.parse(json);
  assert.equal(preview.dryRun, true);
  assert.equal(preview.mode, 'fix');
  assert.equal(preview.notesBytes, Buffer.byteLength('café'));
  assert.deepEqual(preview.media, { name: 'note.wav', type: 'audio/wav', bytes: wav.length });
  assert.deepEqual(preview.files.map(file => file.path), ['cart.js', 'cart.css']);
});

test('notes alone never select a repository implicitly', () => {
  const preview = JSON.parse(cli(['--notes', 'bug', '--dry-run', '--format', 'json']));
  assert.equal(preview.mode, 'issue');
  assert.equal(preview.media, null);
  assert.deepEqual(preview.files, []);
  assert.match(cli(['--notes', 'bug'], { failure: true }), /OPENAI_API_KEY/);
});

test('invalid combinations fail with a short diagnostic', () => {
  for (const [args, pattern] of [
    [['analyze'], /recording or --notes/],
    [['a.mp4', 'b.wav'], /one recording/],
    [['--file', 'index.js'], /requires --repo/],
    [['--mode', 'fix', '--mode', 'issue'], /only once/],
    [['--mode', 'apply'], /issue or fix/],
    [['--dry-run', '-o', 'issue.md'], /cannot write/],
    [['demo', '--repo', '.'], /unavailable/],
    [['demo', '--format', 'html'], /markdown or json/],
    [['serve', '--port', '65536'], /port/],
  ]) assert.match(cli(args, { failure: true }), pattern);
});
