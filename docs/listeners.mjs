const endpoint = 'https://onair-api.indexmod.press/api/listeners';
const browserKey = 'indexmod-radio-listener';
const heartbeat = 30_000;
const identifier = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function randomIdentifier() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  if (typeof globalThis.crypto?.getRandomValues !== 'function') return null;
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function browserIdentifier() {
  const id = randomIdentifier();
  try {
    const now = Date.now();
    const saved = JSON.parse(localStorage.getItem(browserKey));
    if (typeof saved?.id === 'string' && identifier.test(saved.id) && saved.expires > now) return saved.id;
    localStorage.setItem(browserKey, JSON.stringify({id, expires: now + 86_400_000}));
  } catch {}
  return id;
}

export function advancingPlayback(previousTime, media) {
  return !media.paused && !media.ended && !media.seeking &&
    Number.isFinite(previousTime) && media.currentTime > previousTime;
}

export function trackListeners(label) {
  if (!['https://onair.indexmod.press', 'https://indexmod.github.io'].includes(location.origin)) {
    return {setActive() {}};
  }
  const session = randomIdentifier();
  if (!session) return {setActive() {}};
  const regions = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames('en', {type: 'region'}) : null;
  let browser, active = false, announced = false;
  let stopTimer, latest;

  function render(countries) {
    const items = countries
      .filter(({country, count}) => /^[A-Z]{2}$/.test(country) && Number.isInteger(count) && count > 0)
      .map(({country, count}) => (country === 'US' ? 'USA' : regions?.of(country) || country) + ' ' + count);
    label.textContent = items.length ? 'Now listening from: ' + items.join(' · ') : '';
    label.hidden = !items.length;
  }

  async function send(state) {
    const request = {};
    latest = request;
    let timeout;
    try {
      const options = {cache: 'no-store', credentials: 'omit'};
      if (typeof AbortController === 'function') {
        const controller = new AbortController();
        options.signal = controller.signal;
        timeout = setTimeout(() => controller.abort(), 8000);
      }
      if (typeof state === 'boolean') {
        options.method = 'POST';
        options.body = JSON.stringify({session, browser, active: state});
        // Let an active tab refresh its lease as iOS moves it to the background.
        options.keepalive = true;
        announced = state;
      }
      const response = await fetch(endpoint, options);
      if (!response.ok) throw Error();
      const {countries} = await response.json();
      if (latest === request) render(countries);
    } catch {
      if (latest === request) render([]);
    } finally {
      clearTimeout(timeout);
    }
  }

  function update() {
    if (active) send(true);
    else if (!document.hidden && !stopTimer) send();
  }

  send();
  setInterval(update, heartbeat);
  document.addEventListener('visibilitychange', update);
  window.addEventListener('pagehide', () => {
    if (announced) navigator.sendBeacon?.(endpoint, JSON.stringify({session, active: false}));
    announced = false;
    clearTimeout(stopTimer);
    stopTimer = undefined;
  });
  window.addEventListener('pageshow', event => { if (event.persisted) update(); });

  return {
    setActive(value) {
      if (active === value) return;
      active = value;
      clearTimeout(stopTimer);
      stopTimer = undefined;
      if (active) {
        browser ||= browserIdentifier();
        if (!announced) send(true);
      } else if (announced) {
        stopTimer = setTimeout(() => {
          stopTimer = undefined;
          send(false);
        }, 5000);
      }
    }
  };
}
