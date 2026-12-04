// Outreach logic with no page code in it, so it can be tested in Node. Loaded before app.js.
// A company is "lapsed" when its newest Tradewater retirement is older than N months before the data's own end date.
// The end date is the newest Tradewater retirement in the data, not today, because the snapshot can be months old
// and nobody can know what happened after it.
(function (root) {
  const STATUSES = ['Not contacted', 'Contacted', 'In conversation', 'Won', 'Not interested'];
  const DATE = /^\d{4}-\d{2}-\d{2}$/;

  // Adds whole months to a YYYY-MM-DD date. A day that does not exist in the new month becomes the last day of it.
  function addMonths(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1 + n, 1));
    const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    first.setUTCDate(Math.min(d, days));
    return first.toISOString().slice(0, 10);
  }
  // Whole months from a to b (b on or after a)
  function monthsBetween(a, b) {
    const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
    return Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
  }

  // One row per company that has at least one dated Tradewater retirement. Intermediaries are left out:
  // they are not the end customer, so they are not outreach targets.
  function build(companies, isTw) {
    let asOf = '';
    const rows = [];
    companies.forEach(c => {
      const tx = c.tx.filter(t => isTw(t) && DATE.test(t[0] || ''));
      if (!tx.length) return;
      const dates = tx.map(t => t[0]).sort();
      if (dates[dates.length - 1] > asOf) asOf = dates[dates.length - 1];
      if (c.kind === 'intermediary') return;
      rows.push({
        c, credits: tx.reduce((s, t) => s + t[1], 0), count: tx.length,
        first: dates[0], last: dates[dates.length - 1], years: new Set(dates.map(d => d.slice(0, 4))).size,
      });
    });
    rows.forEach(r => { r.quiet = monthsBetween(r.last, asOf); });
    return { asOf, rows };
  }

  // segment: 'lapsed' | 'active' | 'new'. Biggest buyers first.
  function pick(rows, asOf, segment, months) {
    const cutoff = addMonths(asOf, -months), newCutoff = addMonths(asOf, -3);
    const keep = {
      lapsed: r => r.last < cutoff,
      active: r => r.last >= cutoff,
      new: r => r.first >= newCutoff,
    }[segment];
    return rows.filter(keep).sort((a, z) => z.credits - a.credits || (a.c.name < z.c.name ? -1 : 1));
  }

  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  // One line for the table. The credit total has its own column, so it is not repeated here.
  function why(r) {
    return `${plural(r.count, 'retirement')} in ${plural(r.years, 'year')}. ` +
      (r.quiet === 0 ? 'Retired in the final month of the data.' : `Quiet for ${plural(r.quiet, 'month')}.`);
  }

  // Resellers and traders: those that retired Tradewater credits themselves, plus those named as the intermediary on a
  // customer's retirement. nameKey is the page's name cleaner, so "Patch Technologies, Inc." and "Patch Technologies" match.
  function intermediaries(companies, isTw, nameKey, asOf) {
    const byKey = new Map(companies.map(c => [c.key, c])), found = new Map();
    const get = (key, name) => { let r = found.get(key); if (!r) { r = { key, name, c: byKey.get(key) || null, credits: 0, count: 0, last: '', customers: new Map() }; found.set(key, r); } return r; };
    const add = (r, t) => { r.credits += t[1]; r.count++; if (t[0] > r.last) r.last = t[0]; };
    companies.forEach(c => c.tx.forEach(t => {
      if (!isTw(t) || !DATE.test(t[0] || '')) return;
      if (c.kind === 'intermediary') add(get(c.key, c.name), t);
      const k = t[5] ? nameKey(t[5]) : '';
      if (k && !(c.kind === 'intermediary' && k === c.key)) { const r = get(k, t[5]); add(r, t); if (c.kind !== 'intermediary') r.customers.set(c.id, c.name); }
    }));
    const rows = [...found.values()];
    rows.forEach(r => { r.quiet = monthsBetween(r.last, asOf); });
    return rows.sort((a, z) => z.credits - a.credits || (a.name < z.name ? -1 : 1));
  }
  function whyIntermediary(r) {
    const names = [...r.customers.values()], shown = names.slice(0, 3).join(', ');
    return (names.length ? `Named buyers: ${shown}${names.length > 3 ? ` and ${names.length - 3} more` : ''}.` : 'No end customers named.') +
      ` ${plural(r.count, 'retirement')}. ` + (r.quiet === 0 ? 'Retired in the final month of the data.' : `Quiet for ${plural(r.quiet, 'month')}.`);
  }

  const api = { STATUSES, addMonths, monthsBetween, build, pick, why, intermediaries, whyIntermediary };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TWOutreach = api;
})(typeof window !== 'undefined' ? window : globalThis);
