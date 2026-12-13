import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { runCapture } from '../src/capture.mjs';

// Always replace spawn, including on invalid invocations. No live capture devices.
function setup(t, platform = 'win32', behavior) {
  const dir = mkdtempSync(join(tmpdir(), 'reprocast-capture-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const messages = [], calls = [];
  const signals = new EventEmitter();
  const save = text => messages.push(text);
  const env = { REPROCAST_FFMPEG: 'custom-ffmpeg', OPENAI_API_KEY: 'dummy', DISPLAY: ':1.0' };
  function spawn(file, args, options) {
    calls.push({ file, args, options });
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
      kill: () => child.emit('close', null),
    });
    queueMicrotask(() => {
      const path = join(options.cwd, args.at(-1));
      if (behavior) return behavior({ child, path, signals, dir });
      writeFileSync(path, 'recorded');
      child.emit('close', 0);
    });
    return child;
  }
  const run = (...args) => runCapture(args, { platform, spawn, env, signals, log: { log: save, error: save } });
  const output = (name = 'screen.mp4') => join(dir, name);
  return { calls, run, messages, signals, dir, output, env };
}

test('capture does nothing for help, invalid options and existing output', async t => {
  const { calls, run, messages, output } = setup(t);
  await run('--help');
  await run();
  assert.match(messages[0], /Ctrl\+C/);
  for (const [args, message] of [
    [['--source', 'screen'], /output/],
    [['--output', 'https://example.invalid/report.mp4'], /local output/],
    [['-o', output(), '--duration', '0'], /duration/],
    [['-o', output(), '-d', '601'], /duration/],
    [['-o', output(), '--fps', '31'], /fps/],
    [['-o', output(), '--source', 'both'], /DirectShow/],
    [['-o', output(), '--mic', 'USB'], /requires/],
    [['-o', output(), '--source', 'mic'], /wav/],
    [['-o', output(), '--source', 'camera'], /source/],
    [['-o', output(), '--screen', 'unknown'], /title/],
    [['-o', output(), '--output', output()], /only once/],
    [['-o', output('voice.wav'), '--source', 'mic', '--mic', 'USB:video=camera'], /DirectShow/],
  ]) await assert.rejects(run(...args), message);
  writeFileSync(output(), 'original');
  await assert.rejects(run('-o', output()), /overwrite/);
  assert.equal(readFileSync(output(), 'utf8'), 'original');
  assert.equal(calls.length, 0);
});

test('Windows captures just the requested window by default and keeps paths out of FFmpeg arguments', async t => {
  const { run, calls, output, dir, messages, signals } = setup(t);
  const title = 'title=Todo & Help';
  const name = 'my recording & notes.mp4';
  await run('--screen', title, '-o', output(name));
  const [{ file, args, options }] = calls;
  assert.equal(file, 'custom-ffmpeg');
  assert.equal(options.shell, false);
  assert.equal(options.env.OPENAI_API_KEY, undefined);
  assert.equal(args.at(-1), 'recording.mp4');
  assert.ok(!args.includes(output(name)));
  assert.ok(args.includes(title) && args.includes('gdigrab') && !args.includes('dshow'));
  assert.ok(args.includes('-n') && args.includes('-fs'));
  assert.equal(args[args.indexOf('-t') + 1], '30');
  assert.equal(args[args.indexOf('-framerate') + 1], '15');
  assert.deepEqual(readdirSync(dir), [name]);
  assert.equal(readFileSync(output(name), 'utf8'), 'recorded');
  assert.match(messages[0], /Starting/);
  assert.match(messages.at(-1), /Saved/);
  assert.deepEqual(signals.eventNames(), []);
});

test('Windows both uses DirectShow and a separate desktop video stream', async t => {
  const { run, calls, output } = setup(t);
  await run('-o', output(), '--source', 'both', '--mic', 'Microphone (USB)', '--fps', '30', '-d', '600');
  const { args } = calls[0];
  assert.ok(args.includes('desktop') && args.includes('audio=Microphone (USB)'));
  assert.ok(args.includes('0:v:0') && args.includes('1:a:0'));
  assert.equal(args[args.indexOf('-t') + 1], '600');
  assert.equal(args[args.indexOf('-framerate') + 1], '30');
});

test('macOS uses the screen alias, maps both streams together and supports mic-only WAV', async t => {
  const { run, calls, output } = setup(t, 'darwin');
  await run('-o', output(), '--source', 'both', '--screen', '1', '--mic', '2');
  await run('-o', output('voice.wav'), '--source', 'mic');
  const [video, voice] = calls.map(call => call.args);
  assert.ok(video.includes('avfoundation') && video.includes('Capture screen 1:2'));
  assert.ok(video.includes('0:v:0') && video.includes('0:a:0'));
  assert.ok(voice.includes('none:default') && !voice.includes('0:v:0'));
  assert.ok(voice.includes('pcm_s16le') && voice.includes('16000'));
  assert.equal(voice[voice.indexOf('-ac') + 1], '1');
});

test('Linux uses local X11 and PulseAudio and permits audio-only capture on Wayland', async t => {
  const { run, calls, output, env } = setup(t, 'linux');
  await run('-o', output(), '--source', 'both');
  const { args } = calls[0];
  assert.ok(args.includes('x11grab') && args.includes(':1.0') && args.includes('pulse'));
  await assert.rejects(run('-o', output('other.mp4'), '--screen', 'remote:1.0'), /local X11/);
  env.XDG_SESSION_TYPE = 'wayland';
  await assert.rejects(run('-o', output('other.mp4')), /Wayland/);
  await run('-o', output('voice.m4a'), '--source', 'mic', '--mic', 'usb-Mic.analog-mono');
  const voice = calls[1].args;
  assert.ok(voice.includes('aac') && voice.includes('usb-Mic.analog-mono') && !voice.includes('x11grab'));
});

test('interrupt requests a graceful stop and preserves a finalized recording', async t => {
  const { run, output, signals, messages } = setup(t, 'linux', ({ child, signals, path }) => {
    child.stdin.once('data', data => {
      assert.equal(String(data), 'q\n');
      child.stdout.write('out_time_us=2000000\nprogress=end\n');
      writeFileSync(path, 'early');
      child.emit('close', 255);
    });
    signals.emit('SIGINT');
  });
  await run('-o', output());
  assert.equal(readFileSync(output(), 'utf8'), 'early');
  assert.match(messages[1], /Stopping/);
  assert.deepEqual(signals.eventNames(), []);
});

test('missing FFmpeg, failed captures and forced stops leave no output or listeners', async t => {
  for (const [behavior, expected] of [
    [({ child }) => child.emit('error', Object.assign(new Error(), { code: 'ENOENT' })), /REPROCAST_FFMPEG/],
    [({ child }) => child.emit('close', 0), /no recording/],
    [({ child, path }) => {
      writeFileSync(path, '');
      truncateSync(path, 50 * 1024 * 1024 + 1);
      child.emit('close', 0);
    }, /exceeded 50 MiB/],
    [({ child, path }) => {
      writeFileSync(path, 'partial');
      child.stderr.write('no device');
      child.emit('close', 1);
    }, /no device/],
    [({ signals }) => { signals.emit('SIGINT'); signals.emit('SIGINT'); }, /interrupted/],
  ]) {
    const { run, output, dir, signals } = setup(t, 'win32', behavior);
    await assert.rejects(run('-o', output()), expected);
    assert.deepEqual(readdirSync(dir), []);
    assert.deepEqual(signals.eventNames(), []);
  }
});

test('a new file created at the target during capture is never overwritten', async t => {
  const { run, output, dir } = setup(t, 'darwin', ({ child, path, dir }) => {
    writeFileSync(path, 'recording');
    writeFileSync(join(dir, 'screen.mp4'), 'keep');
    child.emit('close', 0);
  });
  await assert.rejects(run('-o', output()), { code: 'EEXIST' });
  assert.deepEqual(readdirSync(dir), ['screen.mp4']);
  assert.equal(readFileSync(output(), 'utf8'), 'keep');
});
