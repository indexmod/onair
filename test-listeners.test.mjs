import test from 'node:test';
import assert from 'node:assert/strict';
import {advancingPlayback, trackListeners} from './docs/listeners.mjs';

const flush = () => new Promise(resolve => setImmediate(resolve));

test('listener tracking works without randomUUID or AbortSignal.timeout and renews an active hidden tab', async () => {
  const previous = new Map();
  function replace(key, value) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {configurable: true, value});
  }
  const doc = new EventTarget();
  doc.hidden = false;
  const page = new EventTarget();
  const storage = new Map();
  const calls = [];
  let generation = 0;
  let heartbeat;
  replace('window', page);
  replace('document', doc);
  replace('location', {origin: 'https://onair.indexmod.press'});
  replace('localStorage', {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  });
  replace('crypto', {getRandomValues: bytes => bytes.fill(++generation)});
  replace('AbortSignal', undefined);
  replace('setInterval', callback => { heartbeat = callback; });
  replace('fetch', async (_url, options) => {
    calls.push(options);
    return {ok: true, json: async () => ({countries: [{country: 'BE', count: 1}]})};
  });
  try {
    const label = {textContent: '', hidden: true};
    const listener = trackListeners(label);
    listener.setActive(true);
    await flush();
    assert.equal(calls.length, 2);
    assert.equal(calls[0].method, undefined);
    assert.equal(calls[1].method, 'POST');
    assert.equal(calls[1].keepalive, true);
    const payload = JSON.parse(calls[1].body);
    assert.match(payload.session, /^[a-f0-9-]{14}4[a-f0-9]{3}-[89ab][a-f0-9-]{16}$/);
    assert.match(payload.browser, /^[a-f0-9-]{14}4[a-f0-9]{3}-[89ab][a-f0-9-]{16}$/);
    assert.notEqual(payload.session, payload.browser);
    assert.equal(label.textContent, 'Now listening from: Belgium 1');
    assert.equal(label.hidden, false);
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    heartbeat();
    await flush();
    assert.equal(calls.length, 4);
    assert.deepEqual(JSON.parse(calls[2].body), payload);
    assert.deepEqual(JSON.parse(calls[3].body), payload);
  } finally {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test('native playback recovery requires observed progress, not a pause, seek or stalled clock', () => {
  const media = {currentTime: 9, paused: false, ended: false, seeking: false};
  assert.equal(advancingPlayback(8, media), true);
  assert.equal(advancingPlayback(9, media), false);
  assert.equal(advancingPlayback(10, media), false);
  assert.equal(advancingPlayback(undefined, media), false);
  for (const prop of ['paused', 'ended', 'seeking']) {
    assert.equal(advancingPlayback(8, {...media, [prop]: true}), false);
  }
});

test('foreground native radio renews after waiting without another playing event', async () => {
  class Element extends EventTarget {
    style = {};
    textContent = '';
    setAttribute() {}
    removeAttribute() {}
  }
  const doc = new EventTarget();
  const elements = new Map();
  doc.getElementById = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  doc.body = new Element();
  doc.getElementById('surface').getContext = () => null;
  const form = doc.getElementById('hello');
  form.elements = {namedItem: () => new Element()};
  form.querySelector = () => new Element();
  const stream = doc.getElementById('stream');
  Object.assign(stream, {
    canPlayType: () => 'maybe', readyState: 0, currentTime: 0,
    paused: true, ended: false, seeking: false,
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
  });
  const window = new EventTarget();
  window.setInterval = () => {};
  const old = new Map();
  function replace(key, value) {
    old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {configurable: true, value});
  }
  const now = Date.now;
  const timers = new Map();
  const posts = [];
  const schedule = {
    timezone: 'UTC',
    fallback: {url: 'https://example.test/fallback.mp3'},
    jingles: Array(4).fill('https://example.test/jingle.mp3'),
    slots: Array(48).fill({topic: 'Sample', author: 'Indexmod Radio', audio: 'https://example.test/live.m3u8'}),
  };
  try {
    Date.now = () => Date.UTC(2026, 11, 14, 10, 2);
    replace('document', doc);
    replace('window', window);
    replace('location', {origin: 'https://onair.indexmod.press', href: 'https://onair.indexmod.press/', search: ''});
    replace('requestAnimationFrame', () => {});
    replace('setInterval', () => {});
    replace('setTimeout', (callback, time) => {
      const key = Symbol();
      timers.set(key, {callback, time});
      return key;
    });
    replace('clearTimeout', key => timers.delete(key));
    replace('fetch', async (url, opts) => {
      if (String(url).includes('/api/listeners')) {
        if (opts.method === 'POST') posts.push(JSON.parse(opts.body).active);
        return {ok: true, json: async () => ({countries: []})};
      }
      return {ok: true, json: async () => schedule};
    });
    await import('./docs/app.mjs?listener-test');
    await flush();
    assert.equal(doc.getElementById('author').textContent, 'Indexmod On Air');
    const stationClock = doc.getElementById('clock');
    assert.equal(stationClock.textContent, '10:02:00 UTC');
    assert.equal(stationClock.dateTime, '2026-12-14T10:02:00.000Z');
    const click = new Event('click');
    Object.defineProperty(click, 'target', {value: {closest: () => null}});
    doc.dispatchEvent(click);
    await flush();
    assert.deepEqual(posts, [true]);

    stream.currentTime = 10;
    stream.ontimeupdate();
    stream.onwaiting();
    const timer = [...timers.entries()].find(([, timer]) => timer.time === 5000);
    assert(timer, 'true buffering for five seconds schedules a stop');
    timers.delete(timer[0]);
    timer[1].callback();
    await flush();
    assert.deepEqual(posts, [true, false]);

    stream.ontimeupdate();
    await flush();
    assert.deepEqual(posts, [true, false], 'unchanged media time stays inactive');
    stream.currentTime = 11;
    stream.ontimeupdate();
    await flush();
    assert.deepEqual(posts, [true, false, true], 'time progressed without a playing event');
  } finally {
    Date.now = now;
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
