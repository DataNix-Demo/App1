// Springfund front end: a small single-page app with hash routes.
// All user text is inserted with textContent (via h()), never as HTML.
'use strict';

const state = { user: null, categories: [] };
const view = document.getElementById('view');

// ---------- helpers ----------
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const money = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const money2 = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });
const fmt = (n) => (Number.isInteger(n) ? money.format(n) : money2.format(n));
const pct = (c) => Math.min(100, Math.round((c.raised / c.goal) * 100) || 0);

function timeAgo(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  const units = [[86400 * 30, 'month'], [86400, 'day'], [3600, 'hour'], [60, 'minute']];
  for (const [secs, name] of units) {
    if (s >= secs) {
      const n = Math.floor(s / secs);
      return `${n} ${name}${n > 1 ? 's' : ''} ago`;
    }
  }
  return '';
}

function initials(name = '?') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';
}

let toastTimer;
function toast(msg, kind = '') {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, 3000);
}

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function requireLogin() {
  if (state.user) return true;
  go('#/login?next=' + encodeURIComponent(location.hash || '#/'));
  return false;
}

function progress(c) {
  return h('div', { class: 'progress' }, h('span', { style: { width: pct(c) + '%' } }));
}

function cover(c, big = false) {
  return h('div', { class: `cover cat-${c.category || 'Other'}` },
    h('span', { class: 'badge' }, c.category || 'Other'),
    h('span', { class: 'initial', style: big ? { fontSize: '140px' } : null }, (c.title || '?')[0].toUpperCase()));
}

function campaignCard(c) {
  return h('a', { class: 'card campaign-card', href: `#/campaign/${c.id}` },
    cover(c),
    h('div', { class: 'card-body' },
      h('h3', {}, c.title),
      h('div', { class: 'muted small' }, `by ${c.organizer}`),
      c.description ? h('p', {}, c.description) : null,
      progress(c),
      h('div', { class: 'money' },
        h('span', {}, h('b', {}, fmt(c.raised)), ` raised of ${fmt(c.goal)}`),
        h('span', {}, `${pct(c)}%`))));
}

function emptyState(title, text, action) {
  return h('div', { class: 'empty' }, h('h3', {}, title), h('p', {}, text), action || null);
}

function formError() {
  return h('div', { class: 'form-error', role: 'alert' });
}

async function submitting(btn, fn) {
  btn.disabled = true;
  try { await fn(); } finally { btn.disabled = false; }
}

// ---------- header ----------
function renderHeader() {
  const box = document.getElementById('header-actions');
  box.replaceChildren();
  if (state.user) {
    box.append(
      h('a', { class: 'user-chip', href: '#/dashboard' },
        h('span', { class: 'avatar' }, initials(state.user.name)),
        h('span', { class: 'name' }, state.user.name)),
      h('button', { class: 'btn btn-ghost', onclick: logout }, 'Log out'));
  } else {
    box.append(
      h('a', { class: 'btn btn-ghost', href: '#/login' }, 'Log in'),
      h('a', { class: 'btn btn-primary', href: '#/signup' }, 'Sign up'));
  }
  const page = (location.hash.split('/')[1] || 'home').split('?')[0] || 'home';
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === page));
}

async function logout() {
  await api('/auth/logout', { method: 'POST' }).catch(() => {});
  state.user = null;
  toast('You are logged out');
  go('#/');
}

// ---------- pages ----------
async function pageHome() {
  const [stats, list] = await Promise.all([api('/campaigns/stats'), api('/campaigns?sort=popular')]);
  const featured = list.slice(0, 6);
  const top = list[0];

  return [
    h('section', { class: 'hero' },
      h('div', { class: 'container' },
        h('div', {},
          h('span', { class: 'eyebrow' }, 'Community crowdfunding'),
          h('h1', {}, 'Fund what ', h('em', {}, 'matters'), ' to your people.'),
          h('p', { class: 'lead' }, 'Start a campaign in minutes, share your story and watch your community rally behind it.'),
          h('div', { class: 'hero-actions' },
            h('a', { class: 'btn btn-primary btn-lg', href: '#/new' }, 'Start a campaign'),
            h('a', { class: 'btn btn-ghost btn-lg', href: '#/explore' }, 'Explore campaigns')),
          h('div', { class: 'stats' },
            h('div', { class: 'stat' }, h('b', {}, fmt(stats.raised)), h('span', {}, 'pledged so far')),
            h('div', { class: 'stat' }, h('b', {}, stats.campaigns), h('span', {}, 'campaigns')),
            h('div', { class: 'stat' }, h('b', {}, stats.donations), h('span', {}, 'pledges')))),
        h('div', { class: 'hero-art' },
          top
            ? h('div', { class: 'mini' },
                h('div', { class: 'muted small' }, 'Trending now'),
                campaignCard(top))
            : h('div', { class: 'mini' },
                h('h3', {}, 'Be the first'),
                h('p', { class: 'muted' }, 'No campaigns yet. Yours could be the one everyone talks about.'),
                h('a', { class: 'btn btn-primary', href: '#/new' }, 'Create the first campaign'))))),
    h('section', { class: 'section' },
      h('div', { class: 'container' },
        h('div', { class: 'section-head' },
          h('h2', {}, 'Popular campaigns'),
          h('a', { href: '#/explore' }, 'See all →')),
        featured.length
          ? h('div', { class: 'grid' }, featured.map(campaignCard))
          : emptyState('Nothing here yet', 'Start the first campaign and it will show up here.',
              h('a', { class: 'btn btn-primary', href: '#/new' }, 'Start a campaign')))),
  ];
}

async function pageExplore(params) {
  const q = params.get('q') || '';
  const category = params.get('category') || '';
  const sort = params.get('sort') || 'new';
  const qs = new URLSearchParams({ sort });
  if (q) qs.set('q', q);
  if (category) qs.set('category', category);
  const list = await api('/campaigns?' + qs);

  const update = (changes) => {
    const p = new URLSearchParams({ q, category, sort, ...changes });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    go('#/explore' + (p.toString() ? '?' + p : ''));
  };

  const search = h('input', { type: 'search', placeholder: 'Search campaigns…', value: q, 'aria-label': 'Search' });
  let debounce;
  search.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => update({ q: search.value.trim() }), 350);
  });

  const sortSel = h('select', { 'aria-label': 'Sort', onchange: (e) => update({ sort: e.target.value }) },
    h('option', { value: 'new', selected: sort === 'new' }, 'Newest'),
    h('option', { value: 'popular', selected: sort === 'popular' }, 'Most raised'),
    h('option', { value: 'close', selected: sort === 'close' }, 'Closest to goal'));

  const chips = h('div', { class: 'chips' },
    h('button', { class: 'chip' + (category ? '' : ' active'), onclick: () => update({ category: '' }) }, 'All'),
    state.categories.map((c) =>
      h('button', { class: 'chip' + (c === category ? ' active' : ''), onclick: () => update({ category: c }) }, c)));

  const page = h('section', { class: 'section' },
    h('div', { class: 'container' },
      h('div', { class: 'section-head' },
        h('h2', {}, 'Explore campaigns'),
        h('a', { class: 'btn btn-primary', href: '#/new' }, 'Start a campaign')),
      h('div', { class: 'toolbar' }, search, sortSel),
      chips,
      list.length
        ? h('div', { class: 'grid' }, list.map(campaignCard))
        : emptyState('No campaigns found', q || category ? 'Try a different search or category.' : 'Be the first to start one.')));

  if (q) setTimeout(() => { search.focus(); search.setSelectionRange(q.length, q.length); });
  return page;
}

async function pageCampaign(id) {
  const c = await api('/campaigns/' + encodeURIComponent(id));
  document.title = `${c.title} – Springfund`;

  const err = formError();
  const amount = h('input', { type: 'number', min: '1', step: '0.01', placeholder: 'Other amount', required: true, 'aria-label': 'Amount' });
  const presets = [10, 25, 50, 100];
  const presetBox = h('div', { class: 'amounts' }, presets.map((n) =>
    h('button', {
      type: 'button',
      onclick: (e) => {
        amount.value = n;
        presetBox.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
        e.currentTarget.classList.add('active');
      },
    }, fmt(n))));
  const message = h('textarea', { placeholder: 'Leave a message of support (optional)', maxlength: '500', style: { minHeight: '80px' } });
  const anon = h('input', { type: 'checkbox' });
  const btn = h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'submit' }, 'Pledge now');

  const donateForm = h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      if (!requireLogin()) return;
      err.textContent = '';
      submitting(btn, async () => {
        try {
          await api(`/campaigns/${c.id}/donations`, {
            method: 'POST',
            body: { amount: Number(amount.value), message: message.value, anonymous: anon.checked },
          });
          toast('Thank you for your pledge!');
          render();
        } catch (ex) { err.textContent = ex.message; }
      });
    },
  },
    presetBox,
    h('div', { class: 'field' }, amount),
    h('div', { class: 'field' }, message),
    h('label', { class: 'checkbox' }, anon, 'Pledge anonymously'),
    err,
    btn);

  const panel = h('aside', { class: 'card panel' },
    h('div', { class: 'raised' }, fmt(c.raised)),
    h('div', { class: 'muted' }, `pledged of ${fmt(c.goal)} goal`),
    progress(c),
    h('div', { class: 'money', style: { marginBottom: '20px' } },
      h('span', {}, `${c.donorCount} ${c.donorCount === 1 ? 'pledge' : 'pledges'}`),
      h('span', {}, `${pct(c)}% funded`)),
    state.user
      ? donateForm
      : h('div', {},
          h('p', { class: 'muted small' }, 'Log in or create a free account to pledge.'),
          h('a', { class: 'btn btn-primary btn-block btn-lg', href: '#/login?next=' + encodeURIComponent(location.hash) }, 'Log in to pledge'),
          h('div', { class: 'auth-switch' }, 'New here? ', h('a', { href: '#/signup?next=' + encodeURIComponent(location.hash) }, 'Create an account'))));

  const ownerActions = c.isOwner
    ? h('div', { class: 'owner-actions' },
        h('a', { class: 'btn btn-ghost', href: `#/edit/${c.id}` }, 'Edit campaign'),
        h('button', {
          class: 'btn btn-danger',
          onclick: async () => {
            if (!confirm('Delete this campaign and all its pledges? This cannot be undone.')) return;
            try {
              await api('/campaigns/' + c.id, { method: 'DELETE' });
              toast('Campaign deleted');
              go('#/dashboard');
            } catch (ex) { toast(ex.message, 'error'); }
          },
        }, 'Delete'))
    : null;

  return h('div', { class: 'container' },
    h('div', { class: 'detail' },
      h('article', {},
        cover(c, true),
        h('h1', {}, c.title),
        h('div', { class: 'muted' }, `Organized by ${c.organizer} · ${c.category} · started ${timeAgo(c.createdAt)}`),
        ownerActions,
        h('h3', { style: { marginTop: '28px' } }, 'The story'),
        h('div', { class: 'story' }, c.description || 'The organizer has not added a story yet.'),
        h('h3', { style: { marginTop: '36px' } }, `Supporters (${c.donorCount})`),
        c.donations.length
          ? h('ul', { class: 'donor-list' }, c.donations.map((d) =>
              h('li', {},
                h('span', { class: 'avatar' }, initials(d.donorName)),
                h('div', {},
                  h('div', {}, h('b', {}, d.donorName), ' pledged ', h('b', {}, fmt(d.amount)),
                    h('span', { class: 'muted small' }, ` · ${timeAgo(d.createdAt)}`)),
                  d.message ? h('div', { class: 'msg' }, d.message) : null))))
          : h('p', { class: 'muted' }, 'No pledges yet. Be the first!')),
      panel));
}

function authPage(mode, params) {
  const isSignup = mode === 'signup';
  const next = params.get('next') || '#/dashboard';
  const err = formError();
  const name = h('input', { name: 'name', autocomplete: 'name', required: true, maxlength: '80' });
  const email = h('input', { name: 'email', type: 'email', autocomplete: 'email', required: true, maxlength: '254' });
  const password = h('input', {
    name: 'password', type: 'password', required: true, minlength: isSignup ? '8' : null, maxlength: '128',
    autocomplete: isSignup ? 'new-password' : 'current-password',
  });
  const btn = h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'submit' }, isSignup ? 'Create account' : 'Log in');

  const form = h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      err.textContent = '';
      submitting(btn, async () => {
        try {
          const body = { email: email.value, password: password.value };
          if (isSignup) body.name = name.value;
          state.user = await api(isSignup ? '/auth/signup' : '/auth/login', { method: 'POST', body });
          toast(isSignup ? `Welcome to Springfund, ${state.user.name}!` : `Welcome back, ${state.user.name}!`);
          go(next.startsWith('#/') ? next : '#/dashboard');
        } catch (ex) {
          err.textContent = ex.message;
          password.value = '';
          password.focus();
        }
      });
    },
  },
    isSignup ? h('div', { class: 'field' }, h('label', {}, 'Full name'), name) : null,
    h('div', { class: 'field' }, h('label', {}, 'Email'), email),
    h('div', { class: 'field' }, h('label', {}, 'Password'), password,
      isSignup ? h('span', { class: 'hint' }, 'At least 8 characters, with a letter and a number.') : null),
    err,
    btn);

  setTimeout(() => (isSignup ? name : email).focus());
  const other = isSignup ? 'login' : 'signup';
  return h('div', { class: 'auth-wrap' },
    h('div', { class: 'card auth-card' },
      h('h1', {}, isSignup ? 'Create your account' : 'Welcome back'),
      h('p', { class: 'sub' }, isSignup ? 'Start campaigns and pledge to the causes you care about.' : 'Log in to manage your campaigns and pledges.'),
      form,
      h('div', { class: 'auth-switch' },
        isSignup ? 'Already have an account? ' : 'New to Springfund? ',
        h('a', { href: `#/${other}?next=${encodeURIComponent(next)}` }, isSignup ? 'Log in' : 'Create an account'))));
}

async function pageCampaignForm(id) {
  if (!requireLogin()) return null;
  const existing = id ? await api('/campaigns/' + encodeURIComponent(id)) : null;
  if (existing && !existing.isOwner) {
    return emptyState('Not your campaign', 'Only the organizer can edit this campaign.');
  }

  const err = formError();
  const title = h('input', { required: true, maxlength: '120', value: existing?.title || '', placeholder: 'e.g. New roof for the community centre' });
  const category = h('select', {}, state.categories.map((c) =>
    h('option', { value: c, selected: (existing?.category || 'Community') === c }, c)));
  const goal = h('input', { type: 'number', min: '1', step: '1', required: true, value: existing?.goal || '', placeholder: '5000' });
  const description = h('textarea', { maxlength: '5000', rows: '8', placeholder: 'Who is this for, what will the money do, and why now?' }, existing?.description || '');
  const btn = h('button', { class: 'btn btn-primary btn-lg', type: 'submit' }, existing ? 'Save changes' : 'Launch campaign');

  const form = h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      err.textContent = '';
      submitting(btn, async () => {
        try {
          const body = { title: title.value, category: category.value, goal: Number(goal.value), description: description.value };
          const saved = existing
            ? await api('/campaigns/' + existing.id, { method: 'PATCH', body })
            : await api('/campaigns', { method: 'POST', body });
          toast(existing ? 'Campaign updated' : 'Your campaign is live!');
          go('#/campaign/' + saved.id);
        } catch (ex) { err.textContent = ex.message; }
      });
    },
  },
    h('div', { class: 'field' }, h('label', {}, 'Campaign title'), title),
    h('div', { class: 'row' },
      h('div', { class: 'field' }, h('label', {}, 'Category'), category),
      h('div', { class: 'field' }, h('label', {}, 'Goal (USD)'), goal)),
    h('div', { class: 'field' }, h('label', {}, 'Your story'), description,
      h('span', { class: 'hint' }, 'Campaigns with a clear, personal story raise the most.')),
    err,
    h('div', { style: { display: 'flex', gap: '10px' } },
      btn,
      h('a', { class: 'btn btn-ghost btn-lg', href: existing ? `#/campaign/${existing.id}` : '#/dashboard' }, 'Cancel')));

  return h('div', { class: 'form-page' },
    h('div', { class: 'card' },
      h('h1', {}, existing ? 'Edit campaign' : 'Start a campaign'),
      h('p', { class: 'muted', style: { marginTop: 0, marginBottom: '24px' } },
        existing ? 'Update the details your supporters see.' : `You will appear as the organizer: ${state.user.name}.`),
      form));
}

async function pageDashboard() {
  if (!requireLogin()) return null;
  const d = await api('/me/dashboard');
  const raised = d.campaigns.reduce((s, c) => s + c.raised, 0);
  const given = d.donations.reduce((s, x) => s + x.amount, 0);

  const campaignsTable = d.campaigns.length
    ? h('div', { class: 'card' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Campaign'), h('th', {}, 'Raised'), h('th', {}, 'Progress'), h('th', {}, ''))),
        h('tbody', {}, d.campaigns.map((c) =>
          h('tr', {},
            h('td', {}, h('a', { href: `#/campaign/${c.id}` }, c.title), h('div', { class: 'muted small' }, `${c.category} · ${c.donorCount} ${c.donorCount === 1 ? 'pledge' : 'pledges'}`)),
            h('td', {}, h('b', {}, fmt(c.raised)), h('div', { class: 'muted small' }, `of ${fmt(c.goal)}`)),
            h('td', {}, progress(c)),
            h('td', {}, h('a', { href: `#/edit/${c.id}` }, 'Edit')))))))
    : emptyState('No campaigns yet', 'Launch your first campaign and share it with your community.',
        h('a', { class: 'btn btn-primary', href: '#/new' }, 'Start a campaign'));

  const pledgesTable = d.donations.length
    ? h('div', { class: 'card' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Campaign'), h('th', {}, 'Amount'), h('th', {}, 'Message'), h('th', {}, 'When'))),
        h('tbody', {}, d.donations.map((x) =>
          h('tr', {},
            h('td', {}, h('a', { href: `#/campaign/${x.campaignId}` }, x.campaignTitle)),
            h('td', {}, h('b', {}, fmt(x.amount))),
            h('td', { class: 'muted' }, x.message || '—'),
            h('td', { class: 'muted small' }, timeAgo(x.createdAt)))))))
    : emptyState('No pledges yet', 'Find a campaign you believe in.',
        h('a', { class: 'btn btn-ghost', href: '#/explore' }, 'Explore campaigns'));

  return h('div', { class: 'container' },
    h('div', { class: 'dash-head' },
      h('div', {}, h('h1', {}, `Hi, ${d.user.name.split(' ')[0]}`), h('div', { class: 'muted' }, d.user.email)),
      h('a', { class: 'btn btn-primary', href: '#/new' }, 'Start a campaign')),
    h('div', { class: 'tiles' },
      h('div', { class: 'card tile' }, h('span', {}, 'My campaigns'), h('b', {}, d.campaigns.length)),
      h('div', { class: 'card tile' }, h('span', {}, 'Raised by my campaigns'), h('b', {}, fmt(raised))),
      h('div', { class: 'card tile' }, h('span', {}, 'My pledges'), h('b', {}, d.donations.length)),
      h('div', { class: 'card tile' }, h('span', {}, 'I have pledged'), h('b', {}, fmt(given)))),
    h('div', { class: 'dash-section' }, h('h2', {}, 'My campaigns'), campaignsTable),
    h('div', { class: 'dash-section' }, h('h2', {}, 'My pledges'), pledgesTable));
}

// ---------- router ----------
async function render() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, query = ''] = raw.split('?');
  const params = new URLSearchParams(query);
  const parts = path.split('/').filter(Boolean);
  document.title = 'Springfund – fund what matters';
  renderHeader();
  view.replaceChildren(h('div', { class: 'spinner' }));
  window.scrollTo(0, 0);

  try {
    let content;
    switch (parts[0]) {
      case undefined: content = await pageHome(); break;
      case 'explore': content = await pageExplore(params); break;
      case 'campaign': content = await pageCampaign(parts[1]); break;
      case 'new': content = await pageCampaignForm(null); break;
      case 'edit': content = await pageCampaignForm(parts[1]); break;
      case 'login': content = state.user ? (go('#/dashboard'), null) : authPage('login', params); break;
      case 'signup': content = state.user ? (go('#/dashboard'), null) : authPage('signup', params); break;
      case 'dashboard': content = await pageDashboard(); break;
      default: content = h('div', { class: 'container section' }, emptyState('Page not found', 'That page does not exist.', h('a', { class: 'btn btn-primary', href: '#/' }, 'Go home')));
    }
    if (content) view.replaceChildren(...[].concat(content));
  } catch (ex) {
    if (ex.status === 401) { state.user = null; requireLogin(); return; }
    view.replaceChildren(h('div', { class: 'container section' },
      emptyState(ex.status === 404 ? 'Not found' : 'Something went wrong', ex.message,
        h('a', { class: 'btn btn-ghost', href: '#/' }, 'Go home'))));
  }
}

async function start() {
  document.getElementById('year').textContent = new Date().getFullYear();
  const [user, categories] = await Promise.all([
    api('/auth/me').catch(() => null),
    api('/campaigns/categories').catch(() => ['Other']),
  ]);
  state.user = user;
  state.categories = categories;
  window.addEventListener('hashchange', render);
  render();
}

start();
