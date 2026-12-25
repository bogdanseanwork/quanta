'use strict';
// How much Quanta is used. Each phone sends one small record a day, under a new random number each day,
// so days can't be linked into a history of one person. Only the owner can read them (firestore.rules).
window.quantaStats = ({ el, store, account, redraw, day, plainDay }) => {
  const { projectId, apiKey } = window.quantaConfig || {};
  const IDLE = 60 * 1000; // time only counts within a minute of the last touch or scroll
  const wanted = () => store.get('count', !navigator.globalPrivacyControl);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let visit = null;
  let sent = '';
  let touched = Date.now();
  let hiddenAt = 0;

  const week = (iso) => { const d = new Date(iso + 'T00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  function current() {
    if (!account.on || !wanted()) return null;
    const today = day(new Date());
    visit ||= store.get('visit', null);
    if (visit?.day !== today) {
      const last = store.get('last-day', '');
      const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
      visit = { id, day: today, first: !last, week: !last || week(last) !== week(today), month: last.slice(0, 7) !== today.slice(0, 7), app: standalone, account: false, joined: false, opens: 0, seconds: 0, stories: [], tabs: [] };
      if (!store.set('visit', visit) || !store.set('last-day', today)) { visit = null; return null; } // can't remember, so don't count
    }
    return visit;
  }
  function note(change) {
    const v = current();
    if (!v) return;
    change(v);
    store.set('visit', v);
  }
  const value = (v) => (typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map(value) } } : { stringValue: v });
  function send() {
    const v = current();
    if (!v || !v.opens) return;
    v.account ||= Boolean(account.email());
    const { id, ...rest } = v;
    const body = JSON.stringify({ fields: Object.fromEntries(Object.entries(rest).map(([k, x]) => [k, value(x)])) });
    if (body === sent) return;
    sent = body;
    fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/visits/${id}?key=${apiKey}`, { method: 'PATCH', keepalive: true, headers: { 'Content-Type': 'application/json' }, body })
      .then((r) => { if (!r.ok) sent = ''; }).catch(() => { sent = ''; });
  }
  if (account.on) {
    const opened = () => note((v) => { v.opens = Math.min(v.opens + 1, 500); v.app ||= standalone; });
    opened();
    setTimeout(send, 8000);
    ['pointerdown', 'scroll', 'keydown'].forEach((e) => window.addEventListener(e, () => { touched = Date.now(); }, { passive: true }));
    setInterval(() => {
      if (document.visibilityState === 'visible' && Date.now() - touched < IDLE) note((v) => { v.seconds = Math.min(v.seconds + 5, 86400); });
    }, 5000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); send(); return; }
      touched = Date.now();
      if (Date.now() - hiddenAt > 5 * 60 * 1000) opened();
    });
  }
  const list = (key, max) => (x) => note((v) => { if (!v[key].includes(x) && v[key].length < max) v[key].push(x); });
  const storyId = (x) => x.split('|')[0]; // stories go in as "id|headline", since old editions aren't on the phone

  // The owner's page
  let rows = null;
  let loadedAt = 0;
  let trouble = '';
  let owner = false;
  let askedFor = '';
  const START = () => { const d = new Date(day(new Date()) + 'T00:00Z'); d.setUTCDate(d.getUTCDate() - 30); return d.toISOString().slice(0, 10); };
  const MOST = 5000;
  const query = (from, limit) => account.db(':runQuery', { method: 'POST', body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'visits' }], where: { fieldFilter: { field: { fieldPath: 'day' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: from } } }, orderBy: [{ field: { fieldPath: 'day' }, direction: 'DESCENDING' }], limit } }) });
  const plain = (f) => ('integerValue' in f ? Number(f.integerValue) : 'booleanValue' in f ? f.booleanValue : 'arrayValue' in f ? (f.arrayValue.values || []).map(plain) : f.stringValue);
  async function checkOwner() {
    const who = account.email();
    if (!who) { owner = false; askedFor = ''; rows = null; return; }
    if (askedFor === who) return;
    askedFor = who;
    try {
      if (!(await account.verified())) { askedFor = ''; return; } // not confirmed yet: ask again next time
      await query(day(new Date()), 1);
      owner = true;
      redraw();
    } catch (err) { owner = false; if (err.http !== 403) askedFor = ''; }
  }
  async function load() {
    if (Date.now() - loadedAt < 60000) return;
    loadedAt = Date.now();
    try {
      rows = (await query(START(), MOST)).filter((r) => r.document).map((r) => Object.fromEntries(Object.entries(r.document.fields).map(([k, f]) => [k, plain(f)])));
      trouble = '';
    } catch (err) {
      loadedAt = 0;
      trouble = err.http === 403 ? 'Only the owner of Quanta can see this.' : "The numbers didn't load. Check your connection.";
    }
    redraw(true);
  }
  const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;
  const minutes = (seconds) => (seconds < 60 ? `${Math.round(seconds)} sec` : `${(seconds / 60).toFixed(1)} min`);
  const share = (part) => (rows.length ? Math.round((100 * rows.filter(part).length) / rows.length) + '%' : '0%');
  const mean = (get) => (rows.length ? rows.reduce((sum, r) => sum + get(r), 0) / rows.length : 0);
  const tally = (key, id = (x) => x) => { const t = new Map(); rows.forEach((r) => r[key].forEach((x) => t.set(id(x), (t.get(id(x)) || 0) + 1))); return [...t].sort((a, b) => b[1] - a[1]); };
  const headline = (id) => rows.flatMap((r) => r.stories).find((x) => storyId(x) === id).split('|').slice(1).join('|') || id; // newest first
  const TABS = { news: 'News', ahead: 'What to look for', banks: 'Banks and funds', tickers: 'Tickers', saved: 'Saved' };

  function chart() {
    const today = day(new Date());
    const days = [];
    for (let d = new Date(START() + 'T00:00Z'); days.length < 31; d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
    const by = new Map(days.map((d) => [d, 0]));
    rows.forEach((r) => { if (by.has(r.day)) by.set(r.day, by.get(r.day) + 1); });
    const top = Math.max(...by.values(), 1);
    const short = (iso) => plainDay(iso, { month: 'short', day: 'numeric' });
    const tip = el('p', { class: 'meta tip', 'aria-live': 'polite' });
    const say = (d) => { tip.textContent = `${d === today ? 'Today so far' : plainDay(d, { weekday: 'long', month: 'short', day: 'numeric' })}: ${people(by.get(d))}`; bars.forEach((b) => b.classList.toggle('on', b.dataset.day === d)); };
    const bars = days.map((d) => {
      const b = el('div', { class: 'bar', 'data-day': d }, el('span', { style: `height:${(100 * by.get(d)) / top}%` }));
      b.addEventListener('pointerenter', () => say(d));
      b.addEventListener('click', () => say(d));
      return b;
    });
    say(today);
    return el('section', { class: 'block paper' }, el('h2', { class: 'big' }, 'People each day'), tip,
      el('div', { class: 'plot' }, el('div', { class: 'bars', 'aria-hidden': 'true' }, bars), el('span', { class: 'top-line meta', 'aria-hidden': 'true' }, String(top))),
      el('div', { class: 'ends meta', 'aria-hidden': 'true' }, el('span', {}, short(days[0])), el('span', {}, 'Today')),
      el('details', {}, el('summary', {}, 'See it as a table'), el('table', {}, el('tr', {}, el('th', {}, 'Day'), el('th', {}, 'People')),
        [...by].reverse().map(([d, n]) => el('tr', {}, el('td', {}, short(d)), el('td', {}, String(n)))))));
  }
  function page() {
    load();
    const head = el('header', { class: 'top' }, el('p', {}, 'Only you can see this'), el('h1', {}, 'Your numbers'));
    if (!rows) return [head, el('div', { class: 'stack' }, el('p', { class: 'block quiet', role: 'status' }, trouble || 'Loading your numbers…'))];
    const now = day(new Date());
    const tile = (n, label) => el('div', { class: 'tile' }, el('strong', {}, String(n)), el('span', {}, label));
    const ranked = (title, items, none) => el('section', { class: 'block paper' }, el('h2', { class: 'big' }, title),
      items.length ? el('ol', { class: 'ranked' }, items.map(([name, n]) => el('li', {}, el('span', { class: 'grow' }, name), el('span', {}, n === 1 ? 'once' : `${n} times`)))) : el('p', {}, none));
    return [head, el('div', { class: 'stack' },
      trouble && el('p', { class: 'block quiet', role: 'status' }, trouble),
      el('section', { class: 'block s1' }, el('h2', { class: 'big' }, 'How many people'), el('div', { class: 'tiles' },
        tile(rows.filter((r) => r.day === now).length, 'today'),
        tile(rows.filter((r) => r.week && r.day >= week(now)).length, 'this week'),
        tile(rows.filter((r) => r.month && r.day.slice(0, 7) === now.slice(0, 7)).length, 'this month'))),
      chart(),
      el('section', { class: 'block s2' }, el('h2', { class: 'big' }, 'How much they use it'), el('p', { class: 'meta' }, 'Last 31 days. Averages are per person, per day they opened it.'), el('div', { class: 'tiles two' },
        tile(minutes(mean((r) => r.seconds)), 'reading'),
        tile(mean((r) => r.stories.length).toFixed(1), 'stories opened'),
        tile(mean((r) => r.opens).toFixed(1), 'visits'),
        tile(share((r) => !r.first), 'had been before'),
        tile(share((r) => r.app), 'from the Home Screen'),
        tile(rows.filter((r) => r.joined).length, 'new accounts'))),
      ranked('Most opened stories', tally('stories', storyId).slice(0, 10).map(([id, n]) => [headline(id), n]), 'No stories opened yet.'),
      ranked('Which tabs they open', tally('tabs').filter(([t]) => TABS[t]).map(([t, n]) => [TABS[t], n]), 'Nothing yet.'),
      el('p', { class: 'fine' }, `In the two lists, each person counts once a day. Your own visits count too, unless you turn counting off in Settings on your phone. People who turned it off are missing.${rows.length === MOST ? ` Showing the latest ${MOST} visits only.` : ''}`))];
  }
  return {
    story: (s) => note((v) => { if (v.stories.length < 40 && !v.stories.some((x) => storyId(x) === s.id)) v.stories.push(`${s.id}|${s.headline.slice(0, 120)}`); }),
    tab: (t) => { if (TABS[t]) list('tabs', 5)(t); },
    joined: () => note((v) => { v.joined = true; v.account = true; }),
    wanted,
    want(yes) { store.set('count', yes); },
    owner: () => { checkOwner(); return owner && Boolean(account.email()); },
    page,
  };
};
