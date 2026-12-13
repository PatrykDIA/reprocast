import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import pkg from '../package.json' with { type: 'json' };

const cli = fileURLToPath(new URL('../bin/repro.mjs', import.meta.url));
const serverInfo = { name: pkg.name, version: pkg.version };
const clientInfo = { name: 'test', version: '1.0' };
const metadata = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': clientInfo,
  'io.modelcontextprotocol/clientCapabilities': {}
};
const call = { name: 'get_bug_context', arguments: {} };
const uri = 'reprocast://bug/current';
const request = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
const modern = (id, method, params = {}) => request(id, method, { _meta: metadata, ...params });
const init = version => request(0, 'initialize', { protocolVersion: version, capabilities: {}, clientInfo });

function run(args, lines) {
  const proc = spawnSync(process.execPath, [cli, 'mcp', ...args], {
    input: lines.join('\n') + '\n', encoding: 'utf8', timeout: 10_000,
    windowsHide: true, env: { ...process.env, OPENAI_API_KEY: '' }
  });
  assert.ifError(proc.error);
  return proc;
}

function exchange(args, lines) {
  const { status, stdout, stderr } = run(args, lines);
  assert.equal(status, 0, stderr);
  assert.equal(stderr, '');
  return stdout.trimEnd().split('\n').map(line => JSON.parse(line));
}

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'reprocast-mcp-'));
  t.after(() => rm(base, { force: true, recursive: true }));
  return join(base, 'bug pack.json');
}

test('stdio legacy handshake exposes a single read-only tool and Markdown resource', () => {
  const [hello, ping, tools, resources, templates, read, result] = exchange(['--demo'], [
    init('2025-11-25'), request(undefined, 'notifications/initialized'),
    request(1, 'ping'), request(2, 'tools/list'), request(3, 'resources/list'),
    request(4, 'resources/templates/list'), request(5, 'resources/read', { uri }),
    request('call', 'tools/call', call)
  ]);
  assert.equal(hello.result.protocolVersion, '2025-11-25');
  assert.deepEqual(hello.result.serverInfo, serverInfo);
  assert.deepEqual(hello.result.capabilities, { resources: {}, tools: {} });
  assert.deepEqual(ping.result, {});
  assert.equal(tools.result.tools.length, 1);
  assert.equal(tools.result.tools[0].annotations.readOnlyHint, true);
  assert.equal(tools.result.tools[0].name, call.name);
  assert.deepEqual(resources.result.resources.map(item => item.uri), [uri]);
  assert.deepEqual(templates.result.resourceTemplates, []);
  assert.match(read.result.contents[0].text, /untrusted evidence/i);
  assert.equal(result.id, 'call');
  assert.equal(result.result.structuredContent.version, 1);
  assert.deepEqual(JSON.parse(result.result.content[1].text), result.result.structuredContent);
});

test('modern discovery and direct calls serve only the selected bug pack', async t => {
  const path = await fixture(t);
  const pack = {
    version: 1, notes: 'A café order is missing.', transcript: 'My order vanishes!',
    media: { name: 'test.mp4', type: 'video/mp4', bytes: 123 },
    files: [{ path: 'src/order.ts', content: 'const order = null;' }]
  };
  await writeFile(path, JSON.stringify(pack));
  const [discovery, tool, resource, unknown, first] = exchange(['--input', path], [
    modern(1, 'server/discover'), modern(2, 'tools/call', call), modern(3, 'resources/read', { uri }),
    modern(4, 'tools/list', { _meta: { ...metadata, 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } }),
    request(5, 'tools/call', call)
  ]);
  assert.ok(discovery.result.supportedVersions.includes('2026-07-28'));
  assert.deepEqual(discovery.result._meta['io.modelcontextprotocol/serverInfo'], serverInfo);
  assert.equal(tool.result.resultType, 'complete');
  assert.deepEqual(tool.result.structuredContent, pack);
  assert.equal(resource.result.cacheScope, 'private');
  assert.equal(resource.result.ttlMs, 0);
  assert.match(resource.result.contents[0].text, /café/);
  assert.equal(unknown.error.code, -32022);
  assert.equal(first.error.code, -32600);
});

test('an active session retains the startup snapshot after a local edit', { timeout: 10_000 }, async t => {
  const path = await fixture(t);
  const pack = { version: 1, notes: 'First issue', transcript: '', media: null, files: [] };
  await writeFile(path, JSON.stringify(pack));
  const child = spawn(process.execPath, [cli, 'mcp', '--input', path], { windowsHide: true });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  child.stdin.write(init('2025-03-26') + '\n');
  assert.equal(JSON.parse((await lines.next()).value).result.protocolVersion, '2025-03-26');
  await writeFile(path, JSON.stringify({ ...pack, notes: 'A different bug' }));
  child.stdin.write(request(undefined, 'notifications/initialized') + '\n');
  child.stdin.write(request(1, 'tools/call', call) + '\n');
  const result = JSON.parse((await lines.next()).value).result;
  assert.equal(result.structuredContent, undefined);
  assert.deepEqual(JSON.parse(result.content[1].text), pack);
  const exit = once(child, 'close');
  child.stdin.end();
  assert.equal((await exit)[0], 0);
});

test('never accepts a model-supplied path and recovers from bad requests', () => {
  const [malformed, tooBig, file, badTool, badArgs, unknown, ok] = exchange(['--demo'], [
    '{"partial":', 'x'.repeat(128 * 1024), modern(1, 'resources/read', { uri: 'file:///secret.txt' }),
    modern(2, 'tools/call', { name: 'read_file' }),
    modern(3, 'tools/call', { ...call, arguments: { path: '../README.md' } }),
    modern(4, 'write'), modern(5, 'tools/list')
  ]);
  assert.equal(malformed.error.code, -32700);
  assert.equal(tooBig.error.code, -32600);
  assert.equal(file.error.code, -32602);
  assert.equal(badTool.error.code, -32602);
  assert.equal(badArgs.result.isError, true);
  assert.equal(badArgs.result.structuredContent, undefined);
  assert.equal(unknown.error.code, -32601);
  assert.equal(ok.result.tools[0].name, call.name);
});

test('rejects invalid CLI and pack data without sending anything to stdout', async t => {
  const path = await fixture(t);
  for (const [args, data] of [
    [[], ''], [['--input', path, '--demo'], ''], [['--input', path], '{ "confidential": '],
    [['--input', path], '{"version":99}'], [['--input', path], 'x'.repeat(2 * 1024 * 1024 + 1)]
  ]) {
    await writeFile(path, data);
    const { stdout, stderr, status } = run(args, [init('2025-11-25')]);
    assert.equal(status, 1);
    assert.equal(stdout, '');
    assert.ok(stderr.length);
    assert.doesNotMatch(stderr, /confidential/);
  }
});
