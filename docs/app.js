import * as L from './logic.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (q, el = document) => el.querySelector(q);
const main = $('#main');

// ---- Storage. Everything is saved on the phone first, then sent when there is signal. ----
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export const S = { data: null, lists: null, shops: [], records: read('records', []), link: 'server' };
let unsent = new Set(read('unsent', []));
const here = {}; // where the phone was when a visit started, kept for this session only

function remerge() { S.shops = L.mergeShops(S.data.outlets, S.records); }
export const shopOf = code => S.shops.find(s => s.codes.includes(code));
export const bdmOf = code => S.data.bdms.find(b => b.code === code);
const me = () => bdmOf(read('bdm', null));
const mine = () => S.shops.filter(s => s.town === me().territory);

function save(rec) {
  S.records.push(rec); unsent.add(rec.id);
  write('records', S.records); write('unsent', [...unsent]);
  remerge();
  sync();
}

let syncing = false;
async function sync() {
  if (syncing || S.link === 'demo') return;
  syncing = true;
  const before = S.link, count = S.records.length;
  try {
    const sending = S.records.filter(r => unsent.has(r.id));
    if (sending.length) {
      const r = await fetch('api/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sending) });
      if (r.status === 404 || r.status === 405) throw 'demo';
      if (!r.ok) throw 'refused';
      sending.forEach(x => unsent.delete(x.id)); write('unsent', [...unsent]);
    }
    const r = await fetch('api/records');
    if (r.status === 404) throw 'demo';
    if (!r.ok) throw 'refused';
    const all = await r.json(), known = new Set(all.map(x => x.id));
    S.records = [...all, ...S.records.filter(x => unsent.has(x.id) && !known.has(x.id))];
    write('records', S.records); remerge();
    S.link = 'server';
  } catch (e) { S.link = typeof e === 'string' ? e : 'offline'; }
  syncing = false;
  banner();
  // Never redraw over a form someone is filling in.
  if ((S.link !== before || S.records.length !== count) && !location.hash.startsWith('#/visit') && !location.hash.startsWith('#/start')) draw();
}

function banner() {
  const n = unsent.size, el = $('.sync');
  const text = S.link === 'demo' ? 'Demo: visits are saved in this browser only'
    : S.link === 'offline' ? `No connection. ${n ? `${n} saved on this phone, will send later` : 'You can keep working'}`
    : S.link === 'refused' ? `The server did not accept ${n} saved item${n === 1 ? '' : 's'}. Tell the office.` : '';
  if (el) { el.textContent = text; el.hidden = !text; }
}

export function toast(t) {
  const el = $('#toast'); el.textContent = t; el.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2600);
}

// ---- Shared pieces ----
function top(title, back, wide) {
  $('#top').innerHTML = `<div class="bar${wide ? ' wide' : ''}">${back ? `<a href="${back}">← Back</a>` : ''}<b>${esc(title)}</b>
    <a href="${wide ? '#/' : '#/office'}">${wide ? 'BDM view' : 'Office'}</a></div><div class="sync" hidden></div>`;
  main.classList.toggle('wide', !!wide);
  banner();
}
const dueText = d => (d.kind === 'help' ? `You promised: ${d.what}` : d.kind === 'pay' ? `They promised: ${d.what}` : d.what) + `, due ${L.shortDate(d.due)}`;
const months = () => S.data.months;
const lastMonth = () => L.monthName(months().at(-1));
const time = iso => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

export function chart(shop) {
  const max = Math.max(...shop.value, 1);
  return `<div class="chart" role="img" aria-label="Billing by month: ${shop.value.map((v, i) => `${L.monthName(months()[i])} ${L.money(v)}`).join(', ')}">
    ${shop.value.map((v, i) => `<div title="${L.monthName(months()[i])}: ${L.money(v)}, ${shop.units[i]} iPhones">${v ? L.money(v).replace(' lakh', 'L').replace(' crore', 'Cr') : '0'}<i style="height:${Math.round(v / max * 80)}px"></i>${L.monthName(months()[i], 'short')}</div>`).join('')}</div>`;
}

// ---- Screens ----
function pickBdm() {
  top('Outlet Visit Companion');
  main.innerHTML = `<h1>Who are you?</h1><p class="soft">Pick your name once. This phone will remember it.</p>
    <ul class="list">${S.data.bdms.map(b => `<li><button class="row" data-bdm="${b.code}"><span class="num">${esc(b.name[0])}</span><span><strong>${esc(b.name)}</strong><span class="why soft">${esc(b.territory)}</span></span></button></li>`).join('')}</ul>`;
  main.querySelectorAll('[data-bdm]').forEach(b => b.onclick = () => { write('bdm', b.dataset.bdm); draw(); });
}

function today() {
  const b = me(), t = L.localDay(), rows = L.todayList(mine(), S.records, t);
  const done = rows.filter(r => r.today?.outcome === 'met').length;
  top(`${b.name}, ${b.territory}`);
  main.innerHTML = `<h1>${done === rows.length && rows.length ? 'All done for today' : `${rows.length - done} shops to see today`}</h1>
    <p class="soft">Promises due come first, then the most money at stake. The last two places are for shops that went quiet. Billing is up to ${lastMonth()}.</p>
    <ol class="list">${rows.map((r, i) => {
      const met = r.today?.outcome === 'met', tried = r.today && !met;
      return `<li><a class="row" href="#/shop/${r.shop.id}"><span class="num ${met ? 'ok' : ''}">${met ? '✓' : i + 1}</span><span><strong>${esc(r.shop.name)}</strong>
        <span class="why">${met ? `Met at ${time(r.today.end)}` : esc(L.reason(r.standing, lastMonth()))}</span>
        ${tried ? `<span class="why soft">${r.today.outcome === 'closed' ? 'Shut' : 'Owner not there'} at ${time(r.today.end)}. Try again if you pass by.</span>` : ''}
        ${met ? '' : r.due.map(d => `<span class="duebox">${esc(dueText(d))}</span>`).join('')}</span></a></li>`; }).join('')}</ol>
    <h2><label for="q">Going somewhere else?</label></h2>
    <input id="q" type="search" placeholder="Shop, owner or outlet code" autocomplete="off"><ul class="list" id="hits" hidden></ul>
    <p><button class="btn alt" id="switch">Not ${esc(b.name)}? Change name</button></p>`;
  $('#q').oninput = e => {
    const q = e.target.value.trim().toLowerCase(), el = $('#hits');
    const hits = q.length < 2 ? [] : mine().filter(s => s.members.some(m => `${m.name} ${m.owner} ${m.code}`.toLowerCase().includes(q))).slice(0, 12);
    el.hidden = q.length < 2;
    el.innerHTML = hits.map(s => `<li><a class="row" href="#/shop/${s.id}"><span class="num">›</span><span><strong>${esc(s.name)}</strong><span class="why soft">${esc(s.owner)}, ${s.codes.join(' and ')}</span></span></a></li>`).join('') || `<li class="row">No shop in ${esc(b.territory)} matches that.</li>`;
  };
  $('#switch').onclick = () => { localStorage.removeItem('bdm'); draw(); };
}

function shopPage(id) {
  const s = shopOf(id); if (!s) return missing();
  const st = L.standing(s), last = L.visitsTo(s, S.records).filter(r => r.outcome === 'met').pop();
  const open = Object.entries(L.openPromises(s, S.records)).filter(([, p]) => p && p.due);
  const n = s.members.reduce((x, m) => x + m.log.n, 0), logLast = s.members.map(m => m.log).filter(l => l.last).sort((a, b) => a.last < b.last ? 1 : -1)[0];
  top(s.name, '#/');
  main.innerHTML = `<h1>${esc(s.name)}</h1><p class="soft">${esc(s.type)}, ${esc(s.town)}. Owner: ${esc(s.owner)}</p>
    ${s.members.some(m => m.status === 'Hold') ? '<p class="badbox">Marked Hold in the outlet list. Check with the office before you take an order.</p>' : ''}
    ${open.map(([kind, p]) => `<span class="duebox">${esc(dueText({ kind, ...p }))}</span>`).join('')}
    <p class="lead">${esc(L.reason(st, lastMonth()))}</p>
    ${st.kind === 'never' ? '' : `<p>${L.versus(s, months())}</p>${chart(s)}`}
    <dl class="facts"><dt>Terms</dt><dd>${esc(s.credit || 'Not recorded')}</dd>
      <dt>Phone</dt><dd>${s.phone ? `<a href="tel:+91${s.phone}">${s.phone}</a>` : 'Not recorded. Ask for it.'}</dd>
      <dt>Last time</dt><dd>${last ? `${L.shortDate(last.end)}. Holding back: ${esc(last.answers.block)}` : 'No visit in this app yet'}</dd>
      <dt>Old log</dt><dd>${n ? `${n} visits, last on ${L.shortDate(logLast.last)} by ${esc(logLast.by)}` : 'No visits'}</dd></dl>
    ${s.askTwins ? `<h2>Is this one shop or two?</h2><p>The outlet list has ${s.codes.join(' and ')} with the same name, owner and joining date. We added their billing together. You are the one who can see it.</p>
      <div class="pair"><button class="btn alt" data-twin="one">One shop</button><button class="btn alt" data-twin="two">Two shops</button></div>` : ''}
    <h2>At the shop now?</h2><a class="btn" href="#/start/${s.id}">I'm at the counter</a>
    <div class="pair"><button class="btn alt" data-out="absent">Owner not there</button><button class="btn alt" data-out="closed">Shop shut</button></div>
    <p class="small soft" style="margin-top:10px">Both are fine to record. The shop stays on your list.</p>`;
  main.querySelectorAll('[data-twin]').forEach(b => b.onclick = () => {
    save({ id: newId(), bdm: me().code, shop: s.id, outcome: b.dataset.twin, end: new Date().toISOString() });
    toast(b.dataset.twin === 'one' ? 'Saved as one shop' : 'Split into two shops'); draw();
  });
  main.querySelectorAll('[data-out]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    const at = await locate(), now = new Date().toISOString();
    save({ id: newId(), bdm: me().code, shop: s.id, outcome: b.dataset.out, start: now, end: now, at, sticker: null });
    toast('Saved'); location.hash = '#/';
  });
}

// randomUUID needs https, and phones on the office Wi-Fi use http.
function newId() { return [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join(''); }

function locate() {
  return new Promise(done => {
    if (!navigator.geolocation || !isSecureContext) return done(null);
    const t = setTimeout(() => done(null), 6000);
    navigator.geolocation.getCurrentPosition(
      p => { clearTimeout(t); done({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }); },
      () => { clearTimeout(t); done(null); }, { enableHighAccuracy: true, timeout: 5500, maximumAge: 30000 });
  });
}

function startPage(id) {
  const s = shopOf(id); if (!s) return missing();
  top(s.name, `#/shop/${s.id}`);
  // Asked once, now. The app never follows the phone.
  here[s.id] = locate().then(at => { write('at:' + s.id, at); return at; });
  const go = sticker => { write('draft:' + s.id, { ...read('draft:' + s.id, {}), start: new Date().toISOString(), sticker }); location.hash = `#/visit/${s.id}`; };
  main.innerHTML = `<h1>Type the counter code</h1><p>It is the four-digit number on the sticker at the counter. It tells us which shop this is, even with another of our shops next door.</p>
    <form id="f"><input class="code" id="code" type="text" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="Counter code" autofocus><div id="msg" aria-live="polite"></div><button class="btn">Start the visit</button></form>
    <button class="btn alt" id="none">There is no sticker here</button>
    <p class="small soft">Your location is noted once, now. The app does not follow you.</p>`;
  $('#code').focus();
  $('#f').onsubmit = e => {
    e.preventDefault();
    const typed = $('#code').value.trim(), m = L.matchCode(typed, s, S.shops);
    if (m.ok) return go(typed);
    $('#msg').innerHTML = m.other
      ? `<div class="badbox">That is the code for <b>${esc(m.other.name)}</b>, ${esc(m.other.town)} (owner ${esc(m.other.owner)}).<br><a href="#/shop/${m.other.id}">Open ${esc(m.other.name)} instead</a></div>`
      : '<div class="badbox">No shop has that code. Check the sticker and type it again.</div>';
  };
  $('#none').onclick = () => go(null);
}

function visitPage(id) {
  const s = shopOf(id); if (!s) return missing();
  const key = 'draft:' + s.id, draft = read(key, null);
  if (!draft?.start) { location.replace(`#/start/${s.id}`); return; }
  const items = S.lists.types[s.type], st = L.standing(s), t = L.localDay();
  const help = L.openPromises(s, S.records).help, f = draft.f || {};
  const val = k => esc(f[k] ?? '');
  const num = (k, label) => `<label class="f">${label}<input type="number" inputmode="numeric" min="0" step="1" name="${k}" value="${val(k)}"></label>`;
  const day = (k, label) => `<label class="f" data-date="${k}">${label}<input type="date" min="${t}" name="${k}" value="${val(k)}"></label><div class="quick" data-date="${k}">${[['Tomorrow', 1], ['In 3 days', 3], ['In a week', 7]].map(([w, n]) => `<button type="button" data-for="${k}" data-day="${L.plusDays(t, n)}">${w}</button>`).join('')}</div>`;
  const chips = (k, opts) => `<div class="chips">${opts.map(o => `<label><input type="radio" name="${k}" value="${esc(o)}" ${f[k] === o ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div>`;
  const body = {
    month: () => num('month', 'iPhones'),
    block: i => chips('block', i.options),
    help: i => (help ? `<p class="duebox">Last time you promised: ${esc(help.what)}, by ${L.shortDate(help.due)}. Was it done?</p>${chips('lastHelpDone', ['Done', 'Not yet'])}<p style="margin-top:14px">And now?</p>` : '') + chips('help', i.options) + day('helpBy', 'By when?'),
    dues: () => `<div class="pair">${num('owed', 'Owner owes (₹)')}${num('collected', 'Collected (₹)')}</div>` + day('payBy', 'Balance promised by'),
    order: () => num('order', 'iPhones') + day('orderBy', 'No order today? Ask again on (optional)'),
  };
  top(s.name, `#/shop/${s.id}`);
  main.innerHTML = `<h1>Five things to settle</h1>
    <p><b>${L.versus(s, months())}</b> ${lastMonth()} was ${s.units.at(-1)} iPhones, ${L.monthName(months().at(-2))} was ${s.units.at(-2)}.</p>
    <form id="f" novalidate>${items.map((i, n) => `<fieldset id="q-${i.key}"><legend>${n + 1}. ${esc(i.ask)}</legend>${body[i.key](i)}<p class="err" hidden></p></fieldset>`).join('')}
    <button class="btn">Finish the visit</button></form>
    <p class="small soft">Answers are kept if you get a call or close the app.</p>`;
  const form = $('#f');
  const values = () => Object.fromEntries(new FormData(form));
  const n = x => (x === '' || x == null ? NaN : Number(x));
  const show = () => {
    const x = values(), vis = { helpBy: x.help && x.help !== L.NOTHING, payBy: n(x.owed) > n(x.collected), orderBy: x.order !== '' && n(x.order) === 0 };
    for (const k in vis) form.querySelectorAll(`[data-date=${k}]`).forEach(el => { el.hidden = !vis[k]; });
    return vis;
  };
  form.oninput = e => { const m = $('.err', e.target.closest('fieldset')); m.hidden = true; show(); write(key, { ...draft, f: values() }); };
  form.querySelectorAll('[data-day]').forEach(b => b.onclick = () => {
    const el = form.elements[b.dataset.for]; el.value = b.dataset.day; el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  show();
  form.onsubmit = async e => {
    e.preventDefault();
    const x = values(), vis = show();
    const a = { month: n(x.month), block: x.block, help: x.help, owed: n(x.owed), collected: n(x.collected), order: n(x.order) };
    for (const k in vis) if (vis[k] && x[k]) a[k] = x[k];
    if (help && x.lastHelpDone) a.lastHelpDone = x.lastHelpDone === 'Done';
    const errors = L.checkAnswers(a, L.localDay(), !!help);
    form.querySelectorAll('fieldset').forEach(q => { const m = errors[q.id.slice(2)], el = $('.err', q); el.textContent = m || ''; el.hidden = !m; });
    const first = items.find(i => errors[i.key]);
    if (first) { const q = $('#q-' + first.key); q.scrollIntoView({ block: 'start' }); $('input', q).focus({ preventScroll: true }); return; }
    $('.btn', form).disabled = true;
    const rec = { id: newId(), bdm: me().code, shop: s.id, outcome: 'met', start: draft.start, end: new Date().toISOString(), at: here[s.id] ? await here[s.id] : read('at:' + s.id, null), sticker: draft.sticker, answers: a };
    localStorage.removeItem(key); localStorage.removeItem('at:' + s.id); delete here[s.id]; save(rec); location.replace(`#/done/${rec.id}`);
  };
}

function donePage(id) {
  const r = S.records.find(x => x.id === id), s = r && shopOf(r.shop); if (!s) return missing();
  const text = L.recap(s, r, months(), bdmOf(r.bdm).name);
  const next = L.todayList(mine(), S.records, L.localDay()).find(x => x.today?.outcome !== 'met' && x.shop.id !== s.id);
  top('Visit saved', '#/');
  main.innerHTML = `<h1>Visit saved</h1><p>Send this to the owner, so you both have the same note of what was agreed.</p><div class="recap">${esc(text)}</div>
    <button class="btn" id="share">${navigator.share ? 'Share with the owner' : 'Copy for the owner'}</button>
    ${next ? `<h2>Next</h2><ul class="list"><li><a class="row" href="#/shop/${next.shop.id}"><span class="num">›</span><span><strong>${esc(next.shop.name)}</strong><span class="why">${esc(L.reason(next.standing, lastMonth()))}</span></span></a></li></ul>` : ''}
    <a class="btn alt" href="#/">Back to today</a>`;
  $('#share').onclick = async () => {
    try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast('Copied'); } }
    catch (e) { if (e.name !== 'AbortError') toast('Could not copy. Press and hold the text instead.'); }
  };
}

function missing() { top('Not found', '#/'); main.innerHTML = '<h1>That page is not here</h1><a class="btn" href="#/">Back to today</a>'; }

export async function draw() {
  const [, page, a, b] = location.hash.split('/').map(decodeURIComponent);
  if (page === 'office') return (await import('./office.js')).office(main, a || 'visits', b, top);
  if (!me()) return pickBdm();
  ({ shop: shopPage, start: startPage, visit: visitPage, done: donePage }[page] || (page ? missing : today))(a);
}

async function boot() {
  try {
    const get = f => fetch(f).then(r => { if (!r.ok) throw new Error(f); return r.json(); });
    [S.data, S.lists] = await Promise.all([get('data.json'), get('checklists.json')]);
    const bad = L.checkChecklists(S.lists, [...new Set(S.data.outlets.map(o => o.type))]);
    if (bad) throw new Error('checklists.json: ' + bad);
  } catch (e) { main.innerHTML = `<h1>Could not start</h1><p>${esc(e.message)}</p>`; return; }
  remerge();
  addEventListener('hashchange', () => { scrollTo(0, 0); draw(); });
  addEventListener('online', sync);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  await draw();
  sync(); setInterval(sync, 60000);
  if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();
