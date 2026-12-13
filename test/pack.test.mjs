import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { buildPack, demoPack, packToMarkdown, validatePack } from '../src/pack.mjs';

const bin = fileURLToPath(new URL('../bin/repro.mjs', import.meta.url));
function execute(cwd, args, status = 0, input) {
  const proc = spawnSync(process.execPath, [bin, ...args], { cwd, input, encoding:'utf8',
    env:{...process.env,OPENAI_API_KEY:'',REPROCAST_MODEL:''}, timeout:10000, windowsHide:true });
  assert.ifError(proc.error);
  assert.equal(proc.status,status,proc.stderr);
  return proc;
}

test('CLI can hand selected text and local media metadata to MCP without any providers', async t => {
  const dir = await mkdtemp(join(tmpdir(),'reprocast-pack-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  await writeFile(join(dir,'note.txt'),'Café order vanishes.');
  await writeFile(join(dir,'note.wav'),'never include the media bytes');
  await writeFile(join(dir,'cart.js'),'const password = "hidden";');
  const args = ['pack','note.wav','--transcript','note.txt','--repo','.','--file','cart.js','-o','bug.json'];
  assert.equal(execute(dir,args).stdout,'');
  const snapshot = await readFile(join(dir,'bug.json'),'utf8');
  assert.doesNotMatch(snapshot,/hidden|never include|reprocast-pack-/);
  const pack = JSON.parse(snapshot);
  assert.equal(pack.media.name,'note.wav');
  assert.match(pack.files[0].content,/REDACTED/);
  assert.equal(pack.transcript,'Café order vanishes.');
  assert.match(execute(dir,args,1).stderr,/overwrite/);
  const input = [
    {id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}},
    {id:2,method:'tools/call',params:{name:'get_bug_context',arguments:{}}},
  ].map(v=>JSON.stringify({jsonrpc:'2.0',...v})).join('\n') + '\n';
  const response = execute(dir,['mcp','--input','bug.json'],0,input);
  assert.deepEqual(JSON.parse(response.stdout.split('\n')[1]).result.structuredContent,pack);
});

test('a silent screen recording requires descriptive notes and can skip transcription', async () => {
  const recording = fileURLToPath(new URL('../public/sample.webm', import.meta.url));
  const info = await buildPack({recording, 'no-transcribe':true, notes:'The count resets.'});
  assert.equal(info.transcript,'');
  assert.equal(info.media.bytes,demoPack.media.bytes);
  assert.equal(info.media.type,'video/webm');
  await assert.rejects(buildPack({recording,'no-transcribe':true}),/notes/);
  await assert.rejects(buildPack({recording,transcript:'a.txt',model:'invalid'}),/Speech/);
});

test('pack validation constrains metadata and retains safe code fences', () => {
  for (const changes of [
    {version:2}, {notes:' '}, {unexpected:'data'}, {files:[{path:'../bad.js',content:'x'}]},
    {transcript:'x'.repeat(65537)}, {media:{...demoPack.media,name:'../clip.webm'}},
    {media:{...demoPack.media,bytes:0}}, {media:{...demoPack.media,type:'audio/wav'}},
  ]) assert.throws(()=>validatePack({...demoPack,...changes}));
  assert.match(packToMarkdown({...demoPack,notes:'```\nquote'}),/````\n```\nquote\n````/);
});

test('offline options reject ambiguous flags and missing input', () => {
  for (const flags of [[],['--notes','a','--model','one','--model','two'],['--notes','a','--mode','issue']]) {
    const failure = execute(process.cwd(),['pack',...flags],1);
    assert.equal(failure.stdout,'');
    assert.doesNotMatch(failure.stderr,/TypeError|undefined/);
  }
});
