import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server.mjs';
import { prepareInput } from '../src/triage.mjs';
import { validateReport, toMarkdown } from '../src/report.mjs';
import { demoReport } from '../src/demo.mjs';

test('the workspace serves its module graph, styles, icon and seekable example', async t => {
  const server = await startServer({port:0, apiKey:''});
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const html = await (await fetch(base)).text();
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  const paths = new Set([...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map(m => m[1]));
  assert.ok(paths.has('/app.mjs'));
  for (const path of paths) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    const source = await res.text();
    if (!path.endsWith('.mjs')) continue;
    assert.match(res.headers.get('content-type'), /javascript/);
    for (const [, filename] of source.matchAll(/from '\.\/([^']+)'/g)) paths.add('/' + filename);
    for (const [, id] of source.matchAll(/\$\('([^']+)'\)/g)) assert.ok(ids.has(id), id);
  }
  assert.ok(paths.has('/report.mjs'));
  const video = await fetch(base + '/sample.webm', {headers:{Range:'bytes=0-255'}});
  assert.equal(video.status,206);
  assert.equal(video.headers.get('content-type'),'video/webm');
  const data = Buffer.from(await video.arrayBuffer());
  assert.equal(data.readUInt32BE(),0x1a45dfa3);
  assert.ok(data.includes('V_VP8'));
});

test('reports retain the evidence, code proposal and follow-up questions', () => {
  const text = toMarkdown(demoReport);
  assert.match(text,/00:02/);
  assert.match(text,/```ts/);
  assert.match(text,/## Open questions/);
  assert.throws(() => validateReport({...demoReport, severity:'urgent'}));
  assert.throws(() => validateReport({...demoReport, steps:'not an array'}));
  assert.throws(() => validateReport({...demoReport, unrelated:'extra field'}));
});

test('input preparation distinguishes browser audio from video and validates limits', () => {
  const media = {name:'clip.webm',data:Buffer.from('mock')};
  assert.equal(prepareInput({media}).media.type,'video/webm');
  assert.equal(prepareInput({media:{...media,type:'audio/webm'}}).media.type,'audio/webm');
  assert.equal(prepareInput({media:{...media,name:'audio.WEBA'}}).media.type,'audio/webm');
  assert.throws(() => prepareInput({media:{...media,name:'data.json'}}),/Unsupported/);
  assert.throws(() => prepareInput({media:{...media,data:Buffer.alloc(0)}}),/non-empty/);
  assert.throws(() => prepareInput({notes:'   '}),/recording/);
  assert.throws(() => prepareInput({notes:'a'.repeat(12001)}),/12,000/);
});
