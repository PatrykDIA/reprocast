import { mkdir, copyFile, writeFile, stat, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoPack, validatePack } from '../src/pack.mjs';
import { demoReport } from '../src/demo.mjs';
import { validateReport } from '../src/report.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const pages = process.argv[2] === '--pages';
const output = pages ? resolve(process.argv[3] || join(root,'docs'))
  : resolve(process.argv[2] || join(root,'dist','demo'));
const assets = pages ? join(output,'assets','demo') : output;
const files = {
  'index.html':'demo/index.html', 'demo.css':'demo/demo.css',
  'demo.mjs':'demo/demo.mjs', 'interaction.mjs':'demo/interaction.mjs',
  'logo.svg':'public/logo.svg', 'icons.mjs':'public/icons.mjs',
  'sample.webm':'public/sample.webm','lake.png':'docs/assets/dolomites.png',
  'report.mjs':'src/report.mjs','LICENSE':'LICENSE'
};
validatePack(demoPack);
validateReport(demoReport);
if ((await stat(join(root, files['sample.webm']))).size !== demoPack.media.bytes)
  throw new Error('Update the demo metadata to match the recording.');
await mkdir(assets, { recursive:true });
if (pages) await writeFile(join(output,'.nojekyll'), '');
for (const [name, file] of Object.entries(files)) {
  const source = join(root,file);
  if (pages && name === 'lake.png') continue; // Already in docs/assets.
  if (pages && name === 'index.html') {
    const html = (await readFile(source,'utf8'))
      .replaceAll('./lake.png','./assets/dolomites.png')
      .replaceAll('./demo.mjs','./demo.js')
      .replace(/\.\/(logo\.svg|demo\.css|demo\.js|sample\.webm)/g, './assets/demo/$1');
    await writeFile(join(output,name),html);
  } else if (pages && name === 'demo.css') {
    const css = (await readFile(source,'utf8')).replaceAll('./lake.png','../dolomites.png');
    await writeFile(join(assets,name),css);
  } else if (pages && name.endsWith('.mjs')) {
    const js = (await readFile(source,'utf8')).replace(/(from '\.\/[^']+)\.mjs'/g, "$1.js'");
    await writeFile(join(assets,name.replace(/\.mjs$/,'.js')),js);
  } else {
    await copyFile(source,join(assets,name));
  }
}
await writeFile(join(assets, pages ? 'sample.js' : 'sample.mjs'),
  'export const demoPack = ' + JSON.stringify(demoPack) + ';\n' +
  'export const demoReport = ' + JSON.stringify(demoReport) + ';\n');
console.log('Built the static Reprocast demo in', output);
