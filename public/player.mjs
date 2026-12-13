import { icon } from './icons.mjs';

const $ = id => document.getElementById(id);
const video = $('video');
const seek = $('seek');
let source;
let duration = 0;

function clock(value) {
  return Math.floor(value / 60) + ':' + String(Math.floor(value) % 60).padStart(2, '0');
}

function update() {
  if (Number.isFinite(video.duration)) duration = video.duration;
  seek.max = duration || 1;
  seek.disabled = !duration;
  seek.value = video.currentTime;
  seek.style.setProperty('--pos', (duration ? 100 * video.currentTime / duration : 0) + '%');
  $('time').textContent = clock(video.currentTime) + ' / ' + (duration ? clock(duration) : '–:––');
}

function playState() {
  $('center').hidden = !video.paused;
  $('play').replaceChildren(icon(video.paused ? 'play' : 'pause'));
  $('play').setAttribute('aria-label', video.paused ? 'Play' : 'Pause');
}

export function showMedia(file, sample = false, length = 0) {
  video.pause();
  video.removeAttribute('src');
  if (source) URL.revokeObjectURL(source);
  source = null;
  duration = sample ? 12 : length;
  $('empty').hidden = !!(file || sample);
  $('filename').hidden = $('player').hidden = !file && !sample;
  $('upload').lastChild.textContent = file || sample ? 'Replace' : 'Upload';
  const audio = file && (file.type.startsWith('audio/') || /\.(wav|mp3|m4a|ogg|weba)$/i.test(file.name));
  $('audio-art').hidden = !audio;
  $('volume').hidden = sample;
  $('name').replaceChildren(icon(audio ? 'mic' : 'film'), sample ? 'save-destination.webm' : file?.name ?? '');
  $('bytes').textContent = sample ? '873 KiB' : file ? (file.size / 1048576).toFixed(2) + ' MiB' : '';
  if (file) video.src = source = URL.createObjectURL(file);
  else if (sample) video.src = '/sample.webm';
  video.load();
  playState();
  update();
}

export function jump(seconds) {
  video.pause();
  video.currentTime = seconds;
  $('player').scrollIntoView({ block: 'nearest' });
}

export function initPlayer(notify) {
  for (const event of ['timeupdate','durationchange','loadedmetadata']) video.addEventListener(event, update);
  video.onplay = video.onpause = playState;
  video.onerror = () => notify('Preview unavailable. Try a browser-compatible MP4, WebM or WAV.');
  seek.oninput = () => { video.currentTime = Number(seek.value); };
  $('play').onclick = $('center').onclick = video.onclick = async () => {
    if (!video.paused) return video.pause();
    try { await video.play(); } catch { notify('Unable to play this recording. Check the file format.'); }
  };
  $('volume').onclick = () => {
    video.muted = !video.muted;
    $('volume').replaceChildren(icon(video.muted ? 'muted' : 'volume'));
    $('volume').setAttribute('aria-label', video.muted ? 'Unmute' : 'Mute');
  };
  $('full').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await $('player').requestFullscreen();
    } catch { notify('Fullscreen is unavailable in this browser.'); }
  };
}

// Screen capture includes shared tab or system sound if available and selected.
// Microphone access is only requested in the separate audio mode.
export async function record(screen, done, notify) {
  let stream, recorder, timer;
  const stop = $('stop');
  const release = () => {
    clearInterval(timer);
    stream?.getTracks().forEach(track => track.stop());
    stop.hidden = true;
    $('empty').querySelector('.actions').hidden = false;
  };
  try {
    stream = screen ? await navigator.mediaDevices.getDisplayMedia({video:true, audio:true})
      : await navigator.mediaDevices.getUserMedia({audio:true});
    const choices = screen ? ['video/webm','video/mp4'] : ['audio/webm','audio/mp4','audio/ogg'];
    const mimeType = choices.find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error('Unsupported format');
    recorder = new MediaRecorder(stream, { mimeType });
    const chunks = [];
    let size = 0, failed = false;
    const start = performance.now();
    const finish = () => { if (recorder.state === 'recording') recorder.stop(); };
    (screen ? stream.getVideoTracks() : stream.getAudioTracks())[0].onended = finish;
    recorder.ondataavailable = e => {
      chunks.push(e.data);
      size += e.data.size;
      if (size >= 48 * 1048576) finish();
    };
    recorder.onerror = () => { failed = true; release(); };
    recorder.onstop = () => {
      release();
      const ext = {'video/webm':'webm','video/mp4':'mp4','audio/webm':'weba','audio/mp4':'m4a','audio/ogg':'ogg'}[mimeType];
      const file = new File(chunks, 'capture.' + ext, { type: mimeType });
      done(failed ? null : file, (performance.now() - start) / 1000);
    };
    stop.onclick = finish;
    stop.hidden = false;
    $('empty').querySelector('.actions').hidden = true;
    stop.textContent = 'Stop recording · 0:00';
    timer = setInterval(() => {
      const elapsed = (performance.now() - start) / 1000;
      stop.textContent = 'Stop recording · ' + clock(elapsed);
      if (elapsed >= 1199) finish();
    }, 500);
    recorder.start(500);
  } catch {
    release();
    done(null);
    notify('Recording cancelled or unsupported. Check browser permissions or upload a file.');
  }
}
