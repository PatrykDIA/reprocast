import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkReplacement, transition, selectFiles } from '../demo/interaction.mjs';
import { demoPack, validatePack } from '../src/pack.mjs';
import { demoReport } from '../src/demo.mjs';

test('sample loses a save on reload and the simulated fix supports save and unsave', () => {
  const start=transition(null, 'reset');
  const saved=transition(start, 'toggle');
  assert.equal(saved.saved,true);
  assert.equal(transition(saved,'reload').result,'lost');
  let fixed=transition(saved,'fix');
  assert.equal(fixed.saved,false);
  fixed=transition(transition(fixed,'toggle'),'reload');
  assert.equal(fixed.result,'kept');
  assert.equal(fixed.saved,true);
  const removed=transition(transition(fixed,'toggle'),'reload');
  assert.equal(removed.result,'absent');
  assert.equal(removed.saved,false);
  assert.deepEqual(transition(removed,'reset'),start);
});

test('the count alone cannot distinguish a stale destination from its replacement', () => {
  for (const [a,b] of [['braies','misurina'],['misurina','braies']]) {
    const stale=checkReplacement(a,b,true);
    const fresh=checkReplacement(a,b,false);
    assert.equal(stale.countCorrect,true);
    assert.equal(fresh.countCorrect,true);
    assert.equal(stale.identityCorrect,false);
    assert.equal(fresh.identityCorrect,true);
    assert.deepEqual(stale.afterReload,[a]);
    assert.deepEqual(fresh.afterReload,[b]);
  }
  assert.throws(()=>checkReplacement('braies','missing',true),/Unknown/);
});

test('each subset downloads as a valid MCP snapshot without leaking the solution', () => {
  for(let mask=0;mask<4;mask++) {
    const selected=demoPack.files.filter((_,i)=>mask & (1 << i));
    const pack=selectFiles(demoPack, new Set(selected.map(f=>f.path)));
    const content=JSON.stringify(pack);
    validatePack(JSON.parse(content));
    assert.deepEqual(pack.files,selected);
    assert.ok(!content.includes('localStorage'));
    assert.deepEqual(Object.keys(pack.media).sort(),['bytes','name','type']);
  }
  assert.equal(demoPack.files.length,2);
});

test('static build reuses the MCP fixture and only publishes the intended files', async t => {
  const dir=await mkdtemp(join(tmpdir(),'reprocast-demo-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/build-demo.mjs',import.meta.url)),dir],{windowsHide:true});
  const assets=await readdir(dir);
  assert.deepEqual(assets.sort(),['LICENSE','demo.css','demo.mjs','icons.mjs','index.html','interaction.mjs','lake.png','logo.svg','report.mjs','sample.mjs','sample.webm']);
  const sample = await import(pathToFileURL(join(dir,'sample.mjs')));
  assert.deepEqual(sample.demoPack,demoPack);
  assert.deepEqual(sample.demoReport,demoReport);
  const html=await readFile(join(dir,'index.html'),'utf8');
  const js=await readFile(join(dir,'demo.mjs'),'utf8');
  assert.ok(html.includes("connect-src 'none'"));
  for(const [,id] of js.matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(html.includes('id="'+id+'"'), id);
  for(const [,path] of html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)) assert.ok(assets.includes(path),path);
});
