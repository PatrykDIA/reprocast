import { execFile } from 'node:child_process';
import { lstat, open, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

export const MAX_FILES = 24;
export const MAX_FILE_BYTES = 64 * 1024;
export const MAX_CONTEXT_BYTES = 256 * 1024;

const run = promisify(execFile);
const extensions = new Set((
  'js jsx mjs cjs ts tsx mts cts vue svelte astro html htm css scss sass less ' +
  'py pyi rb php go rs java kt kts swift m mm c h cpp hpp cc cs fs dart lua ' +
  'scala clj ex exs erl hs r jl pl zig sql graphql gql proto sh bash zsh ps1 ' +
  'md mdx rst txt json jsonc toml yml yaml xml ini gradle csproj'
).split(' '));
const skipDir = /^(?:node_modules|vendor|dist|build|coverage|target|out|__pycache__|venv|generated)$/i;
const sensitive = /(?:^|[._-])(?:secrets?|credentials?|passwords?|tokens?|api[-_]?keys?|private[-_]?keys?|id_rsa|id_ed25519|service[-_]?account|firebase-adminsdk|kubeconfig|env)(?:[._-]|$)/i;
const generated = /^(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|composer\.lock|yarn\.lock)$|\.(?:min|bundle|generated|lock)\./i;

// Use the same portable, relative path rules for git, CLI arguments and browser files.
function contextPath(input) {
  if (typeof input !== 'string' || input.length > 512) return null;
  const path = input.replaceAll('\\', '/').replace(/^\.\//, '');
  const parts = path.split('/');
  if (parts.length > 24 || parts.some(part =>
    !part || part.startsWith('.') || /[. ]$|[<>:"|?*\x00-\x1f\x7f\ufffd]/.test(part) ||
    /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part) || skipDir.test(part) || sensitive.test(part)
  )) return null;
  const name = parts.at(-1);
  if (generated.test(name)) return null;
  if (/^(?:README|Makefile|Dockerfile|Gemfile|go\.mod)$/i.test(name)) return path;
  return name.includes('.') && extensions.has(name.split('.').at(-1).toLowerCase()) ? path : null;
}

// Best effort only. Callers should review the exact context before sending.
function redact(text) {
  return text
    .replace(/(\b(?:Bearer|Basic)\s+)[\w.+/=~-]+/gi, '$1[REDACTED]')
    .replace(/\b(?:sk-[\w-]{16,}|gh[pousr]_[\w]{20,}|github_pat_[\w]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|xox[baprs]-[\w-]{10,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/g, '[REDACTED]')
    .replace(/(\b[\w+.-]{1,32}:\/\/)[^\s/@:"']+:[^\s/@"']+@/g, '$1[REDACTED]@')
    .replace(/((?:api[-_]?key|access[-_]?key(?:[-_]?id)?|secret|password|passwd|token|authorization|cookie)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;}]+)/gi, '$1[REDACTED]');
}

function prepareFile(file) {
  const path = contextPath(file?.path);
  if (!path) throw new Error('Choose a supported source or text file with a safe, non-sensitive relative path.');
  const text = file.content;
  if (typeof text !== 'string' || !text.trim() || /[\x00-\x08\x0b\x0e-\x1f\ufffd]/.test(text)) {
    throw new Error(`${path} must be non-empty UTF-8 text.`);
  }
  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i.test(text)) {
    throw new Error(`Remove private key material from ${path}.`);
  }
  if (Buffer.byteLength(text) > MAX_FILE_BYTES) throw new Error(`${path} exceeds 64 KiB.`);
  const content = redact(text);
  if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new Error(`${path} exceeds 64 KiB after redaction.`);
  return { path, content };
}

function checkCount(files) {
  if (!Array.isArray(files) || files.length > MAX_FILES) throw new Error(`Provide up to ${MAX_FILES} context files.`);
}

export function prepareContext(files) {
  checkCount(files);
  const seen = new Set();
  let bytes = 0;
  return files.map(file => {
    const prepared = prepareFile(file);
    const id = prepared.path.toLowerCase();
    if (seen.has(id)) throw new Error(`Duplicate context path: ${prepared.path}.`);
    seen.add(id);
    bytes += Buffer.byteLength(prepared.content);
    if (bytes > MAX_CONTEXT_BYTES) throw new Error('Context exceeds 256 KiB. Select fewer files.');
    return prepared;
  });
}

async function readSource(root, input) {
  const path = contextPath(input);
  if (!path) throw new Error('Choose a supported source or text file with a safe, non-sensitive relative path.');
  let target = root;
  let stat;
  for (const part of path.split('/')) {
    target = join(target, part);
    stat = await lstat(target).catch(() => null);
    if (!stat || stat.isSymbolicLink()) throw new Error(`Missing or linked context path: ${path}.`);
  }
  if (!stat.isFile() || stat.size > MAX_FILE_BYTES) throw new Error(`${path} must be a regular file up to 64 KiB.`);
  const handle = await open(target, 'r');
  try {
    const current = await handle.stat();
    if (stat.dev !== current.dev || stat.ino !== current.ino) throw new Error(`${path} changed while reading.`);
    const data = Buffer.alloc(stat.size);
    const { bytesRead } = await handle.read(data);
    if (bytesRead !== stat.size) throw new Error(`Incomplete read of ${path}.`);
    return { path, content: data.toString('utf8') };
  } finally {
    await handle.close();
  }
}

function priority(path) {
  if (/^(?:README(?:\.md)?|package\.json|pyproject\.toml|Cargo\.toml|go\.mod)$/i.test(path)) return 0;
  if (/^(?:src|app|lib|pages|server|web)\//.test(path)) return 1;
  return 2;
}

async function trackedFiles(root) {
  async function list(...args) {
    const { stdout } = await run('git', ['ls-files', '-z', '--cached', '--deduplicate', ...args], {
      cwd: root, timeout: 10_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true
    });
    return stdout.split('\0');
  }
  try {
    // A tracked file that was subsequently added to .gitignore is still in the index.
    const ignored = new Set(await list('--ignored', '--exclude-standard'));
    return (await list()).filter(path => !ignored.has(path) && contextPath(path) === path)
      .sort((a, b) => priority(a) - priority(b) || a.length - b.length || a.localeCompare(b));
  } catch {
    throw new Error('Could not list tracked files. Choose a Git repository or specify individual context files.');
  }
}

export async function collectContext(root, paths = []) {
  checkCount(paths);
  if (typeof root !== 'string' || !root.trim()) throw new Error('Choose a repository directory.');
  const dir = resolve(root);
  const stat = await lstat(dir).catch(() => null);
  if (!stat?.isDirectory()) throw new Error('Choose an existing, non-linked repository directory.');
  const base = await realpath(dir);
  if (paths.length) return prepareContext(await Promise.all(paths.map(path => readSource(base, path))));

  const selected = [];
  let remaining = MAX_CONTEXT_BYTES;
  for (const path of (await trackedFiles(base)).slice(0, 512)) {
    if (selected.length === MAX_FILES || !remaining) break;
    try {
      const file = prepareFile(await readSource(base, path));
      const bytes = Buffer.byteLength(file.content);
      if (bytes > remaining || selected.some(f => f.path.toLowerCase() === path.toLowerCase())) continue;
      selected.push(file);
      remaining -= bytes;
    } catch {
      // Skip missing files, links and unsuitable content only in automatic mode.
    }
  }
  if (!selected.length) throw new Error('No eligible tracked files. Choose individual source files or omit the repository.');
  return selected;
}
