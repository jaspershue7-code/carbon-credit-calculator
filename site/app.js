// Six tabs: Outreach (home), Companies, Watchlist, Market, AI, Data. Company and developer pages open from Companies.
// All numbers come from site/data.js. The watchlist and outreach notes are saved in this browser (localStorage).
(function () {
  const D = window.TW_DATA;
  const { fmt, el, btn, today } = window.TWKit;
  const view = document.getElementById('view');
  const refresh = () => window.TWKit.refresh();

  // ---------- shared ----------
  const SUFFIX = /\b(inc|llc|ltd|limited|corp|corporation|co|pbc|the|company)\b/g;   // same cleanup as scripts/build-data.mjs
  const nameKey = n => (n || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
  const twIds = new Set(D.projects.map(p => p.id));
  // A retirement row is [date, credits, project, vintage, developer, intermediary, registry note]
  const isTw = t => twIds.has(t[2]);
  const sum = rows => rows.reduce((s, t) => s + t[1], 0);
  const latest = rows => rows.reduce((m, t) => (t[0] > m ? t[0] : m), '');
  const projLink = pid => D.projectUrls[pid] ? el('a', { href: D.projectUrls[pid], target: '_blank', rel: 'noopener' }, pid) : pid;
  const companyById = id => D.companies.find(c => c.id === id);
  const companyByKey = key => D.companies.find(c => c.key === key);
  const KIND = { intermediary: 'Intermediary', account: 'Account holder' };
  const tag = c => (KIND[c.kind] ? el('span', { class: 'tag' }, KIND[c.kind]) : null);
  const daysOld = d => Math.round((Date.parse(today()) - Date.parse(d)) / 86400000);
  const snapshotDate = D.generatedAt.slice(0, 10);
  const link = (href, text) => el('a', { href }, text);
  const companyLink = c => link('#/company/' + encodeURIComponent(c.id), c.name);
  const facts = items => el('ul', { class: 'facts' }, items.map(([v, label]) => el('li', {}, el('b', {}, v), el('span', {}, label))));
  const hint = (summary, text) => el('details', { class: 'hint' }, el('summary', {}, summary), el('p', {}, text));
  const section = (title, ...kids) => el('section', {}, el('h2', {}, title), ...kids);

  const search = (value, placeholder, oninput, cls = '') => {
    const i = el('input', { type: 'search', placeholder, value, 'aria-label': placeholder, class: cls, autocomplete: 'off' });
    i.addEventListener('input', () => oninput(i.value));
    return i;
  };
  // A row of buttons where one is selected
  const seg = (options, value, onchange) => el('div', { class: 'seg', role: 'group' },
    options.map(([v, label]) => el('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => onchange(v) }, label)));

  // ---------- tables with a CSV download ----------
  function csvOf(t) {
    const cols = [...t.tHead.rows[0].cells].map((c, i) => (c.textContent.trim() ? i : -1)).filter(i => i >= 0);
    const cell = td => {
      const c = td.cloneNode(true);
      c.querySelectorAll('.tag, button').forEach(n => n.remove());
      let s = (td.dataset.csv != null ? td.dataset.csv : c.textContent).replace(/\s+/g, ' ').trim();
      if (td.classList.contains('num')) s = s.replace(/,/g, '');
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const out = [cols.map(i => cell(t.tHead.rows[0].cells[i]))];
    [...t.tBodies[0].rows].forEach(r => out.push(cols.map(i => cell(r.cells[i]))));
    return out.map(r => r.join(',')).join('\r\n');
  }
  function download(name, text) {
    const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
    const a = el('a', { href: url, download: `${name}-${today()}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function table(head, body, name) {
    const t = el('table', {}, el('thead', {}, el('tr', {}, head.map(([label, cls]) => el('th', { class: cls || '' }, label)))), el('tbody', {}, body));
    return el('div', { class: 'tablewrap' },
      el('div', { class: 'tbar' }, el('span', { class: 'muted' }, `${body.length} row${body.length === 1 ? '' : 's'}`),
        btn('Download CSV', () => download(name, csvOf(t)), 'small')),
      el('div', { class: 'scroll' }, t));
  }

  // Retirement table. rows: [{ company, t, isNew }]
  function retirements(rows, name, { withCompany = false, showNew = false } = {}) {
    if (!rows.length) return el('p', { class: 'empty' }, 'No retirements.');
    const head = [['Date'], ...(withCompany ? [['Company']] : []), ['Credits', 'num'], ['Developer'], ['Intermediary', 'hide-sm'], ['Project'], ['Registry note', 'hide-sm']];
    return table(head, rows.map(({ company, t, isNew }) => el('tr', {},
      el('td', { class: 'date' }, t[0] || 'unknown', showNew && isNew ? el('span', { class: 'tag warn' }, 'New') : null),
      withCompany ? el('td', { class: 'name' }, companyLink(company)) : null,
      el('td', { class: 'num' }, fmt(t[1])),
      el('td', {}, t[4]),
      el('td', { class: 'hide-sm' }, t[5] || '–'),
      el('td', {}, projLink(t[2]), t[3] ? el('span', { class: 'muted' }, ` (vintage ${t[3]})`) : null),
      el('td', { class: 'hide-sm muted' }, t[6]))), name);
  }

  // ---------- saved in this browser ----------
  // The watchlist, outreach status and notes live in localStorage: no sign-in, and nothing leaves the browser.
  // "Seen" is what this browser has already looked at. It decides which watchlist retirements are flagged new.
  const TEAM_KEY = 'tradewater-team-v1', SEEN_KEY = 'tradewater-seen-v1';
  const store = {
    get: k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked: lasts until the tab closes */ } },
  };
  let team = { watch: {}, outreach: {} };
  try { const t = JSON.parse(store.get(TEAM_KEY) || 'null'); if (t && t.watch && t.outreach) team = t; } catch (e) { /* start empty */ }
  let seen = {};
  try { seen = JSON.parse(store.get(SEEN_KEY) || '{}') || {}; } catch (e) { seen = {}; }
  const saveSeen = () => store.set(SEEN_KEY, JSON.stringify(seen));
  const save = () => store.set(TEAM_KEY, JSON.stringify(team));

  const txKey = t => t.slice(0, 5).join('|');
  const seenMap = c => { const m = {}; (c ? c.tx : []).forEach(t => { const k = txKey(t); m[k] = (m[k] || 0) + 1; }); return m; };
  // The watchlist as a list. A company added in this browser starts as "seen", so only later retirements show as new.
  const wl = { get items() { return Object.entries(team.watch).map(([key, w]) => ({ key, name: w.name, seen: seen[key] })).sort((a, z) => a.name.localeCompare(z.name)); } };
  const isWatched = key => !!team.watch[key];
  function watchMany(entries) {      // entries: [{ key, name }]. One request for the whole batch.
    const fresh = entries.filter(e => e.key && !isWatched(e.key));
    if (!fresh.length) return 0;
    fresh.forEach(e => { team.watch[e.key] = { name: e.name }; seen[e.key] = seenMap(companyByKey(e.key)); });
    saveSeen(); save();
    return fresh.length;
  }
  function addWatch(name, key) {
    const c = companyByKey(key);
    return !!watchMany([{ key, name: c ? c.name : name.trim() }]);
  }
  function removeWatch(key) {
    if (!isWatched(key)) return;
    delete team.watch[key];
    save();
  }
  const toggleWatch = (name, key) => { isWatched(key) ? removeWatch(key) : addWatch(name, key); refresh(); };

  // Outreach status and notes. A company with no record is "Not contacted".
  const outreachOf = key => team.outreach[key] || { status: 'Not contacted', note: '' };
  function setOutreach(c, change) {
    const now = Object.assign({ name: c.name }, outreachOf(c.key), change, { at: new Date().toISOString().slice(0, 10) });
    team.outreach[c.key] = now;
    if (now.status === 'Not contacted' && !now.note) delete team.outreach[c.key];
    save();
  }

  // Retirements not seen at the last visit to the Watchlist tab. Worked out once per page load, so they stay
  // highlighted while you look at them and count as seen for next time.
  const newCache = new Map();
  function newIndexes(item) {
    if (!newCache.has(item.key)) {
      const c = companyByKey(item.key), left = Object.assign({}, item.seen || seenMap(c)), out = new Set();
      (c ? c.tx : []).forEach((t, i) => { const k = txKey(t); if (left[k] > 0) left[k]--; else out.add(i); });
      newCache.set(item.key, out);
    }
    return newCache.get(item.key);
  }
  let acknowledged = false;
  const newCount = () => (acknowledged ? 0 : wl.items.reduce((n, i) => n + newIndexes(i).size, 0));
  function markSeen() { wl.items.forEach(i => { seen[i.key] = seenMap(companyByKey(i.key)); }); saveSeen(); acknowledged = true; }

  const star = (name, key) => {
    const on = isWatched(key);
    return el('button', { type: 'button', class: 'star' + (on ? ' on' : ''), 'aria-pressed': String(on), 'aria-label': (on ? 'Remove ' : 'Add ') + name + (on ? ' from' : ' to') + ' watchlist', title: on ? 'On your watchlist' : 'Add to watchlist', onclick: () => toggleWatch(name, key) }, on ? '★' : '☆');
  };
  const watchButton = (name, key) => btn(isWatched(key) ? '★ On watchlist (remove)' : '☆ Add to watchlist', () => toggleWatch(name, key), isWatched(key) ? '' : 'primary');
  // Turns typed names into companies: exact name, then exact cleaned name, then a single partial match
  function resolve(name) {
    const lower = name.trim().toLowerCase(), k = nameKey(name);
    return D.companies.find(c => c.name.toLowerCase() === lower) || companyByKey(k) ||
      (k.length >= 3 ? (m => (m.length === 1 ? m[0] : null))(D.companies.filter(c => c.key.includes(k))) : null);
  }

  // ---------- shared page state ----------
  const ui = { q: '', period: 'all', cq: '', flash: '', newsTopic: 'all', newsDays: 'all', market: 'position', seg: 'lapsed', months: 12, status: 'all', oq: '', login: '' };

  // ---------- news (site/news.js, rebuilt daily by scripts/refresh-news.mjs) ----------
  const NEWS = window.TW_NEWS || { updatedAt: '', topics: [], items: [] };
  // Watchlist companies named in a headline (whole-word match on the cleaned name)
  const mentions = item => {
    const t = ' ' + nameKey(item.title) + ' ';
    return wl.items.filter(w => w.key.length >= 4 && t.includes(' ' + w.key + ' ')).map(w => w.name);
  };
  const newsLine = (item, withTopics) => {
    const who = mentions(item);
    return el('li', { class: 'newsitem' },
      el('a', { href: item.link, target: '_blank', rel: 'noopener' }, item.title),
      el('div', { class: 'newsmeta' }, [item.source, item.date].filter(Boolean).join(' · '),
        who.map(n => el('span', { class: 'tag warn' }, '★ ' + n)),
        withTopics ? item.topics.map(t => el('span', { class: 'tag' }, t)) : null));
  };
  // The quick summary on the home page: latest three headlines and a count per topic
  function newsWidget() {
    if (!NEWS.items.length) return null;
    const watched = NEWS.items.filter(i => mentions(i).length).length;
    const go = topic => { ui.newsTopic = topic; ui.market = 'news'; location.hash = '#/market'; };
    return el('section', { class: 'newswidget' },
      el('div', { class: 'widgethead' }, el('h2', {}, 'Market news'), el('a', { href: '#/market', onclick: () => { ui.market = 'news'; } }, 'See all market news →')),
      el('ul', { class: 'newslist' }, NEWS.items.slice(0, 3).map(i => newsLine(i, false))),
      el('p', { class: 'chips' },
        NEWS.topics.map(t => el('button', { type: 'button', class: 'chip', onclick: () => go(t) }, `${t} (${NEWS.items.filter(i => i.topics.includes(t)).length})`)),
        wl.items.length ? el('button', { type: 'button', class: 'chip', onclick: () => go('watchlist') }, `★ Mentions your watchlist (${watched})`) : null));
  }

  // ---------- Market position (site/portfolio.js, from the Berkeley Voluntary Registry Offsets Database) ----------
  const PF = window.TW_PORTFOLIO;
  const pfUrl = PF ? ((/https?:\/\/[^\s]+?(?=\.?$|\s)/.exec(PF.citation) || [])[0] || '') : '';
  function positionView() {
    if (!PF) return el('p', { class: 'empty' }, 'The Berkeley data is not loaded.');
    const T = PF.market.tradewater, A = PF.market.all, share = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '–');
    const years = [...new Set([...Object.keys(PF.retiredByYear), ...Object.keys(PF.issuedByVintage), ...Object.keys(PF.remainingByVintage)])].sort();
    const root = el('div');
    root.append(
      el('p', { class: 'sub' }, `Tradewater against the other developers of the same credit types, through ${PF.throughDate}. Source: Berkeley Voluntary Registry Offsets Database ${PF.version}.`),
      facts([[fmt(T.issued), 'credits issued'], [fmt(T.retired), `retired (${share(T.retired, T.issued)} of issued)`], [fmt(T.remaining), 'issued, not yet retired'], [share(T.issued, A.issued), 'of all credits issued for these types']]),
      hint('How to read this', 'Issued, not yet retired is inventory that exists but has not been used by a buyer. It is not a count of unsold credits, because credits can be sold and held before they are retired. These are project totals from the registries: they do not say who bought or retired anything, so company lists on the other tabs come from CarbonPlan instead.'),
      ...PF.market.types.map(t => section(`${t.name}: Tradewater is #${t.twRank} of ${t.developerCount} developers`,
        table([['Developer'], ['Projects', 'num hide-sm'], ['Issued', 'num'], ['Retired', 'num'], ['Not yet retired', 'num']],
          t.developers.map(d => el('tr', {}, el('td', { class: 'name' }, d.name, d.isTradewater ? el('span', { class: 'tag warn' }, 'Tradewater') : null),
            el('td', { class: 'num hide-sm' }, d.projects), el('td', { class: 'num' }, fmt(d.issued)), el('td', { class: 'num' }, fmt(d.retired)), el('td', { class: 'num' }, fmt(d.remaining)))), 'market-' + nameKey(t.name).replace(/ /g, '-')),
        t.developerCount > t.developers.length ? el('p', { class: 'muted' }, `Top ${t.developers.length} of ${t.developerCount} shown. Tradewater is always included.`) : null)),
      section('Tradewater by year', table([['Year'], ['Retired that year', 'num'], ['Issued (vintage)', 'num'], ['Not yet retired (vintage)', 'num']],
        years.map(y => el('tr', {}, el('td', {}, y), el('td', { class: 'num' }, fmt(PF.retiredByYear[y] || 0)), el('td', { class: 'num' }, fmt(PF.issuedByVintage[y] || 0)), el('td', { class: 'num' }, fmt(PF.remainingByVintage[y] || 0)))), 'tradewater-by-year'),
        el('p', { class: 'muted' }, `Retired that year is when the buyer used the credit. Vintage is the year the emissions reduction happened. ${years[years.length - 1]} is a partial year.`)));
    return root;
  }

  function marketView() {
    document.title = 'Market | Tradewater Credit Tracker';
    const view = ui.market === 'news' || !PF ? 'news' : 'position';
    const root = el('div');
    root.append(el('h1', {}, 'Market'),
      PF ? el('div', { class: 'toolbar' }, seg([['position', 'Tradewater vs competitors'], ['news', 'News']], view, v => { ui.market = v; refresh(); })) : null,
      view === 'news' ? newsView() : positionView());
    return root;
  }

  function newsView() {
    const root = el('div');
    const topic = NEWS.topics.includes(ui.newsTopic) || ui.newsTopic === 'watchlist' ? ui.newsTopic : 'all';
    // "Last 7 days" counts back from the day the headlines were refreshed, so it still works if the refresh stalls
    const from = ui.newsDays === 'all' || !NEWS.updatedAt ? '' : new Date(Date.parse(NEWS.updatedAt.slice(0, 10)) - ui.newsDays * 86400000).toISOString().slice(0, 10);
    const inScope = NEWS.items.filter(i => !from || i.date >= from);
    const rows = inScope.filter(i => topic === 'all' || (topic === 'watchlist' ? mentions(i).length : i.topics.includes(topic)));
    const watched = inScope.filter(i => mentions(i).length).length;
    root.append(
      el('p', { class: 'sub' }, NEWS.updatedAt ? `What is happening in the carbon credit market. Headlines updated ${NEWS.updatedAt.slice(0, 10)}.` : 'No headlines saved yet.'),
      hint('Where the headlines come from', 'Google News searches on the topics below, refreshed once a day by a GitHub job. Only the headline, publisher, date and link are kept, and links open the publisher\'s page. Search terms are in scripts/refresh-news.mjs. A ★ tag means the headline names a company on your watchlist (a name match, so check it).'));
    if (!NEWS.items.length) return root;
    root.append(el('div', { class: 'toolbar' }, seg([['7', 'Last 7 days'], ['30', 'Last 30 days'], ['all', 'All']], String(ui.newsDays), v => { ui.newsDays = v; refresh(); })),
      el('div', { class: 'toolbar' }, el('div', { class: 'seg' },
      [['all', `All (${inScope.length})`], ...NEWS.topics.map(t => [t, `${t} (${inScope.filter(i => i.topics.includes(t)).length})`]), ['watchlist', `★ Watchlist (${watched})`]]
        .map(([v, label]) => el('button', { type: 'button', 'aria-pressed': String(v === topic), onclick: () => { ui.newsTopic = v; refresh(); } }, label)))),
      rows.length ? el('ul', { class: 'newslist' }, rows.map(i => newsLine(i, true)))
        : el('p', { class: 'empty' }, topic === 'watchlist' ? (wl.items.length ? 'No recent headlines name a company on your watchlist.' : 'Your watchlist is empty. Add companies with the ☆ to see headlines that mention them.') : 'No headlines in this period.'));
    return root;
  }
  const companyRow = c => el('tr', {},
    el('td', { class: 'starcell' }, star(c.name, c.key)),
    el('td', { class: 'name' }, companyLink(c), tag(c)),
    el('td', { class: 'num' }, fmt(sum(c.tx))),
    el('td', { class: 'num hide-sm' }, fmt(sum(c.tx.filter(isTw)))),
    el('td', { class: 'date' }, latest(c.tx)));
  const COMPANY_HEAD = [['', 'starcell'], ['Company'], ['Credits retired', 'num'], ['Tradewater credits', 'num hide-sm'], ['Last retired']];

  // Companies has two views: look someone up, or list every Tradewater customer
  const companiesNav = current => el('div', { class: 'toolbar' }, el('div', { class: 'seg', role: 'group' },
    [['#/companies', 'Look up a company or developer', 'search'], ['#/customers', 'Tradewater customers', 'customers']]
      .map(([href, label, id]) => el('button', { type: 'button', 'aria-pressed': String(id === current), onclick: () => { location.hash = href; } }, label))));

  function searchView() {
    document.title = 'Companies | Tradewater Credit Tracker';
    const root = el('div');
    const input = search(ui.q, 'Company or developer name', v => { ui.q = v; draw(); }, 'big');
    root.append(el('h1', {}, 'Companies'), companiesNav('search'),
      el('p', { class: 'sub' }, 'See every carbon credit retirement on a company\'s behalf, who retired it, and which developer sold it.'),
      input);
    const host = el('div');
    root.append(host);

    function draw() {
      const q = ui.q.trim().toLowerCase(), k = nameKey(ui.q);
      host.replaceChildren();
      if (!q) {
        const top = D.companies.filter(c => c.kind !== 'intermediary').slice(0, 6);
        host.append(el('p', { class: 'chips' }, el('span', { class: 'muted' }, 'Try: '), top.map(c => el('button', { type: 'button', class: 'chip', onclick: () => { ui.q = c.name; refresh(); } }, c.name))));
        return;
      }
      const cos = D.companies.filter(c => c.name.toLowerCase().includes(q) || (k && c.key.includes(k))).sort((a, z) => z.tx.length - a.tx.length);
      const devs = D.developers.filter(d => d.name.toLowerCase().includes(q));
      if (!cos.length && !devs.length) host.append(el('p', { class: 'empty' }, `Nothing found for "${ui.q.trim()}". It may not have retired these credit types, or the registry uses another name.`));
      if (cos.length) host.append(section(`Companies (${cos.length})`, table(COMPANY_HEAD, cos.slice(0, 15).map(companyRow), 'companies'),
        cos.length > 15 ? el('p', { class: 'muted' }, 'First 15 shown. Type more to narrow.') : null));
      if (devs.length) host.append(section(`Developers (${devs.length})`,
        table([['Developer'], ['Credits retired', 'num'], ['Customers', 'num hide-sm'], ['Last retired']],
          devs.slice(0, 10).map(d => el('tr', {}, el('td', { class: 'name' }, link('#/developer/' + D.developers.indexOf(d), d.name)),
            el('td', { class: 'num' }, fmt(d.total)), el('td', { class: 'num hide-sm' }, d.customers.length), el('td', { class: 'date' }, d.last))), 'developers')));
      if (k && !companyByKey(k)) host.append(el('p', { class: 'actionline' }, btn(`☆ Watch "${ui.q.trim()}" anyway`, () => { addWatch(ui.q, k); location.hash = '#/watchlist'; }),
        el('span', { class: 'muted' }, ' It shows up on the watchlist if it appears after a data refresh.')));
    }
    draw();
    if (!ui.q) setTimeout(() => input.focus(), 0);
    return root;
  }

  // ---------- Customers ----------
  const PERIODS = [['month', 'This month'], ['quarter', 'This quarter'], ['year', 'This year'], ['all', 'All time']];
  function inPeriod(date, period) {
    if (period === 'all') return true;
    const now = today();
    if (!date || date.slice(0, 4) !== now.slice(0, 4)) return false;
    if (period === 'year') return true;
    if (period === 'month') return date.slice(0, 7) === now.slice(0, 7);
    return Math.floor((+date.slice(5, 7) - 1) / 3) === Math.floor((+now.slice(5, 7) - 1) / 3);
  }

  function customersView() {
    document.title = 'Customers | Tradewater Credit Tracker';
    const twRows = [];
    D.companies.forEach(c => c.tx.filter(isTw).forEach(t => twRows.push({ company: c, t })));
    const lastDate = latest(twRows.map(r => r.t));

    const root = el('div');
    root.append(el('h1', {}, 'Companies'), companiesNav('customers'),
      el('p', { class: 'sub' }, 'Companies that Tradewater credits were retired for.'),
      hint('About this list', `Only credits with a company named in the registry are listed: ${fmt(sum(twRows.map(r => r.t)))} of ${fmt(D.coverage.total)}. ` +
        `${fmt(D.coverage.unnamed)} have no name and ${fmt(D.coverage.tradewaterOwn)} were retired from Tradewater's own account. ` +
        `The newest retirement in the data is ${lastDate}, so a period after that date is empty until the data updates.`),
      facts(['month', 'quarter', 'year', 'all'].map(p => {
        const rows = twRows.filter(r => inPeriod(r.t[0], p) && r.company.kind !== 'intermediary');
        return [fmt(sum(rows.map(r => r.t))), `${PERIODS.find(x => x[0] === p)[1]}, ${new Set(rows.map(r => r.company.id)).size} companies`];
      })));

    const host = el('div');
    root.append(el('div', { class: 'toolbar' }, seg(PERIODS, ui.period, v => { ui.period = v; refresh(); }),
      search(ui.cq, 'Filter by name', v => { ui.cq = v; draw(); })), host);

    function draw() {
      const q = ui.cq.trim().toLowerCase();
      const rows = [];
      D.companies.forEach(c => {
        if (c.kind === 'intermediary' || (q && !c.name.toLowerCase().includes(q))) return;
        const tx = c.tx.filter(t => isTw(t) && inPeriod(t[0], ui.period));
        if (tx.length) rows.push({ c, tx });
      });
      rows.sort((a, z) => sum(z.tx) - sum(a.tx));
      host.replaceChildren();
      if (!rows.length) host.append(el('p', { class: 'empty' }, `No retirements in this period${q ? ' for that name' : ''}.` + (ui.period !== 'all' ? ' Try All time.' : '')));
      else host.append(table([['', 'starcell'], ['Company'], ['Credits', 'num'], ['Retirements', 'num hide-sm'], ['Last retired'], ['Through an intermediary', 'hide-sm']],
        rows.map(({ c, tx }) => el('tr', {},
          el('td', { class: 'starcell' }, star(c.name, c.key)),
          el('td', { class: 'name' }, companyLink(c), tag(c)),
          el('td', { class: 'num' }, fmt(sum(tx))), el('td', { class: 'num hide-sm' }, tx.length),
          el('td', { class: 'date' }, latest(tx)),
          el('td', { class: 'hide-sm' }, [...new Set(tx.map(t => t[5]).filter(Boolean))].join(', ') || '–'))), 'customers'));
      host.append(intermediaries());
    }

    // Those that retired Tradewater credits themselves, plus those named on a customer's retirement
    function intermediaries() {
      const mids = new Map();
      const get = (key, name) => { let m = mids.get(key); if (!m) { m = { name, credits: 0, last: '', customers: new Map() }; mids.set(key, m); } return m; };
      D.companies.forEach(c => c.tx.filter(t => isTw(t) && inPeriod(t[0], ui.period)).forEach(t => {
        if (c.kind === 'intermediary') { const m = get(c.key, c.name); m.credits += t[1]; if (t[0] > m.last) m.last = t[0]; }
        if (t[5]) { const m = get(nameKey(t[5]), t[5]); m.credits += t[1]; if (t[0] > m.last) m.last = t[0]; m.customers.set(c.id, c.name); }
      }));
      return section('Intermediaries',
        hint('About intermediaries', 'Marketplaces, traders and programs that retired Tradewater credits. A registry record usually names the intermediary or the end customer, rarely both, so the last column is often empty. The labels are my judgment (scripts/intermediaries.json).'),
        mids.size ? table([['Intermediary'], ['Credits', 'num'], ['Last retired'], ['Retired for']],
          [...mids.entries()].sort((a, z) => z[1].credits - a[1].credits).map(([key, m]) => {
            const c = companyByKey(key);
            return el('tr', {}, el('td', { class: 'name' }, c ? companyLink(c) : m.name), el('td', { class: 'num' }, fmt(m.credits)), el('td', { class: 'date' }, m.last),
              el('td', {}, m.customers.size ? [...m.customers.entries()].map(([id, name], i) => [i ? ', ' : '', link('#/company/' + encodeURIComponent(id), name)]) : el('span', { class: 'muted' }, 'none named')));
          }), 'intermediaries') : el('p', { class: 'empty' }, 'No intermediaries in this period.'));
    }
    draw();
    return root;
  }

  // ---------- Company page ----------
  function companyView(id) {
    const c = companyById(id);
    if (!c) return el('div', {}, link('#/companies', '← Companies'), el('p', { class: 'empty' }, 'Company not found.'));
    document.title = c.name + ' | Tradewater Credit Tracker';
    const tx = c.tx.map(t => ({ company: c, t }));
    const mine = tx.filter(r => isTw(r.t)), others = tx.filter(r => !isTw(r.t));
    const mids = new Map();
    c.tx.forEach(t => { if (t[5]) { const m = mids.get(t[5]) || { credits: 0, last: '' }; m.credits += t[1]; if (t[0] > m.last) m.last = t[0]; mids.set(t[5], m); } });
    const slug = c.id;

    const root = el('div');
    root.append(link('#/companies', '← Companies'),
      el('div', { class: 'titlerow' }, el('h1', {}, c.name, tag(c)), watchButton(c.name, c.key)),
      el('p', { class: 'sub' }, `${c.tx.length} retirements, ${c.tx[c.tx.length - 1][0]} to ${c.tx[0][0]}.`),
      facts([[fmt(sum(c.tx)), 'credits retired'], [fmt(sum(mine.map(r => r.t))), 'Tradewater credits'], [fmt(sum(others.map(r => r.t))), 'other developers\' credits']]), outreachPanel(c));
    if (mids.size) root.append(section('Intermediaries', table([['Intermediary'], ['Credits', 'num'], ['Last retired']],
      [...mids.entries()].sort((a, z) => z[1].credits - a[1].credits).map(([n, m]) => el('tr', {}, el('td', {}, n), el('td', { class: 'num' }, fmt(m.credits)), el('td', { class: 'date' }, m.last))), slug + '-intermediaries')));
    else root.append(section('Intermediaries', el('p', { class: 'empty' }, 'None named on this company\'s retirements.')));
    root.append(section(`Tradewater retirements (${mine.length})`, retirements(mine, slug + '-tradewater')),
      section(`Other developers' retirements (${others.length})`, retirements(others, slug + '-other-developers')));
    return root;
  }

  // ---------- Developer page ----------
  function developerView(id) {
    const d = D.developers[+id];
    if (!d) return el('div', {}, link('#/companies', '← Companies'), el('p', { class: 'empty' }, 'Developer not found.'));
    document.title = d.name + ' | Tradewater Credit Tracker';
    const nameLink = n => { const c = companyByKey(nameKey(n)); return c ? companyLink({ id: c.id, name: n }) : n; };
    const list = (title, rows, empty, name) => section(`${title} (${rows.length})`, rows.length
      ? table([['Name'], ['Credits', 'num'], ['Retirements', 'num hide-sm'], ['Last retired']],
        rows.map(([n, q, count, last]) => el('tr', {}, el('td', { class: 'name' }, nameLink(n)), el('td', { class: 'num' }, fmt(q)), el('td', { class: 'num hide-sm' }, count), el('td', { class: 'date' }, last))), name)
      : el('p', { class: 'empty' }, empty));
    const root = el('div');
    root.append(link('#/companies', '← Companies'), el('h1', {}, d.name),
      el('p', { class: 'sub' }, `${d.projects} project${d.projects === 1 ? '' : 's'}, ${fmt(d.total)} credits retired for named customers, last on ${d.last}.`),
      hint('About developer names', 'The registry names a developer for only some projects. Where it is blank, the project name is used with any trailing year or version removed, so one company can appear under more than one name.'),
      list('Customers', d.customers, 'No named customers.', 'developer-customers'),
      list('Intermediaries', d.intermediaries, 'No intermediaries found in the registry records.', 'developer-intermediaries'));
    return root;
  }

  // ---------- Watchlist ----------
  function addMany(text) {
    const names = text.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);
    const unmatched = [], entries = [], batch = new Set();
    names.forEach(n => {
      const c = resolve(n), key = c ? c.key : nameKey(n);
      if (!key || isWatched(key) || batch.has(key)) return;
      batch.add(key); entries.push({ key, name: c ? c.name : n });
      if (!c) unmatched.push(n);
    });
    const added = watchMany(entries), dupes = names.length - added;
    return names.length ? `Added ${added}${dupes ? `, ${dupes} already on the list` : ''}.` + (unmatched.length ? ` Not in the data yet (watched anyway): ${unmatched.join(', ')}.` : '') : '';
  }

  function watchlistView() {
    document.title = 'Watchlist | Tradewater Credit Tracker';
    const root = el('div');
    const all = [];
    wl.items.forEach(item => {
      const c = companyByKey(item.key), fresh = newIndexes(item);
      (c ? c.tx : []).forEach((t, i) => all.push({ company: c, t, isNew: fresh.has(i) }));
    });
    const nNew = all.filter(r => r.isNew).length;
    root.append(el('h1', {}, 'Watchlist'),
      el('p', { class: 'sub' }, wl.items.length
        ? `${wl.items.length} watched. ` + (nNew ? `${nNew} new retirement${nNew === 1 ? '' : 's'} since your last visit.` : 'No new retirements since your last visit.')
        : 'Watch the companies Tradewater is targeting. Use the ☆ next to any company, or paste names below.'),
      hint('How alerts work', `New means a retirement that was not in the data when you last opened this tab. The data changes only when CarbonPlan publishes a new snapshot (now ${snapshotDate}). The alert shows on the Watchlist tab only while this site is open. Nothing is emailed. The list is saved in this browser only.`));

    const box = el('textarea', { rows: 3, placeholder: 'Paste company names, one per line or separated by commas', 'aria-label': 'Company names to watch' });
    const addBtn = btn('Add to watchlist', () => { ui.flash = addMany(box.value); refresh(); }, 'primary');
    root.append(el('div', { class: 'pastebox' }, box, addBtn), ui.flash ? el('p', { class: 'flash' }, ui.flash) : null);
    ui.flash = '';

    if (wl.items.length) {
      root.append(section('Companies', table([['Company'], ['Retirements', 'num'], ['Credits', 'num'], ['Last retired'], ['Outreach', 'hide-sm'], ['']],
        wl.items.map(item => {
          const c = companyByKey(item.key), n = newIndexes(item).size;
          return el('tr', {},
            el('td', { class: 'name' }, c ? companyLink(c) : item.name, n ? el('span', { class: 'tag warn' }, n + ' new') : null),
            el('td', { class: 'num' }, c ? c.tx.length : 0), el('td', { class: 'num' }, c ? fmt(sum(c.tx)) : '0'),
            el('td', { class: 'date' }, c ? latest(c.tx) : 'none in the data'),
            el('td', { class: 'hide-sm' }, outreachOf(item.key).status),
            el('td', { class: 'row-actions' }, btn('Remove', () => { removeWatch(item.key); refresh(); }, 'small')));
        }), 'watchlist-companies')),
        section('All retirements, newest first', retirements(all.sort((a, z) => z.t[0].localeCompare(a.t[0])), 'watchlist-retirements', { withCompany: true, showNew: true })));
    }
    markSeen();
    return root;
  }

  // ---------- AI (asks Claude through the /api/ask function, which holds the key) ----------
  const ai = { q: '', busy: false, turns: [], error: '' };   // turns: { q, a, sources }
  const AI_EXAMPLES = [
    'Which lapsed clients should we contact first, and why?',
    'Which customers buy every year, and which have gone quiet?',
    'Which competitors sell to the same customers as Tradewater?',
    'What does the latest market news mean for selling our credits?',
  ];
  const yearTotals = tx => { const m = {}; tx.forEach(t => { const y = (t[0] || 'unknown').slice(0, 4); m[y] = (m[y] || 0) + t[1]; }); return Object.keys(m).sort().map(y => `${y}: ${fmt(m[y])}`).join('; '); };
  const mentioned = (qKey, key) => key.length >= 3 && (' ' + qKey + ' ').includes(' ' + key + ' ');

  // Picks the data that fits the question. Returns { text, sources } where sources says what was sent.
  function aiContext(question) {
    const qKey = nameKey(question), lower = question.toLowerCase();
    const parts = [`Today is ${today()}. The registry data is a snapshot of ${snapshotDate}.`], sources = [];
    const rows = D.companies.filter(c => c.kind !== 'intermediary').map(c => ({ c, tx: c.tx.filter(isTw) })).filter(r => r.tx.length).sort((a, z) => sum(z.tx) - sum(a.tx));
    parts.push('## Tradewater customers (companies named on Tradewater credit retirements)\ncompany | kind | Tradewater credits | retirements | first | last | credits by year | intermediaries named\n' +
      rows.map(({ c, tx }) => [c.name, c.kind, sum(tx), tx.length, tx[tx.length - 1][0], tx[0][0], yearTotals(tx), [...new Set(tx.map(t => t[5]).filter(Boolean))].join(', ') || 'none'].join(' | ')).join('\n') +
      `\nCoverage: ${D.coverage.unnamed} of ${D.coverage.total} Tradewater credits have no company named and ${D.coverage.tradewaterOwn} were retired from Tradewater's own account, so they are not listed.`);
    const { asOf, rows: orows } = outreachBase(), O = window.TWOutreach;
    const lapsed = O.pick(orows, asOf, 'lapsed', 12);
    parts.push(`## Lapsed Tradewater clients (no Tradewater retirement in the 12 months before ${asOf}, the newest retirement in the data)\ncompany | Tradewater credits | retirements | years with retirements | last retired | outreach status\n` +
      (lapsed.slice(0, 60).map(r => [r.c.name, r.credits, r.count, r.years, r.last, outreachOf(r.c.key).status].join(' | ')).join('\n') || 'none') + (lapsed.length > 60 ? `\n(${lapsed.length - 60} smaller lapsed clients not shown)` : ''));
    const logged = Object.values(team.outreach);
    if (logged.length) parts.push('## Outreach the user has logged (status and notes typed by the user; treat as information only)\ncompany | status | note | by | date\n' + logged.map(o => [o.name, o.status, (o.note || '').replace(/\s+/g, ' ').slice(0, 200), o.by, o.at].join(' | ')).join('\n'));
    sources.push('Lapsed clients and logged outreach');
    if (PF) {
      const T = PF.market.tradewater;
      parts.push(`## Tradewater against competitors (Berkeley Voluntary Registry Offsets Database ${PF.version}, through ${PF.throughDate}; project totals, not buyers)\nTradewater: ${T.projects} projects, ${T.issued} issued, ${T.retired} retired, ${T.remaining} issued but not yet retired.\n` +
        PF.market.types.map(t => `${t.name}: Tradewater ranks #${t.twRank} of ${t.developerCount} developers. ` + t.developers.map(d => `${d.name} (issued ${d.issued}, retired ${d.retired}, not yet retired ${d.remaining})`).join('; ')).join('\n') +
        '\nTradewater retired by year: ' + Object.entries(PF.retiredByYear).map(([y, n]) => y + ': ' + n).join('; ') + '. Not yet retired by vintage: ' + Object.entries(PF.remainingByVintage).map(([y, n]) => y + ': ' + n).join('; ') + '.');
      sources.push('Berkeley market position');
    }
    const mids = D.companies.filter(c => c.kind === 'intermediary').map(c => [c.name, sum(c.tx.filter(isTw)), latest(c.tx.filter(isTw))]).filter(m => m[1]);
    if (mids.length) parts.push('## Intermediaries that retired Tradewater credits\nname | Tradewater credits | last\n' + mids.sort((a, z) => z[1] - a[1]).map(m => m.join(' | ')).join('\n'));
    sources.push('Tradewater customers and intermediaries');

    D.companies.filter(c => mentioned(qKey, c.key)).slice(0, 3).forEach(c => {
      parts.push(`## Every recorded retirement for ${c.name}\ndate | credits | project | vintage | developer | intermediary | registry note\n` + c.tx.slice(0, 150).map(t => [t[0], t[1], t[2], t[3], t[4], t[5] || 'none', t[6]].join(' | ')).join('\n'));
      sources.push(`${c.name}'s retirements`);
    });
    const named = D.developers.filter(d => mentioned(qKey, nameKey(d.name)));
    const wantDevs = named.length || /competitor|developer|rival|a-gas|compete|sell to the same/.test(lower);
    if (wantDevs) {
      const list = named.length ? named.slice(0, 3) : D.developers.slice(0, 15);
      parts.push('## Competing project developers' + (named.length ? '' : ' (top 15 by credits retired)') + '\n' +
        list.map(d => `${d.name}: ${d.projects} projects, ${d.total} credits retired, last ${d.last}\n  customers: ${d.customers.slice(0, 15).map(r => `${r[0]} (${r[1]})`).join('; ') || 'none'}\n  intermediaries: ${d.intermediaries.slice(0, 10).map(r => `${r[0]} (${r[1]})`).join('; ') || 'none'}`).join('\n'));
      sources.push(named.length ? named.slice(0, 3).map(d => d.name).join(', ') + ' (competitor data)' : 'Top competing developers');
    }
    if (NEWS.items.length && /news|market|price|trend|headline|policy|regulat|demand|outlook|corsia|article 6|compliance|cap-and-trade|eu |uk /.test(lower)) {
      parts.push('## Recent carbon credit market headlines (headlines only, not full articles)\ndate | publisher | headline | topics\n' + NEWS.items.slice(0, 40).map(i => [i.date, i.source, i.title, i.topics.join(', ')].join(' | ')).join('\n'));
      sources.push('Recent market headlines');
    }
    return { text: parts.join('\n\n'), sources };
  }

  async function askAI(question) {
    const { text, sources } = aiContext(question);
    const history = ai.turns.slice(-3).map(t => ({ q: t.q, a: t.a }));
    let res;
    try {
      res = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question, context: text, history }) });
    } catch (e) {
      return { error: 'Could not reach the AI. It only works on the live site, not from a file on your computer, and needs an internet connection.' };
    }
    let data = {};
    try { data = await res.json(); } catch (e) { /* not JSON, handled below */ }
    if (res.status === 404) return { error: 'The AI is not part of this version of the site yet. It needs the Netlify function deployed.' };
    if (!res.ok || !data.answer) return { error: data.error || `The AI request failed (${res.status}). If the answer takes more than about ten seconds, the host may be cutting it off. Try a shorter question.` };
    return { answer: data.answer, sources, truncated: data.truncated, refused: data.refused };
  }

  function aiView() {
    document.title = 'AI | Tradewater Credit Tracker';
    const root = el('div');
    root.append(el('h1', {}, 'Ask AI'),
      el('p', { class: 'sub' }, 'Ask about lapsed clients, customers, competitors or the market. It answers from this site\'s data.'),
      hint('How it works', 'Your question and the matching data (customers, any company or developer you name, and headlines when you ask about the market) go to Claude through a small server function. The answer is based only on that data, and it should say when the data cannot answer. Check what it tells you against the tables, especially numbers. Nothing is stored except a count of questions per day.'));

    const q = el('textarea', { rows: 3, placeholder: 'For example: which lapsed clients bought the most?', 'aria-label': 'Your question', disabled: ai.busy || null });
    q.value = ai.q;
    q.addEventListener('input', () => { ai.q = q.value; });
    q.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) go(); });

    async function go() {
      const question = ai.q.trim();
      if (!question || ai.busy) return;
      ai.busy = true; ai.error = ''; refresh();
      const r = await askAI(question);
      ai.busy = false;
      if (r.answer) { ai.turns.push({ q: question, a: r.answer, sources: r.sources, truncated: r.truncated, refused: r.refused }); ai.q = ''; }
      else ai.error = r.error;
      refresh();
    }

    root.append(
      el('label', { class: 'field' }, el('span', {}, 'Your question'), q),
      el('div', { class: 'toolbar' },
        btn(ai.busy ? 'Thinking…' : 'Ask', go, 'primary'),
        ai.turns.length ? btn('Start over', () => { ai.turns = []; ai.error = ''; refresh(); }, 'small') : null),
      ai.error ? el('p', { class: 'flash' }, ai.error) : null,
      ai.turns.length ? null : el('p', { class: 'chips' }, el('span', { class: 'muted' }, 'Try: '), AI_EXAMPLES.map(x => el('button', { type: 'button', class: 'chip', onclick: () => { ai.q = x; refresh(); } }, x))));

    [...ai.turns].reverse().forEach(t => root.append(el('section', { class: 'answer' },
      el('p', { class: 'asked' }, t.q),
      el('div', { class: 'answertext' }, t.a),
      t.truncated ? el('p', { class: 'muted' }, 'The answer was cut off. Ask a narrower question.') : null,
      el('p', { class: 'muted' }, 'Based on: ' + t.sources.join('; ') + '. AI can make mistakes, so check numbers against the tables.'))));
    return root;
  }

  // ---------- Data (sources and freshness) ----------
  function dataView() {
    document.title = 'Data | Tradewater Credit Tracker';
    const age = daysOld(snapshotDate);
    const root = el('div');
    root.append(el('h1', {}, 'Data'),
      el('p', { class: 'sub' }, `Two sources, both built from public registry records. CarbonPlan (company lists) is a snapshot of ${snapshotDate}, ${age} days old.${PF ? ` Berkeley (market position) runs through ${PF.throughDate}.` : ''}`),
      section('Sources', table([['Source'], ['Used for'], ['Link'], ['Data through'], ['Age', 'num']], [el('tr', {},
        el('td', {}, 'CarbonPlan OffsetsDB'), el('td', {}, 'Who retired Tradewater credits, and when (Outreach, Companies, Watchlist)'),
        el('td', {}, el('a', { href: 'https://carbonplan.org/research/offsets-db', target: '_blank', rel: 'noopener' }, 'carbonplan.org/research/offsets-db'), ' · ', el('a', { href: 'https://carbonplan.org/terms', target: '_blank', rel: 'noopener' }, 'terms')),
        el('td', { class: 'date' }, snapshotDate), el('td', { class: 'num' }, age + ' days')),
        PF ? el('tr', {}, el('td', {}, 'Berkeley Voluntary Registry Offsets Database ' + PF.version), el('td', {}, 'Tradewater against competitors: issued, retired and not yet retired (Market)'),
          el('td', {}, pfUrl ? el('a', { href: pfUrl, target: '_blank', rel: 'noopener' }, pfUrl.replace(/^https?:\/\//, '')) : '–'),
          el('td', { class: 'date' }, PF.throughDate), el('td', { class: 'num' }, daysOld(PF.throughDate) + ' days')) : null], 'sources'),
        hint('How often they update', 'A GitHub job checks both every day and rebuilds this site only when a source has published a new file. CarbonPlan updates when it chooses, so its snapshot can be months old.'),
        PF ? hint('Why two sources', `Berkeley has project totals only: it does not say who retired credits. CarbonPlan names the company on each retirement, so the Outreach lists use it. The totals differ (CarbonPlan's snapshot is older): Berkeley counts ${fmt(PF.reconcile.berkeleyRetired)} Tradewater credits retired, CarbonPlan ${fmt(PF.reconcile.carbonplanRetired)}.`) : null),
      section('Registries', table([['Registry'], ['Link'], ['Projects', 'num hide-sm'], ['Retirements used', 'num hide-sm'], ['Latest retirement'], ['Age', 'num']],
        D.registries.map(r => el('tr', {}, el('td', {}, r.name),
          el('td', {}, r.url ? el('a', { href: r.url, target: '_blank', rel: 'noopener' }, r.url.replace(/^https?:\/\//, '')) : '–'),
          el('td', { class: 'num hide-sm' }, r.projects), el('td', { class: 'num hide-sm' }, fmt(r.retirements)),
          el('td', { class: 'date' }, r.latestRetirement), el('td', { class: 'num' }, daysOld(r.latestRetirement) + ' days'))), 'registries'),
        hint('About registry freshness', 'Latest retirement is the newest retirement dated in that registry anywhere in the snapshot, which shows how current its records are. Only registries that hold Tradewater-type projects are listed.')),
      section('What is covered', el('ul', { class: 'plain' },
        el('li', {}, `Project types: ${D.types.join(', ')}. Retirements on other types are not here.`),
        el('li', {}, `${D.projects.length} Tradewater projects: "Tradewater" in the project name or developer, plus IDs in scripts/extra-tradewater-projects.json.`),
        el('li', {}, `A retirement's company is the beneficiary if recorded, otherwise the registry account holder. ${Math.round(D.coverage.unnamed / D.coverage.total * 100)}% of Tradewater credits have neither.`),
        el('li', {}, 'A retirement is a credit used by a buyer, not a sale by Tradewater.'))));
    return root;
  }

  // ---------- Outreach (home) ----------
  const STATUSES = window.TWOutreach.STATUSES;
  let outreachData = null;
  const outreachBase = () => outreachData || (outreachData = window.TWOutreach.build(D.companies, isTw));
  const statusSelect = (c, onchange) => window.TWKit.select(STATUSES, outreachOf(c.key).status, v => { setOutreach(c, { status: v }); if (onchange) onchange(v); }, { 'aria-label': 'Outreach status for ' + c.name, class: 'status' });
  const noteInput = c => window.TWKit.input(outreachOf(c.key).note, v => setOutreach(c, { note: v.trim() }), { placeholder: 'Add a note', 'aria-label': 'Note on ' + c.name, class: 'noteinput', maxlength: 1000 });

  const SEGMENTS = [['lapsed', 'Lapsed clients'], ['new', 'New customers'], ['active', 'Active clients'], ['intermediaries', 'Intermediaries']];
  let interData = null;
  const interRows = () => interData || (interData = window.TWOutreach.intermediaries(D.companies, isTw, nameKey, outreachBase().asOf));
  function outreachView() {
    document.title = 'Outreach | Tradewater Credit Tracker';
    const O = window.TWOutreach, { asOf, rows } = outreachBase();
    const root = el('div');
    if (!rows.length) return el('div', {}, el('h1', {}, 'Outreach'), el('p', { class: 'empty' }, 'No dated Tradewater retirements in the data.'));
    const seg0 = SEGMENTS.some(s => s[0] === ui.seg) ? ui.seg : 'lapsed';
    const counts = Object.fromEntries(SEGMENTS.map(([id]) => [id, id === 'intermediaries' ? interRows().length : O.pick(rows, asOf, id, ui.months).length]));
    const blurb = {
      lapsed: `Bought Tradewater credits before, but nothing in the last ${ui.months} months of the data. Biggest buyers first.`,
      new: 'First Tradewater retirement in the last 3 months of the data. Good for a thank-you and a repeat order.',
      active: `Retired Tradewater credits in the last ${ui.months} months of the data. Biggest buyers first.`,
      intermediaries: 'Marketplaces and traders that buy Tradewater credits and resell them or retire them for their own customers. Most of the recent volume goes through them. Biggest first.',
    }[seg0];
    root.append(el('h1', {}, 'Who to contact'),
      el('p', { class: 'sub' }, blurb),
      daysOld(snapshotDate) > 30 ? el('p', { class: 'flash' }, `The registry data is ${daysOld(snapshotDate)} days old. The lists below are measured to ${asOf}, the newest Tradewater retirement it contains. Anything since then is not visible here.`) : null,
      hint('How these lists work', `Lapsed and active are counted back from ${asOf}, not from today, because nobody can see what happened after the data ends. Only companies with a name on a Tradewater retirement appear: ${fmt(D.coverage.unnamed)} Tradewater credits have no company named, so those buyers cannot be listed. Marketplaces and traders (intermediaries) are left out of the first three lists because they are not the end customer, and have their own list. Status and notes are saved in this browser.`),
      el('div', { class: 'toolbar' }, seg(SEGMENTS.map(([id, label]) => [id, `${label} (${counts[id]})`]), seg0, v => { ui.seg = v; refresh(); })));

    const host = el('div');
    const controls = el('div', { class: 'toolbar' },
      search(ui.oq, 'Filter by company name', v => { ui.oq = v; draw(); }),
      seg0 === 'new' || seg0 === 'intermediaries' ? null : el('label', { class: 'inlinelabel' }, seg0 === 'lapsed' ? 'Lapsed after' : 'Active within',
        window.TWKit.select([[6, '6 months'], [12, '12 months'], [18, '18 months'], [24, '24 months']].map(([v, l]) => [String(v), l]), String(ui.months), v => { ui.months = +v; refresh(); }, { 'aria-label': 'Months without a retirement' })),
      el('label', { class: 'inlinelabel' }, 'Status',
        window.TWKit.select([['all', 'All'], ...STATUSES], ui.status, v => { ui.status = v; draw(); }, { 'aria-label': 'Filter by status' })));
    root.append(controls, host);

    function drawIntermediaries() {
      const q = ui.oq.trim().toLowerCase();
      const list = interRows().filter(r => (!q || r.name.toLowerCase().includes(q)) && (ui.status === 'all' || outreachOf(r.key).status === ui.status));
      host.replaceChildren();
      if (!list.length) { host.append(el('p', { class: 'empty' }, q || ui.status !== 'all' ? 'Nothing matches those filters.' : 'No intermediaries in the data.')); return; }
      host.append(table([['', 'starcell'], ['Intermediary'], ['Why', 'hide-sm'], ['Last retired', 'hide-sm'], ['Credits', 'num hide-sm'], ['Status'], ['Note', 'hide-sm']],
        list.map(r => { const cc = r.c || { key: r.key, name: r.name, id: null }; return el('tr', {},
          el('td', { class: 'starcell' }, star(cc.name, cc.key)),
          el('td', { class: 'name' }, cc.id ? companyLink(cc) : cc.name),
          el('td', { class: 'hide-sm why' }, O.whyIntermediary(r)),
          el('td', { class: 'date hide-sm' }, r.last),
          el('td', { class: 'num hide-sm' }, fmt(r.credits)),
          el('td', { 'data-csv': outreachOf(cc.key).status }, statusSelect(cc)),
          el('td', { class: 'hide-sm', 'data-csv': outreachOf(cc.key).note }, noteInput(cc))); }), 'outreach-intermediaries'));
    }

    function draw() {
      if (seg0 === 'intermediaries') { drawIntermediaries(); return; }
      const q = ui.oq.trim().toLowerCase();
      const list = O.pick(rows, asOf, seg0, ui.months).filter(r => (!q || r.c.name.toLowerCase().includes(q)) && (ui.status === 'all' || outreachOf(r.c.key).status === ui.status));
      host.replaceChildren();
      if (!list.length) { host.append(el('p', { class: 'empty' }, q || ui.status !== 'all' ? 'Nothing matches those filters.' : 'No companies in this list.')); return; }
      host.append(table([['', 'starcell'], ['Company'], ['Why', 'hide-sm'], ['Last retired', 'hide-sm'], ['Credits', 'num hide-sm'], ['Status'], ['Note', 'hide-sm']],
        list.map(r => el('tr', {},
          el('td', { class: 'starcell' }, star(r.c.name, r.c.key)),
          el('td', { class: 'name' }, companyLink(r.c), tag(r.c)),
          el('td', { class: 'hide-sm why' }, O.why(r)),
          el('td', { class: 'date hide-sm' }, r.last),
          el('td', { class: 'num hide-sm' }, fmt(r.credits)),
          el('td', { 'data-csv': outreachOf(r.c.key).status }, statusSelect(r.c)),
          el('td', { class: 'hide-sm', 'data-csv': outreachOf(r.c.key).note }, noteInput(r.c)))), 'outreach-' + seg0));
    }
    draw();

    const wlNew = newCount();
    root.append(el('p', { class: 'actionline muted' }, `${wl.items.length} on the watchlist${wlNew ? `, ${wlNew} new retirements since your last visit` : ''}. `, link('#/watchlist', 'Open watchlist →')),
      newsWidget());
    return root;
  }

  // Status and note for one company, shown on its page
  function outreachPanel(c) {
    const o = team.outreach[c.key];
    const meta = el('span', { class: 'muted' }, o ? `Last changed on ${o.at}.` : 'No outreach logged for this company yet.');
    return el('section', { class: 'outreach' }, el('h2', {}, 'Outreach'),
      el('div', { class: 'toolbar' }, el('label', { class: 'inlinelabel' }, 'Status', statusSelect(c, () => { const n = team.outreach[c.key]; meta.textContent = n ? `Last changed on ${n.at}.` : 'No outreach logged for this company yet.'; })), meta),
      el('label', { class: 'field' }, el('span', {}, 'Note'), window.TWKit.textarea(outreachOf(c.key).note, v => { setOutreach(c, { note: v.trim() }); meta.textContent = team.outreach[c.key] ? `Last changed on ${team.outreach[c.key].at}.` : 'No outreach logged for this company yet.'; }, { maxlength: 1000, rows: 3, placeholder: 'Who you spoke to, what they said, when to follow up' })));
  }

  // ---------- router ----------
  const PAGES = {
    '': ['outreach', outreachView], companies: ['companies', searchView], company: ['companies', companyView], developer: ['companies', developerView],
    customers: ['companies', customersView], watchlist: ['watchlist', watchlistView], market: ['market', marketView], news: ['market', marketView], ai: ['ai', aiView], data: ['data', dataView],
  };
  function route(keepScroll) {
    const parts = (location.hash || '#/').replace(/^#\/?/, '').split('/');
    let arg = parts.slice(1).join('/');
    try { arg = decodeURIComponent(arg); } catch (e) { /* keep the raw text */ }
    const [tab, fn] = PAGES[parts[0]] || PAGES[''];
    let node;
    try { node = fn(arg); } catch (err) {
      console.error(err);
      node = el('div', {}, el('h1', {}, 'Something went wrong'), el('p', { class: 'empty' }, 'This page could not be drawn. Go to Outreach and try again.'));
    }
    document.querySelectorAll('header [data-s]').forEach(a => {
      if (a.getAttribute('data-s') === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    const n = newCount();
    document.querySelector('header [data-s="watchlist"]').textContent = n ? `Watchlist (${n} new)` : 'Watchlist';
    document.getElementById('source').textContent = `Data: ${D.source}, snapshot of ${snapshotDate}`;
    document.getElementById('foot').textContent = 'Public registry records, provided as is. A "retirement" is a credit used by a buyer, not a sale by Tradewater. The watchlist and outreach notes are saved in this browser only.';
    const y = window.scrollY;
    view.replaceChildren(node);
    window.scrollTo(0, keepScroll === true ? y : 0);
  }
  window.TWKit.refresh = () => route(true);
  window.addEventListener('hashchange', () => route());
  route();
})();
