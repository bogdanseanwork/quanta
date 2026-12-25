'use strict';
// The menu behind the corner button, and how to put Quanta on the Home Screen.
window.quantaSettings = ({ el, icon, account, stats }) => {
  const next = () => icon('M9 5l7 7-7 7');
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ICONS = {
    person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5',
    phone: 'M8 2.5h8a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2zM12 8v7M8.7 11.5h6.6',
    chart: 'M5 20v-7M12 20V4M19 20v-11', info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.400v.1',
    share: 'M12 15V3M8 6.5L12 3l4 3.5M7 10H6a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 18 10h-1',
    add: 'M7 3.5h10A3.5 3.5 0 0 1 20.5 7v10a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V7A3.5 3.5 0 0 1 7 3.5zM12 8v8M8 12h8',
    dots: 'M5 12h.01M12 12h.01M19 12h.01', updots: 'M12 5v.01M12 12v.01M12 19v.01',
  };
  const row = (path, name, title, line) => el('li', {}, el('a', { href: '#/' + path }, el('span', { class: 'bubble', 'aria-hidden': 'true' }, icon(ICONS[name])),
    el('span', { class: 'grow' }, el('span', { class: 'title' }, title), el('span', { class: 'meta' }, line)), next()));

  function menu() {
    const counting = stats.wanted();
    const toggle = el('button', { type: 'button', class: 'toggle', role: 'switch', 'aria-checked': String(counting), click: () => {
      const yes = !stats.wanted();
      stats.want(yes);
      toggle.setAttribute('aria-checked', String(yes));
    } }, el('span', { class: 'grow' }, el('span', { class: 'title' }, 'Count my visits'), el('span', { class: 'meta' }, 'Helps show how much Quanta is used. No name or email attached.')), el('span', { class: 'knob', 'aria-hidden': 'true' }));
    return [
      el('header', { class: 'top' }, el('p', {}, 'Quanta'), el('h1', {}, 'Settings')),
      el('div', { class: 'stack' },
        el('section', { class: 'block paper menu' }, el('ul', {},
          account.on && row('account', 'person', 'Account', account.email() ? `Signed in as ${account.email()}` : 'Keep your saved stories and tickers'),
          row('install', 'phone', 'Add to Home Screen', standalone() ? 'Done on this phone' : 'Use Quanta like an app'),
          account.on && account.owner() && row('numbers', 'chart', 'Your numbers', 'How many people use Quanta'),
          row('about', 'info', 'About and privacy', 'How stories are picked, and what is kept'))),
        account.on && el('section', { class: 'block paper menu' }, toggle)),
    ];
  }

  let phone = /Android/i.test(navigator.userAgent) ? 'android' : 'iphone';
  function install(redraw) {
    const step = (name, title, line) => el('li', {}, el('span', { class: 'bubble', 'aria-hidden': 'true' }, icon(ICONS[name])), el('div', { class: 'grow' }, el('h2', { class: 'title' }, title), line && el('p', {}, line)));
    const STEPS = {
      iphone: [
        step('share', 'Tap the Share button', 'Open this page in Safari first. Share is the square with an arrow pointing up. If you don\'t see it, tap the three dots (•••) and then Share.'),
        step('add', 'Tap "Add to Home Screen"', 'Scroll down the list to find it. It can be under "View More".'),
        step('phone', 'Tap Add', 'If you see "Open as Web App", leave it on. Quanta then opens full screen, like any other app.'),
      ],
      android: [
        step('updots', 'Tap the three dots', 'Open this page in Chrome first. The dots are in the top corner.'),
        step('add', 'Tap "Add to Home screen"', 'Some phones say "Install app" instead.'),
        step('phone', 'Tap Install or Add', 'Quanta then opens full screen, like any other app.'),
      ],
    };
    const pick = (p, text) => el('button', { type: 'button', id: 'on-' + p, 'aria-pressed': String(phone === p), click: () => { phone = p; redraw('on-' + p); } }, text);
    return [
      el('header', { class: 'top long' }, el('p', {}, 'Use Quanta like an app'), el('h1', {}, 'Add to Home Screen')),
      el('div', { class: 'stack' },
        standalone() && el('p', { class: 'block quiet' }, "You've already done this on this phone. The steps are here if you want to show a friend."),
        el('div', { class: 'filters', role: 'group', 'aria-label': 'Your phone' }, pick('iphone', 'iPhone'), pick('android', 'Android')),
        el('section', { class: 'block paper steps' }, el('ol', {}, STEPS[phone])),
        phone === 'iphone' && el('p', { class: 'fine' }, account.on
          ? 'The Home Screen version keeps its own lists, apart from Safari. Sign in to your account in both and they match.'
          : 'The Home Screen version keeps its own lists, apart from Safari, so save your stories and tickers there.')),
    ];
  }
  return { menu, install };
};
