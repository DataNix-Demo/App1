'use strict';

const money = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

function render(list) {
  const root = document.getElementById('campaigns');
  root.replaceChildren();
  if (!list.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'No campaigns yet. Start the first one.';
    root.appendChild(empty);
    return;
  }
  const tpl = document.getElementById('campaign-tpl');
  for (const c of list) {
    const node = tpl.content.cloneNode(true);
    const f = (name) => node.querySelector(`[data-f="${name}"]`);
    f('title').textContent = c.title;
    f('organizer').textContent = c.organizer;
    f('description').textContent = c.description;
    f('raised').textContent = money.format(c.raised);
    f('goal').textContent = money.format(c.goal);
    f('bar').style.width = Math.min(100, (c.raised / c.goal) * 100) + '%';
    const form = node.querySelector('form');
    const err = node.querySelector('.error');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      const data = Object.fromEntries(new FormData(form));
      try {
        await api(`/api/campaigns/${c.id}/donations`, { method: 'POST', body: JSON.stringify(data) });
        load();
      } catch (ex) { err.textContent = ex.message; }
    });
    root.appendChild(node);
  }
}

async function load() {
  try { render(await api('/api/campaigns')); }
  catch (ex) { document.getElementById('campaigns').textContent = ex.message; }
}

document.getElementById('create').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const err = document.getElementById('create-error');
  err.textContent = '';
  try {
    await api('/api/campaigns', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(form))) });
    form.reset();
    load();
  } catch (ex) { err.textContent = ex.message; }
});

load();
