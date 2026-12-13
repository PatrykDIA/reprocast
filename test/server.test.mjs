import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { startServer } from '../src/server.mjs';
import { demoFiles, demoNotes, demoReport } from '../src/demo.mjs';

async function app(t, fetchImpl = () => { throw new Error('Unexpected provider call'); }, apiKey = 'test') {
  const server = await startServer({ port: 0, apiKey, fetchImpl });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  assert.equal(server.address().address, '127.0.0.1');
  return 'http://127.0.0.1:' + server.address().port;
}

const headers = { 'X-Repro': '1' };
function context(files) {
  return {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ files }),
  };
}
function submission(input = { notes: demoNotes, files: demoFiles }) {
  const body = new FormData();
  body.set('input', JSON.stringify(input));
  return { method: 'POST', body, headers };
}
const success = () => Response.json({
  status: 'completed',
  output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(demoReport) }] }],
});

test('only the configured flag is exposed, and a missing key blocks paid analysis', async t => {
  const base = await app(t, undefined, '   ');
  assert.deepEqual(await (await fetch(base + '/api/status')).json(), { configured: false });
  const res = await fetch(base + '/api/triage', submission());
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /OPENAI_API_KEY/);
});

test('only explicit assets are served, with CSP and single byte ranges', async t => {
  const base = await app(t);
  const res = await fetch(base + '/demo.mjs');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /javascript/);
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  const bytes = Buffer.from(await res.arrayBuffer());
  for (const [range, start, end] of [['1-4', 1, 4], ['2-', 2, bytes.length - 1], ['-3', bytes.length - 3, bytes.length - 1]]) {
    const part = await fetch(base + '/demo.mjs', { headers: { Range: 'bytes=' + range } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes ${start}-${end}/${bytes.length}`);
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(start, end + 1));
  }
  const bad = await fetch(base + '/demo.mjs', { headers: { Range: 'bytes=6-1' } });
  assert.equal(bad.status, 416);
  assert.equal(bad.headers.get('content-range'), 'bytes */' + bytes.length);
  for (const path of ['/server.mjs', '/.env', '/package.json', '/src/report.mjs']) {
    assert.equal((await fetch(base + path)).status, 404);
  }
});

test('host, origin, method and custom header checks precede processing', async t => {
  const base = await app(t);
  const status = await new Promise((resolve, reject) => {
    request(base + '/api/status', { headers: { Host: 'example.com' } }, res => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject).end();
  });
  assert.equal(status, 403);
  for (const path of ['/api/context', '/api/triage']) {
    assert.equal((await fetch(base + path)).status, 405);
    assert.equal((await fetch(base + path, { method: 'POST' })).status, 403);
    assert.equal((await fetch(base + path, { method: 'POST', headers: { ...headers, Origin: 'null' } })).status, 403);
    assert.equal((await fetch(base + path, { method: 'POST', headers })).status, 415);
  }
});

test('context preparation redacts locally and rejects invalid or oversized input', async t => {
  let calls = 0;
  const base = await app(t, () => { calls++; }, '');
  const post = options => fetch(base + '/api/context', options);
  const valid = context([{ path: 'app.js', content: 'const token = "example";' }]);
  valid.headers.Origin = base;
  assert.deepEqual(await (await post(valid)).json(), {
    files: [{ path: 'app.js', content: 'const token = [REDACTED];' }],
  });
  assert.equal((await post(context([{ path: '.env', content: 'key' }]))).status, 400);
  const invalid = await post({ ...valid, body: 'secret invalid JSON' });
  assert.equal(invalid.status, 400);
  assert.doesNotMatch((await invalid.json()).error, /secret/);
  assert.equal((await post({ ...valid, body: ' '.repeat(1024 * 1024 + 1) })).status, 413);
  assert.equal(calls, 0);
});

test('multipart triage sends validated inputs and returns a structured report', async t => {
  let payload;
  const base = await app(t, (url, options) => {
    payload = JSON.parse(options.body);
    return success();
  });
  assert.deepEqual(await (await fetch(base + '/api/status')).json(), { configured: true });
  const options = submission({ notes: demoNotes, files: demoFiles, mode: 'fix' });
  options.body.set('media', new Blob(['audio'], { type: 'audio/webm' }), 'voice.webm');
  const res = await fetch(base + '/api/triage', { ...options, headers: { ...headers, Origin: base } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { report: demoReport });
  const [audio, text] = payload.input[1].content;
  assert.equal(audio.type, 'input_audio');
  assert.deepEqual(JSON.parse(text.text), { notes: demoNotes, files: demoFiles });
});

test('malformed and duplicate fields fail locally, and provider errors stay private', async t => {
  let calls = 0;
  const base = await app(t, () => {
    calls++;
    return Response.json({ error: { message: 'secret' } }, { status: 401 });
  });
  const post = options => fetch(base + '/api/triage', options);
  const duplicate = submission();
  duplicate.body.append('input', '{}');
  assert.equal((await post(duplicate)).status, 400);
  assert.equal((await post(submission({}))).status, 400);
  assert.equal((await post(submission({ notes: demoNotes, mode: 'unknown' }))).status, 400);
  assert.equal(calls, 0);
  const res = await post(submission());
  assert.equal(res.status, 502);
  assert.doesNotMatch((await res.json()).error, /secret/);
  assert.equal(calls, 1);
});

test('only one analysis runs at a time and disconnect aborts the provider request', { timeout: 5000 }, async t => {
  const started = Promise.withResolvers();
  const stopped = Promise.withResolvers();
  const base = await app(t, (url, { signal }) => {
    started.resolve();
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => {
        stopped.resolve();
        reject(signal.reason);
      });
    });
  });
  const controller = new AbortController();
  const pending = fetch(base + '/api/triage', { ...submission(), signal: controller.signal });
  await started.promise;
  assert.equal((await fetch(base + '/api/triage', submission())).status, 429);
  assert.equal((await fetch(base + '/api/context', context(demoFiles))).status, 200);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await stopped.promise;
});
