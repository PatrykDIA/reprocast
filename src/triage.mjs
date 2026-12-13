import { extname } from 'node:path';
import { prepareContext } from './context.mjs';
import { analyze } from './openai.mjs';

export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
const types = new Map([
  ['.mp4', 'video/mp4'], ['.mov', 'video/quicktime'], ['.webm', 'video/webm'],
  ['.mp3', 'audio/mpeg'], ['.wav', 'audio/wav'], ['.m4a', 'audio/mp4'],
  ['.ogg', 'audio/ogg'], ['.weba', 'audio/webm'],
]);

export function mediaType(name, type) {
  const ext = extname(name).toLowerCase();
  if (!types.has(ext)) throw new Error('Unsupported recording. Use MP4, MOV, WebM, WAV, MP3, M4A, OGG or WEBA.');
  return ext === '.webm' && type?.startsWith('audio/') ? 'audio/webm' : types.get(ext);
}

function normalizeMedia({ data, name, type }) {
  if (typeof name !== 'string' || !Buffer.isBuffer(data) || !data.length) {
    throw new Error('Provide a non-empty recording.');
  }
  if (data.length > MAX_MEDIA_BYTES) throw new Error('Recordings must be 50 MiB or smaller.');
  return { name, type: mediaType(name, type), data };
}

export function prepareInput({ media = null, files = [], notes = '', mode = 'issue' }) {
  if (typeof notes !== 'string' || notes.length > 12000) throw new Error('Use up to 12,000 characters of notes.');
  if (!media && !notes.trim()) throw new Error('Add a recording or describe the bug in the notes.');
  if (!['issue', 'fix'].includes(mode)) throw new Error('Choose issue or fix mode.');
  return { media: media ? normalizeMedia(media) : null, files: prepareContext(files), notes: notes.trim(), mode };
}

export async function triage(input, { apiKey = process.env.OPENAI_API_KEY, signal, fetchImpl } = {}) {
  const prepared = prepareInput(input);
  try {
    return await analyze({ ...prepared, apiKey, signal, fetchImpl });
  } catch (error) {
    error.code = 'PROVIDER_ERROR';
    throw error;
  }
}
