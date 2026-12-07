import {clockIn, frameAt, isSchedule, programAt, youtubeId} from './schedule.mjs';

const find = id => document.getElementById(id);
const clockLabel = find('clock');
const remainingLabel = find('remaining');
const author = find('author');
const topic = find('topic');
const lineup = find('lineup');
const mercury = find('mercury');
const sphere = find('sound');
const status = find('status');
const audio = find('audio');
const watch = find('watch');
const back = find('back');

let schedule, clock, signature, lineupHour;
let currentFrame, activeMedia, fallbackFor;
let soundAllowed = true;
let videoRequested = false;
let videoPlayer, videoReady, videoLoading = false;
let videoVisible = false;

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

function renderLineup(hour) {
  const fragment = document.createDocumentFragment();
  for (let offset = 0; offset < 24; offset++) {
    const index = (hour + offset) % 24;
    const label = ['NOW', 'SOON', 'LATER'][offset];
    const start = String(index).padStart(2, '0') + ':00';
    const item = document.createElement('li');
    if (offset === 0) item.setAttribute('aria-current', 'time');
    if (label) {
      const prefix = document.createElement('em');
      prefix.textContent = label;
      item.append(prefix);
    }
    const time = document.createElement('time');
    time.dateTime = start;
    time.textContent = start;
    item.append(time, programAt(schedule, index).topic || '—');
    fragment.append(item);
  }
  lineup.replaceChildren(fragment);
  lineup.scrollLeft = 0;
}

lineup.addEventListener('wheel', event => {
  if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
  if (lineup.scrollWidth <= lineup.clientWidth) return;
  event.preventDefault();
  lineup.scrollLeft += event.deltaY;
}, {passive: false});

function setWatch(visible, scroll = false) {
  if (!visible && !watch.hidden && videoReady) videoPlayer.pauseVideo();
  watch.hidden = !visible;
  if (!visible) videoVisible = false;
  if (visible && scroll) watch.scrollIntoView({block: 'center'});
}

function observeVideo(element) {
  if (!('IntersectionObserver' in window)) {
    videoVisible = !watch.hidden;
    return;
  }
  const observer = new IntersectionObserver(([entry]) => {
    videoVisible = entry.isIntersecting && entry.intersectionRatio >= 0.5;
    if (videoVisible && !document.hidden) applyMedia();
    else if (videoReady && activeMedia?.videoId) {
      videoPlayer.pauseVideo();
      activeMedia = null;
    }
  }, {threshold: [0.5]});
  observer.observe(element);
}

function loadVideoPlayer() {
  if (videoLoading) return;
  videoLoading = true;
  window.onYouTubeIframeAPIReady = () => {
    videoPlayer = new window.YT.Player('youtube', {
      host: 'https://www.youtube-nocookie.com',
      playerVars: {origin: location.origin, playsinline: 1, rel: 0},
      events: {
        onReady(event) {
          videoReady = true;
          event.target.getIframe().title = 'YouTube player';
          observeVideo(event.target.getIframe());
          applyMedia();
        },
        onStateChange(event) {
          if (event.data === 0 && activeMedia?.videoId && event.target.getVideoData().video_id === activeMedia.videoId) ended();
        },
        onError(event) {
          if (!activeMedia?.videoId) return;
          message('YouTube source unavailable (' + event.data + ').');
          ended();
        }
      }
    });
  };
  if (window.YT?.Player) {
    window.onYouTubeIframeAPIReady();
    return;
  }
  const script = document.createElement('script');
  script.src = 'https://www.youtube.com/iframe_api';
  script.onerror = () => {
    videoLoading = false;
    message('YouTube is unavailable. Select the hemisphere to retry.');
    setWatch(false);
    sphere.scrollIntoView({block: 'center'});
    script.remove();
  };
  document.head.append(script);
}

function resetAudio() {
  audio.onloadedmetadata = null;
  audio.onerror = null;
  audio.onended = null;
  audio.pause();
}

function ended() {
  if (!currentFrame || activeMedia?.frameKey !== currentFrame.key || currentFrame.kind !== 'program') return;
  if (fallbackFor === currentFrame.key || !currentFrame.fallback || currentFrame.fallback === currentFrame.url) return;
  fallbackFor = currentFrame.key;
  applyMedia();
}

function applyMedia(gesture = false, seek = false) {
  if (!currentFrame) return;
  const onFallback = fallbackFor === currentFrame.key;
  const url = onFallback ? currentFrame.fallback : currentFrame.url;
  const start = onFallback ? 0 : currentFrame.start;
  const key = currentFrame.key + (onFallback ? ':fallback' : '');
  const videoId = youtubeId(url);
  if (!url) {
    if (activeMedia) {
      resetAudio();
      setWatch(false);
      activeMedia = null;
    }
    return;
  }

  if (videoId) {
    if (!videoRequested) return;
    if (watch.hidden) {
      setWatch(true, true);
      if (videoReady) {
        const rect = videoPlayer.getIframe().getBoundingClientRect();
        const height = Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top);
        videoVisible = height >= rect.height / 2;
      }
    }
    loadVideoPlayer();
    if (!videoReady || !videoVisible || document.hidden) return;
    if (activeMedia?.key === key && !gesture) {
      if (seek && !onFallback && videoPlayer.getPlayerState() === 1 &&
          Math.abs(videoPlayer.getCurrentTime() - start) > 3) videoPlayer.seekTo(start, true);
      return;
    }
    resetAudio();
    activeMedia = {key, frameKey: currentFrame.key, videoId};
    videoPlayer.loadVideoById({videoId, startSeconds: start});
    message();
    return;
  }

  if (!watch.hidden) {
    setWatch(false);
    window.scrollTo(0, 0);
  }
  if (!soundAllowed && !gesture) return;
  const setPosition = () => {
    if (activeMedia?.key !== key || onFallback || currentFrame?.key !== activeMedia.frameKey) return;
    if (Number.isFinite(audio.duration) && currentFrame.start >= audio.duration) {
      ended();
      return;
    }
    try { audio.currentTime = currentFrame.start; } catch {}
  };
  if (activeMedia?.key === key && !gesture) {
    if (seek && !audio.paused && Math.abs(audio.currentTime - start) > 3) setPosition();
    return;
  }

  resetAudio();
  const attempt = {key, frameKey: currentFrame.key};
  activeMedia = attempt;
  audio.onended = ended;
  audio.onerror = () => {
    if (activeMedia !== attempt) return;
    message('Audio source unavailable.');
    ended();
  };
  const absolute = new URL(url, location.href).href;
  if (audio.src !== absolute || audio.error) {
    audio.onloadedmetadata = setPosition;
    audio.src = absolute;
  } else if (audio.readyState) {
    if (onFallback) audio.currentTime = 0;
    else setPosition();
  }
  if (activeMedia !== attempt) return;
  audio.play()?.then(() => {
    if (activeMedia === attempt) message();
  }).catch(error => {
    if (activeMedia !== attempt) return;
    if (error.name === 'NotAllowedError') {
      soundAllowed = false;
      message('Select the hemisphere to enable audio.');
    } else if (error.name !== 'AbortError') {
      message('Audio source unavailable.');
      ended();
    }
  });
}

function update(timestamp = Date.now(), seek = false) {
  if (!schedule) return;
  const frame = frameAt(schedule, clock, timestamp);
  const changed = currentFrame?.key !== frame.key;
  currentFrame = frame;
  if (clockLabel.textContent !== frame.time.text) clockLabel.textContent = frame.time.text;
  if (remainingLabel.textContent !== frame.remaining) remainingLabel.textContent = frame.remaining;
  if (author.textContent !== (frame.current.author || '')) author.textContent = frame.current.author || '';
  if (topic.textContent !== (frame.current.topic || '—')) topic.textContent = frame.current.topic || '—';
  if (lineupHour !== frame.time.hour) {
    lineupHour = frame.time.hour;
    renderLineup(lineupHour);
  }
  mercury.style.left = (2 + 96 * frame.progress) + '%';
  if (changed || seek) {
    if (changed) {
      message();
      if (activeMedia?.videoId) videoPlayer.pauseVideo();
      else if (activeMedia) resetAudio();
      activeMedia = null;
    }
    applyMedia(false, seek);
  }
}

async function refresh() {
  try {
    const response = await fetch('./schedule.json', {cache: 'no-cache'});
    if (!response.ok) throw Error();
    const next = await response.json();
    if (!isSchedule(next)) throw Error();
    const version = JSON.stringify(next);
    if (version === signature) return;
    const nextClock = clockIn(next.timezone);
    schedule = next;
    clock = nextClock;
    signature = version;
    lineupHour = undefined;
    update();
  } catch {
    if (!schedule) message('Schedule unavailable.');
  }
}

sphere.addEventListener('click', () => {
  soundAllowed = true;
  if (!currentFrame) return;
  const source = fallbackFor === currentFrame.key ? currentFrame.fallback : currentFrame.url;
  if (youtubeId(source)) videoRequested = true;
  else if (!audio.paused && activeMedia) return;
  currentFrame = frameAt(schedule, clock, Date.now());
  applyMedia(true);
});

back.addEventListener('click', () => {
  videoRequested = false;
  setWatch(false);
  activeMedia = null;
  window.scrollTo(0, 0);
  sphere.focus({preventScroll: true});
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
  if (document.hidden && activeMedia?.videoId) {
    videoPlayer.pauseVideo();
    activeMedia = null;
  }
  if (!document.hidden) {
    update(Date.now(), true);
    refresh();
  }
}

shadeHemisphere(find('surface'));
refresh();
requestAnimationFrame(animate);
setInterval(refresh, 60_000);
setInterval(() => update(Date.now(), true), 15_000);
document.addEventListener('visibilitychange', catchUp);
window.addEventListener('pageshow', catchUp);
