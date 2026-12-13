import { mkdir, copyFile, writeFile, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoPack, validatePack } from '../src/pack.mjs';
import { demoReport } from '../src/demo.mjs';
import { validateReport } from '../src/report.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(process.argv[2] || join(root,'dist','demo'));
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
await mkdir(output, { recursive:true });
for (const [name, file] of Object.entries(files))
  await copyFile(join(root,file),join(output,name));
await writeFile(join(output, 'sample.mjs'),
  'export const demoPack = ' + JSON.stringify(demoPack) + ';\n' +
  'export const demoReport = ' + JSON.stringify(demoReport) + ';\n');
console.log('Built the static Reprocast demo in', output);
