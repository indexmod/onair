const endpoint = 'https://onair-api.indexmod.press/api/listeners';
const browserKey = 'indexmod-radio-listener';
const heartbeat = 30_000;

function browserIdentifier() {
  const id = crypto.randomUUID();
  try {
    const now = Date.now();
    const saved = JSON.parse(localStorage.getItem(browserKey));
    if (saved?.id && saved.expires > now) return saved.id;
    localStorage.setItem(browserKey, JSON.stringify({id, expires: now + 86_400_000}));
  } catch {}
  return id;
}

export function trackListeners(label) {
  if (!['https://onair.indexmod.press', 'https://indexmod.github.io'].includes(location.origin) ||
      !crypto.randomUUID) return {setActive() {}};

  const session = crypto.randomUUID();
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
    const options = {cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(6000)};
    if (typeof state === 'boolean') {
      options.method = 'POST';
      options.body = JSON.stringify({session, browser, active: state});
      announced = state;
    }
    try {
      const response = await fetch(endpoint, options);
      if (!response.ok) throw Error();
      const {countries} = await response.json();
      if (latest === request) render(countries);
    } catch {
      if (latest === request) render([]);
    }
  }

  function update() {
    if (active) send(true);
    else if (!document.hidden && !stopTimer) send();
  }

  send();
  setInterval(update, heartbeat);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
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
