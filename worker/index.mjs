import {articlePage, isSchedule, normalizeSchedule, slotLabel, slotsPerDay} from '../docs/schedule.mjs';
import {publishSchedule, readGitHubSchedule, ScheduleConflict} from './github.mjs';

const publicOrigins = new Set(['https://onair.indexmod.press', 'https://indexmod.github.io']);
const editorOrigin = 'https://onair-api.indexmod.press';
const leaseSeconds = 90;
const identifier = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const sha = /^[a-f0-9]{40}$/;
const noCache = {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'};
let accessKeys;

function json(data, status = 200, headers = {}) {
  return Response.json(data, {status, headers: {...noCache, ...headers}});
}

async function readJson(request, maxBytes) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let source = '';
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) return JSON.parse(source + decoder.decode());
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        return null;
      }
      source += decoder.decode(value, {stream: true});
    }
  } catch {
    return null;
  }
}

function decodeBase64Url(value) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), character => character.charCodeAt(0));
}

async function accessPublicKey(team, kid) {
  if (accessKeys?.team !== team || accessKeys.expires < Date.now() ||
      (!accessKeys.keys.some(key => key.kid === kid) && accessKeys.refreshAt <= Date.now())) {
    const response = await fetch(team + '/cdn-cgi/access/certs', {signal: AbortSignal.timeout(5000)});
    if (!response.ok) return null;
    const {keys} = await response.json();
    accessKeys = {team, keys, expires: Date.now() + 300_000, refreshAt: Date.now() + 15_000};
  }
  const jwk = accessKeys.keys.find(key => key.kid === kid && key.kty === 'RSA');
  return jwk && crypto.subtle.importKey('jwk', jwk, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['verify']);
}

async function isEditor(request, env) {
  const team = env.ACCESS_TEAM_URL?.replace(/\/$/, '');
  if (!/^https:\/\/[a-z\d-]+\.cloudflareaccess\.com$/.test(team ?? '') || !env.ACCESS_AUD) return false;
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || token.length > 8192) return false;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const [header, body, signature] = parts;
    const decode = value => JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
    const {alg, kid} = decode(header);
    const {aud, iss, exp, nbf} = decode(body);
    const now = Math.floor(Date.now() / 1000);
    if (alg !== 'RS256' || typeof kid !== 'string' || iss !== team || !Array.isArray(aud) ||
        !aud.includes(env.ACCESS_AUD) || typeof exp !== 'number' || exp <= now ||
        (nbf !== undefined && (typeof nbf !== 'number' || nbf > now))) return false;
    const key = await accessPublicKey(team, kid);
    return Boolean(key && await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key,
      decodeBase64Url(signature), new TextEncoder().encode(header + '.' + body)));
  } catch {
    return false;
  }
}

function secureLink(value) {
  if (!value) return value === '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

function validSlot(slot) {
  if (!slot || typeof slot !== 'object' || Array.isArray(slot)) return false;
  const fields = {topic: 120, author: 80, url: 2048, audio: 2048, article: 2048};
  return Object.entries(fields).every(([name, limit]) => slot[name] === undefined ||
    (typeof slot[name] === 'string' && slot[name].length <= limit)) &&
    [slot.url, slot.audio].every(value => value === undefined || secureLink(value)) &&
    (!slot.article || Boolean(articlePage(slot.article))) &&
    (slot.start === undefined || (Number.isFinite(slot.start) && slot.start >= 0));
}

async function editor(request, env, path) {
  if (!await isEditor(request, env)) return json({error: 'Open the editor through Cloudflare Access.'}, 401);
  if (path === '/admin/' && request.method === 'GET') {
    const ref = env.EDITOR_REF || 'main';
    const file = 'https://raw.githubusercontent.com/indexmod/onair/' + encodeURIComponent(ref) + '/docs/admin/editor.html';
    const upstream = await fetch(file, {headers: {'Cache-Control': 'no-cache'}, signal: AbortSignal.timeout(5000)});
    if (!upstream.ok) return json({error: 'The editor is temporarily unavailable.'}, 503);
    return new Response(upstream.body, {headers: {
      ...noCache,
      'Content-Type': 'text/html; charset=utf-8',
      'X-Robots-Tag': 'noindex',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src https://onair.indexmod.press; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    }});
  }
  if (path !== '/api/editor') return json({error: 'Page not found.'}, 404);
  if (!env.GITHUB_TOKEN) return json({error: 'The editor has no GitHub connection yet.'}, 503);
  try {
    if (request.method === 'GET') return json(await readGitHubSchedule(env.GITHUB_TOKEN));
    if (request.method !== 'PUT') return json({error: 'Method not allowed.'}, 405);
    if (request.headers.get('Origin') !== editorOrigin) return json({error: 'Use the radio editor to save changes.'}, 403);
    const edit = await readJson(request, 96_000);
    if (Number.isInteger(edit?.index) && edit.index >= 0 && edit.index < slotsPerDay &&
        edit.previous && typeof edit.previous === 'object' && validSlot(edit.slot)) {
      const action = edit.slot.topic || edit.slot.url || edit.slot.audio || edit.slot.author || edit.slot.article
        ? 'Update' : 'Clear';
      return json(await publishSchedule(env.GITHUB_TOKEN, null, {
        index: edit.index, previous: edit.previous, slot: edit.slot,
        message: action + ' the ' + slotLabel(edit.index) + ' radio slot'
      }));
    }
    if (typeof edit?.sha === 'string' && sha.test(edit.sha) && isSchedule(edit.schedule)) {
      const schedule = normalizeSchedule(edit.schedule);
      if (schedule.slots.every(validSlot)) return json(await publishSchedule(env.GITHUB_TOKEN, {sha: edit.sha},
        {schedule, message: 'Publish the radio schedule'}));
    }
    return json({error: 'The schedule data is invalid.'}, 400);
  } catch (error) {
    if (error instanceof ScheduleConflict) return json({error: error.message}, 409);
    return json({error: 'GitHub could not save or load the schedule.'}, 502);
  }
}

async function listeners(request, database) {
  const origin = request.headers.get('Origin');
  if (origin && !publicOrigins.has(origin)) return json({error: 'Unexpected origin.'}, 403);
  const cors = origin ? {'Access-Control-Allow-Origin': origin, Vary: 'Origin'} : {};
  if (!database) return json({error: 'Listener counts are unavailable.'}, 503, cors);
  const now = Math.floor(Date.now() / 1000);
  if (request.method === 'POST') {
    if (!origin) return json({error: 'Origin required.'}, 403);
    const data = await readJson(request, 256);
    if (typeof data?.session !== 'string' || !identifier.test(data.session)) {
      return json({error: 'Invalid listener session.'}, 400, cors);
    }
    if (data.active === false) {
      await database.prepare('DELETE FROM listeners WHERE session = ?').bind(data.session).run();
    } else if (data.active === true && typeof data.browser === 'string' && identifier.test(data.browser)) {
      const country = request.cf?.country;
      if (/^[A-Z]{2}$/.test(country ?? '') && country !== 'XX') {
        await database.prepare(`INSERT INTO listeners (session, browser, country, expires) VALUES (?, ?, ?, ?)
          ON CONFLICT(session) DO UPDATE SET browser = excluded.browser, country = excluded.country, expires = excluded.expires`)
          .bind(data.session, data.browser, country, now + leaseSeconds).run();
      }
    } else {
      return json({error: 'Invalid listener session.'}, 400, cors);
    }
  } else if (request.method !== 'GET') {
    return json({error: 'Method not allowed.'}, 405, cors);
  }
  const {results} = await database.prepare(`SELECT country, COUNT(DISTINCT browser) AS count FROM listeners
    WHERE expires > ? GROUP BY country ORDER BY count DESC, country ASC`).bind(now).all();
  return json({countries: results}, 200, cors);
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/api/listeners') {
      try {
        return await listeners(request, env.LISTENERS);
      } catch {
        const origin = request.headers.get('Origin');
        return json({error: 'Listener counts are unavailable.'}, 503,
          publicOrigins.has(origin) ? {'Access-Control-Allow-Origin': origin, Vary: 'Origin'} : {});
      }
    }
    if (path === '/admin/' || path === '/api/editor') return editor(request, env, path);
    return json({error: 'Page not found.'}, 404);
  },
  async scheduled(_event, env) {
    const now = Math.floor(Date.now() / 1000);
    await env.LISTENERS.prepare('DELETE FROM listeners WHERE expires <= ?').bind(now).run();
  }
};
