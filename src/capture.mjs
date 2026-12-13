import { spawn as spawnChild } from 'node:child_process';
import { chmod, constants, copyFile, lstat, mkdtemp, rm, rmdir } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { parseArgs, stripVTControlCharacters } from 'node:util';
import { MAX_MEDIA_BYTES } from './triage.mjs';

const help = `Reprocast · Record locally with FFmpeg

  reprocast capture -o screen.mp4
  reprocast capture --source mic -o voice.wav --mic "Microphone (USB)"
  reprocast capture --source both -o demo.mp4 --duration 60 --mic "Microphone (USB)"

  -o, --output path       New .mp4 for video or .wav / .m4a for mic alone
      --source kind       screen (default), mic, or both
  -d, --duration seconds  1–600 (default 30)
      --fps number        1–30 (default 15, video only)
      --screen device     Windows desktop or title=NAME, macOS screen number,
                          Linux local X11 display such as :0.0
      --mic device        Windows DirectShow audio name (required for mic),
                          macOS audio index or Linux PulseAudio source
  -h, --help              Show this help

Press Ctrl+C once to finish early. Capture sends nothing to OpenAI.
Set REPROCAST_FFMPEG to an executable path if ffmpeg is outside PATH.
See docs/capture.md for setup, permissions and device discovery.`;

const options = {
  help: { type: 'boolean', short: 'h' },
  output: { type: 'string', short: 'o' },
  duration: { type: 'string', short: 'd', default: '30' },
  source: { type: 'string', default: 'screen' },
  screen: { type: 'string' },
  mic: { type: 'string' },
  fps: { type: 'string' },
};

function parse(argv) {
  const { values, tokens } = parseArgs({ args: argv, options, tokens: true });
  if (values.help || !argv.length) return { help: true };
  const seen = new Set();
  for (const { name, value, kind } of tokens) {
    if (kind !== 'option') continue;
    if (seen.has(name)) throw new Error(`Use --${name} only once.`);
    seen.add(name);
    if (!value.trim() || /[\x00-\x1f\x7f]/.test(value)) throw new Error(`Invalid --${name} value.`);
  }
  const { output, source, duration, fps = '15' } = values;
  if (!output) throw new Error('Specify a new recording path with --output.');
  if (/^(?:[a-z]+:)?[\\/]{2}/i.test(output)) throw new Error('Choose a local output path.');
  if (!['screen', 'mic', 'both'].includes(source)) throw new Error('--source must be screen, mic or both.');
  if (!/^[1-9]\d{0,2}$/.test(duration) || +duration > 600) throw new Error('--duration must be 1–600 whole seconds.');
  if (!/^[1-9]\d?$/.test(fps) || +fps > 30) throw new Error('--fps must be an integer from 1 to 30.');
  const video = source !== 'mic', audio = source !== 'screen';
  if (!audio && values.mic) throw new Error('--mic requires --source mic or both.');
  if (!video && (values.screen || values.fps)) throw new Error('--screen and --fps require video.');
  const extension = extname(output).toLowerCase();
  if (video ? extension !== '.mp4' : !['.wav', '.m4a'].includes(extension)) {
    throw new Error(video ? 'Use .mp4 for screen recordings.' : 'Use .wav or .m4a for microphone recordings.');
  }
  return { ...values, video, audio, fps, extension };
}

function inputs({ video, audio, screen, mic, fps }, platform, env) {
  const args = [];
  const rate = ['-framerate', fps];
  if (platform === 'win32') {
    if (screen && !/^(?:desktop|title=.+)$/.test(screen)) throw new Error('Use --screen desktop or --screen "title=Window title".');
    if (audio && (!mic || mic.includes(':'))) {
      throw new Error('Specify --mic with a DirectShow audio name. List devices with ffmpeg -list_devices true -f dshow -i dummy');
    }
    if (video) args.push('-f', 'gdigrab', ...rate, '-i', screen ?? 'desktop');
    if (audio) args.push('-f', 'dshow', '-i', 'audio=' + mic);
  } else if (platform === 'darwin') {
    // A bare AVFoundation video index can select a camera. Use the screen alias.
    if (screen && !/^\d{1,3}$/.test(screen)) throw new Error('Use the number after “Capture screen” for --screen.');
    if (mic && !/^(?:default|\d{1,3})$/.test(mic)) throw new Error('Use an AVFoundation audio index or default for --mic.');
    args.push('-f', 'avfoundation');
    if (video) args.push(...rate, '-capture_cursor', '1');
    const display = video ? 'Capture screen ' + (screen ?? '0') : 'none';
    args.push('-i', display + ':' + (audio ? mic ?? 'default' : 'none'));
  } else if (platform === 'linux') {
    if (video) {
      const display = screen ?? env.DISPLAY;
      if (!screen && (env.XDG_SESSION_TYPE === 'wayland' || env.WAYLAND_DISPLAY)) {
        throw new Error('Screen capture needs X11. On Wayland, use a desktop recorder and open the saved video in Reprocast.');
      }
      if (!/^:\d+(?:\.\d+)?$/.test(display)) throw new Error('Set DISPLAY or --screen to a local X11 display such as :0.0.');
      args.push('-f', 'x11grab', ...rate, '-i', display);
    }
    if (audio) {
      if (mic && !/^[\w@][\w.@-]*$/.test(mic)) throw new Error('Choose a PulseAudio source from pactl list short sources.');
      args.push('-f', 'pulse', '-i', mic ?? 'default');
    }
  } else {
    throw new Error('Capture supports Windows, macOS and Linux.');
  }
  if (video) args.push('-map', '0:v:0');
  if (audio) args.push('-map', video && platform !== 'darwin' ? '1:a:0' : '0:a:0');
  return args;
}

// FFmpeg may exceed -fs by a packet and container metadata.
const stopBytes = MAX_MEDIA_BYTES - 2 * 1024 * 1024;

function ffmpegArgs(config, platform, env, name) {
  const args = ['-hide_banner', '-loglevel', 'error', '-nostats', '-n', '-abort_on', 'empty_output_stream',
    '-progress', 'pipe:1', ...inputs(config, platform, env), '-t', config.duration, '-fs', String(stopBytes)];
  if (config.video) {
    args.push('-vf', "scale='min(1920,iw)':'min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p');
  }
  if (config.audio) {
    args.push('-ac', '1');
    if (config.extension === '.wav') args.push('-ar', '16000', '-c:a', 'pcm_s16le');
    else args.push('-ar', '48000', '-c:a', 'aac', '-b:a', '96k');
  }
  if (config.extension !== '.wav') args.push('-movflags', '+faststart');
  return [...args, name];
}

async function record(config, args, cwd, { env, spawn, signals, log }) {
  const executable = env.REPROCAST_FFMPEG || 'ffmpeg';
  const childEnv = { ...env };
  for (const key of Object.keys(childEnv)) {
    if (/^(?:OPENAI_API_KEY|FFREPORT)$/i.test(key)) delete childEnv[key];
  }
  const file = /[\\/]/.test(executable) ? resolve(executable) : executable;
  const source = { screen: 'screen', mic: 'microphone', both: 'screen and microphone' }[config.source];
  log.error(`Starting ${source} recording for up to ${config.duration}s. Press Ctrl+C once to finish early.`);
  const child = spawn(file, args, { cwd, env: childEnv, windowsHide: true, shell: false, stdio: 'pipe' });
  let stopped = false, forced = false, killTimer, diagnostic = '', progress = '';
  child.stdin.on('error', () => {}); // The encoder may have just closed its input.
  child.stderr.on('data', data => { diagnostic = (diagnostic + data).slice(-1500); });
  child.stdout.on('data', data => { progress = (progress + data).slice(-1500); });
  function forceStop() {
    forced = true;
    child.kill('SIGKILL');
  }
  function finish() {
    if (stopped) return forceStop();
    stopped = true;
    clearTimeout(deadline);
    log.error('Stopping capture and finalizing the recording…');
    child.stdin.end('q\n');
    killTimer = setTimeout(forceStop, 5_000);
  }
  // Bound hung device opens and stalled input independently of media timestamps.
  const deadline = setTimeout(finish, Number(config.duration) * 1000 + 10_000);
  signals.on('SIGINT', finish);
  signals.on('SIGTERM', finish);
  try {
    const code = await new Promise((resolve, reject) => {
      child.once('error', error => reject(error.code === 'ENOENT'
        ? new Error('FFmpeg is missing. Install ffmpeg or set REPROCAST_FFMPEG to its executable path.')
        : error));
      child.once('close', resolve);
    });
    if (forced) throw new Error('Capture was interrupted before FFmpeg could finish.');
    // Ctrl+C may reach FFmpeg directly as well. It returns 255 after a clean signal exit.
    const finalized = /progress=end/.test(progress) && /out_time_us=[1-9]\d*/.test(progress);
    if (code !== 0 && !(stopped && code === 255 && finalized)) {
      const detail = stripVTControlCharacters(diagnostic).trim();
      throw new Error(`Capture failed. Check FFmpeg, devices and permissions in docs/capture.md.${detail ? '\n' + detail : ''}`);
    }
  } finally {
    clearTimeout(deadline);
    clearTimeout(killTimer);
    signals.off('SIGINT', finish);
    signals.off('SIGTERM', finish);
  }
}

export async function runCapture(argv, {
  platform = process.platform, env = process.env, spawn = spawnChild, signals = process, log = console,
} = {}) {
  const config = parse(argv);
  if (config.help) return log.log(help);
  const output = resolve(config.output);
  if (platform === 'win32' && (output.startsWith('\\\\') || output.replace(/^[a-z]:/i, '').includes(':'))) {
    throw new Error('Choose a local recording file on a drive.');
  }
  const name = 'recording' + config.extension;
  const args = ffmpegArgs(config, platform, env, name);
  const exists = await lstat(output).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (exists) throw new Error(`Refusing to overwrite ${config.output}. Choose a new --output path.`);
  // Only a fixed local filename goes to FFmpeg. Publish exclusively after it closes.
  const cwd = await mkdtemp(join(dirname(output), '.reprocast-capture-'));
  const temp = join(cwd, name);
  try {
    await record(config, args, cwd, { env, spawn, signals, log });
    const info = await lstat(temp).catch(() => null);
    if (!info?.isFile() || !info.size) throw new Error('FFmpeg produced no recording. Check your device and permissions.');
    if (info.size > MAX_MEDIA_BYTES) throw new Error('Recording exceeded 50 MiB. Try a shorter duration or lower --fps.');
    if (info.size >= stopBytes) log.error('Recording reached the file size limit and may have stopped early.');
    await chmod(temp, 0o600);
    await copyFile(temp, output, constants.COPYFILE_EXCL);
    log.error(`Capture complete. Saved ${JSON.stringify(config.output)} (${info.size} bytes).`);
  } finally {
    await rm(temp, { force: true });
    await rmdir(cwd);
  }
}
