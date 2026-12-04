// Netlify Function behind sign-in, the shared watchlist and outreach notes: POST /api/team
// Every request carries the team access code. The same code unlocks the AI (ask.mjs).
//
// Settings (Netlify: Site configuration > Environment variables):
//   AI_ACCESS_CODE   required. The one code the whole team types to sign in.
//
// Requests are JSON: { code, action, ... }
//   load                                   -> { state: { watch, outreach } }
//   watch    { items: [{ key, name, on }], by }
//   outreach { key, name, status, note, by }
//
// Everything lives in one Netlify Blobs entry. Each save reads it, changes it and writes it back, so two people saving
// in the same instant can overwrite each other. For a small team that is rare, and the page reloads the list after a failed save.
import { createHash, timingSafeEqual } from 'node:crypto';
import { getStore } from '@netlify/blobs';

const STATUSES = ['Not contacted', 'Contacted', 'In conversation', 'Won', 'Not interested'];   // same list as site/outreach.js
const MAX_WATCH = 500, MAX_OUTREACH = 3000, MAX_BATCH = 200;
const MAX_KEY = 120, MAX_NAME = 200, MAX_NOTE = 1000, MAX_BY = 60;

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const digest = s => createHash('sha256').update(String(s)).digest();
const sameCode = (a, b) => timingSafeEqual(digest(a), digest(b));
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const blobState = () => {
  const store = getStore('team');
  return {
    async read() { const s = await store.get('state', { type: 'json' }); return s && typeof s === 'object' ? s : null; },
    async write(s) { await store.setJSON('state', s); },
  };
};
const clean = s => ({ watch: s && typeof s.watch === 'object' && s.watch ? s.watch : {}, outreach: s && typeof s.outreach === 'object' && s.outreach ? s.outreach : {} });

export function makeHandler({ env = process.env, state = blobState } = {}) {
  return async function handler(req) {
    if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
    if (!env.AI_ACCESS_CODE) return json(503, { error: 'Sign-in is not set up yet. Ask whoever runs the site to add AI_ACCESS_CODE in Netlify.' });

    let body;
    try { body = await req.json(); } catch (e) { return json(400, { error: 'Bad request.' }); }
    const { code, action } = body || {};
    if (typeof code !== 'string' || !sameCode(code, env.AI_ACCESS_CODE)) return json(401, { error: 'Wrong or missing access code.' });

    const store = state();
    let s;
    try { s = clean(await store.read()); } catch (e) { console.error('team read failed', e); return json(503, { error: 'The shared list could not be loaded. Try again.' }); }
    if (action === 'load') return json(200, { state: s });

    const by = str(body.by, MAX_BY) || 'Unknown';
    const at = new Date().toISOString().slice(0, 10);

    if (action === 'watch') {
      if (!Array.isArray(body.items) || !body.items.length || body.items.length > MAX_BATCH) return json(400, { error: 'Send between 1 and ' + MAX_BATCH + ' companies at a time.' });
      for (const it of body.items) {
        const key = str(it && it.key, MAX_KEY);
        if (!key) return json(400, { error: 'A company is missing its key.' });
        if (it.on === false) delete s.watch[key];
        else {
          if (!s.watch[key] && Object.keys(s.watch).length >= MAX_WATCH) return json(400, { error: `The watchlist is full (${MAX_WATCH} companies).` });
          s.watch[key] = s.watch[key] || { name: str(it.name, MAX_NAME) || key, by, at };
        }
      }
    } else if (action === 'outreach') {
      const key = str(body.key, MAX_KEY), status = str(body.status, 40), note = str(body.note, MAX_NOTE);
      if (!key) return json(400, { error: 'A company is missing its key.' });
      if (!STATUSES.includes(status)) return json(400, { error: 'Unknown status.' });
      if (status === 'Not contacted' && !note) delete s.outreach[key];   // back to the default: keep nothing
      else {
        if (!s.outreach[key] && Object.keys(s.outreach).length >= MAX_OUTREACH) return json(400, { error: 'Too many outreach records.' });
        s.outreach[key] = { name: str(body.name, MAX_NAME) || key, status, note, by, at };
      }
    } else return json(400, { error: 'Unknown action.' });

    try { await store.write(s); } catch (e) { console.error('team write failed', e); return json(503, { error: 'The change could not be saved. Try again.' }); }
    return json(200, { state: s });
  };
}

export default makeHandler();
export const config = { path: '/api/team' };
