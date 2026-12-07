import {isSchedule, normalizeSchedule} from './schedule.mjs?v=5';

const repo = 'indexmod/onair';
const file = 'docs/schedule.json';
const api = 'https://api.github.com/repos/' + repo + '/contents/' + file;
const raw = 'https://raw.githubusercontent.com/' + repo + '/';
const branch = 'main';
export const refreshInterval = 20_000;

const revisionOf = value => Date.parse(value.updatedAt) || 0;
let newestSchedule;

export async function readLiveSchedule(staticUrl, {commit, allowStatic = true} = {}) {
  const isProduction = ['onair.indexmod.press', 'indexmod.github.io'].includes(new URL(staticUrl).hostname);
  if (!isProduction) return readJson(staticUrl, AbortSignal.timeout(4500));
  const version = Math.floor(Date.now() / refreshInterval);
  const ref = /^[a-f0-9]{40}$/.test(commit || '') ? commit : branch;
  const pageUrl = new URL(staticUrl);
  pageUrl.searchParams.set('v', version);
  const results = await Promise.allSettled([
    readJson(raw + ref + '/' + file + '?v=' + version, AbortSignal.timeout(4500)),
    ...(commit || (!allowStatic && !newestSchedule) ? [] :
      [readJson(pageUrl, AbortSignal.timeout(4500))])
  ]);
  const available = results.filter(result => result.status === 'fulfilled').map(result => result.value);
  if (!available.length) throw Error('Could not load the schedule.');
  const selected = available.reduce((best, value) => revisionOf(value) > revisionOf(best) ? value : best);
  // CDN copies can arrive out of order, including immediately after a restore.
  if (newestSchedule && revisionOf(newestSchedule) > revisionOf(selected)) return newestSchedule;
  newestSchedule = selected;
  return selected;
}

async function readJson(url, signal) {
  const response = await fetch(url, {cache: 'no-store', signal});
  if (!response.ok) throw Error('Could not load the schedule.');
  const data = await response.json();
  if (!isSchedule(data)) throw Error('Invalid schedule.');
  return normalizeSchedule(data);
}

function headers(token) {
  return {
    Accept: 'application/vnd.github+json',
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
      if (!equal(current, baseline.schedule.slots[edit.index])) {
        throw Error('This slot changed on GitHub. Reload the live schedule and retry.');
      }
      const slots = latest.schedule.slots.slice();
      slots[edit.index] = edit.slot;
      updated = {...latest.schedule, slots};
    } else if (latest.sha !== baseline.sha) {
      throw Error('The live schedule changed. Reload it before publishing an imported schedule.');
    }
    if (equal(latest.schedule, updated)) return latest;

    updated = {...updated, updatedAt: new Date(Math.max(Date.now(), revisionOf(latest.schedule) + 1)).toISOString()};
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
  throw Error('The schedule is being edited elsewhere. Try again.');
}
