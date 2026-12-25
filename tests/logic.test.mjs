import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../docs/logic.js';

const load = f => JSON.parse(readFileSync(new URL('../docs/' + f, import.meta.url)));
const outlet = (code, value, more = {}) => ({ code, name: code, type: 'General Trade', town: 'Madurai', owner: 'O', phone: null, value, units: value.map(() => 1), sticker: code.slice(-4), twins: [], ...more });
const shop = (...a) => L.mergeShops([outlet(...a)])[0];
const met = (code, end, answers = {}) => ({ id: code + end, bdm: 'B', shop: code, outcome: 'met', start: end, end, answers: { month: 1, block: 'x', help: L.NOTHING, owed: 0, collected: 0, order: 1, ...answers } });
const noon = d => new Date(d + 'T12:00').toISOString();

test('standing uses the shop\'s own recent average', () => {
  assert.equal(L.standing(shop('A0001', [0, 0, 100, 100, 100, 70])).kind, 'slipping');
  assert.equal(L.standing(shop('A0001', [0, 0, 100, 100, 100, 70])).stake, 30);
  assert.equal(L.standing(shop('A0001', [0, 0, 100, 100, 100, 80])).kind, 'steady');
  assert.equal(L.standing(shop('A0001', [500, 0, 0, 0, 0, 0])).stake, 100);
  assert.equal(L.standing(shop('A0001', [0, 0, 0, 0, 0, 0])).kind, 'never');
});

test('two codes are one stop until a BDM says two', () => {
  const o = [outlet('A0001', [0, 0, 0, 0, 0, 0], { twins: ['A0001', 'A0002'] }), outlet('A0002', [0, 0, 0, 0, 0, 9], { twins: ['A0001', 'A0002'] })];
  const one = L.mergeShops(o);
  assert.equal(one.length, 1); assert.equal(one[0].id, 'A0002'); assert.ok(one[0].askTwins);
  const say = (outcome, end) => ({ id: end, shop: 'A0002', outcome, end });
  assert.equal(L.mergeShops(o, [say('two', '1')]).length, 2);
  assert.equal(L.mergeShops(o, [say('two', '1'), say('one', '2')]).length, 1);
});

test('a due promise goes to the top, and a kept one goes away', () => {
  const shops = L.mergeShops([outlet('A0001', [9, 9, 900, 900, 900, 1]), outlet('A0002', [0, 0, 0, 0, 0, 0])]);
  const visit = met('A0002', noon('2026-08-01'), { help: 'Train staff', helpBy: '2026-08-05' });
  assert.deepEqual(L.todayList(shops, [visit], '2026-08-04').map(r => r.shop.id), ['A0001']);
  assert.equal(L.todayList(shops, [visit], '2026-08-05')[0].shop.id, 'A0002');
  const notYet = met('A0002', noon('2026-08-05'), { lastHelpDone: false }), kept = met('A0002', noon('2026-08-06'), { lastHelpDone: true });
  assert.ok(L.openPromises(shops[1], [visit, notYet]).help);
  assert.equal(L.openPromises(shops[1], [visit, notYet, kept]).help, null);
});

test('two places a day go to shops that went quiet, but never push out a due promise', () => {
  const big = Array.from({ length: 10 }, (_, i) => outlet('A100' + i, [9, 9, 9e6, 9e6, 9e6, 9e6]));
  const small = ['A2001', 'A2002', 'A2003'].map(c => outlet(c, [5, 0, 0, 0, 0, 0]));
  const kinds = L.todayList(L.mergeShops([...big, ...small]), [], '2026-08-01').map(r => r.standing.kind);
  assert.deepEqual([kinds.length, kinds.filter(k => k === 'quiet').length], [8, 2]);
  assert.equal(L.todayList(L.mergeShops(big), [], '2026-08-01').length, 8);
  const due = big.map(o => met(o.code, noon('2026-07-01'), { owed: 5, payBy: '2026-08-01' }));
  assert.ok(L.todayList(L.mergeShops([...big, ...small]), due, '2026-08-01').every(r => r.due.length));
});

test('a finished shop stays on today\'s list, then rests a week', () => {
  const shops = [shop('A0001', [9, 9, 9, 9, 9, 1])], v = [met('A0001', noon('2026-08-01'))];
  assert.equal(L.todayList(shops, v, '2026-08-01')[0].today.outcome, 'met');
  assert.equal(L.todayList(shops, v, '2026-08-07').length, 0);
  assert.equal(L.todayList(shops, v, '2026-08-08').length, 1);
});

test('owner not there does not take a shop off the list', () => {
  const shops = [shop('A0001', [9, 9, 9, 9, 9, 1])], v = [{ id: 'x', shop: 'A0001', outcome: 'absent', end: noon('2026-08-01') }];
  assert.equal(L.todayList(shops, v, '2026-08-02').length, 1);
});

test('a neighbour\'s code names the neighbour', () => {
  const shops = L.mergeShops([outlet('A1111', [1, 1, 1, 1, 1, 1]), outlet('A2222', [1, 1, 1, 1, 1, 1])]);
  assert.ok(L.matchCode('1111', shops[0], shops).ok);
  assert.equal(L.matchCode('2222', shops[0], shops).other.id, 'A2222');
  assert.equal(L.matchCode('9999', shops[0], shops).other, null);
});

test('answers need amounts and dates that make sense', () => {
  const good = { month: 5, block: 'x', help: 'y', helpBy: '2026-08-02', owed: 100, collected: 40, payBy: '2026-08-02', order: 0 };
  assert.deepEqual(L.checkAnswers(good, '2026-08-01'), {});
  assert.ok(L.checkAnswers({ ...good, payBy: undefined }, '2026-08-01').dues);
  assert.ok(L.checkAnswers({ ...good, collected: 101 }, '2026-08-01').dues);
  assert.ok(L.checkAnswers({ ...good, helpBy: '2026-07-31' }, '2026-08-01').help);
  assert.ok(L.checkAnswers(good, '2026-08-01', true).help);
  assert.ok(L.checkAnswers({ ...good, month: NaN }, '2026-08-01').month);
});

test('the shop is compared with last month in words', () => {
  const m = ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07'], say = v => L.versus(shop('A0001', v), m);
  assert.equal(say([0, 0, 0, 0, 200000, 100000]), 'July: ₹1.0 lakh, down 50%. June was ₹2.0 lakh.');
  assert.equal(say([0, 0, 500000, 0, 0, 0]), 'Last bought in April: ₹5.0 lakh.');
  assert.match(say([0, 0, 0, 0, 0, 100000]), /Nothing in June/);
  assert.match(say([0, 0, 0, 0, 100000, 100000]), /about the same as June/);
});

test('coverage counts only recent conversations with the biggest outlets', () => {
  const shops = L.mergeShops([outlet('A0001', [9, 9, 9, 9, 9, 9]), outlet('A0002', [8, 8, 8, 8, 8, 8]), outlet('A0003', [1, 1, 1, 1, 1, 1])]);
  const v = [met('A0001', noon('2026-08-01')), met('A0002', noon('2026-06-01')), met('A0003', noon('2026-08-01'))];
  assert.deepEqual(L.coverage(shops, v, '2026-08-02', 2), { met: 1, of: 2 });
  assert.equal(L.plusDays('2026-12-30', 3), '2027-01-02');
});

test('dues are written exactly, never rounded', () => {
  const r = met('A0001', noon('2026-08-01'), { owed: 312450, collected: 100000, payBy: '2026-08-09' });
  const text = L.recap(shop('A0001', [9, 9, 9, 9, 9, 9]), r, ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07'], 'B');
  assert.match(text, /₹3,12,450.*₹1,00,000.*₹2,12,450/);
});

test('checklists cover every outlet type and never exceed five', () => {
  const types = [...new Set(load('data.json').outlets.map(o => o.type))], c = load('checklists.json');
  assert.equal(L.checkChecklists(c, types), null);
  c.types['General Trade'].push({ key: 'extra', ask: '?' });
  assert.match(L.checkChecklists(c, types), /Five is the limit/);
});

test('real data: every territory gets a full list, and Meenakshi Traders is one stop', () => {
  const d = load('data.json'), shops = L.mergeShops(d.outlets);
  assert.equal(shops.length, 820 - 23);
  for (const b of d.bdms) assert.equal(L.todayList(shops.filter(s => s.town === b.territory), [], '2026-08-01').length, L.PER_DAY);
  const m = shops.find(s => s.codes.includes('OA0169'));
  assert.deepEqual([m.id, m.value.at(-1)], ['OA0812', 4512000]);
});
