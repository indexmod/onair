import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {clockIn, frameAt, isReserved, isSchedule, youtubeId} from './docs/schedule.mjs';

const schedule = JSON.parse(await readFile(new URL('./docs/schedule.json', import.meta.url), 'utf8'));
const clock = clockIn(schedule.timezone);
const frame = iso => frameAt(schedule, clock, Date.parse(iso));

test('snapshot and independent 24-hour lineup', () => {
  assert.ok(isSchedule(schedule));
  assert.equal(schedule.hours.filter(item => item.topic && item.url).length, 24);
  assert.equal(schedule.hours.filter(item => youtubeId(item.url)).length, 23);
  assert.match(schedule.hours[1].url, /\.m4a$/);
});

test('same live position and progress as the station clock', () => {
  const result = frame('2026-12-07T08:29:45Z');
  assert.equal(result.time.text, '11:29:45');
  assert.equal(result.current.topic, 'Greeks at Home');
  assert.equal(result.start, 1790);
  assert.equal(result.remaining, '29:45');
  assert.equal(result.progress, 0.5);
});

test('last 30 seconds are the station ID with rollover across midnight', () => {
  const before = frame('2026-12-07T20:59:29.900Z');
  const id = frame('2026-12-07T20:59:39.500Z');
  const after = frame('2026-12-07T21:00:00Z');
  assert.equal(before.kind, 'program');
  assert.equal(id.kind, 'jingle');
  assert.equal(id.start, 9.5);
  assert.equal(id.progress, 1);
  assert.equal(id.next.topic, 'See Everything');
  assert.equal(after.time.date, '2026-12-08');
  assert.equal(after.current.topic, id.next.topic);
  assert.equal(after.progress, 0);
  assert.notEqual(after.key, id.key);
  assert.ok(isReserved(after.current, '2026-12-07'));
  assert.ok(!isReserved(after.current, after.time.date));
});

test('recognizes YouTube URLs and rejects lookalike domains', () => {
  assert.equal(youtubeId('https://youtu.be/FO55XSs1guE?t=14'), 'FO55XSs1guE');
  assert.equal(youtubeId('https://youtube.com/shorts/FO55XSs1guE'), 'FO55XSs1guE');
  assert.equal(youtubeId('https://not-youtube.com/?v=FO55XSs1guE'), '');
});
