import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeHello, shareHello} from './docs/hello.mjs';

const settled = () => new Promise(resolve => setImmediate(resolve));

function client(fetch) {
  const input = Object.assign(new EventTarget(), {
    value: '', readOnly: false,
    setCustomValidity(value) { this.validationMessage = value; },
    reportValidity() {}, blur() { page.activeElement = null; }
  });
  const status = {};
  const form = Object.assign(new EventTarget(), {
    elements: {namedItem: () => input}, querySelector: () => status,
    setAttribute() {}, removeAttribute() {}
  });
  const page = Object.assign(new EventTarget(), {hidden: false, activeElement: null});
  let poll;
  const browser = Object.assign(new EventTarget(), {
    setInterval(callback) { poll = callback; return 1; }, clearInterval() {}
  });
  const stop = shareHello(form, {fetch, document: page, window: browser});
  return {input, status, page, stop, poll: () => poll(), submit() {
    form.dispatchEvent(new Event('submit', {cancelable: true}));
    return settled();
  }};
}

test('a shared phrase accepts short Unicode text and clearing, with a seven-word limit', () => {
  assert.equal(normalizeHello('  Привет\n всем  слушателям! '), 'Привет всем слушателям!');
  assert.equal(normalizeHello(' \n '), '');
  assert.equal(normalizeHello('one two three four five six seven'), 'one two three four five six seven');
  for (const value of ['one two three four five six seven eight', 'a'.repeat(141), null, 123, 'bad\0text']) {
    assert.equal(normalizeHello(value), null);
  }
});

test('polling preserves a draft and stale responses cannot undo a saved phrase', async () => {
  let phrase = {text: 'Hello world', revision: 1};
  let delayedRead;
  const ui = client(async (_url, options) => {
    if (options.method === 'POST') {
      phrase = {text: JSON.parse(options.body).text, revision: 3};
      return Response.json(phrase);
    }
    if (delayedRead) return delayedRead;
    return Response.json(phrase);
  });
  await settled();
  assert.equal(ui.input.value, 'Hello world');
  ui.page.activeElement = ui.input;
  ui.input.value = 'My unfinished draft';
  ui.input.dispatchEvent(new Event('input'));
  phrase = {text: 'A new remote phrase', revision: 2};
  await ui.poll();
  assert.equal(ui.input.value, 'My unfinished draft');
  let finishRead;
  delayedRead = new Promise(resolve => { finishRead = resolve; });
  const pending = ui.poll();
  await ui.submit();
  assert.equal(ui.input.value, 'My unfinished draft');
  finishRead(Response.json({text: 'Old response', revision: 1}));
  await pending;
  ui.page.activeElement = null;
  ui.input.dispatchEvent(new Event('blur'));
  assert.equal(ui.input.value, 'My unfinished draft');
  delayedRead = null;
  ui.input.value = '';
  ui.input.dispatchEvent(new Event('input'));
  await ui.submit();
  assert.equal(phrase.text, '');
  ui.stop();
});

test('a failed save keeps the draft and allows retrying', async () => {
  let fail = true;
  const ui = client(async (_url, options) => {
    if (options.method !== 'POST') return Response.json({text: 'Previous phrase', revision: 1});
    if (fail) throw Error('Offline');
    return Response.json({text: JSON.parse(options.body).text, revision: 2});
  });
  await settled();
  ui.input.value = 'A new phrase';
  ui.input.dispatchEvent(new Event('input'));
  await ui.submit();
  assert.equal(ui.input.value, 'A new phrase');
  assert.equal(ui.input.readOnly, false);
  assert.match(ui.status.textContent, /Could not share/);
  fail = false;
  await ui.submit();
  assert.equal(ui.status.hidden, true);
  assert.equal(ui.input.value, 'A new phrase');
  ui.stop();
});
