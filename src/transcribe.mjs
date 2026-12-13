import childProcess from 'node:child_process';
import { lstat, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { parseArgs, stripVTControlCharacters } from 'node:util';

const help = `Transcribe a local recording with FFmpeg and whisper.cpp

  reprocast transcribe <recording> [--model path] [--language code] [--output path]

  -m, --model path     Local GGML model file (default REPROCAST_MODEL)
  -l, --language code  Spoken language, e.g. en or pl (default auto)
  -o, --output path    Save text to a new file instead of printing it

Set REPROCAST_FFMPEG or REPROCAST_WHISPER to override ffmpeg and whisper-cli.
No API key required. Use a clip with audio of up to 20 minutes.`;

// Force a local container reader rather than accepting playlists or URLs.
const formats = new Map([
  ['.mp4', 'mov'], ['.mov', 'mov'], ['.m4a', 'mov'], ['.webm', 'matroska'],
  ['.weba', 'matroska'], ['.wav', 'wav'], ['.mp3', 'mp3'], ['.ogg', 'ogg'],
]);
const maxSeconds = 1200;

async function localFile(input, label) {
  if (typeof input !== 'string' || !input.trim() || /^(?:[a-z]+:)?[\\/]{2}/i.test(input)) {
    throw new Error(`Provide a local ${label} file.`);
  }
  const path = resolve(input);
  const info = await stat(path).catch(() => null);
  if (!info?.isFile() || !info.size) throw new Error(`Choose a non-empty local ${label} file.`);
  return { path, size: info.size };
}

function runTool(tool, variable, args, cwd, signal, failure) {
  const command = process.env[variable] || tool;
  const executable = /[\\/]/.test(command) ? resolve(command) : command;
  const env = { ...process.env };
  delete env.OPENAI_API_KEY;
  delete env.FFREPORT;
  return new Promise((success, reject) => {
    const child = childProcess.spawn(executable, args, {
      cwd, env, signal, windowsHide: true, shell: false, stdio: 'ignore',
      timeout: 30 * 60_000, killSignal: 'SIGKILL',
    });
    // Wait for close even on cancellation so Windows can remove the WAV.
    let cause;
    child.once('error', error => { cause = error; });
    child.once('close', (code, reason) => {
      if (signal.aborted) return reject(new Error('Transcription cancelled.'));
      if (cause) return reject(new Error(`Cannot start ${tool}. Install it or set ${variable} to its executable.`));
      if (reason || child.killed) return reject(new Error(`${tool} stopped or timed out. Try a shorter clip.`));
      if (code !== 0) return reject(new Error(failure));
      success();
    });
  });
}

export async function transcribe(mediaPath, { model = process.env.REPROCAST_MODEL, language = 'auto' } = {}) {
  if (!model) throw new Error('Set REPROCAST_MODEL or pass --model with a local whisper.cpp model file.');
  if (!/^(?:auto|[a-z]{2,3})$/i.test(language)) throw new Error('Use a language code such as en, pl or auto.');
  const media = await localFile(mediaPath, 'recording');
  const format = formats.get(extname(media.path).toLowerCase());
  if (!format) throw new Error('Use MP4, MOV, WebM, WEBA, M4A, WAV, MP3 or OGG.');
  if (media.size > 512 * 1024 * 1024) throw new Error('Local transcription accepts recordings up to 512 MiB.');
  const weights = await localFile(model, 'model');
  const work = await mkdtemp(join(tmpdir(), 'reprocast-speech-'));
  const wav = join(work, 'audio.wav');
  const output = join(work, 'speech');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGINT', cancel);
  process.once('SIGTERM', cancel);
  try {
    // Decode one extra second to detect overlong input without silently truncating.
    await runTool('ffmpeg', 'REPROCAST_FFMPEG', [
      '-nostdin', '-n', '-v', 'error', '-protocol_whitelist', 'file', '-f', format,
      '-i', media.path, '-map', '0:a:0', '-map_metadata', '-1', '-t', String(maxSeconds + 1),
      '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 'wav', wav,
    ], work, controller.signal, 'FFmpeg could not decode audio. Check the recording has an audio track.');
    const audio = await lstat(wav).catch(() => null);
    if (!audio?.isFile() || audio.size <= 44) throw new Error('FFmpeg did not produce usable audio.');
    if (audio.size > maxSeconds * 32000 + 1024) throw new Error('Trim the audio to 20 minutes or less.');

    await runTool('whisper-cli', 'REPROCAST_WHISPER', [
      '-m', weights.path, '-f', wav, '-l', language.toLowerCase(), '-np', '-nt', '-otxt', '-of', output,
    ], work, controller.signal, 'whisper-cli could not transcribe the clip. Check the model and language.');
    const result = await lstat(output + '.txt').catch(() => null);
    if (!result?.isFile()) throw new Error('whisper-cli did not produce a transcript. Check your model.');
    if (result.size > 65536) throw new Error('Transcript exceeds 64 KiB. Use a shorter clip.');
    const text = stripVTControlCharacters(await readFile(output + '.txt', 'utf8')).trim();
    if (!text) throw new Error('No speech detected. Try a clearer clip or specify --language.');
    return text;
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    await rm(work, { recursive: true, force: true, maxRetries: 3 });
  }
}

export async function runTranscribe(argv) {
  const { values, positionals, tokens } = parseArgs({
    args: argv, allowPositionals: true, tokens: true,
    options: {
      model: { type: 'string', short: 'm' },
      language: { type: 'string', short: 'l' },
      output: { type: 'string', short: 'o' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return console.log(help);
  if (positionals.length !== 1) throw new Error('Provide one recording. See reprocast transcribe --help.');
  const seen = new Set();
  for (const { kind, name, value } of tokens) {
    if (kind !== 'option') continue;
    if (seen.has(name)) throw new Error(`Use --${name} only once.`);
    if (!value.trim()) throw new Error(`--${name} requires a value.`);
    seen.add(name);
  }
  if (values.output) {
    try {
      await lstat(values.output);
      throw new Error('Refusing to overwrite an existing file. Choose a new --output path.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const result = await transcribe(positionals[0], values);
  if (!values.output) return console.log(result);
  await writeFile(values.output, result + '\n', { flag: 'wx', mode: 0o600 });
  console.error(`Saved ${JSON.stringify(values.output)}`);
}
