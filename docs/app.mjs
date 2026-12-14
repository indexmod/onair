import {articlePage, clockIn, frameAt, guideAt, guidePeriod, isHls, mediaAt} from './schedule.mjs?v=5';
import {createYouTubePlayer} from './youtube.mjs?v=10';
import {readLiveSchedule, refreshInterval} from './github-schedule.mjs?v=12';
import {advancingPlayback, trackListeners} from './listeners.mjs?v=8';
import {shareHello} from './hello.mjs?v=9';

const find = id => document.getElementById(id);
const clockLabel = find('clock');
const remainingLabel = find('remaining');
const author = find('author');
const topic = find('topic');
const articleLink = find('article-link');
const lineup = find('lineup');
const lineupPrefix = find('lineup-prefix');
const lineupTime = find('lineup-time');
const lineupTopic = find('lineup-topic');
const mercury = find('mercury');
const status = find('status');
const audio = find('audio');
const stream = find('stream');
const nativeHls = stream.canPlayType('application/vnd.apple.mpegurl');
const listeners = trackListeners(find('listeners'));
shareHello(find('hello'));

let schedule, clock, signature, guideSlot, guideStartedAt, shownGuide;
let currentFrame, activeMedia;
let audioEnabled = false;
let boundaryTimer, scheduledBoundary;
let hlsLibrary, refreshRequest, failedProgramKey;

function prepareHls() {
  hlsLibrary ||= import('https://cdn.jsdelivr.net/npm/hls.js@1.7.0/dist/hls.mjs')
    .then(({default: Hls}) => Hls)
    .catch(error => {
      hlsLibrary = undefined;
      throw error;
    });
  return hlsLibrary;
}

const youtube = createYouTubePlayer(find('youtube-player'), {
  ready: () => applyMedia(),
  playing() {
    if (activeMedia?.source.videoId) started(activeMedia);
  },
  suspended() {
    if (activeMedia?.source.videoId) suspended(activeMedia);
  },
  error() {
    if (activeMedia?.source.videoId || (!activeMedia && audioEnabled && currentFrame &&
        mediaAt(currentFrame, schedule.fallback)?.videoId)) {
      failed(activeMedia, 'This program could not be played.');
    }
  },
  blocked() {
    if (activeMedia?.source.videoId) requireAudioGesture();
  }
});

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

function renderHeadline(element, value, article) {
  const title = value || '—';
  if (!article) {
    if (element.textContent !== title || element.firstElementChild) element.textContent = title;
    return;
  }
  const link = element.firstElementChild || document.createElement('a');
  if (link.href !== article) link.href = article;
  if (link.textContent !== title) link.textContent = title;
  if (!element.firstElementChild) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    element.replaceChildren(link);
  }
}

function renderPrograms(timestamp) {
  const audibleProgram = activeMedia?.playing && activeMedia.source.program;
  let program = audibleProgram || currentFrame.current;
  if (!audibleProgram && activeMedia?.source.videoId && (!program.topic || /^Program \d+$/.test(program.topic))) {
    const title = youtube.title;
    if (title) program = {...program, topic: title};
  }
  const credit = program.author === 'Indexmod Radio' ? 'Indexmod On Air' : program.author || '';
  if (author.textContent !== credit) author.textContent = credit;
  if (topic.textContent !== (program.topic || '—')) topic.textContent = program.topic || '—';
  const article = articlePage(currentFrame.current.article);
  articleLink.hidden = !article;
  if (article && articleLink.href !== article) articleLink.href = article;
  if (!article) articleLink.removeAttribute('href');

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
  renderHeadline(lineupTopic, entry.topic, entry.article);
  lineup.hidden = false;
}

function stopPlayback() {
  const previous = activeMedia;
  activeMedia = null;
  if (previous) listeners.setActive(false);
  if (previous?.source.videoId) {
    youtube.stop();
    return;
  }
  const player = previous?.player;
  if (!player) return;
  player.onloadedmetadata = null;
  player.onerror = null;
  player.onended = null;
  player.onpause = null;
  player.onwaiting = null;
  player.onplaying = null;
  player.ontimeupdate = null;
  player.pause();
  previous.hls?.destroy();
  if (player === stream) {
    player.removeAttribute('src');
    player.load();
  }
}

function started(attempt) {
  if (!attempt || activeMedia !== attempt || attempt.failed) return;
  attempt.playing = true;
  listeners.setActive(true);
  document.body.removeAttribute('data-awaiting-audio');
  message();
}

function suspended(attempt) {
  if (activeMedia !== attempt || !attempt) return;
  attempt.playing = false;
  listeners.setActive(false);
}

function failed(attempt, text = 'Audio unavailable.') {
  if (activeMedia !== attempt) return;
  if (currentFrame?.kind === 'program' && !attempt?.source.program &&
      failedProgramKey !== currentFrame.key) {
    failedProgramKey = currentFrame.key;
    stopPlayback();
    applyMedia();
    renderPrograms(Date.now());
    return;
  }
  if (attempt) {
    suspended(attempt);
    attempt.failed = true;
  }
  message(text);
}

function requireAudioGesture() {
  audioEnabled = false;
  stopPlayback();
  document.body.setAttribute('data-awaiting-audio', '');
  message('Select anywhere to enable audio.');
}

function applyMedia(seek = false, gesture = false) {
  if (!currentFrame || !audioEnabled) return;
  const source = failedProgramKey === currentFrame.key && currentFrame.kind === 'program'
    ? mediaAt({...currentFrame, url: '', current: {...currentFrame.current, audio: ''}}, schedule.fallback)
    : mediaAt(currentFrame, schedule.fallback);
  if (!source) {
    stopPlayback();
    message('Audio unavailable.');
    return;
  }
  const key = currentFrame.key + ':' + (source.videoId || source.url);
  if (activeMedia?.key === key) {
    const {failed, playing, player} = activeMedia;
    const retry = gesture && (failed || !playing || player?.paused || player?.ended);
    if (retry && !failed && player) {
      if (player.paused || player.ended) activeMedia.setPosition();
      activeMedia.play(false);
      return;
    }
    if (!retry) {
      if (seek && playing) {
        if (source.videoId) youtube.sync(source.start);
        else if (Math.abs(player.currentTime - source.start) > 3) activeMedia.setPosition();
      }
      return;
    }
  }

  stopPlayback();
  if (source.videoId) {
    if (!youtube.ready) {
      message('Loading audio…');
      youtube.prepare();
      return;
    }
    activeMedia = {key, source, playing: false};
    youtube.play(source.videoId, source.start);
    return;
  }

  const hls = isHls(source.url);
  const player = hls ? stream : audio;
  const attempt = {key, source, player, playing: false, setPosition, play};
  activeMedia = attempt;
  player.loop = Boolean(source.program);

  function setPosition() {
    if (activeMedia !== attempt) return;
    const start = source.program ? currentFrame.time.elapsed : (mediaAt(currentFrame, schedule.fallback)?.start ?? source.start);
    const duration = player.duration;
    const finite = Number.isFinite(duration) && duration > 0;
    if (finite && !source.program && start >= duration && currentFrame.kind === 'program') {
      player.pause();
      failed(attempt, 'This program has ended.');
      return;
    }
    const position = source.program && finite ? start % duration : start;
    try {
      if (Math.abs(player.currentTime - position) > 0.25) player.currentTime = position;
    } catch {}
  }

  function play(confirm = true) {
    if (activeMedia !== attempt || attempt.failed) return;
    player.play()?.then(() => {
      // A retry can resolve while a native player is still waiting for data.
      if (confirm) started(attempt);
    }).catch(error => {
      if (activeMedia !== attempt || attempt.failed || error.name === 'AbortError') return;
      if (error.name === 'NotAllowedError') requireAudioGesture();
      else failed(attempt);
    });
  }

  player.onloadedmetadata = setPosition;
  player.onplaying = () => started(attempt);
  // Safari can resume native playback after waiting/seek without a new playing event.
  player.ontimeupdate = () => {
    if (activeMedia !== attempt || attempt.failed) return;
    if (!attempt.playing && advancingPlayback(attempt.lastPlaybackTime, player)) {
      started(attempt);
    }
    attempt.lastPlaybackTime = player.seeking ? undefined : player.currentTime;
  };
  player.onpause = player.onwaiting = player.onended = () => suspended(attempt);
  player.onerror = () => failed(attempt);
  const absolute = new URL(source.url, location.href).href;
  if (hls && !nativeHls) {
    prepareHls().then(Hls => {
      if (activeMedia !== attempt) return;
      if (!Hls.isSupported()) {
        failed(attempt);
        return;
      }
      const position = mediaAt(currentFrame, schedule.fallback)?.start ?? source.start;
      attempt.hls = new Hls({startPosition: position, startLevel: 0});
      attempt.hls.autoLevelCapping = 0;
      attempt.hls.on(Hls.Events.ERROR, (_event, error) => {
        if (error.fatal) failed(attempt);
      });
      attempt.hls.on(Hls.Events.MEDIA_ATTACHED, () => play());
      attempt.hls.loadSource(absolute);
      attempt.hls.attachMedia(player);
    }).catch(() => failed(attempt));
  } else {
    if (player.src !== absolute || player.error) player.src = absolute;
    else if (player.readyState) setPosition();
    play();
  }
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
    stopPlayback();
    const source = mediaAt(frame, schedule.fallback);
    if (source?.videoId) youtube.prepare();
    if (isHls(source?.url) && !nativeHls) prepareHls().catch(() => {});
  }
  const isUtc = schedule.timezone === 'UTC';
  const displayTime = frame.time.text + (isUtc ? ' UTC' : '');
  if (clockLabel.textContent !== displayTime) {
    clockLabel.textContent = displayTime;
    clockLabel.dateTime = isUtc ? new Date(timestamp).toISOString() : frame.time.text;
    clockLabel.setAttribute('aria-label', 'Station time: ' + displayTime);
  }
  if (remainingLabel.textContent !== frame.remaining) remainingLabel.textContent = frame.remaining;
  mercury.style.left = (2 + 96 * frame.progress) + '%';
  if (changed || seek || gesture) applyMedia(seek, gesture);
  renderPrograms(timestamp);
}

async function refresh(commit) {
  const request = {};
  refreshRequest = request;
  try {
    const next = await readLiveSchedule(new URL('./schedule.json', location.href), {commit, allowStatic: !schedule});
    if (refreshRequest !== request) return;
    const version = JSON.stringify(next);
    if (version === signature) return;
    const nextClock = clockIn(next.timezone);
    schedule = next;
    clock = nextClock;
    signature = version;
    shownGuide = undefined;
    update(Date.now(), true);
  } catch {
    if (!schedule && refreshRequest === request) message('Schedule unavailable.');
  }
}

document.addEventListener('click', event => {
  if (event.defaultPrevented || event.target.closest('a, form')) return;
  if (audioEnabled && !event.target.closest('#sound')) return;
  audioEnabled = true;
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
const editorRevision = new URLSearchParams(location.search).get('schedule_revision');
refresh(/^[a-f0-9]{40}$/.test(editorRevision || '') ? editorRevision : undefined);
requestAnimationFrame(animate);
setInterval(refresh, refreshInterval);
if ('BroadcastChannel' in window) {
  const channel = new BroadcastChannel('indexmod-onair-schedule');
  channel.onmessage = ({data}) => refresh(data?.commit);
}
setInterval(() => update(Date.now(), true), 15_000);
document.addEventListener('visibilitychange', catchUp);
window.addEventListener('pageshow', catchUp);
