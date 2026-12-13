import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { prepareContext } from './context.mjs';
import { MAX_MEDIA_BYTES, triage } from './triage.mjs';

const assets = new Map([
  ['/', '../public/index.html'],
  ['/report.mjs', './report.mjs'],
  ['/demo.mjs', './demo.mjs'],
  ...['styles.css', 'app.mjs', 'player.mjs', 'icons.mjs', 'report-view.mjs', 'logo.svg', 'sample.webm']
    .map(name => ['/' + name, '../public/' + name]),
]);
const types = {
  html: 'text/html; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', svg: 'image/svg+xml', webm: 'video/webm',
};
const csp = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob:", "media-src 'self' blob:", "connect-src 'self'",
  "font-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');
const maxJson = 1024 * 1024;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

async function serveAsset(req, res, path) {
  const url = new URL(path, import.meta.url);
  const { size } = await stat(url);
  res.setHeader('Accept-Ranges', 'bytes');
  let start = 0, end = size - 1;
  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(range);
    if (match?.[1]) {
      start = Number(match[1]);
      if (match[2]) end = Math.min(end, Number(match[2]));
    } else if (match?.[2]) {
      start = Math.max(0, size - Number(match[2]));
    } else {
      start = size;
    }
    if (start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  res.writeHead(range ? 206 : 200, {
    'Content-Type': types[path.split('.').at(-1)], 'Content-Length': end - start + 1,
  });
  if (req.method === 'HEAD' || !size) return res.end();
  await pipeline(createReadStream(url, { start, end }), res);
}

async function readBody(req, limit) {
  const oversized = new RequestError(413, 'Request too large. Reduce the recording or context size.');
  const declared = Number(req.headers['content-length']);
  // Drain modest overages without retaining data. Closing a Windows socket
  // while the client is still writing can discard the HTTP 413 response.
  const drainLimit = limit + 1024 * 1024;
  if (declared > drainLimit) throw oversized;
  let size = 0;
  const chunks = [];
  // Keep the socket open long enough to return a 413 on oversized chunked bodies.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > drainLimit) throw oversized;
    if (size <= limit && !(declared > limit)) chunks.push(chunk);
  }
  if (size > limit || declared > limit) throw oversized;
  return Buffer.concat(chunks, size);
}

function parseObject(text) {
  try {
    const value = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* Keep invalid user data out of parser errors. */ }
  throw new RequestError(400, 'Provide a valid JSON object.');
}

async function readSubmission(req) {
  const body = await readBody(req, MAX_MEDIA_BYTES + maxJson + 16 * 1024);
  let form;
  try {
    const headers = { 'Content-Type': req.headers['content-type'] };
    form = await new Response(body, { headers }).formData();
  } catch {
    throw new RequestError(400, 'Invalid multipart upload.');
  }
  const text = form.get('input');
  const file = form.get('media');
  if (typeof text !== 'string' || (file !== null && !(file instanceof File)) ||
      [...form.keys()].length !== (file ? 2 : 1)) {
    throw new RequestError(400, 'Provide one input field and at most one recording.');
  }
  if (Buffer.byteLength(text) > maxJson || file?.size > MAX_MEDIA_BYTES) {
    throw new RequestError(413, 'Use a recording up to 50 MiB and reduce large context files.');
  }
  const { notes, files, mode } = parseObject(text);
  const media = file && { name: file.name, type: file.type, data: Buffer.from(await file.arrayBuffer()) };
  return { notes, files, mode, media };
}

async function submit(req, res, path, options) {
  const context = path === '/api/context';
  const expected = context ? 'application/json' : 'multipart/form-data';
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== expected) {
    throw new RequestError(415, `Expected ${expected}.`);
  }
  if (context) {
    const input = parseObject((await readBody(req, maxJson)).toString('utf8'));
    try {
      return json(res, 200, { files: prepareContext(input.files) });
    } catch (error) {
      throw new RequestError(400, error.message);
    }
  }
  if (!options.apiKey) throw new RequestError(503, 'Set OPENAI_API_KEY and restart Reprocast to analyze a recording.');
  const controller = new AbortController();
  res.once('close', () => { if (!res.writableFinished) controller.abort(); });
  const input = await readSubmission(req);
  if (controller.signal.aborted) return;
  try {
    const report = await triage(input, { ...options, signal: controller.signal });
    if (!res.destroyed) json(res, 200, { report });
  } catch (error) {
    throw new RequestError(error.code === 'PROVIDER_ERROR' ? 502 : 400, error.message);
  }
}

export async function startServer({ port = 4317, apiKey = process.env.OPENAI_API_KEY, fetchImpl = globalThis.fetch } = {}) {
  const options = { apiKey: apiKey?.trim(), fetchImpl };
  const active = new Set();
  const server = createServer({ requestTimeout: 60_000, headersTimeout: 15_000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const path = req.url.split('?')[0];
    const { host, origin } = req.headers;
    const localPort = req.socket.localPort;
    try {
      const suffix = localPort === 80 ? '' : ':' + localPort;
      if (host !== '127.0.0.1' + suffix && host !== 'localhost' + suffix) {
        throw new RequestError(403, 'Use the local Reprocast URL.');
      }
      if (path !== '/api/context' && path !== '/api/triage') {
        if (!assets.has(path) && path !== '/api/status') throw new RequestError(404, 'Not found.');
        if (!['GET', 'HEAD'].includes(req.method)) throw new RequestError(405, 'Expected GET.');
        if (path === '/api/status') return json(res, 200, { configured: Boolean(options.apiKey) });
        return await serveAsset(req, res, assets.get(path));
      }
      if (req.method !== 'POST') throw new RequestError(405, 'Expected POST.');
      if (req.headers['x-repro'] !== '1' || (origin !== undefined && origin !== `http://${host}`)) {
        throw new RequestError(403, 'Submit from this Reprocast window.');
      }
      // One analysis at a time per server. Context previews stay available during a run.
      if (active.has(path)) throw new RequestError(429, 'A request is already in progress. Try again shortly.');
      active.add(path);
      try {
        await submit(req, res, path, options);
      } finally {
        active.delete(path);
      }
    } catch (error) {
      if (res.destroyed || res.headersSent) return;
      if (!req.complete) res.setHeader('Connection', 'close');
      if (error instanceof RequestError) return json(res, error.status, { error: error.message });
      json(res, 500, { error: 'Reprocast could not complete the request.' });
    }
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return server;
}
