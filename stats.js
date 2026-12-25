'use strict';
// How much Quanta is used. Each phone sends one small record a day, under a new random number each day,
// so days can't be linked into a history of one person. Only the owner can read the totals (server/index.mjs).
window.quantaStats = ({ el, store, account, redraw, day, plainDay }) => {
  const { api } = window.quantaConfig || {};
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
  function send() {
    const v = current();
    if (!v || !v.opens) return;
    v.account ||= Boolean(account.email());
    const body = JSON.stringify(v);
    if (body === sent) return;
    sent = body;
    fetch(api + '/visit', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body })
      .then((r) => { if (!r.ok) sent = ''; }).catch(() => { sent = ''; });
  }
  if (account.on) {
    const opened = () => note((v) => { v.opens = Math.min(v.opens + 1, 500); v.app ||= standalone; });
    opened();
    setTimeout(send, 20000); // the rest goes when the app is closed; few sends let the free database sleep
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
  const storyId = (x) => x.split('|')[0]; // stories go in as "id|headline", since the server doesn't know the editions

  // The owner's page
  let data = null;
  let loadedAt = 0;
  let trouble = '';
  async function load() {
    if (Date.now() - loadedAt < 60000) return;
    loadedAt = Date.now();
    try { data = await account.call('/numbers'); trouble = ''; } catch (err) {
      loadedAt = 0;
      trouble = err.code === 'not-owner' || err.code === 'signed-out' ? 'Only the owner of Quanta can see this.' : "The numbers didn't load. Check your connection.";
      if (err.code) data = null;
    }
    redraw();
  }
  const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;
  const minutes = (seconds) => (seconds < 60 ? `${Math.round(seconds)} sec` : `${(seconds / 60).toFixed(1)} min`);
  const share = (part) => Math.round(100 * (part || 0)) + '%';
  const TABS = { news: 'News', ahead: 'What to look for', banks: 'Banks and funds', tickers: 'Tickers', saved: 'Saved' };

  function chart() {
    const { today } = data;
    const by = new Map(data.days);
    const days = [...by.keys()];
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
    if (!data) return [head, el('div', { class: 'stack' }, el('p', { class: 'block quiet', role: 'status' }, trouble || 'Loading your numbers…'))];
    const a = data.average;
    const tile = (n, label) => el('div', { class: 'tile' }, el('strong', {}, String(n)), el('span', {}, label));
    const ranked = (title, items, none) => el('section', { class: 'block paper' }, el('h2', { class: 'big' }, title),
      items.length ? el('ol', { class: 'ranked' }, items.map(([name, n]) => el('li', {}, el('span', { class: 'grow' }, name), el('span', {}, n === 1 ? 'once' : `${n} times`)))) : el('p', {}, none));
    return [head, el('div', { class: 'stack' },
      trouble && el('p', { class: 'block quiet', role: 'status' }, trouble),
      el('section', { class: 'block s1' }, el('h2', { class: 'big' }, 'How many people'), el('div', { class: 'tiles' },
        tile(data.peopleToday, 'today'),
        tile(data.peopleWeek, 'this week'),
        tile(data.peopleMonth, 'this month'))),
      chart(),
      el('section', { class: 'block s2' }, el('h2', { class: 'big' }, 'How much they use it'), el('p', { class: 'meta' }, 'Last 31 days. Averages are per person, per day they opened it.'), el('div', { class: 'tiles two' },
        tile(minutes(a.seconds || 0), 'reading'),
        tile((a.stories || 0).toFixed(1), 'stories opened'),
        tile((a.opens || 0).toFixed(1), 'visits'),
        tile(share(a.back), 'had been before'),
        tile(share(a.app), 'from the Home Screen'),
        tile(data.accounts, 'accounts in all'))),
      ranked('Most opened stories', (data.stories || []).map((x) => [x.name, x.n]), 'No stories opened yet.'),
      ranked('Which tabs they open', (data.tabs || []).filter((t) => TABS[t.name]).map((t) => [TABS[t.name], t.n]), 'Nothing yet.'),
      el('p', { class: 'fine' }, `In the two lists, each person counts once a day. Your own visits count too, unless you turn counting off in Settings on your phone. People who turned it off are missing.`))];
  }
  return {
    story: (s) => note((v) => { if (v.stories.length < 40 && !v.stories.some((x) => storyId(x) === s.id)) v.stories.push(`${s.id}|${s.headline.slice(0, 120)}`); }),
    tab: (t) => { if (TABS[t]) list('tabs', 5)(t); },
    joined: () => note((v) => { v.joined = true; v.account = true; }),
    wanted,
    want(yes) { store.set('count', yes); },
    page,
  };
};
