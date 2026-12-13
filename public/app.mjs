import { demoFiles, demoNotes, demoReport } from './demo.mjs';
import { toMarkdown } from './report.mjs';
import { icon, button, element } from './icons.mjs';
import { renderReport } from './report-view.mjs';
import { initPlayer, showMedia, record } from './player.mjs';

const $ = id => document.getElementById(id);
for (const node of document.querySelectorAll('[data-icon]')) node.prepend(icon(node.dataset.icon));
const dialog = $('dialog');
const content = $('content');
const history = [];
let media, files, report, sample, tab, configured, request, timer, busy = false;

function notify(text) {
  clearTimeout(timer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  timer = setTimeout(() => $('toast').hidden = true, 4800);
}

function option(text, action, cls = '') {
  const btn = element('button', cls, text);
  btn.onclick = () => { dialog.close(); action(); };
  return btn;
}

function modal(title, ...items) {
  $('modal-title').textContent = title;
  $('modal-body').replaceChildren(...items.map(item => typeof item === 'string' ? element('p','',item) : item));
  if (!dialog.open) dialog.showModal();
}

function placeholder(title, message, action) {
  const node = element('div','placeholder');
  node.append(icon('file'),element('h3','',title),element('p','',message));
  if (action) node.append(action);
  content.replaceChildren(node);
}

function render() {
  $('copy').disabled = $('export').disabled = !report;
  $('tabs').hidden = !report;
  for (const node of document.querySelectorAll('[data-tab]')) {
    const selected = tab === node.dataset.tab;
    node.classList.toggle('selected', selected);
    node.setAttribute('aria-pressed', selected);
  }
  if (report) renderReport(content, report, tab, Boolean(sample || media));
  else placeholder('Your draft will appear here', 'Add a recording or notes and choose Generate report.',
    option('Load example', () => reset(true)));
}

function listFiles() {
  $('context').replaceChildren();
  if (!files.length) $('context').append(element('p','','Add relevant source files or continue without code.'));
  for (const file of files) {
    const chip = element('div','chip');
    const preview = button('code','Preview ' + file.path, () => modal(file.path,element('pre','',file.content)));
    preview.append(file.path.split('/').pop());
    chip.append(preview);
    if (!sample) chip.append(button('close','Remove ' + file.path, () => {
      files = files.filter(item => item !== file);
      listFiles();
      changed();
    }));
    $('context').append(chip);
  }
}

function changed() {
  if (report) {
    report = null;
    render();
  }
}

function reset(example = false) {
  if (busy) return;
  sample = example;
  media = null;
  files = sample ? demoFiles : [];
  report = sample ? demoReport : null;
  tab = 'overview';
  $('mode').value = sample ? 'fix' : 'issue';
  $('sample').hidden = !sample;
  $('notes').value = sample ? demoNotes : '';
  $('notes').readOnly = sample;
  $('add').hidden = sample;
  $('mode').hidden = sample;
  $('run').replaceChildren(icon(sample ? 'plus' : 'spark'), sample ? 'Analyze your own recording' : 'Generate report');
  $('privacy').textContent = sample ? 'Offline example · No data sent' : 'Live analysis sends these inputs to OpenAI. ';
  if (!sample) $('privacy').append(option('API settings', settings, 'plain accent'));
  showMedia(media,sample);
  listFiles();
  render();
}

function setBusy(value) {
  busy = value;
  for (const id of ['reset','upload','add','remove','notes','run','mode','browse','mic','screen','history']) {
    $(id).disabled = value;
  }
  for (const btn of document.querySelectorAll('#context button, .placeholder button')) btn.disabled = value;
}

async function post(url, body, signal) {
  const headers = { 'X-Repro':'1' };
  if (typeof body === 'string') headers['Content-Type'] = 'application/json';
  const response = await fetch(url, { method:'POST', headers, body, signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed. Please try again.');
  return data;
}

async function status() {
  const res = await fetch('/api/status');
  if (!res.ok) throw new Error('Cannot reach the local server. Restart Reprocast.');
  configured = (await res.json()).configured;
}

function settings() {
  modal('API settings',
    configured ? 'An API key is configured. Live requests use GPT-6.3 Astra.' :
      'Live analysis needs an OpenAI API key. The example works offline.',
    'To configure the key, copy .env.example to .env in the project folder. Fill in OPENAI_API_KEY locally and restart the server with this command.',
    element('pre','','node --env-file=.env bin/repro.mjs serve'),
    'Only send recordings and code you have permission to share. Live requests may incur API charges. Video and large audio uploads are scheduled to expire after one hour. Reprocast also requests deletion when analysis finishes.');
}

async function generate() {
  setBusy(true);
  request = new AbortController();
  report = null;
  render();
  placeholder('Analyzing your evidence…','This can take a few minutes.',
    option('Cancel analysis', () => request.abort()));
  if (matchMedia('(max-width: 820px)').matches) content.scrollIntoView({block:'center'});
  try {
    const body = new FormData();
    body.set('input', JSON.stringify({ notes:$('notes').value, files, mode:$('mode').value }));
    if (media) body.set('media',media);
    const data = await post('/api/triage',body,request.signal);
    report = data.report;
    history.unshift(report);
    if (history.length > 20) history.pop();
    tab = 'overview';
    render();
  } catch (error) {
    if (request.signal.aborted) render();
    else placeholder('Analysis failed', error.message, option('Review API settings', settings));
  } finally {
    request = null;
    setBusy(false);
  }
}

$('run').onclick = async () => {
  if (sample) return reset();
  if (!media && !$('notes').value.trim()) return notify('Add a recording or enter notes first.');
  try { await status(); } catch (error) { return notify(error.message); }
  if (!configured) return settings();
  const names = files.map(file => file.path);
  modal('Send to OpenAI?',
    'Review the selected inputs before analysis. This uses your API credits.',
    element('pre','',[media?.name, $('notes').value.trim() && 'Additional notes', ...names].filter(Boolean).join('\n')),
    'Recordings and notes are sent as provided. Source files have basic secret masking. Check for sensitive information before continuing.',
    option('Analyze with GPT-6.3 Astra',generate,'primary'));
};

function attach(file, duration = 0) {
  if (!file?.size || file.size > 50 * 1048576) return notify('Choose a non-empty recording up to 50 MiB.');
  if (!/\.(mp4|mov|webm|wav|m4a|mp3|weba|ogg)$/i.test(file.name)) return notify('Use MP4, MOV, WebM, WAV, MP3, M4A, WEBA or OGG.');
  if (sample) reset();
  media = file;
  showMedia(file,false,duration);
  changed();
}

$('upload').onclick = $('browse').onclick = () => $('media').click();
$('media').onchange = event => {
  if (event.target.files.length) attach(event.target.files[0]);
  event.target.value = '';
};
$('remove').onclick = () => {
  if (sample) return reset();
  media = null;
  showMedia(null);
  changed();
};
const area = $('media-area');
area.ondragover = event => { event.preventDefault(); if (!busy) area.classList.add('dragging'); };
area.ondragleave = () => area.classList.remove('dragging');
area.ondrop = event => {
  event.preventDefault();
  area.classList.remove('dragging');
  if (busy) return;
  if (event.dataTransfer.files.length !== 1) return notify('Drop one recording at a time.');
  attach(event.dataTransfer.files[0]);
};
for (const id of ['screen','mic']) $(id).onclick = () => {
  setBusy(true);
  record(id === 'screen', (file, duration) => {
    setBusy(false);
    if (file) attach(file,duration);
    else notify('No recording saved.');
  }, notify);
};

$('add').onclick = () => $('files').click();
$('files').onchange = async event => {
  const picked = Array.from(event.target.files);
  event.target.value = '';
  if (!picked.length) return;
  if (files.length + picked.length > 24 || picked.some(file => file.size > 65536)) {
    return notify('Choose up to 24 source files of at most 64 KiB each.');
  }
  setBusy(true);
  try {
    const items = await Promise.all(picked.map(async file => ({path:file.name,content:await file.text()})));
    const data = await post('/api/context', JSON.stringify({files:[...files,...items]}));
    files = data.files;
    listFiles();
    changed();
  } catch (error) { notify(error.message); }
  finally { setBusy(false); }
};
$('notes').oninput = $('mode').onchange = changed;
$('reset').onclick = () => {
  if (!sample && (media || files.length || $('notes').value)) {
    modal('Start a new triage?', 'Clear this recording, context and notes? Generated drafts stay in this tab’s history.',
      option('Start new triage', () => reset(), 'primary'));
  } else reset();
};
for (const btn of document.querySelectorAll('[data-tab]')) {
  btn.onclick = () => { tab = btn.dataset.tab; render(); };
}

function download(value, json) {
  const body = json ? JSON.stringify(value, null, 2) : toMarkdown(value);
  const url = URL.createObjectURL(new Blob([body], {type:json ? 'application/json' : 'text/markdown'}));
  const link = element('a');
  link.download = 'reprocast-issue.' + (json ? 'json':'md');
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),30000);
}
$('export').onclick = () => modal('Download draft',
  option('Markdown (.md)', () => download(report,false)), option('JSON (.json)', () => download(report,true)));
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(toMarkdown(report)); notify('Markdown copied'); }
  catch { modal('Copy the Markdown manually',element('pre','',toMarkdown(report))); }
};
$('history').onclick = () => modal('History',
  'The last 20 live drafts are kept in memory until this tab closes or reloads. Recordings are excluded.',
  ...(history.length ? history.map(item => option(item.title, () => modal('Saved draft',
    element('pre','',toMarkdown(item)),option('Download Markdown', () => download(item,false)),
    option('Download JSON', () => download(item,true))))) : ['No live drafts yet.']),
  ...(history.length ? [option('Clear history', () => { history.length = 0; })] : []));
$('guide').onclick = () => modal('CLI guide',
  'Run these commands from the project folder with Node.js 22.13 or later.',
  element('pre','','node bin/repro.mjs demo\nnode bin/repro.mjs --help'),
  'Create a local snapshot for a coding agent. Review bug.json before connecting the MCP server.',
  element('pre','','node bin/repro.mjs pack --notes "The count resets" -o bug.json\nnode bin/repro.mjs mcp --input bug.json'),
  'Preview exactly which source files would be included.',
  element('pre','','node bin/repro.mjs capture.mp4 --repo . --file src/app.js --dry-run'),
  'After setting your API key in .env, generate a fix proposal and save the Markdown.',
  element('pre','','node --env-file=.env bin/repro.mjs capture.mp4 --repo . --file src/app.js --mode fix --output issue.md'));
$('settings').onclick = async () => {
  try { await status(); settings(); } catch (error) { notify(error.message); }
};
$('dismiss').onclick = () => dialog.close();
dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
initPlayer(notify);
reset(true);
