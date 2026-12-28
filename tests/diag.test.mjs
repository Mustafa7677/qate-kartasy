// Ойла 2: кеңейтілген банк, диагностика (A/B), апталық есеп.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../ait/lib/core.js';
import { CONTENT } from '../ait/content/index.js';

const DAY = 86400000;
const NOW = Date.parse('2027-03-01T09:00:00Z');
const live = C.SKILLS.filter(s => !C.MODULES.find(m => m.id === s.module).draft);
const SIGNALS = ['thesis', 'because', 'example', 'counter', 'conclude', 'source', 'caution', 'question', 'limit', 'number'];

test('банк: әр дағдыда кемінде 6 тапсырма (әзірлеудегі модульде 4) және ашық жауап бар', () => {
  for (const s of C.SKILLS) {
    const n = CONTENT.tasks.filter(t => t.skill === s.id).length;
    assert.ok(n >= (live.includes(s) ? 6 : 4), `${s.id}: ${n}`);
    assert.ok(CONTENT.open.some(o => o.skills.includes(s.id)), 'open ' + s.id);
  }
  for (const o of CONTENT.open) for (const c of o.rubric) for (const k of c.signals || []) assert.ok(SIGNALS.includes(k), `${o.id}.${c.id} ${k}`);
});

test('диагностика: A мен B — әр дағдыға бір тапсырма, жаттығу банкінен бөлек, кілттер дұрыс', () => {
  const taskIds = new Set(CONTENT.tasks.map(t => t.id));
  for (const f of ['A', 'B']) {
    const xs = C.diagItems(CONTENT, f);
    assert.deepEqual(xs.map(x => x.skill), live.map(s => s.id), 'form ' + f);
  }
  for (const t of CONTENT.diag) {
    assert.ok(C.isDiag(t.id) && !taskIds.has(t.id), t.id);
    assert.ok(t.q.kk && t.q.ru && t.why.kk && t.why.ru, t.id);
    if (t.opts) { assert.equal(t.opts.kk.length, t.opts.ru.length, t.id); assert.ok(t.ans >= 0 && t.ans < t.opts.kk.length, t.id); }
    assert.equal(C.scoreClosed(t, t.ans), true, t.id);
  }
  // Күнделікті сессия диагностика тапсырмаларын ешқашан бермейді
  const st = C.initState();
  for (let d = 0; d < 30; d++) {
    const s = C.buildSession(st, CONTENT, { now: NOW + d * DAY });
    for (const it of s.items) assert.ok(!C.isDiag(it.id || ''), it.id);
    for (const it of s.items) if (it.kind === 'task') C.applyClosed(st, CONTENT.tasks.find(t => t.id === it.id), d % 3 > 0, NOW + d * DAY);
  }
});

const answer = (form, at, ok) => C.diagItems(CONTENT, form).map((t, i) => ({ task_id: t.id, skill: t.skill, correct: ok(t, i), created_at: new Date(at + i * 30000).toISOString() }));

test('диагностика: раундтар, жалғастыру, 4 аптадан кейін бақылау және өсім', () => {
  assert.deepEqual(C.diagNext([], NOW), { kind: 'start', form: 'A' });
  const half = answer('A', NOW, () => true).slice(0, 8);
  let r = C.diagRounds(half, CONTENT);
  assert.equal(r.length, 1); assert.equal(r[0].done, false); assert.equal(r[0].n, 8);
  const nx = C.diagNext(r, NOW + DAY);
  assert.equal(nx.kind, 'resume'); assert.equal(nx.skip.length, 8);
  // 3 күннен кейін аяқталмаған раунд ескіреді: қайта бастау
  assert.equal(C.diagNext(r, NOW + 3 * DAY).kind, 'start');

  const A = answer('A', NOW, (t, i) => i % 2 === 0);            // 50%
  r = C.diagRounds(A, CONTENT);
  assert.equal(r[0].done, true); assert.equal(r[0].score, 50);
  assert.equal(C.diagNext(r, NOW + 10 * DAY), null);
  assert.deepEqual(C.diagNext(r, NOW + 29 * DAY), { kind: 'control', form: 'B' });
  assert.equal(C.diagGrowth(r), null);

  const B = answer('B', NOW + 30 * DAY, (t, i) => i % 4 !== 3);  // 75%
  r = C.diagRounds([...A, ...B], CONTENT);
  assert.equal(r.length, 2);
  const g = C.diagGrowth(r);
  assert.equal(g.before, 50); assert.equal(g.after, 75); assert.equal(g.delta, 25);
  assert.equal(g.modules.length, 4);
  for (const m of g.modules) assert.equal(m.after - m.before, m.delta);
  // Келесі бақылау қайтадан A
  assert.equal(C.diagNext(r, NOW + 60 * DAY).form, 'A');
  // Диагностика жауаптары BKT күйіне де дәлел ретінде кіреді
  const st = C.replay([...A, ...B], [], CONTENT);
  for (const s of live) assert.equal(st.skills[s.id].n, 2, s.id);
});

test('апталық есеп және ата-анаға мәтін (қазақша және орысша)', () => {
  const st = C.initState();
  const xs = CONTENT.tasks.slice(0, 12);
  xs.forEach((t, i) => C.applyClosed(st, t, i % 3 !== 0, NOW - (i % 5) * DAY));
  st.week = { n: 12, ok: 8 };
  const o = CONTENT.open[0];
  const opens = [{ task_id: o.id, scores: Object.fromEntries(o.rubric.map(c => [c.id, c.max])), created_at: new Date(NOW - DAY).toISOString() },
    { task_id: o.id, scores: Object.fromEntries(o.rubric.map(c => [c.id, 0])), created_at: new Date(NOW - 20 * DAY).toISOString() }];
  const A = answer('A', NOW - 40 * DAY, (t, i) => i % 2 === 0), B = answer('B', NOW - 2 * DAY, () => true);
  const rep = C.weekReport(st, { opens, rounds: C.diagRounds([...A, ...B], CONTENT), now: NOW, content: CONTENT });
  assert.equal(rep.days, 5); assert.equal(rep.tasks, 12); assert.equal(rep.accuracy, 67);
  assert.equal(rep.opens, 1); assert.equal(rep.openAvg, 100);
  assert.equal(rep.focus.length, 3);
  for (const id of rep.focus) assert.ok(C.unlocked(st, id));
  assert.equal(rep.growth.delta, 50);
  const kk = C.reportText(rep, 'kk', 'Аружан'), ru = C.reportText(rep, 'ru', 'Аружан');
  assert.match(kk, /Аружан/); assert.match(kk, /7 күннің 5 күні/); assert.match(kk, /50% → 100%/);
  assert.match(ru, /5 из 7 дней/); assert.match(ru, /верно 67%/); assert.match(ru, /На следующей неделе/);
  assert.ok(!/undefined|NaN/.test(kk + ru));
  // бос оқушы: сан жоқ жерде NaN шықпайды
  const empty = C.reportText(C.weekReport(C.initState(), { now: NOW, content: CONTENT }), 'ru');
  assert.ok(!/undefined|NaN|null/.test(empty), empty);
});
