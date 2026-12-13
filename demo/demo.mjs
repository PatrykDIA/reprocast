import { icon } from './icons.mjs';
import { toMarkdown } from './report.mjs';
import { demoPack, demoReport } from './sample.mjs';
import { checkReplacement, places, selectFiles, transition } from './interaction.mjs';

const $ = id => document.getElementById(id);
const all = selector => [...document.querySelectorAll(selector)];
const paths = {
  reset:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  message:'M4 3h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-9l-6 5v-5H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm4 5h8m-8 4h5'
};
function addIcon(node) {
  const key = node.dataset.icon;
  const svg = icon(paths[key] ? 'list' : key, key==='play'?15:18);
  if (paths[key]) svg.firstChild.setAttribute('d',paths[key]);
  node.prepend(svg);
}
all('[data-icon]').forEach(addIcon);
function label(button, text) {
  button.replaceChildren(text);
  if (button.dataset.icon) addIcon(button);
}
function make(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
let state = transition(null,'reset'), tab = 'report', toastTimer;
const movie = $('movie');
function notify(text) {
  $('toast').hidden=false;
  $('toast').textContent=text;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{$('toast').hidden=true;},3000);
}
function interact(action) {
  state = transition(state,action);
  const { fixed,saved,result } = state;
  $('count').textContent=saved?'1':'0';
  $('heart').setAttribute('aria-pressed',String(saved));
  $('heart').setAttribute('aria-label',saved?'Unsave destination':'Save destination');
  $('fix').setAttribute('aria-pressed',String(fixed));
  label($('fix'),fixed?'Return to broken version':'Try a simulated fix');
  $('viewTitle').lastChild.textContent=fixed?'Simulated fix':'Sample app';
  $('hint').textContent={
    ready:fixed?'Fix on. Save the place and reload.':'Click the heart to save this place.',
    removed:'Removed. Reload to check the count.',
    saved:'Saved. Now reload the sample app.',
    lost:'Bug reproduced. Your save disappeared.',
    kept:'Passed. Your save survived the reload.',
    empty:'Nothing saved yet. Try the heart first.',
    absent:'The place stayed unsaved after reload.'
  }[result];
  $('controls').dataset.result=result;
  if(action==='reload' && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    $('roam').animate([{opacity:.45},{opacity:1}],{duration:280});
}
function showClip(clip, time) {
  $('live').setAttribute('aria-pressed',String(!clip));
  $('clip').setAttribute('aria-pressed',String(clip));
  $('roam').hidden=$('controls').hidden=clip;
  movie.hidden=$('clipHelp').hidden=!clip;
  $('viewTitle').lastChild.textContent=clip?'Recording':state.fixed?'Simulated fix':'Sample app';
  if (!clip) { movie.pause(); return; }
  if(time!==undefined) movie.currentTime=time;
  movie.play().catch(e=>{if(e.name!=='AbortError')notify('Use the video controls to start playback.');});
}
function reveal(id) {
  if (matchMedia('(max-width: 850px)').matches) $(id).scrollIntoView({block:'nearest'});
}
$('heart').onclick=()=>interact('toggle');
$('reload').onclick=()=>interact('reload');
$('live').onclick=$('back').onclick=()=>showClip(false);
$('clip').onclick=()=>showClip(true);
movie.onerror=()=>{ $('clipHelp').firstElementChild.textContent='Video unavailable. Try the sample app.'; };
for (const b of all('[data-time]')) b.onclick=()=>{
  showClip(true, Number(b.dataset.time));
  reveal('movie');
};
$('fix').onclick=()=>{ showClip(false);interact('fix');reveal('roam');$('heart').focus({preventScroll:true}); };
$('install').onclick=()=>$('guide').showModal();
$('close').onclick=()=>$('guide').close();
$('expected').textContent=demoReport.expected;
$('actual').textContent=demoReport.actual;
$('steps').replaceChildren(...demoReport.steps.map(step=>make('li',step)));
const chosen = new Set();
for (const file of demoPack.files) {
  const detail=make('details','');
  const code=make('pre',file.content);
  code.tabIndex=0;
  detail.append(make('summary',file.path),code);
  detail.open=file.path.endsWith('saved.ts');
  $('files').append(detail);
  const box=make('input','');
  box.type='checkbox';
  box.checked=true;
  box.value=file.path;
  chosen.add(file.path);
  const row=make('label',file.path);
  row.prepend(box);
  $('pick').append(row);
  box.onchange=()=>{ if(box.checked) chosen.add(file.path); else chosen.delete(file.path); renderJSON(); };
}
function renderJSON(){
  $('json').textContent=JSON.stringify(selectFiles(demoPack,chosen),null,2);
}
renderJSON();
function switchTab(key) {
  tab=key;
  for (const b of all('[data-tab]')) {
    const active=b.dataset.tab===key;
    $(b.dataset.tab).hidden=!active;
    b.setAttribute('aria-pressed',String(active));
  }
  const type=tab==='pack'?'JSON':'Markdown';
  label($('copy'),'Copy '+type);
  $('download').title='Download '+type;
  $('download').setAttribute('aria-label','Download '+type);
  $('origin').textContent=tab==='pack'?'Includes selected source text and metadata. No media bytes.':'Prewritten example from the recording. No live AI calls.';
}
for (const b of all('[data-tab]')) b.onclick=()=>switchTab(b.dataset.tab);
$('inspect').onclick=()=>{switchTab('source');$('fix').focus();};
function exportText() {
  return tab==='pack'?$('json').textContent+'\n':toMarkdown(demoReport);
}
$('copy').onclick=async()=>{
  const text=exportText();
  try { await navigator.clipboard.writeText(text); notify('Copied '+(tab==='pack'?'JSON':'Markdown')+' to clipboard.'); }
  catch { $('copyText').value=text;$('manual').showModal();$('copyText').select(); }
};
$('download').onclick=()=>{
  const json=tab==='pack';
  const file=new Blob([exportText()], {type:json?'application/json':'text/markdown;charset=utf-8'});
  const link=make('a','');
  link.href=URL.createObjectURL(file);
  link.download=json?'reprocast.json':'reprocast.md';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
};
let ranReplacement=false;
function compare(stale, run) {
  ranReplacement=run;
  $('stale').setAttribute('aria-pressed',String(stale));
  $('fresh').setAttribute('aria-pressed',String(!stale));
  const result=checkReplacement('braies','misurina',stale);
  $('item').textContent=run?places[result.afterReload[0]]:places.braies;
  $('quantity').textContent=run?(result.countCorrect?'Pass · 1 saved':'Fail · wrong count'):'Ready';
  $('identity').textContent=run?(result.identityCorrect?'Pass · correct place':'Fail · stale place'):'Ready';
  $('quantity').dataset.pass=run?String(result.countCorrect):'';
  $('identity').dataset.pass=run?String(result.identityCorrect):'';
}
$('stale').onclick=()=>compare(true, ranReplacement);
$('fresh').onclick=()=>compare(false, ranReplacement);
$('swap').onclick=()=>compare($('stale').getAttribute('aria-pressed')==='true', true);
$('reset').onclick=()=>{
  compare(true,false);
  interact('reset');showClip(false);
  if(movie.readyState)movie.currentTime=0;
  for(const box of all('#pick input')){box.checked=true;chosen.add(box.value);}
  for(const item of all('#files details'))item.open=item.firstChild.textContent.endsWith('saved.ts');
  renderJSON();switchTab('report');notify('Demo reset.');
};
