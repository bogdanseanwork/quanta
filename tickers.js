'use strict';
// The Tickers tab. Prices come from TradingView's free embeddable mini chart, loaded only when this tab opens.
// The search list (tickers.json) holds US stocks and funds; everything else is listed here. The watchlist is kept on the phone, and in someone's account if they have one.
// `about(ticker)` comes from app.js: links from a card to today's stories and the next earnings date.
window.quantaTickers = ({ el, icon, store, about }) => {
  const WIDGET = 'https://widgets.tradingview-widget.com/w/en/tv-mini-chart.js';
  const LIMIT = 40;
  const KINDS = ['Stocks', 'Funds', 'Indexes', 'Commodities', 'Crypto', 'Currencies'];
  // [TradingView symbol, short symbol, name, other words people search for]
  const HAND = {
    Indexes: [
      ['FOREXCOM:SPXUSD', 'SPX', 'S&P 500', 'sp500 sp 500 stock market'], ['FOREXCOM:NSXUSD', 'NDX', 'Nasdaq 100', 'tech'], ['FOREXCOM:DJI', 'DJI', 'Dow Jones', 'industrial'],
      ['OANDA:US2000USD', 'RUT', 'Russell 2000', 'small companies'], ['CAPITALCOM:VIX', 'VIX', 'VIX', 'volatility fear index'], ['CAPITALCOM:DXY', 'DXY', 'US dollar index', 'currency'],
      ['OANDA:DE30EUR', 'DAX', 'DAX', 'germany'], ['OANDA:UK100GBP', 'UKX', 'FTSE 100', 'uk london britain'], ['OANDA:JP225USD', 'NKY', 'Nikkei 225', 'japan'], ['OANDA:HK33HKD', 'HSI', 'Hang Seng', 'hong kong china'],
    ],
    Commodities: [
      ['OANDA:XAUUSD', 'XAU', 'Gold', 'metal'], ['OANDA:XAGUSD', 'XAG', 'Silver', 'metal'], ['OANDA:WTICOUSD', 'WTI', 'US crude oil', 'wti energy'], ['OANDA:BCOUSD', 'BRENT', 'Brent crude oil', 'energy'],
      ['OANDA:NATGASUSD', 'NATGAS', 'Natural gas', 'energy'], ['OANDA:XCUUSD', 'XCU', 'Copper', 'metal'], ['OANDA:XPTUSD', 'XPT', 'Platinum', 'metal'], ['OANDA:XPDUSD', 'XPD', 'Palladium', 'metal'],
      ['OANDA:CORNUSD', 'CORN', 'Corn', 'grain'], ['OANDA:WHEATUSD', 'WHEAT', 'Wheat', 'grain'], ['OANDA:SOYBNUSD', 'SOYBN', 'Soybeans', 'grain'], ['OANDA:SUGARUSD', 'SUGAR', 'Sugar', ''],
      ['PEPPERSTONE:COFFEE', 'COFFEE', 'Coffee', ''], ['PEPPERSTONE:COCOA', 'COCOA', 'Cocoa', 'chocolate'],
    ],
    Crypto: [
      ['BITSTAMP:BTCUSD', 'BTC', 'Bitcoin', ''], ['BITSTAMP:ETHUSD', 'ETH', 'Ethereum', 'ether'], ['COINBASE:SOLUSD', 'SOL', 'Solana', ''], ['COINBASE:XRPUSD', 'XRP', 'XRP', 'ripple'],
      ['COINBASE:DOGEUSD', 'DOGE', 'Dogecoin', ''], ['BINANCE:BNBUSDT', 'BNB', 'BNB', 'binance'], ['COINBASE:ADAUSD', 'ADA', 'Cardano', ''], ['COINBASE:LINKUSD', 'LINK', 'Chainlink', ''], ['COINBASE:AVAXUSD', 'AVAX', 'Avalanche', ''], ['COINBASE:LTCUSD', 'LTC', 'Litecoin', ''],
    ],
    Currencies: [
      ['FX:EURUSD', 'EURUSD', 'Euro to dollar', 'eur usd'], ['FX:GBPUSD', 'GBPUSD', 'Pound to dollar', 'gbp usd british sterling'], ['FX:USDJPY', 'USDJPY', 'Dollar to yen', 'usd jpy japan'],
      ['FX:USDCAD', 'USDCAD', 'Dollar to Canadian dollar', 'usd cad canada'], ['FX_IDC:USDCNY', 'USDCNY', 'Dollar to Chinese yuan', 'usd cny china renminbi'], ['FX_IDC:USDMXN', 'USDMXN', 'Dollar to Mexican peso', 'usd mxn mexico'],
    ],
  };
  // Well-known ones: offered at the start and ranked first in search. The search list has the full names.
  const KNOWN = {
    Stocks: [
      ['NASDAQ:AAPL', 'Apple'], ['NASDAQ:NVDA', 'Nvidia'], ['NASDAQ:MSFT', 'Microsoft'], ['NASDAQ:AMZN', 'Amazon'], ['NASDAQ:GOOGL', 'Google (Alphabet)'], ['NASDAQ:META', 'Meta', 'facebook instagram'], ['NASDAQ:TSLA', 'Tesla'], ['NYSE:JPM', 'JP Morgan', 'jpmorgan'], ['NYSE:GS', 'Goldman Sachs'], ['NYSE:BLK', 'BlackRock'],
    ],
    Funds: [
      ['AMEX:SPY', 'S&P 500 fund', 'spdr'], ['NASDAQ:QQQ', 'Nasdaq 100 fund', 'invesco'], ['AMEX:VTI', 'Total US market fund', 'vanguard'], ['AMEX:IWM', 'Small company fund', 'russell ishares'], ['NASDAQ:TLT', 'Long US Treasury fund', 'bonds ishares'], ['AMEX:SCHD', 'US dividend fund', 'schwab'],
    ],
  };
  const make = (id, sym, name, kind, words) => ({ id, sym, name, kind, words: plain(`${name} ${words || ''}`) });
  const plain = (s) => s.toLowerCase().replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const offered = Object.fromEntries(KINDS.map((k) => [k, KNOWN[k]
    ? KNOWN[k].map(([id, name, words]) => make(id, id.split(':')[1], name, k, words))
    : HAND[k].map(([id, sym, name, words]) => make(id, sym, name, k, words))]));
  const wellKnown = new Set(KINDS.flatMap((k) => offered[k].map((t) => t.id)));

  // Subjects an edition can name besides US stock symbols, and what on a watchlist they cover.
  // A plain name such as "Gold" or "Natural gas" also matches the entry with that name.
  const TOPICS = {
    'us stocks': ['S&P 500', 'Nasdaq 100', 'Dow Jones', 'Russell 2000', 'VIX', 'SPY', 'VOO', 'IVV', 'VTI', 'QQQ', 'QQQM', 'DIA', 'IWM'],
    'us bonds': ['TLT', 'IEF', 'SHY', 'BND', 'AGG'], dollar: ['US dollar index', 'UUP'], oil: ['US crude oil', 'Brent crude oil', 'USO', 'BNO'],
    gold: ['GLD', 'IAU'], silver: ['SLV'], 'natural gas': ['UNG'], bitcoin: ['IBIT', 'FBTC'], ethereum: ['ETHA'], crypto: HAND.Crypto.map((c) => c[2]),
  };
  const listed = (t) => t.kind === 'Stocks' || t.kind === 'Funds';
  function hit(t, item) {
    if (Array.isArray(item.tickers)) {
      const mine = listed(t) ? t.sym : t.name;
      return item.tickers.some((tag) => typeof tag === 'string' && (tag === mine || (tag === 'GOOG' && mine === 'GOOGL') || (tag === 'GOOGL' && mine === 'GOOG')
        || (!listed(t) && plain(tag) === plain(t.name)) || (t.kind !== 'Stocks' && TOPICS[plain(tag)]?.includes(mine))));
    }
    // An edition without tags, such as the backup's: look for the name itself, as written.
    if (t.kind === 'Funds') return false;
    const text = [item.headline, item.what_is_it, item.what_it_means, item.why_it_matters].filter(Boolean).join(' ');
    return t.name.split(/\s*[()]\s*/).some((n) => n.length > 3 && !n.startsWith('Class ') && new RegExp(`(^|[^\\w])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`).test(text));
  }

  const star = () => icon('M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z');
  const right = () => icon('M5 12h14M13 6l6 6-6 6');
  const plus = () => icon('M12 5v14M5 12h14');
  const tick = () => icon('M5 12.5l5 5L19 7');

  let list = store.get('tickers', null); // null until the first questions are answered
  let setup = null; // { step, kinds, picks } while the questions are open
  let query = '';
  let filter = 'All';
  let gone = null; // the last one taken off, for Undo
  let everything = null; // the search list, once loaded
  let listFailed = false;
  let widget = null; // the promise that loads TradingView's script
  let tries = 0;
  const cards = new Map(); // id -> card, kept so prices don't reload on every tap

  const body = el('div', { class: 'stack tickers' });
  const grid = el('div', { class: 'tick-grid' });
  const results = el('div', { class: 'block paper results', 'aria-live': 'polite' });
  const status = el('div', {});
  const kinds = el('div', { class: 'filters', role: 'group', 'aria-label': 'Show' });
  const foot = el('div', {});
  const input = el('input', { type: 'search', id: 'ticker-search', placeholder: 'Search stocks, gold, bitcoin…', 'aria-label': 'Search for something to watch', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search' });
  const search = el('div', { class: 'search' }, icon('M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13zM15.5 15.5L20 20'), input);
  input.addEventListener('input', () => { query = input.value; loadList(); render(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });

  function save(next) {
    list = next;
    if (!store.set('tickers', list)) status.replaceChildren(el('p', { class: 'notice', role: 'alert' }, "Your phone didn't save that. The list may be gone next time."));
  }
  const watching = (id) => (list || []).some((t) => t.id === id);
  function add(t) {
    if (watching(t.id) || list.length >= LIMIT) return;
    gone = null;
    save([{ id: t.id, sym: t.sym, name: t.name, kind: t.kind }, ...list]);
  }
  function remove(id) {
    const at = list.findIndex((t) => t.id === id);
    if (at < 0) return;
    gone = { t: list[at], at };
    save(list.filter((t) => t.id !== id));
  }

  async function loadList() {
    if (everything) return;
    everything = [];
    try {
      const res = await fetch('tickers.json');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      everything = (await res.json()).map(([sym, name, exchange, fund]) => make(`${exchange}:${sym}`, sym, name, fund ? 'Funds' : 'Stocks')).filter((t) => !wellKnown.has(t.id));
      listFailed = false;
    } catch (err) {
      console.error('Could not load the search list', err);
      everything = null;
      listFailed = true;
    }
    if (query) render();
  }
  function find(text) {
    const q = plain(text);
    if (!q) return [];
    const score = (t, known) => {
      const sym = plain(t.sym);
      const at = (` ${t.words}`).indexOf(' ' + q);
      let s;
      if (known && plain(t.name) === q) s = -1;
      else if (sym === q) s = 0;
      else if (known && at >= 0) s = 1;
      else if (at === 0) s = 3;
      else if (sym.startsWith(q)) s = 4;
      else if (at > 0) s = 5;
      else return 99;
      return s + (t.kind === 'Funds' && !known ? 1.5 : 0) + t.words.length / 1000;
    };
    return [...KINDS.flatMap((k) => offered[k].map((t) => [score(t, true), t])), ...(everything || []).map((t) => [score(t), t])]
      .filter(([s]) => s < 99).sort((a, b) => a[0] - b[0]).slice(0, 15).map(([, t]) => t);
  }

  // Prices
  function loadWidget() {
    widget ||= import(WIDGET + (tries ? '?try=' + tries : '')).catch((err) => {
      console.error('Could not load prices', err);
      widget = null;
      tries += 1;
      noPrices();
    });
  }
  function noPrices() {
    status.replaceChildren(el('div', { class: 'notice', role: 'status' }, "Prices didn't load. Your list is safe. ",
      el('button', { type: 'button', class: 'about-link', click: () => { status.replaceChildren(); loadWidget(); } }, 'Try again')));
  }
  // Only cards near the screen ask for a price.
  const near = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    near.unobserve(e.target);
    e.target.append(el('tv-mini-chart', { symbol: e.target.dataset.id, 'time-frame': '1D', transparent: true }));
  }), { rootMargin: '300px' });

  const FRAMES = [['1D', '1 day'], ['1M', '1 month'], ['3M', '3 months'], ['12M', '1 year']];
  function card(t) {
    const price = el('div', { class: 'price', 'data-id': t.id });
    const label = el('span', { class: 'meta' }, 'Latest day');
    const covers = el('p', { class: 'meta covers', hidden: true });
    const frames = el('div', { class: 'frames', role: 'group', 'aria-label': 'Chart covers', hidden: true }, FRAMES.map(([f, name]) =>
      el('button', { type: 'button', 'data-frame': f, 'aria-label': name, 'aria-pressed': String(f === '1D'), click: () => frame(f) }, f === '12M' ? '1Y' : f)));
    const more = el('button', { type: 'button', class: 'round', 'aria-expanded': 'false', 'aria-label': `Bigger chart: ${t.name}`, click: () => {
      const wide = box.classList.toggle('wide');
      more.setAttribute('aria-expanded', String(wide));
      frames.hidden = !wide;
      covers.hidden = !wide;
      label.hidden = wide;
      frame('1D');
      box.scrollIntoView({ block: 'nearest' });
    } }, right());
    const box = el('section', { class: 'block tick s3', id: 't-' + t.id },
      el('div', { class: 'tick-head' }, el('h2', {}, t.name),
        el('button', { type: 'button', class: 'star', 'aria-label': `Stop watching ${t.name}`, click: () => { remove(t.id); render(); document.getElementById('undo-ticker')?.focus({ preventScroll: true }); } }, star())),
      price, covers, el('div', { class: 'tick-news' }), el('div', { class: 'tick-foot' }, label, frames, more));
    function frame(f) {
      covers.textContent = f === '1D' ? 'The % and the chart both show the latest day.' : `The % is the latest day's move. The chart and its color show the last ${{ '1M': 'month', '3M': '3 months', '12M': 'year' }[f]}.`;
      price.querySelector('tv-mini-chart')?.setAttribute('time-frame', f);
      [...frames.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.frame === f)));
    }
    near.observe(price);
    return box;
  }
  function syncGrid() {
    const ids = new Set(list.map((t) => t.id));
    for (const [id, box] of cards) if (!ids.has(id)) { near.unobserve(box.querySelector('.price')); box.remove(); cards.delete(id); }
    list.forEach((t, i) => {
      if (!cards.has(t.id)) cards.set(t.id, card(t));
      const box = cards.get(t.id);
      box.querySelector('.tick-news').replaceChildren(...about(t));
      box.hidden = filter !== 'All' && t.kind !== filter;
      if (grid.children[i] !== box) grid.insertBefore(box, grid.children[i] || null);
    });
  }

  function questions() {
    const { step, kinds: chosen, picks } = setup;
    const flip = (set, key, id) => { if (set.has(key)) set.delete(key); else set.add(key); render(); document.getElementById(id)?.focus({ preventScroll: true }); };
    const go = (n) => { setup.step = n; render(); window.scrollTo(0, 0); document.getElementById('ask').focus({ preventScroll: true }); };
    if (step === 1) {
      return [el('section', { class: 'block paper ask' },
        el('h2', { id: 'ask', tabindex: '-1' }, 'What do you follow?'), el('p', {}, 'Pick as many as you like.'),
        el('div', { class: 'choices' }, KINDS.map((k, i) => el('button', { type: 'button', class: 'choice', id: 'k' + i, 'aria-pressed': String(chosen.has(k)), click: () => flip(chosen, k, 'k' + i) },
          el('span', { class: 'grow' }, el('span', { class: 'title' }, k), el('span', { class: 'meta' }, offered[k].slice(0, 2).map((t) => t.name).join(', '))), chosen.has(k) ? tick() : plus()))),
        el('div', { class: 'actions' },
          el('button', { type: 'button', class: 'pill', click: () => { if (!chosen.size) KINDS.forEach((k) => chosen.add(k)); go(2); } }, chosen.size ? 'Next' : 'Show me everything'),
          el('button', { type: 'button', class: 'pill soft', click: () => finish(false) }, list ? 'Cancel' : "I'll search myself")))];
    }
    return [
      el('section', { class: 'block paper ask' }, el('h2', { id: 'ask', tabindex: '-1' }, 'What do you want to watch?'), el('p', {}, 'Tap a few to start. You can search for more after this.')),
      ...KINDS.filter((k) => chosen.has(k)).map((k) => el('section', { class: 'block s4 ask' }, el('h3', {}, k),
        el('div', { class: 'chips' }, offered[k].map((t) => el('button', { type: 'button', class: 'chip', id: 'p-' + t.id, 'aria-pressed': String(picks.has(t.id)), click: () => flip(picks, t.id, 'p-' + t.id) }, picks.has(t.id) ? tick() : plus(), t.name))))),
      el('div', { class: 'actions pad' },
        el('button', { type: 'button', class: 'pill', click: () => finish(true) }, picks.size ? `Watch ${picks.size}` : 'Start with an empty list'),
        el('button', { type: 'button', class: 'pill soft', click: () => go(1) }, 'Back')),
    ];
  }
  function ask() {
    setup = { step: 1, kinds: new Set((list || []).map((t) => t.kind)), picks: new Set((list || []).map((t) => t.id)) };
    render();
    window.scrollTo(0, 0);
  }
  function finish(use) {
    const { picks, kinds: chosen } = setup;
    setup = null;
    if (use) {
      // Only what was on offer can be unpicked here; the rest of the list stays.
      const shown = KINDS.filter((k) => chosen.has(k)).flatMap((k) => offered[k]);
      const off = new Set(shown.filter((t) => !picks.has(t.id)).map((t) => t.id));
      const kept = (list || []).filter((t) => !off.has(t.id));
      const fresh = shown.filter((t) => picks.has(t.id) && !kept.some((x) => x.id === t.id)).map(({ id, sym, name, kind }) => ({ id, sym, name, kind }));
      save([...kept, ...fresh].slice(0, LIMIT));
    } else if (!list) save([]);
    render();
    window.scrollTo(0, 0);
    if (!use && !list.length) input.focus();
  }

  function resultRows() {
    const found = find(query);
    const full = list.length >= LIMIT;
    return [
      el('h2', {}, found.length ? 'Results' : everything?.length || listFailed ? `Nothing found for "${query.trim()}"` : 'Searching…'),
      full && el('p', { class: 'meta' }, `Your list is full at ${LIMIT}. Take one off to add another.`),
      listFailed && el('p', { class: 'meta' }, "The full list of stocks and funds didn't load. Check your connection."),
      el('ul', {}, found.map((t) => {
        const on = watching(t.id);
        return el('li', {}, el('span', { class: 'grow' }, el('span', { class: 'title' }, t.name), el('span', { class: 'meta' }, `${t.sym}, ${{ Stocks: 'stock', Funds: 'fund', Indexes: 'index', Commodities: 'commodity', Crypto: 'crypto', Currencies: 'currency' }[t.kind]}`)),
          el('button', { type: 'button', class: 'pill' + (on ? ' soft' : ''), id: 'add-' + t.id, disabled: full && !on, 'aria-pressed': String(on), 'aria-label': `${on ? 'Stop watching' : 'Watch'} ${t.name}`, click: () => { if (on) remove(t.id); else add(t); render(); document.getElementById('add-' + t.id)?.focus({ preventScroll: true }); } }, on ? tick() : plus(), on ? 'Added' : 'Add'));
      })),
      el('button', { type: 'button', class: 'pill done-search', click: () => { query = input.value = ''; filter = 'All'; render(); window.scrollTo(0, 0); } }, 'Back to my list'),
    ].filter(Boolean);
  }

  function render() {
    if (setup) { body.replaceChildren(...questions()); return; }
    if (search.parentNode !== body) body.replaceChildren(search, status, results, kinds, grid, foot);
    const looking = Boolean(query.trim());
    results.hidden = !looking;
    results.replaceChildren(...(looking ? resultRows() : []));
    const has = KINDS.filter((k) => list.some((t) => t.kind === k));
    if (filter !== 'All' && !has.includes(filter)) filter = 'All';
    kinds.hidden = looking || has.length < 2;
    kinds.replaceChildren(...['All', ...has].map((k, i) => el('button', { type: 'button', id: 'tf' + i, 'aria-pressed': String(k === filter), click: () => { filter = k; render(); document.getElementById('tf' + i).focus({ preventScroll: true }); } }, k)));
    grid.hidden = looking;
    syncGrid();
    foot.hidden = looking;
    foot.replaceChildren(...[
      gone && el('div', { class: 'notice undo', role: 'status' }, `${gone.t.name} is off your list. `, el('button', { type: 'button', class: 'about-link', id: 'undo-ticker', click: () => { const next = [...list]; next.splice(gone.at, 0, gone.t); gone = null; save(next); render(); } }, 'Undo')),
      !list.length && el('p', { class: 'block quiet' }, 'Nothing here yet. Search above, or pick from the popular ones.'),
      el('div', { class: 'actions pad' }, el('button', { type: 'button', class: 'pill soft', click: ask }, 'Pick from popular ones')),
      el('p', { class: 'fine' }, 'Prices come from TradingView. US stocks and funds run about 15 minutes late. Indexes, commodities, crypto and currencies are live, but index and commodity prices are close trackers and can differ a little from the official ones. The percentage is always the move for the latest day: green is up, red is down. Not investment advice.'),
    ].filter(Boolean));
    if (list.length) loadWidget();
  }

  return {
    view() {
      gone = null;
      if (!list) setup ||= { step: 1, kinds: new Set(), picks: new Set() };
      render();
      return [el('header', { class: 'top' }, el('p', {}, 'The things you follow'), el('h1', {}, 'Tickers')), body];
    },
    refresh() { if (!list) setup ||= { step: 1, kinds: new Set(), picks: new Set() }; if (list ? !setup : true) render(); }, // a new edition arrived while this tab was open
    showAll() { setup = null; filter = 'All'; query = input.value = ''; },
    list: () => list,
    replace(next) { // the list from someone's account, or null after signing out
      list = next;
      gone = null;
      setup = null;
      return store.set('tickers', list);
    },
    watched: (item) => (list || []).filter((t) => hit(t, item)),
    hit,
    stocks: () => (list || []).filter((t) => t.kind === 'Stocks'),
  };
};
