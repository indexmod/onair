import {audioAt, clockIn, frameAt, guideAt, guidePeriod, isSchedule, normalizeSchedule} from './schedule.mjs?v=3';

const find = id => document.getElementById(id);
const clockLabel = find('clock');
const remainingLabel = find('remaining');
const author = find('author');
const topic = find('topic');
const lineup = find('lineup');
const lineupPrefix = find('lineup-prefix');
const lineupTime = find('lineup-time');
const lineupTopic = find('lineup-topic');
const lineupSource = find('lineup-source');
const mercury = find('mercury');
const status = find('status');
const audio = find('audio');

let schedule, clock, signature, guideSlot, guideStartedAt, shownGuide;
let currentFrame, activeMedia, fallbackFor;
let audioEnabled = false;
let boundaryTimer, scheduledBoundary;

function shadeHemisphere(canvas) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const size = canvas.width;
  const image = context.createImageData(size, size);
  const radius = size / 2;
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const x = (column + 0.5) / radius - 1;
      const y = (row + 0.5) / radius - 1;
      const squared = x * x + y * y;
      if (squared >= 1) continue;

      // Orthographic projection of the curved side of the hemisphere.
      const z = Math.sqrt(1 - squared);
      const diffuse = Math.max(0, -0.5 * x - 0.6 * y + 0.625 * z);
      const specular = Math.max(0, -0.28 * x - 0.33 * y + 0.902 * z) ** 19;
      const reflected = Math.max(0, 0.48 * x + 0.71 * y + 0.26 * z) * (1 - 0.6 * z);
      const grey = 82 + 139 * diffuse + 25 * specular + 38 * reflected;
      const index = (row * size + column) * 4;
      image.data[index] = image.data[index + 1] = image.data[index + 2] = grey;
      image.data[index + 3] = Math.min(255, (1 - Math.sqrt(squared)) * radius * 255);
    }
  }
  context.putImageData(image, 0, 0);
}

function message(text = '') {
  status.textContent = text;
  status.hidden = !text;
}

function renderPrograms(timestamp) {
  const audibleProgram = activeMedia?.playing && activeMedia.source.program;
  const program = audibleProgram || currentFrame.current;
  if (author.textContent !== (program.author || '')) author.textContent = program.author || '';
  if (topic.textContent !== (program.topic || '—')) topic.textContent = program.topic || '—';

  const slot = currentFrame.time.date + ':' + currentFrame.time.slot;
  if (slot !== guideSlot) {
    guideSlot = slot;
    guideStartedAt = timestamp;
  }
  const elapsed = timestamp - guideStartedAt;
  // Refresh only when the guide advances or the audible program changes.
  const key = [slot, Math.floor(elapsed / guidePeriod), program.topic].join(':');
  if (key === shownGuide) return;
  shownGuide = key;
  const entry = guideAt(schedule, clock, timestamp, guideStartedAt, program);
  lineupPrefix.textContent = entry.prefix;
  lineupTime.textContent = lineupTime.dateTime = entry.time;
  lineupTopic.textContent = entry.topic;
  lineupTopic.hidden = Boolean(entry.link);
  lineupSource.hidden = !entry.link;
  if (entry.link) {
    lineupSource.href = entry.link;
    lineupSource.textContent = entry.topic;
  }
  lineup.hidden = false;
}

function stopAudio() {
  activeMedia = null;
  audio.onloadedmetadata = null;
  audio.onerror = null;
  audio.onended = null;
  audio.pause();
}

function sourceEnded(attempt) {
  if (activeMedia !== attempt) return;
  if (!attempt.source.program && currentFrame.kind === 'program' &&
      audioAt(currentFrame, schedule.fallback, true)) {
    fallbackFor = currentFrame.key;
    applyMedia();
  } else {
    attempt.playing = false;
    audio.pause();
    message('Audio unavailable.');
  }
}

function applyMedia(seek = false) {
  if (!currentFrame || !audioEnabled) return;
  const source = audioAt(currentFrame, schedule.fallback, fallbackFor === currentFrame.key);
  if (!source) {
    stopAudio();
    message('Audio unavailable.');
    return;
  }
  const key = currentFrame.key + ':' + source.url;
  if (activeMedia?.key === key) {
    if (seek && !audio.paused && Math.abs(audio.currentTime - source.start) > 3) {
      activeMedia.setPosition();
    }
    return;
  }

  stopAudio();
  const attempt = {key, source, playing: false, setPosition};
  activeMedia = attempt;
  audio.loop = Boolean(source.program);

  function setPosition() {
    if (activeMedia !== attempt) return;
    const {start} = audioAt(currentFrame, schedule.fallback, fallbackFor === currentFrame.key) || source;
    const duration = audio.duration;
    const finite = Number.isFinite(duration) && duration > 0;
    if (finite && !source.program && start >= duration && currentFrame.kind === 'program') {
      sourceEnded(attempt);
      return;
    }
    const position = source.program && finite ? start % duration : start;
    try {
      if (Math.abs(audio.currentTime - position) > 0.25) audio.currentTime = position;
    } catch {}
  }

  audio.onloadedmetadata = setPosition;
  audio.onended = () => {
    if (currentFrame?.kind === 'program') sourceEnded(attempt);
  };
  audio.onerror = () => sourceEnded(attempt);
  const absolute = new URL(source.url, location.href).href;
  if (audio.src !== absolute || audio.error) audio.src = absolute;
  else if (audio.readyState) setPosition();
  if (activeMedia !== attempt) return;

  audio.play()?.then(() => {
    if (activeMedia !== attempt) return;
    attempt.playing = true;
    document.body.removeAttribute('data-awaiting-audio');
    message();
  }).catch(error => {
    if (activeMedia !== attempt || error.name === 'AbortError') return;
    if (error.name === 'NotAllowedError') {
      audioEnabled = false;
      stopAudio();
      document.body.setAttribute('data-awaiting-audio', '');
      message('Select anywhere to enable audio.');
    } else {
      sourceEnded(attempt);
    }
  });
}

function scheduleBoundary(endsAt) {
  if (scheduledBoundary === endsAt) return;
  scheduledBoundary = endsAt;
  clearTimeout(boundaryTimer);
  boundaryTimer = setTimeout(() => {
    scheduledBoundary = undefined;
    update();
  }, Math.max(10, endsAt - Date.now()));
}

function update(timestamp = Date.now(), seek = false, gesture = false) {
  if (!schedule) return;
  const frame = frameAt(schedule, clock, timestamp);
  const changed = currentFrame?.key !== frame.key;
  currentFrame = frame;
  scheduleBoundary(frame.endsAt);
  if (changed) {
    message();
    stopAudio();
  }
  if (clockLabel.textContent !== frame.time.text) clockLabel.textContent = frame.time.text;
  if (remainingLabel.textContent !== frame.remaining) remainingLabel.textContent = frame.remaining;
  mercury.style.left = (2 + 96 * frame.progress) + '%';
  if (changed || seek || gesture) applyMedia(seek);
  renderPrograms(timestamp);
}

async function refresh() {
  try {
    const response = await fetch('./schedule.json', {cache: 'no-cache'});
    if (!response.ok) throw Error();
    const data = await response.json();
    if (!isSchedule(data)) throw Error();
    const next = normalizeSchedule(data);
    const version = JSON.stringify(next);
    if (version === signature) return;
    const nextClock = clockIn(next.timezone);
    schedule = next;
    clock = nextClock;
    signature = version;
    shownGuide = undefined;
    update(Date.now(), true);
  } catch {
    if (!schedule) message('Schedule unavailable.');
  }
}

document.addEventListener('click', event => {
  if (event.defaultPrevented || event.target.closest('a')) return;
  audioEnabled = true;
  if (audio.error) stopAudio();
  update(Date.now(), false, true);
});

let lastPaint = 0;
function animate(timestamp) {
  if (timestamp - lastPaint >= 80) {
    update();
    lastPaint = timestamp;
  }
  requestAnimationFrame(animate);
}

function catchUp() {
  if (document.hidden) return;
  update(Date.now(), true);
  refresh();
}

shadeHemisphere(find('surface'));
refresh();
requestAnimationFrame(animate);
setInterval(refresh, 60_000);
setInterval(() => update(Date.now(), true), 15_000);
document.addEventListener('visibilitychange', catchUp);
window.addEventListener('pageshow', catchUp);
