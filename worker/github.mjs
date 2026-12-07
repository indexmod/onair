import {isSchedule, normalizeSchedule} from '../docs/schedule.mjs';

const api = 'https://api.github.com/repos/indexmod/onair/contents/docs/schedule.json';
const branch = 'main';

export class ScheduleConflict extends Error {}

function headers(token) {
  return {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Indexmod-onair',
    Authorization: 'Bearer ' + token,
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

function checkResponse(response) {
  if (response.ok) return;
  if ([401, 403, 404].includes(response.status)) {
    throw Error('Check the GitHub token and its Contents write permission for indexmod/onair.');
  }
  throw Error('GitHub could not save the schedule. Try again.');
}

export async function readGitHubSchedule(token) {
  const response = await fetch(api + '?ref=' + branch, {
    headers: headers(token), cache: 'no-store', signal: AbortSignal.timeout(15_000)
  });
  checkResponse(response);
  const data = await response.json();
  if (data.encoding !== 'base64') throw Error('Invalid schedule file.');
  const bytes = Uint8Array.from(atob(data.content), character => character.charCodeAt(0));
  const schedule = JSON.parse(new TextDecoder().decode(bytes));
  if (!isSchedule(schedule)) throw Error('Invalid schedule file.');
  return {sha: data.sha, schedule: normalizeSchedule(schedule)};
}

const equal = (first, second) => JSON.stringify(first) === JSON.stringify(second);

export async function publishSchedule(token, baseline, edit) {
  let latest = await readGitHubSchedule(token);
  for (let attempt = 0; attempt < 3; attempt++) {
    let updated = edit.schedule;
    if ('index' in edit) {
      const current = latest.schedule.slots[edit.index];
      if (equal(current, edit.slot)) return latest;
      if (!equal(current, edit.previous ?? baseline.schedule.slots[edit.index])) {
        throw new ScheduleConflict('This slot changed on GitHub. Reload the live schedule and retry.');
      }
      const slots = latest.schedule.slots.slice();
      slots[edit.index] = edit.slot;
      updated = {...latest.schedule, slots};
    } else if (latest.sha !== baseline.sha) {
      throw new ScheduleConflict('The live schedule changed. Reload it before publishing an imported schedule.');
    }
    if (equal(latest.schedule, updated)) return latest;

    updated = {...updated, updatedAt: new Date(Math.max(Date.now(), (Date.parse(latest.schedule.updatedAt) || 0) + 1)).toISOString()};
    const json = JSON.stringify(updated, null, 2) + '\n';
    const bytes = new TextEncoder().encode(json);
    const content = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
    const response = await fetch(api, {
      method: 'PUT',
      headers: {...headers(token), 'Content-Type': 'application/json'},
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({message: edit.message, content, branch, sha: latest.sha})
    });
    if (![409, 422].includes(response.status)) {
      checkResponse(response);
      const result = await response.json();
      return {schedule: updated, sha: result.content.sha, commit: result.commit.sha};
    }
    const fresh = await readGitHubSchedule(token);
    if (fresh.sha === latest.sha) checkResponse(response);
    latest = fresh;
  }
  throw new ScheduleConflict('The schedule is being edited elsewhere. Try again.');
}
