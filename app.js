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
  const openReports = new Set();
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
        el('section', { class: 'block last paper others' },
          el('h2', {}, 'Other stories'),
          others.length ? el('ul', {}, others.map((o) => el('li', {}, outside(o.url, null,
            el('span', { class: 'grow' }, el('span', { class: 'title' }, o.headline), el('span', { class: 'meta' }, `${o.kind}, news from ${o.source}`)), arrow())))) : el('p', {}, 'No others here.'),
          el('p', { class: 'small' }, (data.edition.writer === 'backup' ? 'The backup AI wrote this edition. ' : '') + 'AI writes the briefs from the linked sources, so check the source before you act on one. Not investment advice. ', aboutLink()))),
    ];
  }
  function storyRow(s) {
    const open = openReports.has(s.id);
    const part = (q, a) => el('div', {}, el('h3', {}, q), el('p', {}, a));
    const toggle = () => {
      if (open) openReports.delete(s.id); else openReports.add(s.id);
      draw('more-' + s.id);
      const block = document.getElementById('s-' + s.id);
      if (open && block.getBoundingClientRect().top < 0) block.scrollIntoView();
    };
    return el('section', { class: `block story r${Math.min(s.n, 5)} s${(s.n - 1) % 4 + 1}`, id: 's-' + s.id },
      el('div', { class: 'head' },
        el('span', { class: 'slot' }, el('span', { class: 'bubble' }, String(s.n))),
        el('div', { class: 'grow' }, el('h2', { class: 'title' }, s.headline), el('p', { class: 'meta' }, `${s.kind}, ${lower(s.credit)}`))),
      el('div', { class: 'panel' },
        part('What is it?', s.what_is_it),
        part('What does it mean?', s.what_it_means),
        part('Why does it matter?', s.why_it_matters),
        open && el('div', { class: 'report' }, el('h3', {}, 'Full report'), s.full_report.map((p) => el('p', {}, p)),
          el('h4', {}, 'Read it at the source'),
          el('ul', {}, s.links.map((l) => el('li', {}, outside(l.url, null, l.name, arrow()))))),
        el('button', { type: 'button', class: 'pill tinted', id: 'more-' + s.id, 'aria-expanded': String(open), 'aria-label': `${open ? 'Show less' : 'See more'}: ${s.headline}`, click: toggle }, open ? 'Show less' : 'See more')));
  }
  const lower = (t) => t.replace(/^News/, 'news').replace(/^Research/, 'research');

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
          el('p', { class: 'small' }, `Dates checked ${short(a.checked)}. They can change. `, aboutLink()))),
    ];
  }

  function banks() {
    const looks = ['s3', 's4', 's1', 's2'];
    return [
      el('header', { class: 'top long' }, el('p', {}, 'Their latest views, in 30 seconds each'), el('h1', {}, 'What banks and funds think')),
      offlineNotice(),
      el('div', { class: 'stack' }, data.banks.map((b, i) => {
        const n = data.stories.findIndex((s) => s.id === b.story) + 1;
        return el('section', { class: `block bank ${looks[i % 4]}` },
          el('div', { class: 'head' },
            el('span', { class: 'bubble', 'aria-hidden': 'true' }, b.firm[0]),
            el('div', { class: 'grow' }, el('p', { class: 'firm' }, `${b.firm}, ${plainDay(b.date, { month: 'long', day: 'numeric' })}`), el('h2', { class: 'title' }, b.headline))),
          el('div', { class: 'panel' },
            el('p', {}, b.brief),
            b.relates && el('div', { class: 'relates' },
              n > 0 && el('a', { class: 'bubble', href: '#/story/' + b.story, 'aria-label': `Go to story ${n}` }, String(n)),
              el('div', {}, el('h3', {}, 'How it relates to the news'), el('p', {}, b.relates))),
            outside(b.url, 'pill tinted', 'Read their note', arrow())));
      }), el('p', { class: 'block last deep small' }, "Tap the small number to jump to the story it connects to. These are the firms' opinions, summed up by AI. Not investment advice. ", aboutLink())),
    ];
  }

  function about() {
    const part = (h, ...ps) => el('div', {}, el('h2', {}, h), ps.map((p) => el('p', {}, p)));
    return [
      el('header', { class: 'top' }, el('p', {}, 'How it works'), el('h1', {}, 'About Quanta')),
      el('div', { class: 'stack' }, el('section', { class: 'block last paper about' },
        part('How stories are picked', 'Each story gets a score for how much it moves markets, how many people it affects, how many trusted outlets cover it and how new it is. Only high scores make "Most important".'),
        part('Who writes the briefs', 'AI writes them from the sources linked in each story. It can get things wrong, so check the source before you act on one. Nothing here is investment advice.'),
        part('Credit', 'Every story names its sources and links to them. Their articles belong to them. Story coverage is counted with open data from the GDELT Project.'),
        part('Your privacy', "Quanta has no accounts, ads or tracking, and it doesn't collect anything about you. It saves the latest edition on your phone so you can read offline. Removing the app deletes it.", "GitHub hosts the page and logs visitors' internet addresses for security. Links open other companies' sites, which have their own rules."),
        el('a', { class: 'pill s4 tinted', href: '#/news' }, 'Back to the news'))),
    ];
  }
  const aboutLink = () => el('a', { class: 'about-link', href: '#/about' }, 'About and privacy');

  function route() {
    const [, page, id] = location.hash.split('/');
    return { page: ['news', 'story', 'ahead', 'banks', 'about'].includes(page) ? page : 'news', id };
  }
  function draw(focusId) {
    if (!data) return;
    const { page, id } = route();
    const jump = page === 'story';
    const tab = jump ? 'news' : page;
    const moved = tab !== lastRoute || jump;
    if (jump) { filter = 'All'; history.replaceState(null, '', '#/news'); }
    tabs.forEach((t) => (t.hash === '#/' + tab ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current')));
    screen.replaceChildren(...{ news, ahead, banks, about }[tab]().filter(Boolean));
    if (moved) {
      if (lastRoute !== null) screen.focus({ preventScroll: true });
      lastRoute = tab;
      const target = jump && document.getElementById('s-' + id);
      if (target) target.scrollIntoView();
      else window.scrollTo(0, scrolls[tab] || 0);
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
    if (lastRoute !== null) scrolls[lastRoute] = window.scrollY;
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
    if (t.hasAttribute('aria-current')) { e.preventDefault(); window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); load(); }
  }));
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.error(e));
  load();
})();
