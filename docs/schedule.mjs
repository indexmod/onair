const pad = number => String(number).padStart(2, '0');

export const slotSeconds = 30 * 60;
export const jingleSeconds = 30;
export const jingleCount = 4;
export const programSeconds = slotSeconds - jingleSeconds * jingleCount;
export const slotsPerDay = 48;
export const guidePeriod = 4000;

export function slotLabel(slot) {
  return pad(Math.floor(slot / 2)) + (slot % 2 ? ':30' : ':00');
}

export function clockIn(zone) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  return timestamp => {
    const parts = Object.fromEntries(formatter.formatToParts(timestamp).map(({type, value}) => [type, value]));
    const fraction = ((timestamp % 1000) + 1000) % 1000 / 1000;
    const minute = Number(parts.minute);
    return {
      date: [parts.year, parts.month, parts.day].join('-'),
      text: [parts.hour, parts.minute, parts.second].join(':'),
      slot: Number(parts.hour) * 2 + Math.floor(minute / 30),
      elapsed: (minute % 30) * 60 + Number(parts.second) + fraction
    };
  };
}

export function isSchedule(value) {
  const validSlots = slots => Array.isArray(slots) && slots.every(slot => slot && typeof slot === 'object');
  if (typeof value?.timezone !== 'string' || !value.fallback) return false;
  if ('slots' in value) {
    return validSlots(value.slots) && value.slots.length === slotsPerDay &&
      Array.isArray(value.jingles) && value.jingles.length === jingleCount &&
      value.jingles.every(url => typeof url === 'string' && url.length > 0);
  }
  return validSlots(value.hours) && value.hours.length === 24 && Boolean(value.jingle?.url);
}

export function normalizeSchedule(value) {
  if (value.slots) return value;
  const {hours, jingle, ...settings} = value;
  return {
    ...settings,
    jingles: Array(jingleCount).fill(jingle.url),
    slots: hours.flatMap(({reservedOn, ...slot}) => [
      slot,
      {...slot, start: (Number(slot.start) || 0) + slotSeconds}
    ])
  };
}

export function programAt(schedule, slotIndex) {
  const slot = schedule.slots[slotIndex] ?? {};
  return {
    ...slot,
    topic: slot.topic || schedule.fallback.topic || '',
    author: slot.topic ? slot.author : slot.author || schedule.fallback.author,
    url: slot.url || '',
    start: Number(slot.start) || 0
  };
}

export function frameAt(schedule, clock, timestamp) {
  const time = clock(timestamp);
  const current = programAt(schedule, time.slot);
  const nextTime = clock(timestamp + (slotSeconds - time.elapsed) * 1000 + 1);
  const next = programAt(schedule, nextTime.slot);
  const jingleElapsed = time.elapsed - programSeconds;
  const jingleIndex = jingleElapsed >= 0 ? Math.floor(jingleElapsed / jingleSeconds) : -1;
  const onJingle = jingleIndex >= 0;
  const kind = onJingle ? 'jingle' : 'program';
  const url = onJingle ? schedule.jingles[jingleIndex] : current.url;
  const start = onJingle ? jingleElapsed % jingleSeconds : time.elapsed + current.start;
  const slotStart = Math.round(timestamp - time.elapsed * 1000);
  const endsAt = slotStart + (programSeconds + (jingleIndex + 1) * jingleSeconds) * 1000;
  const remaining = Math.max(0, Math.ceil(programSeconds - time.elapsed));
  return {
    time, current, next, nextTime, kind, url, start, jingleIndex, endsAt,
    key: [slotStart, kind, url, onJingle ? jingleIndex : current.start, onJingle ? '' : current.audio].join(':'),
    remaining: pad(Math.floor(remaining / 60)) + ':' + pad(remaining % 60),
    progress: Math.max(0, Math.min(1, time.elapsed / programSeconds))
  };
}

export function guideAt(schedule, clock, timestamp, startedAt, nowPlaying) {
  const now = clock(timestamp);
  const offset = Math.floor(Math.max(0, timestamp - startedAt) / guidePeriod) % slotsPerDay;
  const time = offset === 0 ? now : clock(timestamp + (offset * slotSeconds - now.elapsed) * 1000 + 1);
  const scheduled = programAt(schedule, time.slot);
  const link = sourcePage(scheduled.url);
  const program = offset === 0 && !link && nowPlaying ? nowPlaying : scheduled;
  return {
    prefix: offset === 0 ? 'NOW' : offset === 1 ? 'SOON' : 'LATER',
    time: slotLabel(time.slot),
    topic: program.topic || '—',
    link
  };
}

function httpsUrl(input, base) {
  if (typeof input !== 'string' || !input.trim()) return null;
  try {
    const url = new URL(input, base);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function audioUrl(input, explicit = false) {
  const url = httpsUrl(input, 'https://indexmod.github.io/onair/');
  if (!url || /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|googlevideo\.com)$/i.test(url.hostname)) return '';
  return explicit || /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|weba)$/i.test(url.pathname) ? input : '';
}

export function sourcePage(input) {
  const url = httpsUrl(input);
  return url && !audioUrl(input) ? url.href : '';
}

export function audioAt(frame, fallback, skipPrimary = false) {
  if (frame.kind === 'jingle') {
    const url = audioUrl(frame.url, true);
    return url ? {url, start: frame.start} : null;
  }
  const url = audioUrl(frame.current.audio, true) || audioUrl(frame.url);
  if (url && !skipPrimary) return {url, start: frame.start};
  const backup = audioUrl(fallback.url, true);
  if (backup && backup !== url) {
    return {url: backup, start: frame.time.elapsed, program: fallback};
  }
  return null;
}
