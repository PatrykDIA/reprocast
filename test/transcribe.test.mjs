import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, truncateSync, writeFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runTranscribe, transcribe } from '../src/transcribe.mjs';

async function fixture(t, opts = {}) {
  const root = await mkdtemp(join(tmpdir(), 'reprocast-transcribe-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const media = join(root, '-recording & sample.MP4');
  const model = join(root, 'model weights.bin');
  await writeFile(media, 'recording');
  await writeFile(model, 'model');
  const calls = [];
  t.mock.method(childProcess, 'spawn', (command, args, options) => {
    calls.push({ command, args, options });
    const child = new EventEmitter();
    const decode = args.includes('-i');
    if (decode) {
      writeFileSync(args.at(-1), Buffer.alloc(128));
      if (opts.tooLong) truncateSync(args.at(-1), 1201 * 32000);
    } else {
      writeFileSync(args.at(-1) + '.txt', opts.text ?? '  The café menu disappeared.\n');
    }
    queueMicrotask(() => {
      if (opts.missing) child.emit('error', new Error('private diagnostic'));
      child.emit('close', (decode ? opts.decodeExit : opts.whisperExit) ?? 0);
    });
    return child;
  });
  return { media, model, calls, root };
}

test('uses local files, passes each path as one argument and removes intermediate audio and text', async t => {
  const { media, model, calls } = await fixture(t);
  assert.equal(await transcribe(media, { model, language: 'PL' }), 'The café menu disappeared.');
  assert.equal(calls.length, 2);
  const [ffmpeg, whisper] = calls;
  assert.equal(ffmpeg.options.shell, false);
  assert.equal(ffmpeg.options.env.OPENAI_API_KEY, undefined);
  assert.equal(ffmpeg.args[ffmpeg.args.indexOf('-i') + 1], media);
  assert.equal(ffmpeg.args[ffmpeg.args.indexOf('-protocol_whitelist') + 1], 'file');
  assert.ok(ffmpeg.args.includes('16000') && ffmpeg.args.includes('pcm_s16le'));
  assert.equal(whisper.args[whisper.args.indexOf('-f') + 1], ffmpeg.args.at(-1));
  assert.equal(whisper.args[whisper.args.indexOf('-m') + 1], model);
  assert.equal(whisper.args[whisper.args.indexOf('-l') + 1], 'pl');
  assert.equal(existsSync(ffmpeg.options.cwd), false);
});

test('CLI writes a new text file once, refuses overwrite before starting tools and supports stdout', async t => {
  const { media, model, root, calls } = await fixture(t);
  const output = join(root, 'note.txt');
  const stdout = t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  const argv = [media, '--model', model, '--output', output];
  await runTranscribe(argv);
  assert.equal(await readFile(output, 'utf8'), 'The café menu disappeared.\n');
  assert.equal(stdout.mock.callCount(), 0);
  await assert.rejects(runTranscribe(argv), /overwrite/);
  assert.equal(calls.length, 2);
  await runTranscribe([media, '-m', model]);
  assert.equal(stdout.mock.calls[0].arguments[0], 'The café menu disappeared.');
  assert.ok(calls[3].args.includes('auto'));
});

test('validates local inputs and flags before running a child process', async t => {
  const { media, model, calls } = await fixture(t);
  await assert.rejects(transcribe(media, { model: '' }), /REPROCAST_MODEL/);
  await assert.rejects(transcribe('https://example.org/voice.m4a', { model }), /local/);
  await assert.rejects(transcribe(media, { model, language: '--help' }), /language code/);
  await assert.rejects(runTranscribe([media, media]), /one recording/);
  await assert.rejects(runTranscribe([media, '-m', model, '--model', model]), /only once/);
  assert.equal(calls.length, 0);
});

for (const [opts, expected] of [
  [{ missing: true }, /REPROCAST_FFMPEG/],
  [{ decodeExit: 1 }, /audio track/],
  [{ tooLong: true }, /20 minutes/],
  [{ whisperExit: 1 }, /model and language/],
  [{ text: ' ' }, /No speech/],
  [{ text: 'é'.repeat(32769) }, /64 KiB/],
]) {
  test('cleans up and reports ' + expected.source, async t => {
    const { media, model, calls } = await fixture(t, opts);
    await assert.rejects(transcribe(media, { model }), error => {
      assert.match(error.message, expected);
      assert.doesNotMatch(error.message, /private diagnostic/);
      return true;
    });
    assert.equal(existsSync(calls[0].options.cwd), false);
  });
}
