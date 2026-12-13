#!/usr/bin/env node
import { access, constants, lstat, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { parseArgs, stripVTControlCharacters } from 'node:util';

const help = `Reprocast · Turn recordings into bug context for coding agents

Local commands
  reprocast capture --output clip.mp4 [--source screen|mic|both]
  reprocast transcribe clip.mp4 --model model.bin [-o note.txt]
  reprocast pack [recording] [--notes text] [--repo path] [-o bug.json]
  reprocast mcp --input bug.json
  reprocast mcp --demo
  reprocast serve [--port number]
  reprocast demo [--format markdown|json] [--output path]

OpenAI analysis
  reprocast [analyze] [recording] [options]

Analysis
  -n, --notes text     Describe the bug or add context to a recording
  -r, --repo path      Include selected tracked files from a local repository
  -f, --file path      Pick a file relative to --repo, repeat for multiple files
      --mode type      issue (default) or fix
      --dry-run        Preview paths and sizes locally without sending anything

Other options
      --format type    markdown (default) or json
  -o, --output path    Save the report to a new file
  -p, --port number    Local web server port (default 4317, 0 for a free port)
  -h, --help           Show this help
  -v, --version        Print the version

Examples
  reprocast demo
  reprocast serve
  reprocast checkout.mp4 --repo . --file src/cart.js --dry-run
  reprocast checkout.mp4 --repo . --file src/cart.js --mode fix -o issue.md
  reprocast --notes "Saving creates two invoices" --format json

Live analysis sends your recording, notes and selected files to OpenAI.
Set OPENAI_API_KEY in the environment. Demo and dry run work offline.
Video   .mp4 .mov .webm
Audio   .wav .mp3 .m4a .ogg .weba`;

const options = {
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
  notes: { type: 'string', short: 'n' },
  repo: { type: 'string', short: 'r' },
  file: { type: 'string', short: 'f', multiple: true },
  mode: { type: 'string' },
  'dry-run': { type: 'boolean' },
  format: { type: 'string' },
  output: { type: 'string', short: 'o' },
  port: { type: 'string', short: 'p' },
};
const flags = {
  analyze: ['notes', 'repo', 'file', 'mode', 'dry-run', 'format', 'output'],
  demo: ['format', 'output'],
  serve: ['port'],
  pack: ['notes', 'repo', 'file', 'format', 'output', 'model', 'language', 'transcript', 'no-transcribe'],
};

function parse(argv) {
  const command = Object.hasOwn(flags, argv[0]) ? argv.shift() : 'analyze';
  const { values, positionals, tokens } = parseArgs({
    args: argv, options: command === 'pack' ? {
      ...options, model: { type: 'string', short: 'm' }, language: { type: 'string', short: 'l' },
      transcript: { type: 'string' }, 'no-transcribe': { type: 'boolean' },
    } : options, allowPositionals: true, tokens: true,
  });
  if (values.help || values.version) return values;
  const seen = new Set();
  for (const { kind, name, value } of tokens) {
    if (kind !== 'option') continue;
    if (!flags[command].includes(name)) throw new Error(`--${name} is unavailable for ${command}.`);
    if (seen.has(name) && !options[name]?.multiple) throw new Error(`Use --${name} only once.`);
    if (typeof value === 'string' && !value.trim()) throw new Error(`--${name} requires a value.`);
    seen.add(name);
  }
  if (!['analyze','pack'].includes(command) && positionals.length) throw new Error(`${command} takes no positional arguments.`);
  if (positionals.length > 1) throw new Error('Provide one recording at a time.');
  if (values.file && !values.repo) throw new Error('--file requires --repo.');
  if (values['dry-run'] && values.output) throw new Error('--dry-run cannot write --output.');
  if (values.mode && !['issue', 'fix'].includes(values.mode)) throw new Error('--mode must be issue or fix.');
  if (values.format && !['markdown', 'json'].includes(values.format)) throw new Error('--format must be markdown or json.');
  if (values.port && (!/^\d+$/.test(values.port) || Number(values.port) > 65535)) {
    throw new Error('--port must be an integer from 0 to 65535.');
  }
  if (command === 'analyze' && !positionals[0] && !values.notes) {
    throw new Error('Provide a recording or --notes. Run reprocast demo to try an example.');
  }
  return { ...values, command, recording: positionals[0] };
}

async function checkDestination(path) {
  try {
    await lstat(path);
    throw new Error(`Refusing to overwrite ${path}. Choose a new --output path.`);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (!(await stat(dirname(path))).isDirectory()) throw new Error('Invalid output directory.');
  await access(dirname(path), constants.W_OK);
}

async function readMedia(path, maxBytes) {
  const info = await stat(path);
  if (!info.isFile()) throw new Error('The recording must be a regular file.');
  if (info.size > maxBytes) throw new Error(`The recording exceeds ${maxBytes / 1048576} MiB.`);
  return { name: basename(path), type: '', data: await readFile(path) };
}

function preview({ mode, media, files, notes }, format) {
  const summary = {
    dryRun: true,
    mode,
    media: media ? { name: media.name, type: media.type, bytes: media.data.length } : null,
    notesBytes: Buffer.byteLength(notes),
    files: files.map(({ path, content }) => ({ path, bytes: Buffer.byteLength(content) })),
  };
  if (format === 'json') return JSON.stringify(summary, null, 2);
  return [
    `Dry run · ${mode} · Nothing sent to OpenAI`,
    media ? `Media  ${JSON.stringify(media.name)} (${media.type}, ${summary.media.bytes} bytes)` : 'No recording',
    `Notes  ${summary.notesBytes} bytes`,
    `Repository files  ${files.length}`,
    ...summary.files.map(({ path, bytes }) => `  ${JSON.stringify(path)} (${bytes} bytes)`),
  ].join('\n');
}

async function main(argv) {
  if (!argv.length || argv[0] === 'help') return console.log(help);
  if (argv[0] === 'capture') return (await import('../src/capture.mjs')).runCapture(argv.slice(1));
  if (argv[0] === 'transcribe') return (await import('../src/transcribe.mjs')).runTranscribe(argv.slice(1));
  if (argv[0] === 'mcp') return (await import('../src/mcp.mjs')).runMcp(argv.slice(1));
  if (argv[0] === 'pack' && (argv.includes('--help') || argv.includes('-h'))) {
    return console.log((await import('../src/pack.mjs')).packHelp);
  }
  const args = parse(argv);
  if (args.help) return console.log(help);
  if (args.version) {
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    return console.log(pkg.version);
  }
  if (args.command === 'serve') {
    const { startServer } = await import('../src/server.mjs');
    const server = await startServer({ port: Number(args.port ?? 4317) });
    console.log(`Reprocast is running at http://127.0.0.1:${server.address().port}/`);
    return;
  }
  if (args.output) await checkDestination(args.output);
  let report;
  if (args.command === 'pack') {
    const { buildPack, packToMarkdown } = await import('../src/pack.mjs');
    const pack = await buildPack(args);
    const result = args.format === 'markdown' ? packToMarkdown(pack) : JSON.stringify(pack, null, 2) + '\n';
    if (!args.output) return process.stdout.write(result);
    await writeFile(args.output, result, { flag: 'wx', mode: 0o600 });
    console.error(`Saved ${JSON.stringify(args.output)}`);
    return;
  } else if (args.command === 'demo') {
    const { demoReport } = await import('../src/demo.mjs');
    report = demoReport;
  } else {
    const { triage, prepareInput, MAX_MEDIA_BYTES } = await import('../src/triage.mjs');
    const { collectContext } = await import('../src/context.mjs');
    const media = args.recording ? await readMedia(args.recording, MAX_MEDIA_BYTES) : null;
    const files = args.repo ? await collectContext(args.repo, args.file) : [];
    const input = { media, files, notes: args.notes ?? '', mode: args.mode ?? 'issue' };
    if (args['dry-run']) return console.log(preview(prepareInput(input), args.format));
    // Let the API client clean up an uploaded video after the first Ctrl+C.
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.once('SIGINT', cancel);
    try {
      if (process.stderr.isTTY && process.env.OPENAI_API_KEY?.trim()) {
        console.error('Analyzing with OpenAI… Press Ctrl+C to cancel.');
      }
      report = await triage(input, { signal: controller.signal });
    } finally {
      process.off('SIGINT', cancel);
    }
  }
  const { toMarkdown } = await import('../src/report.mjs');
  const text = args.format === 'json' ? JSON.stringify(report, null, 2) : toMarkdown(report).trimEnd();
  if (!args.output) return console.log(stripVTControlCharacters(text));
  await writeFile(args.output, text + '\n', { flag: 'wx', mode: 0o600 });
  console.error(`Saved ${JSON.stringify(args.output)}`);
}

main(process.argv.slice(2)).catch(error => {
  console.error(`Reprocast · ${stripVTControlCharacters(error.message)}`);
  process.exitCode = 1;
});
