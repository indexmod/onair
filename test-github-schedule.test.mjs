import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {publishSchedule} from './docs/github-schedule.mjs';

const initial = JSON.parse(await readFile(new URL('./docs/schedule.json', import.meta.url), 'utf8'));

test('clearing a card writes the JSON and preserves a concurrent edit in another slot', async t => {
  const baseline = {sha: 'original', schedule: initial};
  const latest = structuredClone(initial);
  const cleared = {topic: '', author: '', url: '', article: '', start: 0};
  let sha = baseline.sha;
  let writes = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).pathname, '/repos/indexmod/onair/contents/docs/schedule.json');
    assert.equal(options.headers.Authorization, 'Bearer example-token');
    if (options.method !== 'PUT') {
      return Response.json({sha, encoding: 'base64', content: Buffer.from(JSON.stringify(latest)).toString('base64')});
    }
    const body = JSON.parse(options.body);
    assert.equal(body.branch, 'main');
    assert.equal(body.sha, sha);
    if (++writes === 1) {
      latest.slots[2].topic = 'D’autres idées';
      sha = 'concurrent';
      return new Response(null, {status: 409});
    }
    const updated = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8'));
    assert.deepEqual(updated, {...latest, slots: [cleared, ...latest.slots.slice(1)]});
    return Response.json({content: {sha: 'updated'}, commit: {sha: 'new-commit'}});
  });
  const result = await publishSchedule('example-token', baseline, {index: 0, slot: cleared, message: 'Clear slot'});
  assert.equal(result.commit, 'new-commit');
  assert.deepEqual(result.schedule.slots[0], cleared);
  assert.equal(result.schedule.slots[2].topic, 'D’autres idées');
});

test('a concurrent edit to the same slot is reported and never overwritten', async t => {
  const updated = structuredClone(initial);
  updated.slots[0].topic = 'Changed by another editor';
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.method, undefined);
    return Response.json({sha: 'changed', encoding: 'base64', content: Buffer.from(JSON.stringify(updated)).toString('base64')});
  });
  await assert.rejects(publishSchedule('example-token', {sha: 'original', schedule: initial}, {
    index: 0, slot: {topic: 'My change'}, message: 'Change slot'
  }), /This slot changed on GitHub/);
});
