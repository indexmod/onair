import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {audioAt, clockIn, frameAt, guideAt, isSchedule, normalizeSchedule, sourcePage} from './docs/schedule.mjs';

const publishedSchedule = JSON.parse(await readFile(new URL('./docs/schedule.json', import.meta.url), 'utf8'));
const schedule = {
  ...publishedSchedule,
  slots: Array.from({length: 48}, (_, index) => ({topic: 'Slot ' + index, start: 0}))
};
schedule.slots[2] = {topic: 'Direct audio', url: 'https://example.net/show.m4a', start: 0};
schedule.slots[22] = {topic: 'Design talk', url: 'https://www.youtube.com/watch?v=TehMKdX8t-c', start: 5};
schedule.slots[23] = {topic: 'Design documentary', url: 'https://www3.nhk.or.jp/nhkworld/en/shows/5131002/', start: 0};
const clock = clockIn(schedule.timezone);
const base = Date.parse('2026-12-07T08:00:00Z');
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
      assert.deepEqual(audioAt(frame, schedule.fallback), {url, start: 0});
      assert.equal(frameAt(settings, clock, start + 29_999).jingleIndex, index);
      assert.equal(at(half + 1680 + index * 30 + 9.5).start, 9.5);
      keys.add(at(half + 1680 + index * 30).key);
    });
    assert.equal(keys.size, 4, 'identical URL still restarts the jingle');
    assert.equal(frameAt(settings, clock, starts + 120_000).kind, 'program');
  }
});

test('the 48-entry guide rotates across midnight in half-hour steps', () => {
  const start = Date.parse('2026-12-07T20:50:00Z');
  const guide = age => guideAt(schedule, clock, start + age, start);
  assert.equal(guide(0).prefix, 'NOW');
  assert.equal(guide(0).time, '23:30');
  assert.equal(guide(4000).prefix, 'SOON');
  assert.equal(guide(4000).time, '00:00');
  assert.equal(guide(8000).prefix, 'LATER');
  assert.equal(guide(8000).time, '00:30');
  assert.deepEqual(guide(192000), guide(0));
  const before = frameAt(schedule, clock, Date.parse('2026-12-07T20:59:59.999Z'));
  const after = frameAt(schedule, clock, Date.parse('2026-12-07T21:00:00Z'));
  assert.equal(before.jingleIndex, 3);
  assert.equal(after.time.date, '2026-12-08');
  assert.equal(after.time.slot, 0);
  assert.equal(after.current.topic, before.next.topic);
});

test('program pages are clickable and direct audio remains playable', () => {
  const youtube = at(200);
  const nhk = at(1800);
  const rehab = frameAt(schedule, clock, Date.parse('2026-12-06T22:01:00Z'));
  assert.equal(sourcePage(youtube.url), youtube.url);
  assert.equal(sourcePage(nhk.url), nhk.url);
  assert.equal(sourcePage(rehab.url), '');
  assert.equal(sourcePage('javascript:alert(1)'), '');
  assert.equal(guideAt(schedule, clock, base, base - 4000).link, nhk.url);
  assert.equal(audioAt(nhk, schedule.fallback).program, schedule.fallback);
  assert.equal(audioAt(youtube, schedule.fallback).start, 200);
  assert.deepEqual(audioAt(rehab, schedule.fallback), {url: schedule.slots[2].url, start: 60});
  assert.equal(audioAt(rehab, schedule.fallback, true).url, schedule.fallback.url);
  const audio = 'https://example.net/direct?id=3';
  assert.equal(audioAt({...nhk, current: {...nhk.current, audio}}, schedule.fallback).url, audio);
});
