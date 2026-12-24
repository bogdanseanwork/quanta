'use strict';
(() => {
  const screen = document.getElementById('screen');
  const tabs = [...document.querySelectorAll('#tabs a')];
  const NY = 'America/New_York';
  const KINDS = ['All', 'Markets', 'Companies', 'World'];
  const REFRESH_AFTER = 5 * 60 * 1000;

  let data = null;
  let loadedAt = 0;
  let offline = false;
  let filter = 'All';
  let openStory = null;
  let openBank = null;
  let reportOpen = false;
  let lastRoute = null;
  const scrolls = {};

  // Text always goes in as text, never as HTML, and links must be https.
  function el(tag, props, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'click') node.addEventListener('click', v);
      else node.setAttribute(k, v === true ? '' : v);
    }
    node.append(...kids.flat().filter((k) => k != null && k !== false));
    return node;
  }
  function icon(path) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', path);
    svg.append(p);
    return svg;
  }
  const arrow = () => icon('M7 17L17 7M9 7h8v8');
  function outside(url, cls, ...kids) {
    const ok = /^https:\/\//.test(url || '');
    return el(ok ? 'a' : 'span', { class: cls, href: ok && url, target: ok && '_blank', rel: ok && 'noopener noreferrer' }, ...kids);
  }

  const fmt = (date, opts) => new Intl.DateTimeFormat('en-US', { timeZone: NY, ...opts }).format(date);
  const nyDay = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: NY, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  const plainDay = (iso, opts) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts }).format(new Date(iso + 'T00:00Z'));

  function updated() {
    const at = new Date(data.edition.generated_at);
    const time = fmt(at, { hour: 'numeric', minute: '2-digit' });
    const day = nyDay(at) === nyDay(new Date()) ? '' : fmt(at, { weekday: 'long' }) + ', ';
    return `Updated ${day}${time}`;
  }
  const offlineNotice = () => offline && el('p', { class: 'notice', role: 'status' }, "You're offline. This is the last edition you loaded.");

  function news() {
    const show = (s) => filter === 'All' || s.kind === filter;
    const stories = data.stories.map((s, i) => ({ ...s, n: i + 1 })).filter(show);
    const others = data.others.filter(show);
    if (openStory === null && data.stories[0]) openStory = data.stories[0].id;
    return [
      el('header', { class: 'top' },
        el('p', {}, plainDay(data.edition.date, { weekday: 'long', month: 'long', day: 'numeric' }) + '. ' + updated()),
        el('h1', {}, data.edition.date === nyDay(new Date()) ? "Today's news" : 'Latest news')),
      offlineNotice(),
      el('div', { class: 'filters', role: 'group', 'aria-label': 'Show' }, KINDS.map((k) =>
        el('button', { type: 'button', id: 'f-' + k, 'aria-pressed': String(k === filter), click: () => { filter = k; draw('f-' + k); } }, k))),
      el('h2', { class: 'label' }, 'Most important'),
      el('div', { class: 'stack' },
        stories.map(storyRow),
        !stories.length && el('p', { class: 'block quiet' }, filter === 'All' ? 'Nothing big enough for the top right now.' : `Nothing big in ${filter} right now.`),
        el('section', { class: 'block last s5 others' },
          el('h2', {}, 'Other stories'),
          others.length ? el('ul', {}, others.map((o) => el('li', {}, outside(o.url, null,
            el('span', { class: 'grow' }, el('span', { class: 'title' }, o.headline), el('span', { class: 'meta' }, `${o.kind}, news from ${o.source}`)), arrow())))) : el('p', {}, 'No others here.'),
          el('p', { class: 'small' }, 'AI writes the briefs from the linked sources, so check the source before you act on one. Not investment advice.'))),
    ];
  }
  function storyRow(s) {
    const open = openStory === s.id;
    const look = Math.min(s.n, 5);
    return el('section', { class: `block story r${look} s${(s.n - 1) % 5 + 1}` },
      el('h3', {}, el('button', { type: 'button', id: 's-' + s.id, 'aria-expanded': String(open), click: () => { openStory = open ? '' : s.id; draw('s-' + s.id); } },
        el('span', { class: 'slot' }, el('span', { class: 'bubble' }, String(s.n))),
        el('span', { class: 'grow' }, el('span', { class: 'title' }, s.headline), el('span', { class: 'meta' }, `${s.kind}, ${lower(s.credit)}`)))),
      open && el('p', { class: 'brief' }, [s.what_is_it, s.what_it_means, s.why_it_matters].join(' ')),
      open && el('a', { class: 'pill', href: '#/story/' + s.id }, 'See more'));
  }
  const lower = (t) => t.replace(/^News/, 'news').replace(/^Research/, 'research');

  function story(id) {
    const i = data.stories.findIndex((s) => s.id === id);
    if (i < 0) { location.replace('#/news'); return []; }
    const s = data.stories[i];
    const answer = (look, q, a) => el('section', { class: `block answer ${look}` }, el('h2', {}, q), el('p', {}, a));
    return [
      el('header', { class: 'hero' },
        el('a', { class: 'back', href: '#/news', 'aria-label': 'Back to news' }, icon('M15 5l-7 7 7 7')),
        el('p', { class: 'kicker' }, `Number ${i + 1}, ${s.kind}`),
        el('h1', {}, s.headline),
        el('p', { class: 'meta' }, s.credit)),
      el('div', { class: 'stack' },
        answer('s5', 'What is it?', s.what_is_it),
        answer('s4', 'What does it mean?', s.what_it_means),
        answer('s3', 'Why does it matter?', s.why_it_matters),
        el('section', { class: 'block last deep report' },
          el('button', { type: 'button', class: 'more', id: 'more', 'aria-expanded': String(reportOpen), click: () => { reportOpen = !reportOpen; draw('more'); } }, reportOpen ? 'Show less' : 'See more'),
          reportOpen && el('article', {}, el('h2', {}, 'Full report'), s.full_report.map((p) => el('p', {}, p))),
          el('div', { class: 'sources' }, el('h3', {}, 'Read it at the source'),
            el('ul', {}, s.links.map((l) => el('li', {}, outside(l.url, 'pill', l.name, arrow()))))),
          el('p', { class: 'small' }, 'Written by AI from these sources. Not investment advice.'))),
    ];
  }

  function ahead() {
    const now = new Date();
    const today = nyDay(now);
    const a = data.ahead;
    const live = (e) => (e.iso.length > 10 ? new Date(e.iso) > now : e.iso >= today);
    const days = a.days.filter((d) => d.until >= today)
      .map((d) => ({ ...d, events: d.events.filter(live) }))
      .filter((d) => d.quiet || d.events.length);
    const later = a.later.filter((e) => e.iso >= today);
    const short = (iso) => plainDay(iso, { month: 'short', day: 'numeric' });
    const range = days.length ? (days[0].from === days.at(-1).until ? short(days[0].from) : `${short(days[0].from)} to ${short(days.at(-1).until)}`) + ', ' : '';
    let look = 0;
    const order = ['s3', 's2', 's1', 's4'];
    return [
      el('header', { class: 'top' }, el('p', {}, `${range}New York time`), el('h1', {}, 'What to look for')),
      offlineNotice(),
      el('div', { class: 'stack' },
        !days.length && el('p', { class: 'block quiet' }, 'Nothing big planned in the days we have checked.'),
        days.map((d) => (d.events.length
          ? el('section', { class: `block day ${order[look++ % 4]}` },
            el('h2', {}, d.day, el('span', {}, d.date)),
            el('div', { class: 'grow' }, d.events.map((e) => el('div', {}, el('h3', {}, e.title), el('p', {}, el('strong', {}, e.time), ' ' + e.line)))))
          : el('p', { class: 'block quiet' }, d.quiet))),
        el('section', { class: 'block last deep later' },
          el('h2', {}, 'Big dates after that'),
          later.length ? el('ul', {}, later.map((e) => el('li', {}, el('span', {}, e.date), el('span', {}, e.title + (e.time ? ', ' + e.time : ''))))) : el('p', {}, 'None listed yet.'),
          el('p', { class: 'small' }, `Dates checked ${short(a.checked)}. They can change.`))),
    ];
  }

  function banks() {
    const looks = ['s3', 's4', 's1', 's2'];
    if (openBank === null && data.banks[0]) openBank = data.banks[0].id;
    return [
      el('header', { class: 'top long' }, el('p', {}, 'Their latest views, in 30 seconds each'), el('h1', {}, 'What banks and funds think')),
      offlineNotice(),
      el('div', { class: 'stack' }, data.banks.map((b, i) => {
        const open = openBank === b.id;
        const n = data.stories.findIndex((s) => s.id === b.story) + 1;
        return el('section', { class: `block bank story ${looks[i % 4]}` },
          el('h3', {}, el('button', { type: 'button', id: 'b-' + b.id, 'aria-expanded': String(open), click: () => { openBank = open ? '' : b.id; draw('b-' + b.id); } },
            el('span', { class: 'bubble', 'aria-hidden': 'true' }, b.firm[0]),
            el('span', { class: 'grow' }, el('span', { class: 'firm' }, `${b.firm}, ${plainDay(b.date, { month: 'long', day: 'numeric' })}`), el('span', { class: 'title' }, b.headline)))),
          open && el('p', { class: 'brief' }, b.brief),
          open && b.relates && el('div', { class: 'relates' },
            n > 0 && el('a', { class: 'bubble', href: '#/story/' + b.story, 'aria-label': `Story ${n}` }, String(n)),
            el('div', {}, el('h4', {}, 'How it relates to the news'), el('p', {}, b.relates))),
          open && outside(b.url, 'pill', 'Read their note', arrow()));
      }), el('p', { class: 'block last deep small' }, "The orange number is the story it connects to. These are the firms' opinions, summed up by AI. Not investment advice.")),
    ];
  }

  function route() {
    const [, page, id] = location.hash.split('/');
    return { page: ['news', 'story', 'ahead', 'banks'].includes(page) ? page : 'news', id };
  }
  function draw(focusId) {
    if (!data) return;
    const { page, id } = route();
    const key = page + (id || '');
    const moved = key !== lastRoute;
    if (moved) reportOpen = false;
    const nodes = { news, ahead, banks, story: () => story(id) }[page]();
    document.body.classList.toggle('reading', page === 'story');
    tabs.forEach((t) => (t.hash === '#/' + page ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current')));
    screen.replaceChildren(...nodes.filter(Boolean));
    if (moved) {
      if (lastRoute !== null) screen.focus({ preventScroll: true });
      window.scrollTo(0, page === 'story' ? 0 : scrolls[key] || 0);
      lastRoute = key;
    } else if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
  }

  async function load() {
    try {
      const res = await fetch('news.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const next = await res.json();
      const wasOffline = offline;
      offline = res.headers.get('X-Quanta-Saved') === '1';
      loadedAt = Date.now();
      if (!data || next.edition.generated_at !== data.edition.generated_at) {
        data = next;
        openStory = openBank = null;
        draw();
      } else if (wasOffline !== offline) draw();
    } catch (err) {
      console.error('Could not load the news', err);
      if (!data) screen.replaceChildren(
        el('p', { class: 'message', role: 'alert' }, "The news didn't load. Check your connection."),
        el('div', { class: 'message' }, el('button', { type: 'button', class: 'pill', click: load }, 'Try again')));
    }
  }

  window.addEventListener('hashchange', () => draw());
  window.addEventListener('scroll', () => {
    if (lastRoute !== null && !document.body.classList.contains('reading')) scrolls[lastRoute] = window.scrollY;
    document.body.classList.toggle('scrolled', window.scrollY > 8);
  }, { passive: true });
  // A home-screen app stays in memory, so check for a new edition each time it is reopened.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (Date.now() - loadedAt > REFRESH_AFTER) load();
      else draw();
    }
  });
  tabs.forEach((t) => t.addEventListener('click', (e) => {
    if (t.hasAttribute('aria-current')) { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); load(); }
  }));
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.error(e));
  load();
})();
