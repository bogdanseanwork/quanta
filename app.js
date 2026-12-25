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
  let pending = null; // a newer edition, held back while someone is reading
  let removed = null; // the last saved story taken off the list, for Undo
  let clearing = false;
  let justOpened = null;
  const openStories = new Set();
  const openReports = new Set();
  const openSources = new Set();
  let lastRoute = null;
  const scrolls = {};

  // Everything is kept on this device. An account, if someone makes one, also keeps saved stories and tickers.
  const store = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem('quanta-' + key)) ?? fallback; } catch { return fallback; } },
    set(key, value) {
      try { localStorage.setItem('quanta-' + key, JSON.stringify(value)); } catch { return false; }
      if (key === 'saved' || key === 'tickers') account?.changed();
      return true;
    },
  };
  let account = null;
  let read = store.get('read', {});
  let saved = store.get('saved', null) || [];
  let seen = store.get('seen', {});
  const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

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
  const next = () => icon('M9 5l7 7-7 7');
  const tick = () => icon('M5 12.5l5 5L19 7');
  const star = () => icon('M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z');
  const flag = () => icon('M7 4h10v16l-5-4-5 4z');
  function outside(url, cls, ...kids) {
    const ok = /^https:\/\//.test(url || '');
    return el(ok ? 'a' : 'span', { class: cls, href: ok && url, target: ok && '_blank', rel: ok && 'noopener noreferrer' }, ...kids);
  }

  const fmt = (date, opts) => new Intl.DateTimeFormat('en-US', { timeZone: NY, ...opts }).format(date);
  const nyDay = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: NY, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  const plainDay = (iso, opts) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts }).format(new Date(iso + 'T00:00Z'));

  function stamp(iso) {
    const at = new Date(iso);
    const time = fmt(at, { hour: 'numeric', minute: '2-digit' });
    return (nyDay(at) === nyDay(new Date()) ? '' : fmt(at, { weekday: 'long' }) + ', ') + time;
  }
  // Keep in step with the scheduled task: 9 AM every day, 12:30 PM on weekdays, New York time.
  function nextEdition() {
    const now = new Date();
    const time = fmt(now, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    if (time < '09:00') return 'today around 9 AM';
    const weekend = ['Sat', 'Sun'].includes(fmt(now, { weekday: 'short' }));
    return !weekend && time < '12:30' ? 'today around 12:30 PM' : 'tomorrow around 9 AM';
  }

  // What changed: this edition against the one this phone had before it.
  function noteEdition() {
    const { generated_at: at } = data.edition;
    if (seen.cur && new Date(seen.cur.at) >= new Date(at)) return;
    seen = { prev: seen.cur, cur: { at, ids: data.stories.map((s) => s.id) } };
    store.set('seen', seen);
    const keep = new Set([...seen.cur.ids, ...saved.map((x) => x.story.id)]);
    read = Object.fromEntries(Object.entries(read).filter(([id]) => keep.has(id)));
    store.set('read', read);
  }
  function news4you(s) {
    if (!seen.prev) return '';
    if (!seen.prev.ids.includes(s.id)) return 'New';
    return s.change && new Date(s.change.at) > new Date(seen.prev.at) ? 'Updated' : '';
  }
  const version = (s) => s.change?.at || '';
  const isRead = (s) => read[s.id] === version(s);
  function openStory(s) {
    openStories.add(s.id);
    read[s.id] = version(s);
    store.set('read', read);
    justOpened = s.id;
    stats.story(s);
  }
  const offlineNotice = () => offline && el('p', { class: 'notice', role: 'status' }, "You're offline. This is the last edition you loaded.");

  function news() {
    const show = (s) => filter === 'All' || s.kind === filter;
    const stories = data.stories.map((s, i) => ({ ...s, n: i + 1 })).filter(show);
    const others = data.others.filter(show);
    const words = data.stories.flatMap((s) => [s.what_is_it, s.what_it_means, s.why_it_matters]).join(' ').split(/\s+/).length;
    return [
      el('header', { class: 'top' },
        el('p', {}, `${plainDay(data.edition.date, { weekday: 'long', month: 'long', day: 'numeric' })}. Updated ${stamp(data.edition.generated_at)}`),
        el('div', { class: 'row' },
          el('h1', {}, data.edition.date === nyDay(new Date()) ? "Today's news" : 'Latest news'),
          el('a', { class: 'pill hero-pill', href: '#/saved' }, flag(), saved.length ? `Saved ${saved.length}` : 'Saved')),
        data.stories.length > 0 && el('p', {}, `${count(data.stories.length, 'top story', 'top stories')}, about ${Math.max(1, Math.round(words / 25)) * 10} seconds to read`)),
      offlineNotice(),
      changes(),
      el('div', { class: 'filters', role: 'group', 'aria-label': 'Show' }, KINDS.map((k) =>
        el('button', { type: 'button', id: 'f-' + k, 'aria-pressed': String(k === filter), click: () => { filter = k; draw('f-' + k); } }, k))),
      el('h2', { class: 'label' }, 'Most important'),
      el('div', { class: 'stack' },
        stories.map(storyRow),
        !stories.length && el('p', { class: 'block quiet' }, filter === 'All' ? 'Nothing big enough for the top right now.' : `Nothing big in ${filter} right now.`),
        el('section', { class: 'block paper others' },
          el('h2', {}, 'Other stories'),
          others.length ? el('ul', {}, others.map((o) => el('li', {}, outside(o.url, null,
            el('span', { class: 'grow' }, el('span', { class: 'title' }, o.headline), el('span', { class: 'meta' }, `${o.kind}, news from ${o.source}`), yours(o)), arrow())))) : el('p', {}, 'No others here.')),
        caughtUp(),
        el('p', { class: 'fine' }, (data.edition.writer === 'backup' ? 'The backup AI wrote this edition. ' : '') + 'AI writes the briefs from the linked sources, so check the source before you act on one. Not investment advice. ', aboutLink())),
    ];
  }
  const shade = (i) => ['s1', 's2', 's3'][Math.min(i, 2)]; // the first block is the strongest shade
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  function goTo(s) {
    filter = 'All';
    openStory(s);
    draw('h-' + s.id);
    document.getElementById('s-' + s.id).scrollIntoView({ behavior: smooth() });
  }
  function changes() {
    if (!seen.prev) return null;
    const fresh = data.stories.filter((s) => news4you(s) === 'New');
    const moved = data.stories.filter((s) => news4you(s) === 'Updated');
    const line = (s, tag, text) => el('li', {}, el('button', { type: 'button', click: () => goTo(s) }, el('span', { class: 'tag' }, tag), el('span', { class: 'grow' }, text), next()));
    const all = fresh.length && fresh.length === data.stories.length;
    return el('section', { class: 'block paper changes' },
      el('h2', {}, 'What changed'),
      el('p', { class: 'meta' }, `Since the ${stamp(seen.prev.at)} edition you last opened`),
      all ? el('p', {}, fresh.length === 1 ? 'The top story is new.' : `All ${fresh.length} top stories are new.`)
        : fresh.length + moved.length ? el('ul', {}, moved.map((s) => line(s, 'Updated', s.change.text)), fresh.map((s) => line(s, 'New', s.headline)))
          : el('p', {}, 'Nothing big. The top stories are the same.'));
  }
  function caughtUp() {
    const left = data.stories.filter((s) => !isRead(s));
    if (left.length) {
      return el('section', { class: 'block paper caught' },
        el('h2', {}, `${count(left.length, 'story', 'stories')} to go`),
        el('button', { type: 'button', class: 'pill', click: () => goTo(left[0]) }, el('span', {}, 'Next: ' + left[0].headline), next()));
    }
    return el('section', { class: 'block s1 caught done' },
      el('span', { class: 'bubble', 'aria-hidden': 'true' }, tick()),
      el('div', { class: 'grow' }, el('h2', {}, "You're caught up"), el('p', {}, `Next edition ${nextEdition()}, New York time.`)));
  }

  const publisher = (l) => l.name.split(', on ')[0];
  const site = (url) => { try { return new URL(url).hostname.replace(/^(www|finance)\./, ''); } catch { return ''; } };
  function toggle(set, id, focus) {
    if (set.has(id)) set.delete(id); else set.add(id);
    draw(focus);
  }
  function storyRow(s) {
    const open = openStories.has(s.id);
    const names = [...new Set(s.links.map(publisher))];
    const sources = count(names.length, 'source', 'sources');
    const tag = s.n && (isRead(s) ? 'Read' : news4you(s));
    const tap = () => {
      if (!open) openStory(s); else { openStories.delete(s.id); openReports.delete(s.id); openSources.delete(s.id); }
      draw('h-' + s.id);
      const box = document.getElementById('s-' + s.id).getBoundingClientRect();
      const room = innerHeight - 100; // the tab bar covers the rest
      if (open && box.top < 0) window.scrollBy({ top: box.top - 60 });
      else if (!open && box.bottom > room) window.scrollBy({ top: Math.min(box.bottom - room, box.top - 60), behavior: smooth() });
    };
    return el('section', { class: `block story r${Math.min(s.n || 3, 5)} ${shade((s.n || 1) - 1)}`, id: 's-' + s.id },
      el('div', { class: 'head' },
        s.n && el('span', { class: 'bubble', 'aria-hidden': 'true' }, String(s.n)),
        el('div', { class: 'grow' },
          el('h3', { class: 'title' }, el('button', { type: 'button', class: 'headline', id: 'h-' + s.id, 'aria-expanded': String(open), click: tap }, s.headline)),
          el('p', { class: 'meta' },
            el('span', { class: 'marks', 'aria-hidden': 'true' }, names.slice(0, 3).map((n) => el('span', {}, n[0]))),
            `${s.kind}, ${sources}`,
            tag && el('span', { class: tag === 'Read' ? 'was-read' : 'tag' }, tag === 'Read' && tick(), tag)),
          yours(s)),
        el('span', { class: 'turn' + (open ? ' up' : '') }, icon('M6 9l6 6 6-6'))),
      open && brief(s, sources));
  }
  function brief(s, sources) {
    const more = openReports.has(s.id);
    const src = openSources.has(s.id);
    const kept = saved.some((x) => x.story.id === s.id);
    const fresh = justOpened === s.id;
    justOpened = null;
    const part = (q, a) => el('div', {}, el('h4', {}, q), el('p', {}, a));
    const views = s.n ? data.banks.filter((b) => b.story === s.id) : [];
    const dates = s.n ? liveDays().flatMap((d) => d.events.filter((e) => e.story === s.id).map((e) => ({ ...e, d }))) : [];
    const mine = tickers.watched(s).slice(0, 3);
    return el('div', { class: 'panel' + (fresh ? ' opening' : '') },
      s.change && el('p', { class: 'update' }, el('strong', {}, `Update, ${stamp(s.change.at)}: `), s.change.text),
      part('What is it?', s.what_is_it),
      part('What does it mean?', s.what_it_means),
      part('Why does it matter?', s.why_it_matters),
      el('div', { class: 'actions' },
        el('button', { type: 'button', class: 'pill', id: 'more-' + s.id, 'aria-expanded': String(more), 'aria-label': `${more ? 'Show less' : 'See more'}: ${s.headline}`, click: () => toggle(openReports, s.id, 'more-' + s.id) }, more ? 'Show less' : 'See more'),
        el('button', { type: 'button', class: 'pill soft', id: 'src-' + s.id, 'aria-expanded': String(src), 'aria-label': `${sources}: ${s.headline}`, click: () => toggle(openSources, s.id, 'src-' + s.id) }, sources),
        el('button', { type: 'button', class: 'pill soft', id: 'save-' + s.id, 'aria-pressed': String(kept), 'aria-label': `Save: ${s.headline}`, click: () => keep(s) }, kept ? tick() : flag(), kept ? 'Saved' : 'Save')),
      src && el('div', { class: 'report' }, el('h4', {}, 'Where this comes from'),
        el('ul', {}, s.links.map((l) => el('li', {}, outside(l.url, null, el('span', { class: 'grow' }, el('span', {}, l.name), el('span', { class: 'meta' }, site(l.url))), arrow()))))),
      more && el('div', { class: 'report' }, el('h4', { class: 'big' }, 'Full report'), s.full_report.map((p) => el('p', {}, p)), el('p', { class: 'meta' }, s.credit)),
      mine.length + views.length + dates.length > 0 && el('ul', { class: 'linked' },
        mine.map((t) => el('li', { class: 'mine-row' }, el('a', { href: '#/ticker/' + t.id }, el('span', { class: 'grow' }, el('span', { class: 'meta' }, 'On your watchlist'), el('span', {}, `See the ${t.name} price`)), next()))),
        views.map((b) => el('li', {}, el('a', { href: '#/bank/' + b.id }, el('span', { class: 'grow' }, el('span', { class: 'meta' }, `What ${b.firm} thinks`), el('span', {}, b.headline)), next()))),
        dates.map((e) => el('li', {}, el('a', { href: '#/day/' + e.d.from }, el('span', { class: 'grow' }, el('span', { class: 'meta' }, 'Date to watch'), el('span', {}, `${e.title}, ${e.d.day} ${e.d.date}`)), next())))));
  }

  function keep(s) {
    const at = saved.findIndex((x) => x.story.id === s.id);
    const { n, from, ...story } = s;
    const before = saved;
    if (at >= 0) { removed = saved[at]; saved = saved.filter((x, i) => i !== at); } else { removed = null; saved = [{ story, date: from || data.edition.date }, ...saved]; }
    const ok = store.set('saved', saved);
    if (!ok) saved = before;
    draw(route().page === 'saved' ? 'undo' : 'save-' + s.id);
    if (!ok) document.getElementById('save-' + s.id)?.replaceChildren("Couldn't save");
  }
  function savedList() {
    const undo = () => { saved = [removed, ...saved]; removed = null; store.set('saved', saved); draw('h-' + saved[0].story.id); };
    const clear = () => { if (clearing) { saved = []; removed = null; store.set('saved', saved); } clearing = !clearing; draw('clear'); };
    return [
      el('header', { class: 'top' }, el('p', {}, account.email() ? 'Kept in your account, and on this phone' : 'Kept on this phone, even offline'), el('h1', {}, 'Saved')),
      offlineNotice(),
      removed && el('div', { class: 'notice', role: 'status' }, 'Removed. ', el('button', { type: 'button', class: 'about-link', id: 'undo', click: undo }, 'Undo')),
      el('div', { class: 'stack' },
        !saved.length && el('p', { class: 'block quiet' }, 'Nothing saved yet. Open a story and tap Save to keep it here.'),
        saved.flatMap((x) => [el('h2', { class: 'when' }, `From ${plainDay(x.date, { weekday: 'long', month: 'long', day: 'numeric' })}`), storyRow({ ...x.story, from: x.date })]),
        saved.length > 0 && el('p', { class: 'fine' }, 'A saved story stays as it was that day. Its source links need a connection.'),
        el('div', { class: 'actions pad' },
          el('a', { class: 'pill', href: '#/news' }, 'Back to the news'),
          saved.length > 0 && el('button', { type: 'button', class: 'pill soft', id: 'clear', click: clear }, clearing ? 'Tap again to clear all' : 'Clear all'))),
    ];
  }
  function liveDays() {
    const now = new Date();
    const today = nyDay(now);
    const a = data.ahead;
    const live = (e) => (e.iso.length > 10 ? new Date(e.iso) > now : e.iso >= today);
    return a.days.filter((d) => d.until >= today)
      .map((d) => ({ ...d, events: d.events.filter(live) }))
      .filter((d) => d.quiet || d.events.length);
  }
  function ahead() {
    const today = nyDay(new Date());
    const a = data.ahead;
    const days = liveDays();
    const later = a.later.filter((e) => e.iso >= today);
    const short = (iso) => plainDay(iso, { month: 'short', day: 'numeric' });
    const range = days.length ? (days[0].from === days.at(-1).until ? short(days[0].from) : `${short(days[0].from)} to ${short(days.at(-1).until)}`) + ', ' : '';
    const eventLinks = (e) => {
      const n = data.stories.findIndex((s) => s.id === e.story) + 1;
      return el('p', { class: 'event-links' }, n > 0 && el('a', { href: '#/story/' + e.story }, `See story ${n}`, next()), e.source && outside(e.source, null, site(e.source), arrow()));
    };
    return [
      el('header', { class: 'top' }, el('p', {}, `${range}New York time`), el('h1', {}, 'What to look for')),
      offlineNotice(),
      el('div', { class: 'stack' },
        !days.length && el('p', { class: 'block quiet' }, 'Nothing big planned in the days we have checked.'),
        days.map((d, i) => (d.events.length
          ? el('section', { class: `block day ${shade(i)}`, id: 'd-' + d.from },
            el('h2', {}, d.day, el('span', {}, d.date)),
            el('div', { class: 'grow' }, d.events.map((e) => el('div', {}, el('h3', {}, e.title), el('p', {}, el('strong', {}, e.time), ' ' + e.line), yours(e), eventLinks(e)))))
          : el('p', { class: 'block quiet' }, d.quiet))),
        yourEarnings(short),
        el('section', { class: 'block s4 later' },
          el('h2', {}, 'Big dates after that'),
          later.length ? el('ul', {}, later.map((e) => el('li', {}, el('span', {}, e.date), el('span', {}, e.title + (e.time ? ', ' + e.time : ''))))) : el('p', {}, 'None listed yet.'),
          el('p', { class: 'small' }, `Dates checked ${short(a.checked)}. They can change. `, aboutLink()))),
    ];
  }

  function banks() {
    return [
      el('header', { class: 'top long' }, el('p', {}, 'Their latest views, in 30 seconds each'), el('h1', {}, 'What banks and funds think')),
      offlineNotice(),
      el('div', { class: 'stack' }, data.banks.map((b, i) => {
        const n = data.stories.findIndex((s) => s.id === b.story) + 1;
        return el('section', { class: `block bank ${shade(i)}`, id: 'b-' + b.id },
          el('div', { class: 'head' },
            el('span', { class: 'bubble', 'aria-hidden': 'true' }, b.firm[0]),
            el('div', { class: 'grow' }, el('p', { class: 'firm' }, `${b.firm}, ${plainDay(b.date, { month: 'long', day: 'numeric' })}`), el('h2', { class: 'title' }, b.headline))),
          el('div', { class: 'panel' },
            el('p', {}, b.brief),
            b.relates && el('div', { class: 'relates' },
              el('h3', {}, 'How it relates to the news'), el('p', {}, b.relates)),
            el('div', { class: 'actions' },
              n > 0 && el('a', { class: 'pill', href: '#/story/' + b.story }, `See story ${n}`),
              outside(b.url, 'pill soft', 'Read their note', arrow()))));
      }), el('p', { class: 'fine' }, "These are the firms' opinions, summed up by AI. Not investment advice. ", aboutLink())),
    ];
  }

  function about() {
    const part = (h, ...ps) => el('div', {}, el('h2', {}, h), ps.map((p) => el('p', {}, p)));
    return [
      el('header', { class: 'top' }, el('p', {}, 'How it works'), el('h1', {}, 'About Quanta')),
      el('div', { class: 'stack' }, el('section', { class: 'block paper about' },
        part('How stories are picked', 'Each story gets a score for how much it moves markets, how many people it affects, how many trusted outlets cover it and how new it is. Only high scores make "Most important".'),
        part('Who writes the briefs', 'AI writes them from the sources linked in each story. It can get things wrong, so check the source before you act on one. Nothing here is investment advice.'),
        part('Credit', 'Every story names its sources and links to them. Their articles belong to them. Story coverage is counted with open data from the GDELT Project.'),
        part('Your privacy', ...(account.on ? [
          "Quanta has no ads, and it doesn't sell or share what it knows. It keeps the latest edition, what you've read, the stories you save and your tickers on your phone. It matches your tickers with the news on the phone too. Removing the app deletes them.",
          'If you make an account, which is optional, your email, your saved stories and your tickers are also kept with Neon, the company that runs our database, so they can come back on another phone. Your password is stored scrambled, so nobody can read it back. You can delete the account, and everything in it, in Settings.',
          "Quanta counts visits to see how much it is used: which tabs and stories were opened, for how long, how often, whether it is on the Home Screen, and whether you're signed in. The count has no name or email on it and uses a new random number each day, so one day can't be linked to the next. Turn it off in Settings.",
          "GitHub hosts the page and Neon keeps the accounts and counts, and both may log visitors' internet addresses for security. Links open other companies' sites, which have their own rules.",
        ] : [
          "Quanta has no accounts, ads or tracking, and it doesn't collect anything about you. It keeps the latest edition, what you've read, the stories you save and your tickers on your phone, and nowhere else. It matches your tickers with the news on the phone too. Removing the app deletes them.",
          "GitHub hosts the page and logs visitors' internet addresses for security. Links open other companies' sites, which have their own rules.",
        ]), 'The Tickers tab loads its prices from TradingView, so when you open it TradingView sees your internet address and the symbols on your list. It says it keeps the address only briefly and sets no cookies.'),
        el('a', { class: 'pill', href: '#/news' }, 'Back to the news'))),
    ];
  }
  // The edition says what each story is about; matching it with the watchlist happens here, on the phone.
  const tickers = window.quantaTickers({ el, icon, store, about: newsAbout });
  const redraw = (always) => { if (always || route().page !== 'account') draw(); };
  account = window.quantaAccount({
    el, store, redraw, onSignUp: () => stats.joined(),
    lists: {
      saved: { key: (x) => x.story.id, get: () => saved, set: (list) => { saved = list || []; removed = null; return store.set('saved', saved); } },
      tickers: { key: (t) => t.id, get: tickers.list, set: tickers.replace },
    },
  });
  const stats = window.quantaStats({ el, store, account, redraw, day: nyDay, plainDay });
  const settings = window.quantaSettings({ el, icon, account, stats });
  const gear = () => icon('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-2.82 1.18V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0-1.18-2.82H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 2.82-1.18V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 2.82 1.18l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0 1.18 2.82H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z');
  const EXTRA = ['settings', 'account', 'install', 'numbers', 'about'];
  let home = 'news'; // where closing the settings goes back to
  function corner(tab) {
    const [href, name, picture] = !EXTRA.includes(tab) ? ['#/settings', 'Settings', gear()]
      : tab === 'settings' ? ['#/' + home, 'Close settings', icon('M6 6l12 12M18 6L6 18')] : ['#/settings', 'Back to settings', icon('M15 5l-7 7 7 7')];
    const top = screen.querySelector('.top');
    top.prepend(el('div', { class: 'corner' }, top.firstElementChild, el('a', { href, 'aria-label': name }, picture)));
  }
  function yours(item) {
    const names = tickers.watched(item).map((t) => t.name);
    if (!names.length) return null;
    return el('span', { class: 'mine' }, star(), el('span', {}, 'On your watchlist: ' + names.slice(0, 2).join(', ') + (names.length > 2 ? ` and ${names.length - 2} more` : '')));
  }
  function newsAbout(t) {
    const line = (label, text) => [el('span', { class: 'meta' }, label), el('span', { class: 'what' }, text)];
    const stories = data.stories.filter((s) => tickers.hit(t, s)).map((s) => el('a', { href: '#/story/' + s.id }, ...line('In the news', s.headline)));
    const others = data.others.filter((o) => tickers.hit(t, o)).map((o) => outside(o.url, null, ...line(`From ${o.source}`, o.headline)));
    const due = t.kind === 'Stocks' && earnings().find((e) => e.ticker === t.sym);
    return [...[...stories, ...others].slice(0, 2), ...(due ? [el('a', { href: '#/earnings/' + t.sym }, ...line('Next earnings', plainDay(due.iso, { weekday: 'short', month: 'short', day: 'numeric' })))] : [])];
  }
  const earnings = () => (Array.isArray(data.ahead.earnings) ? data.ahead.earnings : [])
    .filter((e) => e && typeof e.ticker === 'string' && /^\d{4}-\d\d-\d\d$/.test(e.iso) && e.iso >= nyDay(new Date())).sort((a, b) => a.iso.localeCompare(b.iso));
  function yourEarnings(short) {
    const stocks = tickers.stocks();
    if (!stocks.length) return el('p', { class: 'block quiet' }, el('a', { class: 'about-link', href: '#/tickers' }, 'Add companies in Tickers'), ' to see their earnings dates here.');
    const dated = earnings().flatMap((e) => stocks.filter((t) => t.sym === e.ticker).map((t) => ({ ...e, t })));
    const rest = stocks.filter((t) => !dated.some((e) => e.t === t));
    return el('section', { class: 'block s3 earnings', id: 'e-all' },
      el('h2', {}, star(), "Your companies' earnings"),
      dated.length > 0 && el('ul', {}, dated.map((e) => el('li', { id: 'e-' + e.ticker }, el('span', { class: 'on' }, `${plainDay(e.iso, { weekday: 'short' })}, ${short(e.iso)}`),
        el('div', { class: 'grow' }, el('strong', {}, e.t.name), e.time && el('p', {}, e.time), e.source && el('p', { class: 'event-links' }, outside(e.source, null, site(e.source), arrow())))))),
      rest.length > 0 && el('div', { class: 'undated' }, el('p', {}, dated.length ? 'No confirmed date for these yet. Tap one for an estimate on Nasdaq.com.' : 'No confirmed dates yet. Tap one for an estimate on Nasdaq.com.'),
        el('div', { class: 'chips' }, rest.map((t) => outside(`https://www.nasdaq.com/market-activity/stocks/${t.sym.toLowerCase()}/earnings`, 'chip', t.name, arrow())))));
  }
  const aboutLink = () => el('a', { class: 'about-link', href: '#/about' }, 'About and privacy');

  function route() {
    const [, page, id] = location.hash.split('/');
    return { page: ['news', 'story', 'ahead', 'day', 'earnings', 'banks', 'bank', 'saved', 'tickers', 'ticker', ...EXTRA].includes(page) ? page : 'news', id };
  }
  function draw(focusId) {
    if (!data) return;
    const { page, id } = route();
    const jump = { story: ['news', 's-'], bank: ['banks', 'b-'], day: ['ahead', 'd-'], earnings: ['ahead', 'e-'], ticker: ['tickers', 't-'] }[page];
    const tab = jump ? jump[0] : page;
    const moved = tab !== lastRoute || jump;
    if (jump) {
      history.replaceState(null, '', '#/' + tab);
      if (page === 'ticker') tickers.showAll();
      const s = page === 'story' && data.stories.find((x) => x.id === id);
      if (s) { filter = 'All'; openStory(s); }
    }
    if (tab === 'tickers' && !moved) { tickers.refresh(); return; } // that tab updates itself, so its prices keep running
    if (tab !== 'saved') removed = null;
    if (moved) {
      clearing = false;
      if (!EXTRA.includes(tab)) home = tab;
      stats.tab(tab);
      if (tab === 'account') account.refresh();
    }
    tabs.forEach((t) => (t.hash === '#/' + (tab === 'saved' ? 'news' : tab) ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current')));
    screen.replaceChildren(...{ news, ahead, banks, about, saved: savedList, tickers: tickers.view, settings: settings.menu, install: () => settings.install(draw), account: account.on ? account.view : settings.menu, numbers: account.on ? stats.page : settings.menu }[tab]().filter(Boolean), ...(pending ? [el('button', { type: 'button', class: 'pill ready', click: showPending }, 'New edition ready')] : []));
    corner(tab);
    if (moved) {
      if (lastRoute !== null) screen.focus({ preventScroll: true });
      lastRoute = tab;
      const target = jump && document.getElementById(jump[1] + id);
      if (target) target.scrollIntoView();
      else window.scrollTo(0, scrolls[tab] || 0);
    } else if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
  }

  function use(edition) {
    data = edition;
    pending = null;
    openStories.clear(); openReports.clear(); openSources.clear();
    noteEdition();
  }
  function showPending() {
    use(pending);
    scrolls.news = 0;
    if (route().page === 'news') { draw(); window.scrollTo(0, 0); screen.focus({ preventScroll: true }); } else location.hash = '#/news';
  }
  async function load(now) {
    try {
      const res = await fetch('news.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const fetched = await res.json();
      const wasOffline = offline;
      offline = res.headers.get('X-Quanta-Saved') === '1';
      loadedAt = Date.now();
      if (!data || fetched.edition.generated_at !== data.edition.generated_at) {
        const reading = data && now !== true && (openStories.size || window.scrollY > 200);
        if (reading) pending = fetched; else use(fetched);
        draw();
      } else if (wasOffline !== offline) draw();
    } catch (err) {
      console.error('Could not load the news', err);
      if (!data) screen.replaceChildren(
        el('p', { class: 'message', role: 'alert' }, "The news didn't load. Check your connection."),
        el('div', { class: 'message' }, el('button', { type: 'button', class: 'pill', click: () => load() }, 'Try again')));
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
      if (Date.now() - loadedAt > REFRESH_AFTER) { load(); account.sync(); }
      else draw();
    }
  });
  tabs.forEach((t) => t.addEventListener('click', (e) => {
    if (t.hash === '#/' + lastRoute) { e.preventDefault(); window.scrollTo({ top: 0, behavior: smooth() }); load(true); }
  }));
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.error(e));
  load();
  account.sync();
})();
