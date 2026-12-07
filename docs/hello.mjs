export const helloMaxLength = 140;
export const helloMaxWords = 7;

export function normalizeHello(value) {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/gu, ' ').trim();
  if (text.length > helloMaxLength || (text && text.split(' ').length > helloMaxWords) ||
      /[\u0000-\u001f\u007f]/u.test(text)) return null;
  return text;
}

export function shareHello(form, {
  endpoint = 'https://onair-api.indexmod.press/api/hello',
  fetch: request = globalThis.fetch,
  document: page = globalThis.document,
  window: browser = globalThis.window
} = {}) {
  const input = form.elements.namedItem('hello');
  const status = form.querySelector('[role="status"]');
  let shared = {text: '', revision: -1};
  let dirty = false, saving = false;

  function message(text = '') {
    status.textContent = text;
    status.hidden = !text;
  }

  function render() {
    if (!dirty && (page.activeElement !== input || !shared.text)) input.value = shared.text;
  }

  function receive(value) {
    if (!value || typeof value.text !== 'string' || normalizeHello(value.text) !== value.text ||
        !Number.isSafeInteger(value.revision) || value.revision < 0) throw Error();
    if (value.revision >= shared.revision) shared = value;
    if (shared.revision > 1000000000000 && Date.now() >= shared.revision + 60000) shared = {...shared, text: ''};
    render();
  }

  async function refresh() {
    if (page.hidden || saving) return;
    try {
      const response = await request(endpoint, {
        cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(6000)
      });
      if (!response.ok) throw Error();
      receive(await response.json());
    } catch {
      // Keep the last phrase and any local draft during a connection interruption.
    }
  }

  input.addEventListener('input', () => {
    dirty = true;
    input.setCustomValidity('');
    message();
  });
  input.addEventListener('blur', render);
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.isComposing) event.preventDefault();
    if (event.key !== 'Escape' || saving) return;
    dirty = false;
    input.value = shared.text;
    input.setCustomValidity('');
    message();
    input.blur();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving) return;
    const text = normalizeHello(input.value);
    if (text === null) {
      input.setCustomValidity('Use up to 7 words and 140 characters.');
      input.reportValidity();
      return;
    }
    saving = input.readOnly = true;
    form.setAttribute('aria-busy', 'true');
    message();
    try {
      const response = await request(endpoint, {
        method: 'POST', headers: {'Content-Type': 'text/plain;charset=UTF-8'},
        body: JSON.stringify({text}), cache: 'no-store', credentials: 'omit',
        signal: AbortSignal.timeout(6000)
      });
      if (!response.ok) throw Error();
      receive(await response.json());
      dirty = false;
      input.value = shared.text;
    } catch {
      message('Could not share. Press Enter to try again.');
    } finally {
      saving = input.readOnly = false;
      form.removeAttribute('aria-busy');
    }
  });

  refresh();
  const timer = browser.setInterval(() => {
    if (shared.text && shared.revision > 1000000000000 && Date.now() >= shared.revision + 60000) {
      shared = {...shared, text: ''};
      render();
    }
    return refresh();
  }, 5000);
  page.addEventListener('visibilitychange', refresh);
  browser.addEventListener('pageshow', refresh);
  return () => {
    browser.clearInterval(timer);
    page.removeEventListener('visibilitychange', refresh);
    browser.removeEventListener('pageshow', refresh);
  };
}
