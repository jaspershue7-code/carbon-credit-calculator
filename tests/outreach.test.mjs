import test from 'node:test';
import assert from 'node:assert/strict';
import '../site/outreach.js';
const O = globalThis.TWOutreach;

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

test('intermediaries: own retirements plus those named on a customer, no double counting', () => {
  const isTw = x => x[2] === 'TW1', nk = n => n.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\binc\b/g, '').trim();
  const broker = { id: 'patch', key: 'patch', name: 'Patch', kind: 'intermediary', tx: [['2025-01-10', 500, 'TW1', '', 'Tradewater', 'Patch', ''], ['2026-05-01', 100, 'TW1', '', 'Tradewater', '', '']] };
  const cust = { id: 'duke', key: 'duke', name: 'Duke', kind: '', tx: [['2026-01-05', 50, 'TW1', '', 'Tradewater', 'Patch, Inc', ''], ['2026-01-06', 70, 'TW1', '', 'Tradewater', 'Solo Broker', '']] };
  const other = { id: 'x', key: 'x', name: 'X', kind: '', tx: [['2020-01-01', 999, 'OTHER', '', 'Other', 'Patch', '']] };
  const rows = O.intermediaries([broker, cust, other], isTw, nk, '2026-05-27');
  const patch = rows.find(r => r.key === 'patch'), solo = rows.find(r => r.key === 'solo broker');
  assert.equal(patch.credits, 500 + 100 + 50, 'own retirement counted once, plus the one named on Duke');
  assert.equal(patch.count, 3);
  assert.deepEqual([...patch.customers.values()], ['Duke']);
  assert.equal(patch.last, '2026-05-01');
  assert.equal(solo.credits, 70); assert.equal(solo.c, null);
  assert.equal(rows[0].key, 'patch', 'biggest first');
  assert.equal(O.whyIntermediary(patch), 'Named buyers: Duke. 3 retirements. Retired in the final month of the data.');
  assert.match(O.whyIntermediary(solo), /^Named buyers: Duke\. 1 retirement\./);
  const lone = O.intermediaries([{ id: 'l', key: 'l', name: 'Lone', kind: 'intermediary', tx: [['2025-01-01', 5, 'TW1', '', 'T', '', '']] }], isTw, nk, '2026-05-27')[0];
  assert.match(O.whyIntermediary(lone), /^No end customers named\. 1 retirement\. Quiet for 16 months\./);
});
