import * as L from './logic.js';
import { S, esc, shopOf, bdmOf, chart } from './app.js';

const TABS = { visits: 'Visits', promises: 'Promises', log: 'The old log', row: 'Open a row', codes: 'Double codes', stickers: 'Stickers' };
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0) + '%';
const mins = r => Math.max(0, Math.round((Date.parse(r.end) - Date.parse(r.start)) / 60000));
let rows; // the raw files are large, so they load only when someone opens a row

export async function office(main, tab, arg, top) {
  top('Office', null, true);
  if (!TABS[tab]) tab = 'visits';
  const body = await { visits, promises, log, row: () => openRow(arg), codes, stickers: () => stickers(arg) }[tab]();
  if (!location.hash.startsWith('#/office')) return;
  main.innerHTML = `<nav class="tabs" aria-label="Office">${Object.entries(TABS).map(([k, t]) => `<a href="#/office/${k}" ${k === tab ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</nav>${body}`;
  const f = main.querySelector('#rowform');
  if (f) f.onsubmit = e => { e.preventDefault(); location.hash = '#/office/row/' + encodeURIComponent(f.id_.value.trim().toUpperCase()); };
  const t = main.querySelector('#town'); if (t) t.onchange = () => { location.hash = '#/office/stickers/' + t.value; };
  const p = main.querySelector('#print'); if (p) p.onclick = () => print();
}

function where(r, s) {
  if (!r.at) return 'No location';
  const pin = s.members.find(m => m.lat);
  if (!pin) return 'Shop has no map pin';
  const d = L.metres(r.at.lat, r.at.lng, pin.lat, pin.lng);
  return `${d < 1000 ? d + ' m' : (d / 1000).toFixed(1) + ' km'} from map pin`;
}

function visits() {
  const all = L.byTime(S.records).reverse().filter(r => ['met', 'absent', 'closed'].includes(r.outcome));
  const c = L.coverage(S.shops, S.records, L.localDay());
  const big = `<div class="big"><div><b>${c.met} of ${c.of}</b>of the outlets that bill the most were met in the last 30 days</div></div>`;
  if (!all.length) return `<h1>No visits yet</h1>${big}<p>Visits appear here as BDMs finish them. <a href="#/">Open the BDM view</a> to record one.</p>`;
  const met = all.filter(r => r.outcome === 'met');
  return `<h1>Visits</h1><p class="soft">What was recorded, with the facts that support it. There is no score, on purpose.</p>${big}
    <div class="scroll"><table><tr><th>When</th><th>BDM</th><th>Shop</th><th>What happened</th><th>Which shop?</th><th class="n">Collected</th><th class="n">Order</th></tr>
    ${all.map(r => { const s = shopOf(r.shop), a = r.answers;
      return `<tr><td>${L.shortDate(r.end)}<br><span class="soft">${new Date(r.end).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</span></td><td>${esc(bdmOf(r.bdm).name)}</td>
        <td>${esc(s.name)}<br><span class="soft">${s.codes.join(', ')}</span></td>
        <td>${a ? `${esc(a.block)}.<br>${a.help === L.NOTHING ? 'No help needed' : `We will: ${esc(a.help)}`}<br><span class="soft">${mins(r) < 1 ? 'Under 1' : mins(r)} min on the form</span>` : r.outcome === 'closed' ? 'Shop shut' : 'Owner not there'}</td>
        <td>${a ? (r.sticker ? 'Counter code matched' : 'No counter code') + '<br>' : ''}<span class="soft">${where(r, s)}</span></td>
        <td class="n">${a ? `${L.exact(a.collected)}<br><span class="soft">of ${L.exact(a.owed)}</span>` : ''}</td><td class="n">${a ? a.order : ''}</td></tr>`; }).join('')}</table></div>
    <p class="soft small">Owner met: ${met.length}. Shut or owner not there: ${all.length - met.length}.</p>`;
}

function promises() {
  const t = L.localDay(), list = [];
  for (const s of S.shops) {
    const p = L.openPromises(s, S.records);
    for (const k of ['help', 'pay']) if (p[k]?.due) list.push({ s, k, ...p[k] });
  }
  list.sort((a, b) => (a.due < b.due ? -1 : 1));
  if (!list.length) return '<h1>No open promises</h1><p>When a BDM agrees to do something, or an owner promises a payment, it stays here until it is done.</p>';
  return `<h1>Open promises</h1><div class="scroll"><table><tr><th>Due</th><th>Shop</th><th>Who promised</th><th>What</th></tr>
    ${list.map(p => `<tr><td>${L.shortDate(p.due)}${p.due < t ? ' <b style="color:var(--bad)">Late</b>' : ''}</td><td>${esc(p.s.name)}, ${esc(p.s.town)}</td><td>${p.k === 'help' ? 'We did' : 'The owner did'}</td><td>${esc(p.what)}</td></tr>`).join('')}</table></div>`;
}

function log() {
  const a = S.data.audit, x = a.all;
  return `<h1>What the old visit log can tell you</h1><p class="soft">${x.visits.toLocaleString('en-IN')} visits, ${L.shortDate(S.data.logFrom)} to ${L.shortDate(S.data.logTo)}.</p>
    <div class="big"><div><b>${pct(x.top100, x.visits)}</b>of visits went to the 100 outlets that bring in ${Math.round(a.top100Share * 100)}% of billing</div>
      <div><b>${pct(x.never, x.visits)}</b>of visits went to the ${a.neverBilled} outlets with no billing in six months</div>
      <div><b>${pct(x.flagged, x.visits)}</b>of visits have something in them worth asking about</div></div>
    <h2>What is worth asking about</h2><p>A visit can have more than one. None of these proves a visit did not happen.</p>
    <div class="scroll"><table><tr><th>What we found</th><th class="n">Visits</th></tr>${Object.entries(x.flags).sort((p, q) => q[1] - p[1]).map(([k, n]) => `<tr><td>${esc(a.flagText[k])}</td><td class="n">${n}</td></tr>`).join('')}</table></div>
    <h2>By BDM</h2><div class="scroll"><table><tr><th>BDM</th><th>Territory</th><th class="n">Visits</th><th class="n">To the top 100</th><th class="n">To outlets with no billing</th><th class="n">Worth asking about</th></tr>
    ${S.data.bdms.map(b => { const y = a.byBdm[b.code]; return `<tr><td>${esc(b.name)}</td><td>${esc(b.territory)}</td><td class="n">${y.visits}</td><td class="n">${pct(y.top100, y.visits)}</td><td class="n">${pct(y.never, y.visits)}</td><td class="n">${pct(y.flagged, y.visits)}</td></tr>`; }).join('')}</table></div>`;
}

const table = o => `<div class="scroll"><table>${Object.entries(o).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v === '' ? '<span class="soft">blank</span>' : esc(v)}</td></tr>`).join('')}</table></div>`;

async function openRow(id = '') {
  const form = `<h1>Open a row</h1><p>Type an outlet code or a visit ID to see the row as supplied, and what this tool made of it.</p>
    <form id="rowform" style="display:flex;gap:10px;max-width:420px"><input type="text" name="id_" value="${esc(id)}" placeholder="OA0812 or V00249" aria-label="Outlet code or visit ID"><button class="btn" style="margin:0;width:auto">Open</button></form>`;
  if (!id) return form;
  try { rows ||= await fetch('rows.json').then(r => r.json()); } catch { return form + '<p class="badbox">The raw files did not load. Check the connection.</p>'; }
  const o = rows.outlets.find(x => x['Outlet Code'] === id), v = rows.visits.find(x => x.raw['Visit ID'] === id);
  if (v) {
    const s = shopOf(v.raw['Outlet Code']);
    return form + `<h2>As supplied, visit-log.csv</h2>${table(v.raw)}<h2>What the tool made of it</h2>
      <p>Date read as ${L.shortDate(v.date)}. Shop: <a href="#/office/row/${v.raw['Outlet Code']}">${esc(s.members.find(m => m.code === v.raw['Outlet Code']).name)}, ${v.raw['Outlet Code']}</a>, ${esc(s.town)}. BDM territory: ${esc(bdmOf(v.raw['BDM Code']).territory)}.</p>
      ${v.flags.length ? `<p>Worth asking about:</p><ul>${v.flags.map(f => `<li>${esc(S.data.audit.flagText[f])}</li>`).join('')}</ul>` : '<p>Nothing odd in this row.</p>'}
      <p>It does not affect who gets visited next. The old log is shown to the BDM as history and nothing else.</p>`;
  }
  if (!o) return form + `<p class="badbox">No outlet or visit called ${esc(id)}.</p>`;
  const s = shopOf(id), m = s.members.find(x => x.code === id), st = L.standing(s), month = L.monthName(S.data.months.at(-1));
  const bdm = S.data.bdms.find(b => b.territory === s.town);
  const rank = L.todayList(S.shops.filter(x => x.town === s.town), S.records, L.localDay(), 999).findIndex(x => x.shop.id === s.id) + 1;
  return form + `<h2>As supplied, outlets.csv</h2>${table(o)}<h2>What the tool made of it</h2>
    <div class="scroll"><table><tr><th>Town</th><td>${esc(m.town)}, so it belongs to ${esc(bdm.name)}</td></tr><tr><th>Phone</th><td>${esc(m.phone || 'Not usable')}</td></tr>
    <tr><th>Credit</th><td>${esc(m.credit || 'Unknown, not treated as zero')}</td></tr>
    <tr><th>Status</th><td>${esc(m.status || 'Blank')}. Not used for ranking, because it does not match billing.</td></tr></table></div>
    ${s.members.length > 1 ? `<h2>Two codes, probably one shop</h2><div class="scroll"><table><tr><th>Code</th><th>Name</th><th class="n">${month} billing</th><th class="n">Visits in old log</th></tr>${s.members.map(x => `<tr><td>${x.code}</td><td>${esc(x.name)}</td><td class="n">${L.money(x.value.at(-1))}</td><td class="n">${x.log.n}</td></tr>`).join('')}</table></div>` : ''}
    <h2>Billing used</h2><div style="max-width:460px">${chart(s)}</div><p class="lead">${esc(L.reason(st, month))}</p>
    <p>${rank ? `Number ${rank} on ${esc(bdm.name)}'s list right now.` : `Not on ${esc(bdm.name)}'s list right now. It can still be found by search.`}</p>`;
}

function codes() {
  const seen = new Set(), pairs = [];
  for (const o of S.data.outlets) if (o.twins.length && !seen.has(o.code)) { o.twins.forEach(c => seen.add(c)); pairs.push(o.twins.map(c => S.data.outlets.find(x => x.code === c))); }
  const total = o => o.value.reduce((a, b) => a + b, 0);
  return `<h1>${pairs.length} shops with two codes</h1><p>Same name, owner, town and joining date. The tool shows each as one stop and asks the BDM. It never changes your outlet list.</p>
    <div class="scroll"><table><tr><th>Shop</th><th>Town</th><th>Codes</th><th class="n">Billed, six months</th><th class="n">Visits in old log</th><th>BDM says</th></tr>
    ${pairs.map(p => { const said = L.byTime(S.records).filter(r => ['one', 'two'].includes(r.outcome) && p.some(o => o.code === r.shop)).pop();
      return `<tr><td>${esc(p[0].name)}</td><td>${esc(p[0].town)}</td><td>${p.map(o => o.code).join('<br>')}</td><td class="n">${p.map(o => L.money(total(o))).join('<br>')}</td><td class="n">${p.map(o => o.log.n).join('<br>')}</td><td>${said ? (said.outcome === 'one' ? 'One shop' : 'Two shops') : '<span class="soft">Not asked yet</span>'}</td></tr>`; }).join('')}</table></div>`;
}

function stickers(town) {
  const towns = S.data.bdms.map(b => b.territory);
  if (!towns.includes(town)) town = towns[0];
  return `<div class="noprint"><h1>Counter stickers</h1><p>Print once and stick one at each counter. The BDM types the number to show which shop they are in.</p>
    <label class="f" style="max-width:300px">Territory<select id="town">${towns.map(t => `<option ${t === town ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <button class="btn" id="print" style="max-width:300px">Print ${esc(town)}</button></div>
    <div class="stickers">${S.shops.filter(s => s.town === town).map(s => `<div><b>${s.sticker}</b>${esc(s.name)}<br><span class="soft small">${s.id}, ${esc(s.owner)}</span></div>`).join('')}</div>`;
}
