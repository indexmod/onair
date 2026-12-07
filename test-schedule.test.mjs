import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {audioAt, clockIn, frameAt, guideAt, isReserved, isSchedule, youtubeId} from './docs/schedule.mjs';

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


test('guide rotates one program at a time through the following midnight', () => {
  const started = Date.parse('2026-12-07T20:20:00Z');
  const guide = age => guideAt(schedule, clock, started + age, started);
  assert.deepEqual(guide(0), {prefix: 'NOW', time: '23:00', topic: 'There’s No Stopping Now'});
  assert.deepEqual(guide(4000), {prefix: 'SOON', time: '00:00', topic: 'See Everything'});
  assert.deepEqual(guide(8000), {prefix: 'LATER', time: '01:00', topic: 'Rehab'});
  assert.deepEqual(guide(96000), guide(0));
});

test('audio selection skips video links, prefers a direct alternate, and preserves the jingle', () => {
  const video = frame('2026-12-07T08:29:45Z');
  const rehab = frame('2026-12-06T22:01:00Z');
  const id = frame('2026-12-07T20:59:39.500Z');
  assert.equal(audioAt(video, schedule.fallback).program, schedule.fallback);
  assert.equal(audioAt(video, schedule.fallback).start, 1785);
  assert.equal(audioAt(video, {url: 'https://youtu.be/FO55XSs1guE'}), null);
  assert.deepEqual(audioAt(rehab, schedule.fallback), {url: schedule.hours[1].url, start: 60});
  assert.equal(audioAt(rehab, schedule.fallback, true).url, schedule.fallback.url);
  const alternate = 'https://example.net/direct.mp3';
  assert.equal(audioAt({...video, current: {...video.current, audio: alternate}}, schedule.fallback).url, alternate);
  assert.deepEqual(audioAt(id, schedule.fallback), {url: schedule.jingle.url, start: 9.5});
});
