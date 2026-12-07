import {isSchedule, normalizeSchedule} from './schedule.mjs?v=5';

const repo = 'indexmod/onair';
const file = 'docs/schedule.json';
const raw = 'https://raw.githubusercontent.com/' + repo + '/';
const branch = 'main';
export const refreshInterval = 20_000;

export async function readLiveSchedule(staticUrl, {commit, allowStatic = true} = {}) {
  const isProduction = ['onair.indexmod.press', 'indexmod.github.io'].includes(new URL(staticUrl).hostname);
  if (isProduction) {
    const ref = /^[a-f0-9]{40}$/.test(commit || '') ? commit : branch;
    const version = Math.floor(Date.now() / refreshInterval);
    try {
      return await readJson(raw + ref + '/' + file + '?v=' + version, AbortSignal.timeout(4500));
    } catch (error) {
      // A stale Pages build must never overwrite a schedule already playing.
      if (commit || !allowStatic) throw error;
    }
  }
  return readJson(staticUrl, AbortSignal.timeout(4500));
}

async function readJson(url, signal) {
  const response = await fetch(url, {cache: 'no-store', signal});
  if (!response.ok) throw Error('Could not load the schedule.');
  const data = await response.json();
  if (!isSchedule(data)) throw Error('Invalid schedule.');
  return normalizeSchedule(data);
}
