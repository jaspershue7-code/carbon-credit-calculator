import test from 'node:test';
import assert from 'node:assert/strict';
import '../site/outreach.js';
import { makeHandler } from '../netlify/functions/team.mjs';
const O = globalThis.TWOutreach;

const memory = () => { let s = null; return () => ({ read: async () => s && JSON.parse(JSON.stringify(s)), write: async v => { s = JSON.parse(JSON.stringify(v)); } }); };
const call = (h, body) => h(new Request('http://x/api/team', { method: 'POST', body: JSON.stringify(body) })).then(async r => ({ status: r.status, data: await r.json() }));
const mk = () => makeHandler({ env: { AI_ACCESS_CODE: 'secret' }, state: memory() });

test('rejects wrong or missing code, and works only as POST', async () => {
  const h = mk();
  assert.equal((await call(h, { action: 'load' })).status, 401);
  assert.equal((await call(h, { code: 'nope', action: 'load' })).status, 401);
  assert.equal((await h(new Request('http://x/api/team'))).status, 405);
  assert.equal((await makeHandler({ env: {} })(new Request('http://x', { method: 'POST', body: '{}' }))).status, 503);
});
test('watch add, duplicate, remove, batch', async () => {
  const h = mk(), code = 'secret';
  let r = await call(h, { code, action: 'watch', by: 'Jasper', items: [{ key: 'acme', name: 'Acme', on: true }, { key: 'beta', name: 'Beta', on: true }] });
  assert.deepEqual(Object.keys(r.data.state.watch), ['acme', 'beta']);
  assert.equal(r.data.state.watch.acme.by, 'Jasper');
  r = await call(h, { code, action: 'watch', by: 'Other', items: [{ key: 'acme', name: 'Acme 2', on: true }] });
  assert.equal(r.data.state.watch.acme.by, 'Jasper', 'a second add does not overwrite the first');
  r = await call(h, { code, action: 'watch', items: [{ key: 'acme', on: false }] });
  assert.deepEqual(Object.keys(r.data.state.watch), ['beta']);
  assert.equal((await call(h, { code, action: 'watch', items: [] })).status, 400);
  assert.equal((await call(h, { code, action: 'watch', items: [{ key: '' }] })).status, 400);
});
test('outreach saves, validates and clears', async () => {
  const h = mk(), code = 'secret';
  let r = await call(h, { code, action: 'outreach', key: 'acme', name: 'Acme', status: 'Contacted', note: 'emailed Priya', by: 'Jasper' });
  assert.equal(r.data.state.outreach.acme.status, 'Contacted');
  assert.equal((await call(h, { code, action: 'outreach', key: 'acme', status: 'Bogus' })).status, 400);
  r = await call(h, { code, action: 'outreach', key: 'acme', name: 'Acme', status: 'Not contacted', note: 'still a note' });
  assert.ok(r.data.state.outreach.acme, 'default status with a note is kept');
  r = await call(h, { code, action: 'outreach', key: 'acme', name: 'Acme', status: 'Not contacted', note: '' });
  assert.equal(r.data.state.outreach.acme, undefined);
  r = await call(h, { code, action: 'load' });
  assert.deepEqual(r.data.state, { watch: {}, outreach: {} });
  assert.equal((await call(h, { code, action: 'nope' })).status, 400);
});
test('long text is cut, not stored whole', async () => {
  const h = mk();
  const r = await call(h, { code: 'secret', action: 'outreach', key: 'a', name: 'A', status: 'Won', note: 'x'.repeat(5000), by: 'y'.repeat(500) });
  assert.equal(r.data.state.outreach.a.note.length, 1000);
  assert.equal(r.data.state.outreach.a.by.length, 60);
});
test('status lists match between page and server', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../netlify/functions/team.mjs', import.meta.url), 'utf8');
  assert.ok(src.includes(JSON.stringify(O.STATUSES).replace(/"/g, "'").replace(/,/g, ', ')));
});

const co = (name, dates, kind = '') => ({ id: name, key: name.toLowerCase(), name, kind, tx: dates.map(d => [d, 100, 'TW1', '2020', 'Tradewater', '', '']) });
test('months math', () => {
  assert.equal(O.addMonths('2026-05-31', -3), '2026-02-28');
  assert.equal(O.addMonths('2026-03-15', -12), '2025-03-15');
  assert.equal(O.monthsBetween('2025-05-27', '2026-05-27'), 12);
  assert.equal(O.monthsBetween('2025-05-28', '2026-05-27'), 11);
});
test('lapsed, active and new are measured from the data end date', () => {
  const isTw = t => t[2] === 'TW1';
  const cos = [co('Old', ['2023-01-10', '2024-02-01']), co('Recent', ['2025-12-01']), co('Fresh', ['2026-05-20']), co('Edge', ['2025-05-20']),
    co('Mid', ['2025-05-19']), co('Broker', ['2020-01-01'], 'intermediary'), co('NoDate', ['']), co('Other', ['2020-01-01'])];
  cos[7].tx[0][2] = 'OTHER9';
  const { asOf, rows } = O.build(cos, isTw);
  assert.equal(asOf, '2026-05-20');
  const names = s => O.pick(rows, asOf, s, 12).map(r => r.c.name);
  assert.deepEqual(names('lapsed'), ['Old', 'Mid']);
  assert.deepEqual(names('active').sort(), ['Edge', 'Fresh', 'Recent']);
  assert.deepEqual(names('new'), ['Fresh']);
  assert.ok(!rows.some(r => ['Broker', 'NoDate', 'Other'].includes(r.c.name)), 'intermediaries, undated and non-Tradewater are excluded');
  assert.deepEqual(O.pick(rows, asOf, 'lapsed', 6).map(r => r.c.name), ['Old', 'Edge', 'Mid']);
  assert.equal(O.why(rows.find(r => r.c.name === 'Old')), '2 retirements in 2 years. Quiet for 27 months.');
  assert.equal(O.why(rows.find(r => r.c.name === 'Fresh')), '1 retirement in 1 year. Retired in the final month of the data.');
});
