// All the rules live here, with no page code, so they can be tested on their own.

export const PER_DAY = 8;          // calls a BDM can reasonably make in a day
export const SLIPPING = 0.75;      // below 75% of the shop's own average counts as slipping
export const STEADY_WEIGHT = 0.2;  // a steady shop is worth 20% of its month in the ranking
export const QUIET_PLACES = 2;   // places kept each day for shops that went quiet
export const REST_DAYS = 7;        // a shop met this week does not come back until next week
export const NOTHING = 'Nothing needed';

const DAY = 86400000;
const sum = a => a.reduce((x, y) => x + y, 0);
export const mean = a => (a.length ? sum(a) / a.length : 0);

export function localDay(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export const dayOf = iso => localDay(new Date(iso));
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

export function money(n) {
  n = Math.round(n);
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} crore`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(1)} lakh`;
  return `₹${n.toLocaleString('en-IN')}`;
}

// Dues are always exact. Rounding is only for billing trends.
export const exact = n => `₹${n.toLocaleString('en-IN')}`;

export function metres(aLat, aLng, bLat, bLng) {
  const r = Math.PI / 180;
  const x = (bLng - aLng) * r * Math.cos(((aLat + bLat) / 2) * r);
  return Math.round(6371000 * Math.hypot(x, (bLat - aLat) * r));
}

// Two outlet codes that look like one shop are shown as one stop, until a BDM says otherwise.
export function mergeShops(outlets, records = []) {
  const answer = {};
  for (const r of byTime(records)) if (r.outcome === 'one' || r.outcome === 'two') answer[r.shop] = r.outcome;
  const byCode = new Map(outlets.map(o => [o.code, o]));
  const done = new Set();
  const shops = [];
  for (const o of outlets) {
    if (done.has(o.code)) continue;
    const twins = o.twins.length ? o.twins.map(c => byCode.get(c)) : [o];
    const said = twins.map(t => answer[t.code]).find(Boolean);
    const members = said === 'two' ? [o] : twins;
    members.forEach(m => done.add(m.code));
    const main = members.reduce((a, b) => (sum(b.value) > sum(a.value) ? b : a));
    shops.push({
      ...main,
      id: main.code,
      members,
      codes: members.map(m => m.code),
      phone: main.phone || members.map(m => m.phone).find(Boolean) || null,
      value: main.value.map((_, i) => sum(members.map(m => m.value[i]))),
      units: main.units.map((_, i) => sum(members.map(m => m.units[i]))),
      askTwins: members.length > 1 && !said,
    });
  }
  return shops;
}

// Why this shop is worth a visit, and how much money is behind that reason.
export function standing(shop) {
  const v = shop.value, now = v[v.length - 1], before = v.slice(-4, -1), usual = mean(before);
  if (now > 0 && usual > 0 && now < SLIPPING * usual) return { kind: 'slipping', stake: usual - now, usual, now };
  if (now > 0) return { kind: 'steady', stake: now * STEADY_WEIGHT, usual, now };
  const past = v.slice(0, -1).filter(x => x > 0);
  if (past.length) return { kind: 'quiet', stake: sum(past) / (v.length - 1), usual: mean(past), now };
  return { kind: 'never', stake: 0, usual: 0, now };
}

export function reason(s, month) {
  return {
    slipping: `${money(s.stake)} below its usual month`,
    quiet: `Nothing in ${month}. Used to bill ${money(s.usual)}`,
    steady: `Billed ${money(s.now)} in ${month}. Keep it going`,
    never: 'No billing in the last six months',
  }[s.kind];
}

// The shop against last month, in words a BDM can say out loud.
export function versus(shop, months) {
  const v = shop.value, n = v.length - 1, name = i => monthName(months[i]);
  if (!v[n] && !v[n - 1]) {
    const last = v.map(x => x > 0).lastIndexOf(true);
    return last < 0 ? 'No billing in the last six months.' : `Last bought in ${name(last)}: ${money(v[last])}.`;
  }
  const was = `${name(n - 1)} was ${money(v[n - 1])}`, now = `${name(n)}: ${money(v[n])}`;
  if (!v[n - 1]) return `${now}. Nothing in ${name(n - 1)}.`;
  const p = Math.round((v[n] / v[n - 1] - 1) * 100);
  return p ? `${now}, ${p > 0 ? 'up' : 'down'} ${Math.abs(p)}%. ${was}.` : `${now}, about the same as ${name(n - 1)}.`;
}

// Are the outlets that bring in most of the money being met?
export function coverage(shops, records, today, top = 100, days = 30) {
  const big = [...shops].sort((a, b) => sum(b.value) - sum(a.value) || (a.id < b.id ? -1 : 1)).slice(0, top);
  const met = big.filter(s => visitsTo(s, records).some(r => r.outcome === 'met' && daysBetween(dayOf(r.end), today) < days));
  return { met: met.length, of: big.length };
}

export function plusDays(day, n) {
  const d = new Date(day + 'T12:00');
  d.setDate(d.getDate() + n);
  return localDay(d);
}

export const byTime = records => [...records].sort((a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : 0));
export const visitsTo = (shop, records) =>
  byTime(records.filter(r => shop.codes.includes(r.shop) && ['met', 'absent', 'closed'].includes(r.outcome)));

// What is still open from earlier visits. Our promise stays open until a BDM says it is done.
export function openPromises(shop, records) {
  let help = null, pay = null, order = null;
  for (const r of visitsTo(shop, records)) {
    if (r.outcome !== 'met') continue;
    const a = r.answers;
    if (a.lastHelpDone) help = null;
    if (a.help && a.help !== NOTHING) help = { what: a.help, due: a.helpBy, made: r.end, by: r.bdm };
    pay = a.payBy ? { what: `Balance of ${exact(a.owed - a.collected)}`, due: a.payBy, made: r.end } : null;
    order = a.orderBy ? { what: 'Next order', due: a.orderBy, made: r.end } : null;
  }
  return { help, pay, order };
}

export function dueNow(shop, records, today) {
  return Object.entries(openPromises(shop, records))
    .filter(([, p]) => p && p.due && p.due <= today)
    .map(([kind, p]) => ({ kind, ...p }));
}

// Today's list does not refill as the day goes on: finished shops stay on it, ticked.
export function todayList(shops, records, today, limit = PER_DAY) {
  const earlier = records.filter(r => dayOf(r.end) < today);
  const rows = [];
  for (const shop of shops) {
    const s = standing(shop), due = dueNow(shop, earlier, today);
    const met = visitsTo(shop, earlier).filter(r => r.outcome === 'met').pop();
    const resting = met && daysBetween(dayOf(met.end), today) < REST_DAYS;
    if (!due.length && (s.kind === 'never' || resting)) continue;
    rows.push({ shop, standing: s, due, today: visitsTo(shop, records).filter(r => dayOf(r.end) === today).pop() || null });
  }
  rows.sort((a, b) => (b.due.length > 0) - (a.due.length > 0) || b.standing.stake - a.standing.stake || (a.shop.id < b.shop.id ? -1 : 1));
  // Big accounts would fill every place, so a few are kept for shops that stopped buying.
  const first = rows.slice(0, limit), quiet = r => r.standing.kind === 'quiet' && !r.due.length;
  const extra = rows.slice(limit).filter(quiet).slice(0, Math.max(0, QUIET_PLACES - first.filter(quiet).length));
  const drop = new Set(first.filter(r => !r.due.length && !quiet(r)).slice(extra.length ? -extra.length : Infinity));
  return [...first.filter(r => !drop.has(r)), ...extra.slice(0, drop.size)];
}

// The code on the counter sticker says which shop this is, even when three share a wall.
export function matchCode(typed, shop, shops) {
  if (shop.members.some(m => m.sticker === typed)) return { ok: true };
  const other = shops.find(s => s.members.some(m => m.sticker === typed));
  return { ok: false, other: other || null };
}

export function checkAnswers(a, today, openHelp = false) {
  const e = {}, whole = n => Number.isInteger(n) && n >= 0;
  const date = d => /^\d{4}-\d\d-\d\d$/.test(d || '') && d >= today;
  if (!whole(a.month)) e.month = 'Enter a number. Zero is fine.';
  if (!a.block) e.block = 'Pick the main reason.';
  if (openHelp && typeof a.lastHelpDone !== 'boolean') e.help = 'Say if the last promise was kept.';
  else if (!a.help) e.help = 'Pick what we agreed to do.';
  else if (a.help !== NOTHING && !date(a.helpBy)) e.help = 'Pick a date for this, today or later.';
  if (!whole(a.owed) || !whole(a.collected)) e.dues = 'Enter both amounts. Zero is fine.';
  else if (a.collected > a.owed) e.dues = 'Collected is more than what was owed. Check the amounts.';
  else if (a.collected < a.owed && !date(a.payBy)) e.dues = 'Pick a date for the balance, today or later.';
  if (!whole(a.order)) e.order = 'Enter a number. Zero is fine.';
  else if (a.order === 0 && a.orderBy && !date(a.orderBy)) e.order = 'The date must be today or later.';
  return e;
}

export function checkChecklists(c, types) {
  const keys = ['month', 'block', 'help', 'dues', 'order'];
  for (const t of types) {
    const items = c.types[t];
    if (!items) return `No checklist for ${t}`;
    if (items.length > 5) return `${t} has ${items.length} items. Five is the limit.`;
    if (keys.some((k, i) => items[i]?.key !== k)) return `${t} must have these items in order: ${keys.join(', ')}`;
  }
  return null;
}

export const shortDate = iso => new Date(iso.length === 10 ? iso + 'T12:00' : iso)
  .toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
export const monthName = (m, style = 'long') => new Date(m + '-15T12:00').toLocaleDateString('en-IN', { month: style });

export function recap(shop, r, months, bdmName) {
  const a = r.answers, n = shop.value.length;
  const lines = [
    `${shop.name}, ${shortDate(r.end)}`,
    `${monthName(months[n - 1])} billing: ${money(shop.value[n - 1])} (${monthName(months[n - 2])}: ${money(shop.value[n - 2])})`,
    `You expect to sell ${a.month} iPhones this month.`,
    `Main issue: ${a.block}.`,
    a.help === NOTHING ? 'No help needed from us right now.' : `We will: ${a.help}, by ${shortDate(a.helpBy)}.`,
    a.owed === 0 ? 'Nothing owed.' : `Owed: ${exact(a.owed)}. Paid today: ${exact(a.collected)}.` +
      (a.payBy ? ` Balance ${exact(a.owed - a.collected)} by ${shortDate(a.payBy)}.` : ''),
    a.order > 0 ? `Next order: ${a.order} iPhones.` : a.orderBy ? `No order today. We will talk again on ${shortDate(a.orderBy)}.` : 'No order today.',
    `${bdmName}, for your iPhone distributor`,
  ];
  return lines.join('\n');
}
