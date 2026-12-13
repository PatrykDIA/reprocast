import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/openai.mjs';
import { reportSchema } from '../src/report.mjs';

const files = [{ path: 'src/save.js', content: 'function save() { return false }' }];
const report = {
  title: 'Changes disappear after saving', severity: 'high',
  summary: 'Saving a document discards edits.',
  steps: ['Edit a document.', 'Click Save.'], expected: 'Edits persist.', actual: 'Edits vanish.',
  evidence: ['The reporter says changes vanished.'], files: ['src/save.js'],
  fix: 'Handle failure before clearing changes.', tests: ['Save an edit and reopen it.'], questions: [],
};
const video = { type: 'video/mp4', name: 'private.mp4', data: Buffer.from('video') };
const read = { type: 'video_read_call_output', status: 'completed', output: { frames: [{ timestamp_seconds: 1 }] } };
const message = {
  type: 'message', phase: 'final_answer', content: [{ type: 'output_text', text: JSON.stringify(report) }],
};
const base = { apiKey: 'test-key', notes: 'Edits vanish', files };

function mock(...responses) {
  const calls = [];
  async function fetchImpl(url, options) {
    calls.push({ url, ...options });
    const next = responses.shift();
    return typeof next === 'function' ? next(options) : Response.json(next);
  }
  return { fetchImpl, calls };
}

test('notes and source stay in a user message and generated file paths are restricted', async () => {
  const extra = { ...report, files: ['src/save.js', 'missing.js', 'src/save.js'] };
  const { fetchImpl, calls } = mock({
    status: 'completed',
    output: [
      { type: 'message', phase: 'commentary', content: [{ type: 'output_text', text: 'Working' }] },
      { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(extra) }] },
    ],
  });
  assert.deepEqual(await analyze({ ...base, mode: 'fix', fetchImpl }), report);
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.equal(call.url, 'https://api.openai.com/v1/responses');
  assert.equal(call.headers.Authorization, 'Bearer test-key');
  assert.equal(call.redirect, 'error');
  const body = JSON.parse(call.body);
  assert.equal(body.model, 'gpt-6.3-astra');
  assert.equal(body.store, false);
  assert.equal(body.tools, undefined);
  assert.deepEqual(body.text.format, { name: 'bug_report', type: 'json_schema', strict: true, schema: reportSchema });
  assert.equal(body.input[0].role, 'developer');
  assert.match(body.input[0].content, /code snippet/);
  assert.doesNotMatch(body.input[0].content, /Edits vanish|src\/save/);
  assert.equal(body.input[1].role, 'user');
  assert.deepEqual(JSON.parse(body.input[1].content[0].text), { notes: base.notes, files });
});

test('small audio is passed directly with its correct MIME type', async () => {
  const media = { type: 'audio/webm', data: Buffer.from('voice'), name: 'name.weba' };
  const { fetchImpl, calls } = mock({ status: 'completed', output: [message] });
  assert.deepEqual(await analyze({ ...base, media, fetchImpl }), report);
  assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0].body);
  assert.deepEqual(body.input[1].content[0], { type: 'input_audio', audio_url: 'data:audio/webm;base64,dm9pY2U=' });
  assert.equal(body.tools, undefined);
});

test('issue and fix prompts suggest item identity checks without adding hypothetical evidence', async () => {
  const notes = 'My bookmarks reset after I refresh.';
  for (const mode of ['issue', 'fix']) {
    const { fetchImpl, calls } = mock({ status: 'completed', output: [message] });
    const result = await analyze({ ...base, notes, mode, files: [], fetchImpl });
    const { input, text } = JSON.parse(calls[0].body);
    assert.match(input[0].content, /When a collection should persist, check item identity after reload/);
    assert.match(input[0].content, /count unchanged.*replacement is present and the original is absent/);
    assert.match(input[0].content, /hypothetical cases in tests and out of the observed evidence/);
    assert.deepEqual(JSON.parse(input[1].content[0].text), { notes, files: [] });
    assert.deepEqual(text.format.schema, reportSchema);
    assert.deepEqual(result.evidence, report.evidence);
  }
});

test('large audio uses an uploaded file and cleanup failure preserves the report', async () => {
  const media = { type: 'audio/webm', name: 'private.weba', data: Buffer.alloc(38 * 1024 * 1024) };
  const { fetchImpl, calls } = mock(
    { id: 'file-123' }, { status: 'completed', output: [message] }, () => { throw new Error('network'); },
  );
  assert.deepEqual(await analyze({ ...base, media, fetchImpl }), report);
  assert.equal(calls[0].body.get('file').name, 'recording.webm');
  const body = JSON.parse(calls[1].body);
  assert.deepEqual(body.input[1].content[0], { type: 'input_audio', file_id: 'file-123' });
  assert.equal(body.tools, undefined);
  assert.equal(calls[2].method, 'DELETE');
});

test('video uses a short-lived upload, matching hosted tool and immediate deletion', async () => {
  const { fetchImpl, calls } = mock({ id: 'file-123' }, { status: 'completed', output: [read, message] }, {});
  assert.deepEqual(await analyze({ ...base, media: video, fetchImpl }), report);
  assert.deepEqual(calls.map(c => [c.method, c.url]), [
    ['POST', 'https://api.openai.com/v1/files'],
    ['POST', 'https://api.openai.com/v1/responses'],
    ['DELETE', 'https://api.openai.com/v1/files/file-123'],
  ]);
  const form = calls[0].body;
  assert.equal(form.get('purpose'), 'user_data');
  assert.equal(form.get('expires_after[anchor]'), 'created_at');
  assert.equal(form.get('expires_after[seconds]'), '3600');
  assert.equal(form.get('file').name, 'recording.mp4');
  assert.equal(await form.get('file').text(), 'video');
  const body = JSON.parse(calls[1].body);
  assert.deepEqual(body.tools, [{ type: 'video_read', execution: 'server' }]);
  assert.deepEqual(body.input[1].content[0], { type: 'input_video_reference', execution: 'server', file_id: 'file-123' });
});

test('cancelling analysis still deletes the uploaded video with a fresh signal', async () => {
  const controller = new AbortController();
  const { fetchImpl, calls } = mock({ id: 'file-123' }, ({ signal }) => {
    controller.abort();
    signal.throwIfAborted();
  }, {});
  await assert.rejects(analyze({ ...base, media: video, signal: controller.signal, fetchImpl }), /cancelled/);
  assert.equal(calls[2].method, 'DELETE');
  assert.equal(calls[2].signal.aborted, false);
});

test('decoder errors cannot masquerade as successful video analysis', async () => {
  const { fetchImpl, calls } = mock({ id: 'file-123' }, {
    status: 'completed', output: [{ ...read, output: 'Unsupported codec' }, message],
  }, {});
  await assert.rejects(analyze({ ...base, media: video, fetchImpl }), /inspect the video/);
  assert.equal(calls[2].method, 'DELETE');
});

test('errors, incomplete responses, refusals and invalid reports never reveal raw provider data', async () => {
  const secret = 'sensitive input';
  for (const [result, expected] of [
    [() => Response.json({ error: { message: secret } }, { status: 401 }), /API key/],
    [() => { throw new Error(secret); }, /reach OpenAI/],
    [{ status: 'incomplete', output: [message] }, /incomplete/],
    [{ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: secret }] }] }, /declined/],
    [{ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: secret }] }] }, /invalid report/],
    [{ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{}' }] }] }, /invalid report/],
  ]) {
    await assert.rejects(analyze({ ...base, fetchImpl: mock(result).fetchImpl }), error => {
      assert.match(error.message, expected);
      assert.ok(!error.message.includes(secret));
      return true;
    });
  }
});
