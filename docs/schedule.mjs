const pad = number => String(number).padStart(2, '0');

export function clockIn(zone) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  return timestamp => {
    const parts = Object.fromEntries(formatter.formatToParts(timestamp).map(({type, value}) => [type, value]));
    const fraction = ((timestamp % 1000) + 1000) % 1000 / 1000;
    return {
      date: [parts.year, parts.month, parts.day].join('-'),
      text: [parts.hour, parts.minute, parts.second].join(':'),
      hour: Number(parts.hour),
      elapsed: Number(parts.minute) * 60 + Number(parts.second) + fraction
    };
  };
}

export function youtubeId(input) {
  try {
    const url = new URL(input);
    let id;
    if (url.hostname === 'youtu.be') id = url.pathname.split('/')[1];
    if (/^(?:(?:www|m|music)\.)?youtube\.com$/.test(url.hostname) ||
        /^(?:www\.)?youtube-nocookie\.com$/.test(url.hostname)) {
      id = url.searchParams.get('v') || url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1];
    }
    return /^[\w-]{11}$/.test(id ?? '') ? id : '';
  } catch {
    return '';
  }
}

export function programAt(schedule, hour) {
  const slot = schedule.hours[hour] ?? {};
  return {
    ...slot,
    topic: slot.topic || schedule.fallback.topic || '',
    url: slot.url || schedule.fallback.url || '',
    start: slot.url ? slot.start : 0
  };
}

export function frameAt(schedule, clock, timestamp) {
  const time = clock(timestamp);
  const current = programAt(schedule, time.hour);
  const nextTime = clock(timestamp + (3600 - time.elapsed) * 1000 + 1);
  const next = programAt(schedule, nextTime.hour);
  const duration = Math.max(0, Math.min(300, Number(schedule.jingle.duration) || 0));
  const programEnd = schedule.jingle.url ? 3600 - duration : 3600;
  const onJingle = time.elapsed >= programEnd;
  const kind = onJingle ? 'jingle' : 'program';
  const url = onJingle ? schedule.jingle.url : current.url;
  const start = onJingle ? time.elapsed - programEnd : time.elapsed + (Number(current.start) || 0);
  const hourStart = Math.round(timestamp - time.elapsed * 1000);
  const remaining = Math.max(0, Math.ceil(programEnd - time.elapsed));
  return {
    time, current, next, nextTime, kind, url, start,
    key: [hourStart, kind, url, onJingle ? programEnd : current.start, onJingle ? '' : current.audio].join(':'),
    fallback: schedule.fallback.url,
    remaining: pad(Math.floor(remaining / 60)) + ':' + pad(remaining % 60),
    progress: Math.max(0, Math.min(1, time.elapsed / programEnd))
  };
}

export function isReserved(slot, date) {
  return slot?.reservedOn === date;
}

export function isSchedule(value) {
  return typeof value?.timezone === 'string' && Array.isArray(value.hours) &&
    value.hours.length === 24 && value.hours.every(slot => slot && typeof slot === 'object') &&
    value.fallback && value.jingle;
}

export const guidePeriod = 4000;

export function guideAt(schedule, clock, timestamp, startedAt, nowPlaying) {
  const now = clock(timestamp);
  const offset = Math.floor(Math.max(0, timestamp - startedAt) / guidePeriod) % 24;
  const time = offset === 0 ? now : clock(timestamp + (offset * 3600 - now.elapsed) * 1000 + 1);
  const program = offset === 0 && nowPlaying ? nowPlaying : programAt(schedule, time.hour);
  return {
    prefix: offset === 0 ? 'NOW' : offset === 1 ? 'SOON' : 'LATER',
    time: pad(time.hour) + ':00',
    topic: program.topic || '—'
  };
}

function directAudio(input) {
  if (typeof input !== 'string' || !input.trim()) return '';
  try {
    const url = new URL(input, 'https://indexmod.github.io/onair/');
    if (url.protocol !== 'https:' ||
        /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|googlevideo\.com)$/i.test(url.hostname)) return '';
    return input;
  } catch {
    return '';
  }
}

export function audioAt(frame, fallback, skipPrimary = false) {
  if (frame.kind === 'jingle') {
    const url = directAudio(frame.url);
    return url ? {url, start: frame.start} : null;
  }
  const url = directAudio(frame.current.audio) || directAudio(frame.url);
  if (url && !skipPrimary) return {url, start: frame.start};
  const backup = directAudio(fallback.url);
  if (backup && backup !== url) {
    return {url: backup, start: frame.time.elapsed, program: fallback};
  }
  return null;
}
