'use strict';
// Optional accounts: email and password, so saved stories and tickers follow someone to another phone.
// Talks to Quanta's own small server (server/index.mjs). Without an account nothing here is sent.
window.quantaAccount = ({ el, store, lists, redraw, onSignUp }) => {
  const { api } = window.quantaConfig || {};
  const on = Boolean(api);
  const NAMES = Object.keys(lists); // saved, tickers

  let session = on ? store.get('session', null) : null; // { email, key, confirmed, owner }
  let running = null;
  let again = false;
  let timer = null;
  let state = 'waiting'; // waiting, saving, saved, failed
  let ended = '';
  const status = el('p', { role: 'status' });

  class Refused extends Error { constructor(code, http) { super(code); this.code = code; this.http = http; } }
  async function call(path, body) {
    const mine = session;
    const headers = { ...(body && { 'Content-Type': 'application/json' }), ...(mine && { Authorization: 'Bearer ' + mine.key }) };
    const res = await fetch(api + path, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    const out = await res.json().catch(() => ({}));
    if (res.ok) return out;
    if (out.error === 'signed-out' && mine && session === mine) {
      forget();
      ended = 'You were signed out. Sign in again to keep saving. Your lists are still on this phone.';
      rebuild();
    }
    throw new Refused(out.error || 'broken', res.status);
  }

  // Syncing. `base` remembers what this phone and the account last agreed on, so a removal on one phone isn't undone by the other.
  function merge(base, mine, theirs, key) {
    const has = (list) => new Set((list || []).map(key));
    const before = new Set(base || []);
    const here = has(mine);
    const there = has(theirs);
    return [...(mine || []).filter((x) => !before.has(key(x)) && !there.has(key(x))), ...theirs.filter((x) => here.has(key(x)) || !before.has(key(x)))];
  }
  // The database keeps an object's fields in its own order, so compare without order.
  const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
  const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
  function show(next) {
    state = next;
    status.textContent = { waiting: 'Checking your account…', saving: 'Saving to your account…', saved: 'Your saved stories and tickers are in your account.', failed: "Couldn't reach your account. Your lists are safe on this phone, and Quanta will try again." }[state];
  }
  async function syncOnce() {
    const who = session;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const cloud = await call('/lists');
      if (session !== who) return;
      if (who.confirmed !== cloud.confirmed || who.owner !== cloud.owner) {
        Object.assign(who, { confirmed: cloud.confirmed, owner: cloud.owner });
        store.set('session', who);
        panel = null;
        redraw();
      }
      const base = store.get('base', {});
      const out = {};
      let changedHere = false;
      let changedThere = false;
      for (const name of NAMES) {
        const mine = lists[name].get();
        const theirs = cloud.lists[name] || null;
        out[name] = !theirs || base.version === cloud.version ? mine : merge(base[name], mine, theirs, lists[name].key);
        if (!same(out[name], mine)) {
          if (!lists[name].set(out[name])) throw new Error('This phone is full');
          changedHere = true;
        }
        if (!same(out[name], theirs)) changedThere = true;
      }
      if (changedHere) redraw();
      let { version } = cloud;
      if (changedThere) {
        try { version = (await call('/lists', { version, lists: out })).version; } catch (err) {
          if (err.code === 'newer') continue; // another phone saved first: read again
          throw err;
        }
        if (session !== who) return;
      }
      store.set('base', { version, ...Object.fromEntries(NAMES.map((n) => [n, (out[n] || []).map(lists[n].key)])) });
      return;
    }
    throw new Error('The account kept changing');
  }
  function sync() {
    if (!session) return Promise.resolve(true);
    clearTimeout(timer);
    if (running) { again = true; return running; }
    show('saving');
    running = (async () => {
      let ok = true;
      do {
        again = false;
        try { await syncOnce(); ok = true; } catch (err) { console.error('Could not sync', err); ok = false; }
      } while (again && session);
      running = null;
      if (session) show(ok ? 'saved' : 'failed');
      return ok;
    })();
    return running;
  }
  function changed() {
    if (!session) return;
    clearTimeout(timer);
    timer = setTimeout(sync, 1500);
  }

  function forget() {
    session = null;
    clearTimeout(timer);
    store.set('session', null);
    store.set('base', {});
  }
  function start(r) {
    session = { email: r.email, key: r.key, confirmed: false, owner: false };
    store.set('session', session);
    store.set('base', {});
    ended = '';
    return sync();
  }

  // Screens. The panel is kept between redraws, so switching to a password app doesn't empty the form.
  const WHY = {
    taken: 'That email already has an account. Try signing in.', wrong: "That email and password don't match.", email: "That doesn't look like an email address.",
    weak: 'Use 8 to 128 characters.', slow: 'Too many tries. Wait a few minutes and try again.', code: "That code isn't right, or it's too old.", 'code-spent': 'That code was tried too often. Ask for a new one.',
  };
  const why = (err) => WHY[err.code] || (err.code ? 'Something went wrong. Try again in a minute.' : "Couldn't connect. Check your connection and try again.");
  let mode = 'create'; // create, enter, forgot, reset
  let typed = ''; // the email, kept between the forgot-password steps
  let panel = null;
  function rebuild() { panel = null; redraw(true); }

  function field(label, props) {
    const input = el('input', { required: true, ...props });
    return [el('label', { class: 'field' }, el('span', {}, label), input), input];
  }
  function form(fields, button, submit) {
    const note = el('p', { class: 'form-note', role: 'alert' });
    const go = el('button', { type: 'submit', class: 'pill' }, button);
    const node = el('form', { class: 'form', novalidate: true }, ...fields, note, el('div', { class: 'actions' }, go));
    node.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      note.textContent = '';
      go.disabled = true;
      go.textContent = 'One moment…';
      try { await submit(note); } catch (err) { console.error(err.code || err); note.textContent = why(err); }
      go.disabled = false;
      go.textContent = button;
    });
    return [node, note];
  }
  const emailInput = () => field('Email', { type: 'email', name: 'email', autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false', inputmode: 'email', value: typed });
  const codeInput = () => field('The 6-digit code', { type: 'text', name: 'code', autocomplete: 'one-time-code', inputmode: 'numeric', maxlength: '6' });
  const go = (m) => { mode = m; rebuild(); };
  const link = (text, m) => el('p', {}, el('button', { type: 'button', class: 'about-link', click: () => go(m) }, text));
  function forgotten() {
    const back = link('Back to sign in', 'enter');
    if (mode === 'forgot') {
      const [emailField, email] = emailInput();
      const [node, note] = form([emailField], 'Email me a code', async () => {
        if (!email.value.trim()) { note.textContent = 'Type your email first.'; return; }
        await call('/forgot', { email: email.value });
        typed = email.value.trim();
        go('reset');
      });
      return el('section', { class: 'block paper account' }, el('h2', { class: 'big' }, 'Forgot your password?'), el('p', {}, "Type your email and we'll send you a code to set a new one."), node, back);
    }
    const [codeField, code] = codeInput();
    const [passField, pass] = field('New password, at least 8 characters', { type: 'password', name: 'password', autocomplete: 'new-password' });
    const [node, note] = form([codeField, passField], 'Save new password', async () => {
      if (!code.value.trim()) { note.textContent = 'Type the code from the email.'; return; }
      if (pass.value.length < 8) { note.textContent = WHY.weak; return; }
      start(await call('/reset', { email: typed, code: code.value.trim(), password: pass.value }));
      mode = 'enter';
      rebuild();
    });
    return el('section', { class: 'block paper account' }, el('h2', { class: 'big' }, 'Check your email'), el('p', {}, `If ${typed} has an account, a code is on its way. Look in your spam folder too.`), node, link('Send another code', 'forgot'), back);
  }
  function signedOut() {
    if (mode === 'forgot' || mode === 'reset') return forgotten();
    const making = mode === 'create';
    const [emailField, email] = emailInput();
    const [passField, pass] = field(making ? 'Password, at least 8 characters' : 'Password', { type: 'password', name: 'password', autocomplete: making ? 'new-password' : 'current-password' });
    const [node, note] = form([emailField, passField], making ? 'Create account' : 'Sign in', async () => {
      if (!email.value.trim() || !pass.value) { note.textContent = 'Fill in both boxes.'; return; }
      if (making && pass.value.length < 8) { note.textContent = WHY.weak; return; }
      const r = await call(making ? '/join' : '/enter', { email: email.value, password: pass.value });
      if (making) onSignUp();
      start(r);
      rebuild();
    });
    const pick = (m, words) => el('button', { type: 'button', 'aria-pressed': String(mode === m), click: () => { if (mode !== m) { typed = email.value.trim(); go(m); } } }, words);
    return el('section', { class: 'block paper account' },
      ended && el('p', { class: 'update' }, ended),
      el('p', {}, 'An account is optional. It keeps your saved stories and tickers, so they come back on a new phone. Quanta works the same without one.'),
      el('div', { class: 'switch', role: 'group', 'aria-label': 'Account' }, pick('create', 'New account'), pick('enter', 'Sign in')),
      node,
      !making && el('p', {}, el('button', { type: 'button', class: 'about-link', click: () => { typed = email.value.trim(); go('forgot'); } }, 'Forgot your password?')),
      el('p', { class: 'meta' }, "What's on this phone now is added to your account."));
  }
  function confirmEmail() {
    const [codeField, code] = codeInput();
    const [node, note] = form([codeField], 'Confirm', async () => {
      if (!code.value.trim()) { note.textContent = 'Type the code from the email.'; return; }
      await call('/confirm', { code: code.value.trim() });
      await sync();
      rebuild();
    });
    node.hidden = true;
    const ask = el('button', { type: 'button', class: 'pill soft', click: async () => {
      ask.disabled = true;
      asked.textContent = '';
      try {
        await call('/send-code', {});
        node.hidden = false;
        asked.textContent = 'Sent. Look in your spam folder too.';
        ask.textContent = 'Send another code';
      } catch (err) { asked.textContent = why(err); }
      ask.disabled = false;
    } }, 'Email me a code');
    const asked = el('p', { class: 'form-note', role: 'status' });
    return el('div', { class: 'form' }, el('p', {}, "Confirm your email, so we know a forgotten password can be sent to the right place."), el('div', { class: 'actions' }, ask), asked, node);
  }
  function signedIn() {
    const known = Boolean(store.get('base', {}).version !== undefined); // the server has said whether the email is confirmed
    const leaveNote = el('p', { class: 'form-note', role: 'status' });
    let sure = false;
    const leave = el('button', { type: 'button', class: 'pill soft', click: async () => {
      if (!sure) {
        leave.disabled = true;
        again = Boolean(running);
        const ok = await sync();
        leave.disabled = false;
        if (!session) return;
        if (!ok) { sure = true; leave.textContent = 'Sign out anyway'; leaveNote.textContent = "Your latest changes haven't reached your account yet. Signing out now would lose them."; return; }
      }
      call('/leave', {}).catch((err) => console.error('The server still has this phone listed', err.code));
      forget();
      NAMES.forEach((n) => lists[n].set(null));
      mode = 'enter';
      rebuild();
    } }, 'Sign out');
    const [passField, pass] = field('Your password, to be sure', { type: 'password', name: 'password', autocomplete: 'current-password' });
    const [gone] = form([passField], 'Delete my account', async () => {
      clearTimeout(timer);
      if (running) await running;
      await call('/erase', { password: pass.value });
      forget();
      mode = 'create';
      ended = 'Your account is deleted. Your lists are still on this phone.';
      rebuild();
    });
    return el('section', { class: 'block paper account' },
      el('div', {}, el('p', { class: 'meta' }, 'Signed in as'), el('p', { class: 'title who' }, session.email)),
      status, session.confirmed === false && known && confirmEmail(),
      el('div', { class: 'actions' }, leave), leaveNote,
      el('p', { class: 'meta' }, 'Signing out takes your lists off this phone. They stay in your account.'),
      el('details', {}, el('summary', {}, 'Delete my account'), el('p', {}, 'This erases the account and everything kept in it, for good. Your lists stay on this phone.'), gone));
  }

  show('waiting');
  window.addEventListener('online', () => sync());
  return {
    on,
    changed,
    sync,
    call,
    email: () => session?.email || '',
    owner: () => Boolean(session?.owner),
    view() {
      panel ||= session ? signedIn() : signedOut();
      return [el('header', { class: 'top' }, el('p', {}, session ? 'Your lists, on any phone' : 'Keep your lists on any phone'), el('h1', {}, 'Account')), el('div', { class: 'stack' }, panel)];
    },
    refresh() { if (session) panel = null; },
  };
};
