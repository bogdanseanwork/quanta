'use strict';
// Optional accounts: email and password, so saved stories and tickers follow someone to another phone.
// Talks to Firebase's plain web addresses, so no outside script is loaded. Without an account nothing here is sent.
window.quantaAccount = ({ el, store, lists, redraw, onSignUp }) => {
  const { projectId, apiKey } = window.quantaConfig || {};
  const on = Boolean(projectId && apiKey);
  const ROOT = `projects/${projectId}/databases/(default)/documents`;
  const DOCS = 'https://firestore.googleapis.com/v1/' + ROOT;
  const NAMES = Object.keys(lists); // saved, tickers

  let session = on ? store.get('session', null) : null; // { uid, email, refresh }
  let token = null; // { id, until, verified }, never written to the phone
  let running = null;
  let again = false;
  let timer = null;
  let state = 'waiting'; // waiting, saving, saved, failed
  let ended = '';
  const status = el('p', { role: 'status' });

  class Refused extends Error { constructor(code, http) { super(code); this.code = code; this.http = http; } }
  async function call(url, options) {
    const res = await fetch(url, { ...options, signal: AbortSignal.timeout(20000) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = (Array.isArray(body) ? body[0] : body)?.error;
      throw new Refused(['FAILED_PRECONDITION', 'ABORTED', 'ALREADY_EXISTS'].includes(err?.status) ? err.status : String(err?.message || res.status).split(' ')[0], res.status);
    }
    return body;
  }
  const auth = (action, body) => call(`https://identitytoolkit.googleapis.com/v1/accounts:${action}?key=${apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  function hold(id, seconds) {
    const claims = JSON.parse(atob(id.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    token = { id, until: Date.now() + (Number(seconds) - 120) * 1000, verified: claims.email_verified === true };
    return id;
  }
  async function idToken() {
    if (token && Date.now() < token.until) return token.id;
    const mine = session;
    try {
      const r = await call(`https://securetoken.googleapis.com/v1/token?key=${apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: mine.refresh }) });
      if (session !== mine) throw new Refused('CHANGED');
      mine.refresh = r.refresh_token;
      store.set('session', mine);
      return hold(r.id_token, r.expires_in);
    } catch (err) {
      if (session === mine && ['TOKEN_EXPIRED', 'USER_DISABLED', 'USER_NOT_FOUND', 'INVALID_REFRESH_TOKEN'].includes(err.code)) {
        forget();
        ended = 'You were signed out. Sign in again to keep saving. Your lists are still on this phone.';
        rebuild();
      }
      throw err;
    }
  }
  const db = async (path, options = {}) => call(DOCS + path, { ...options, headers: { Authorization: 'Bearer ' + await idToken(), 'Content-Type': 'application/json' } });

  // Syncing. `base` remembers what this phone and the account last agreed on, so a removal on one phone isn't undone by the other.
  function merge(base, mine, theirs, key) {
    const has = (list) => new Set((list || []).map(key));
    const before = new Set(base || []);
    const here = has(mine);
    const there = has(theirs);
    return [...(mine || []).filter((x) => !before.has(key(x)) && !there.has(key(x))), ...theirs.filter((x) => here.has(key(x)) || !before.has(key(x)))];
  }
  function show(next) {
    state = next;
    status.textContent = { waiting: 'Checking your account…', saving: 'Saving to your account…', saved: 'Your saved stories and tickers are in your account.', failed: "Couldn't reach your account. Your lists are safe on this phone, and Quanta will try again." }[state];
  }
  async function syncOnce() {
    const who = session;
    const path = `/users/${who.uid}`;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const doc = await db(path).catch((err) => { if (err.http === 404) return null; throw err; });
      if (session !== who) return;
      const base = store.get('base', {});
      const out = {};
      let changedHere = false;
      let changedThere = !doc;
      for (const name of NAMES) {
        const mine = lists[name].get();
        const theirs = doc?.fields[name] ? JSON.parse(doc.fields[name].stringValue) : null;
        out[name] = !theirs || (doc && base.time === doc.updateTime) ? mine : merge(base[name], mine, theirs, lists[name].key);
        const text = JSON.stringify(out[name]);
        if (text !== JSON.stringify(mine)) {
          if (!lists[name].set(out[name])) throw new Error('This phone is full');
          changedHere = true;
        }
        if (text !== JSON.stringify(theirs)) changedThere = true;
      }
      if (changedHere) redraw();
      let time = doc?.updateTime;
      if (changedThere) {
        const fields = Object.fromEntries(NAMES.filter((n) => out[n]).map((n) => [n, { stringValue: JSON.stringify(out[n]) }]));
        const only = doc ? { updateTime: doc.updateTime } : { exists: false };
        try {
          time = (await db(':commit', { method: 'POST', body: JSON.stringify({ writes: [{ update: { name: ROOT + path, fields }, currentDocument: only }] }) })).writeResults[0].updateTime;
        } catch (err) {
          if (['FAILED_PRECONDITION', 'ABORTED', 'ALREADY_EXISTS'].includes(err.code)) continue; // another phone saved first: read again
          throw err;
        }
        if (session !== who) return;
      }
      store.set('base', { time, ...Object.fromEntries(NAMES.map((n) => [n, (out[n] || []).map(lists[n].key)])) });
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
    token = null;
    clearTimeout(timer);
    store.set('session', null);
    store.set('base', {});
  }
  function start(r, email) {
    session = { uid: r.localId, email, refresh: r.refreshToken };
    store.set('session', session);
    store.set('base', {});
    hold(r.idToken, r.expiresIn);
    ended = '';
    return sync();
  }

  // Screens. The panel is kept between redraws, so switching to a password app doesn't empty the form.
  const WHY = {
    EMAIL_EXISTS: 'That email already has an account. Try signing in.', INVALID_LOGIN_CREDENTIALS: "That email and password don't match.", EMAIL_NOT_FOUND: "That email and password don't match.", INVALID_PASSWORD: "That email and password don't match.",
    INVALID_EMAIL: "That doesn't look like an email address.", WEAK_PASSWORD: 'Use at least 8 characters.', PASSWORD_DOES_NOT_MEET_REQUIREMENTS: 'That password is too easy to guess. Make it longer.', TOO_MANY_ATTEMPTS_TRY_LATER: 'Too many tries. Wait a few minutes and try again.', USER_DISABLED: 'This account is turned off.',
  };
  const why = (err) => WHY[err.code] || (err.code ? 'Something went wrong. Try again in a minute.' : "Couldn't connect. Check your connection and try again.");
  let mode = 'create'; // create, enter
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
  function signedOut() {
    const making = mode === 'create';
    const [emailField, email] = field('Email', { type: 'email', name: 'email', autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false', inputmode: 'email' });
    const [passField, pass] = field(making ? 'Password, at least 8 characters' : 'Password', { type: 'password', name: 'password', autocomplete: making ? 'new-password' : 'current-password' });
    const [node, note] = form([emailField, passField], making ? 'Create account' : 'Sign in', async () => {
      const address = email.value.trim();
      if (!address || !pass.value) { note.textContent = 'Fill in both boxes.'; return; }
      if (making && pass.value.length < 8) { note.textContent = WHY.WEAK_PASSWORD; return; }
      const r = await auth(making ? 'signUp' : 'signInWithPassword', { email: address, password: pass.value, returnSecureToken: true });
      if (making) {
        onSignUp();
        auth('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: r.idToken }).catch((err) => console.error('No confirmation email', err.code));
      }
      start(r, r.email || address);
      rebuild();
    });
    const forgot = el('button', { type: 'button', class: 'about-link', click: async () => {
      const address = email.value.trim();
      if (!address) { note.textContent = 'Type your email above first, then tap this again.'; return; }
      try {
        await auth('sendOobCode', { requestType: 'PASSWORD_RESET', email: address });
        note.textContent = 'If that email has an account, a reset link is on its way. Check your spam folder too.';
      } catch (err) { note.textContent = err.code === 'EMAIL_NOT_FOUND' ? 'If that email has an account, a reset link is on its way. Check your spam folder too.' : why(err); }
    } }, 'Forgot your password?');
    const pick = (m, text) => el('button', { type: 'button', 'aria-pressed': String(mode === m), click: () => { if (mode !== m) { mode = m; rebuild(); } } }, text);
    return el('section', { class: 'block paper account' },
      ended && el('p', { class: 'update' }, ended),
      el('p', {}, 'An account is optional. It keeps your saved stories and tickers, so they come back on a new phone. Quanta works the same without one.'),
      el('div', { class: 'switch', role: 'group', 'aria-label': 'Account' }, pick('create', 'New account'), pick('enter', 'Sign in')),
      node,
      !making && el('p', {}, forgot),
      el('p', { class: 'meta' }, "What's on this phone now is added to your account."));
  }
  function signedIn() {
    const confirm = el('div', { class: 'form' });
    if (token && !token.verified) {
      const note = el('p', { class: 'form-note', role: 'status' });
      confirm.append(el('p', {}, 'We sent you an email with a link to confirm your address. It helps if you ever forget your password. Check your spam folder too.'),
        el('div', { class: 'actions' }, el('button', { type: 'button', class: 'pill soft', click: async () => {
          try { await auth('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: await idToken() }); note.textContent = 'Sent again.'; } catch (err) { note.textContent = why(err); }
        } }, 'Send it again'), el('button', { type: 'button', class: 'pill soft', click: async () => {
          if (token) token.until = 0;
          try { await idToken(); if (token.verified) rebuild(); else note.textContent = 'Not confirmed yet. Tap the link in the email first.'; } catch (err) { note.textContent = why(err); }
        } }, "I've confirmed it")), note);
    }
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
      forget();
      NAMES.forEach((n) => lists[n].set(null));
      mode = 'enter';
      rebuild();
    } }, 'Sign out');
    const [passField, pass] = field('Your password, to be sure', { type: 'password', name: 'password', autocomplete: 'current-password' });
    const [gone] = form([passField], 'Delete my account', async () => {
      const r = await auth('signInWithPassword', { email: session.email, password: pass.value, returnSecureToken: true });
      hold(r.idToken, r.expiresIn);
      const path = `/users/${session.uid}`;
      clearTimeout(timer);
      if (running) await running;
      await db(path, { method: 'DELETE' });
      await auth('delete', { idToken: r.idToken });
      forget();
      mode = 'create';
      ended = 'Your account is deleted. Your lists are still on this phone.';
      rebuild();
    });
    return el('section', { class: 'block paper account' },
      el('div', {}, el('p', { class: 'meta' }, 'Signed in as'), el('p', { class: 'title who' }, session.email)),
      status, confirm.childNodes.length > 0 && confirm,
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
    email: () => session?.email || '',
    verified: async () => Boolean(session && (await idToken()) && token?.verified),
    db,
    view() {
      panel ||= session ? signedIn() : signedOut();
      return [el('header', { class: 'top' }, el('p', {}, session ? 'Your lists, on any phone' : 'Keep your lists on any phone'), el('h1', {}, 'Account')), el('div', { class: 'stack' }, panel)];
    },
    refresh() { if (session) { panel = null; } },
  };
};
