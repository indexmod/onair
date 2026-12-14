import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {articlePage, clockIn, frameAt, guideAt, isHls, isSchedule, mediaAt, normalizeSchedule} from './docs/schedule.mjs';

const publishedSchedule = JSON.parse(await readFile(new URL('./docs/schedule.json', import.meta.url), 'utf8'));
const schedule = {
  ...publishedSchedule,
  slots: Array.from({length: 48}, (_, index) => ({topic: 'Slot ' + index, start: 0}))
};
schedule.slots[2] = {topic: 'Direct audio', url: 'https://example.net/show.m4a', start: 0};
schedule.slots[22] = {topic: 'Design talk', url: 'https://www.youtube.com/watch?v=TehMKdX8t-c', start: 5};
schedule.slots[23] = {topic: 'Design documentary', url: 'https://www3.nhk.or.jp/nhkworld/en/shows/5131002/', start: 0};
const clock = clockIn(schedule.timezone);
const base = Date.parse('2026-12-07T11:00:00Z');
const at = seconds => frameAt(schedule, clock, base + seconds * 1000);

test('the published lineup has 48 half-hour slots', () => {
  assert.ok(isSchedule(publishedSchedule));
  assert.equal(publishedSchedule.slots.length, 48);
  assert.ok(publishedSchedule.slots.every(slot => !('reservedOn' in slot)));
});

test('older hourly schedules retain their sources and offsets when opened', () => {
  const hour = {topic: 'Hour', url: 'https://example.net/show.mp3', start: 5, reservedOn: '2026-12-07'};
  const old = {
    timezone: schedule.timezone, fallback: schedule.fallback,
    hours: Array(24).fill(hour), jingle: {url: schedule.jingles[0], duration: 30}
  };
  assert.ok(isSchedule(old));
  const migrated = normalizeSchedule(old);
  assert.ok(isSchedule(migrated));
  assert.deepEqual(migrated.jingles, Array(4).fill(old.jingle.url));
  assert.equal(migrated.slots[0].start, 5);
  assert.equal(migrated.slots[1].start, 1805);
  assert.equal(migrated.slots[1].url, hour.url);
  assert.ok(!('reservedOn' in migrated.slots[0]));
});

test('each program has 28 minutes and a new half-hour starts at zero', () => {
  const middle = at(14 * 60);
  assert.equal(middle.current.topic, 'Design talk');
  assert.equal(middle.start, 14 * 60 + 5);
  assert.equal(middle.remaining, '14:00');
  assert.equal(middle.progress, 0.5);
  assert.equal(middle.next.topic, schedule.slots[23].topic);
  const next = at(30 * 60);
  assert.equal(next.time.text, '11:30:00');
  assert.equal(next.current.topic, schedule.slots[23].topic);
  assert.equal(next.start, 0);
  assert.equal(next.remaining, '28:00');
  assert.equal(next.progress, 0);
});

test('each half-hour uses four independent 30-second jingle segments', () => {
  const sources = ['one.mp3', 'two.mp3', 'three.mp3', 'four.mp3'];
  const settings = {...schedule, jingles: sources};
  for (const half of [0, 1800]) {
    const starts = base + (half + 1680) * 1000;
    assert.equal(frameAt(settings, clock, starts - 1).kind, 'program');
    const keys = new Set();
    sources.forEach((url, index) => {
      const start = starts + index * 30_000;
      const frame = frameAt(settings, clock, start);
      assert.equal(frame.kind, 'jingle');
      assert.equal(frame.jingleIndex, index);
      assert.equal(frame.start, 0);
      assert.equal(frame.endsAt, start + 30_000);
      assert.equal(frame.progress, 1);
      assert.equal(frame.remaining, '00:00');
      assert.deepEqual(mediaAt(frame, schedule.fallback), {url, start: 0});
      assert.equal(frameAt(settings, clock, start + 29_999).jingleIndex, index);
      assert.equal(at(half + 1680 + index * 30 + 9.5).start, 9.5);
      keys.add(at(half + 1680 + index * 30).key);
    });
    assert.equal(keys.size, 4, 'identical URL still restarts the jingle');
    assert.equal(frameAt(settings, clock, starts + 120_000).kind, 'program');
  }
});

test('the 48-entry guide rotates across midnight in half-hour steps', () => {
  const start = Date.parse('2026-12-07T23:50:00Z');
  const guide = age => guideAt(schedule, clock, start + age, start);
  assert.equal(guide(0).prefix, 'Now');
  assert.equal(guide(0).time, '23:30');
  assert.equal(guide(4000).prefix, 'Soon');
  assert.equal(guide(4000).time, '00:00');
  assert.equal(guide(8000).prefix, 'Later');
  assert.equal(guide(8000).time, '00:30');
  assert.deepEqual(guide(192000), guide(0));
  const before = frameAt(schedule, clock, Date.parse('2026-12-07T23:59:59.999Z'));
  const after = frameAt(schedule, clock, Date.parse('2026-12-08T00:00:00Z'));
  assert.equal(before.jingleIndex, 3);
  assert.equal(after.time.date, '2026-12-08');
  assert.equal(after.time.slot, 0);
  assert.equal(after.current.topic, before.next.topic);
});

test('the guide links only to a program’s optional Indexmod article', () => {
  const article = 'https://indexmod.press/revolve';
  const articleSlot = {...schedule.slots[23], article};
  const shows = {...schedule, slots: schedule.slots.map((slot, index) => index === 23 ? articleSlot : slot)};
  assert.equal(guideAt(shows, clock, base, base - 4000).article, article);
  assert.equal(guideAt(shows, clock, base, base).article, '');
  assert.equal(articlePage('https://youtube.com/watch?v=TehMKdX8t-c'), '');
  assert.equal(articlePage('https://indexmod.press.evil.example/revolve'), '');
  assert.equal(articlePage('http://indexmod.press/revolve'), '');
  assert.equal(articlePage('https://indexmod.press/'), '');
});

test('playback selects YouTube clips and uses reserve music only for empty sources', () => {
  const youtube = at(200);
  const externalPage = at(1800);
  const direct = frameAt(schedule, clock, Date.parse('2026-12-07T01:01:00Z'));
  assert.deepEqual(mediaAt(youtube, schedule.fallback), {videoId: 'TehMKdX8t-c', start: 205});
  assert.deepEqual(mediaAt({...youtube, url: 'https://youtu.be/TehMKdX8t-c?t=33'}, schedule.fallback),
    {videoId: 'TehMKdX8t-c', start: 205});
  assert.equal(mediaAt({...youtube, url: 'https://youtube.com.evil.example/watch?v=TehMKdX8t-c'}, schedule.fallback),
    null);
  assert.equal(mediaAt(externalPage, schedule.fallback), null);
  assert.deepEqual(mediaAt(direct, schedule.fallback), {url: schedule.slots[2].url, start: 60});
  assert.equal(mediaAt(at(3600), schedule.fallback).program, schedule.fallback);
  const audio = 'https://example.net/direct?id=3';
  assert.equal(mediaAt({...youtube, current: {...youtube.current, audio}}, schedule.fallback).url, audio);
  const stream = 'https://example.net/stream.m3u8';
  assert.ok(isHls(stream));
  assert.deepEqual(mediaAt({...externalPage, current: {...externalPage.current, audio: stream}}, schedule.fallback),
    {url: stream, start: 0});
});

test('the published UTC schedule carries the four original documentary start instants', () => {
  assert.equal(publishedSchedule.timezone, 'UTC');
  const times = publishedSchedule.slots.flatMap(({topic}, index) =>
    topic === 'Fashion Weeks After 1991' ? [index] : []);
  assert.deepEqual(times, [1, 13, 25, 37]);
});

test('rotating Moscow slots left six preserves program media and jingles at real-world instants', () => {
  const moscow = {...schedule, timezone: 'Europe/Moscow'};
  const utc = {...moscow, timezone: 'UTC', slots: moscow.slots.slice(6).concat(moscow.slots.slice(0, 6))};
  const moscowClock = clockIn(moscow.timezone);
  const utcClock = clockIn(utc.timezone);
  // Start before Moscow's midnight and exercise all UTC slots, including the UTC day rollover.
  const day = Date.parse('2026-12-14T20:30:00Z');
  for (let slot = 0; slot < 49; slot++) {
    for (const second of [0, 1, 1679, 1680, 1710, 1740, 1770, 1799.999]) {
      const now = day + (slot * 1800 + second) * 1000;
      const before = frameAt(moscow, moscowClock, now);
      const after = frameAt(utc, utcClock, now);
      for (const field of ['current', 'next', 'kind', 'url', 'start', 'jingleIndex', 'endsAt', 'key', 'remaining', 'progress']) {
        assert.deepEqual(after[field], before[field], field + ' at ' + new Date(now).toISOString());
      }
      assert.deepEqual(mediaAt(after, utc.fallback), mediaAt(before, moscow.fallback));
    }
  }
});
