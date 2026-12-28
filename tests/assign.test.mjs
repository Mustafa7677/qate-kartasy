// Мұғалімнің тапсырмасы және қателермен жұмыс.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../ait/lib/core.js';
import { CONTENT } from '../ait/content/index.js';

const DAY = 86400000;
const NOW = Date.parse('2027-02-01T09:00:00Z');
const A = { id: 'a1', title: 'x', skills: ['ct.assume', 'qd.corr'], due: '2027-02-05', created_at: new Date(NOW - 2 * DAY).toISOString() };
const att = (id, at, correct = true) => ({ task_id: id, correct, created_at: new Date(at).toISOString() });

test('тапсырма: тек берілгеннен кейінгі жаттығу жауаптары саналады, диагностика саналмайды', () => {
  const xs = [
    att('ct.assume.1', NOW - 3 * DAY),                 // ертерек: саналмайды
    att('ct.assume.1', NOW - DAY), att('ct.assume.2', NOW - DAY, false), att('ct.assume.3', NOW),
    att('qd.corr.1', NOW), att('dB.qd.corr', NOW), att('ct.claim.1', NOW),
  ];
  const c = C.assignCounts(xs, A, CONTENT);
  assert.deepEqual(c, { 'ct.assume': 3, 'qd.corr': 1 });
  const p = C.assignProgress(A, c);
  assert.equal(p.done, false); assert.equal(p.pct, 67);
  assert.deepEqual(p.per.map(x => x.n), [3, 1]);
  assert.equal(C.assignProgress(A, { 'ct.assume': 9, 'qd.corr': 3 }).done, true);
  assert.equal(C.assignProgress(A, { 'ct.assume': 9, 'qd.corr': 3 }).pct, 100);
});

test('тапсырма сессиясы тек жетпей тұрған тапсырмаларды береді, сабақты керек кезде қосады', () => {
  const st = C.initState();
  const items = C.assignSession(st, CONTENT, A, { 'ct.assume': 1, 'qd.corr': 0 });
  const tasks = items.filter(i => i.kind === 'task').map(i => CONTENT.tasks.find(t => t.id === i.id).skill);
  assert.equal(tasks.filter(s => s === 'ct.assume').length, 2);
  assert.equal(tasks.filter(s => s === 'qd.corr').length, 3);
  assert.deepEqual(items.filter(i => i.kind === 'lesson').map(i => i.skill), ['ct.assume', 'qd.corr']);
  assert.deepEqual(C.assignSession(st, CONTENT, A, { 'ct.assume': 3, 'qd.corr': 5 }), []);
  for (const i of items) assert.ok(!C.isDiag(i.id || ''));
});

test('қателермен жұмыс: соңғы жауабы қате тапсырмалар, жаңасы бірінші, диагностикасыз', () => {
  const xs = [
    att('ct.claim.1', NOW - 5 * DAY, false), att('ct.claim.1', NOW - DAY, true),   // кейін түзеді
    att('qd.ai.1', NOW - 3 * DAY, false),
    att('aw.link.2', NOW - 2 * DAY, true), att('aw.link.2', NOW - DAY / 2, false),
    att('dA.qd.ai', NOW, false),
  ];
  assert.deepEqual(C.wrongTasks(xs), ['aw.link.2', 'qd.ai.1']);
  assert.equal(C.wrongTasks(xs, 1).length, 1);
});

test('сынақ тест: әр дайын модульден 6 тапсырма, қайталанбайды, диагностика мен әзірлеудегі модуль жоқ', () => {
  const st = C.initState();
  const xs = C.mockItems(st, CONTENT, { seed: 42 });
  assert.equal(xs.length, 24);
  assert.equal(new Set(xs.map(t => t.id)).size, 24);
  for (const m of C.MODULES) assert.equal(xs.filter(t => C.SKILL[t.skill].module === m.id).length, m.draft ? 0 : 6, m.id);
  for (const t of xs) assert.ok(!C.isDiag(t.id) && CONTENT.tasks.includes(t));
  // әр дағдыдан кемінде біреу
  for (const s of C.SKILLS.filter(s => s.module !== 'cr')) assert.ok(xs.some(t => t.skill === s.id), s.id);
  assert.deepEqual(C.mockItems(st, CONTENT, { seed: 42 }).map(t => t.id), xs.map(t => t.id));
  assert.notDeepEqual(C.mockItems(st, CONTENT, { seed: 7 }).map(t => t.id), xs.map(t => t.id));
  // көп көрген тапсырмалар кейін шегеріледі
  for (const t of xs) st.seen[t.id] = 5;
  const next = C.mockItems(st, CONTENT, { seed: 42 });
  assert.ok(next.filter(t => xs.includes(t)).length <= 2);
});

test('сынақ тест нәтижесі: жауапсыз тапсырма қате, модуль бойынша үлес', () => {
  const xs = C.mockItems(C.initState(), CONTENT, { seed: 3 });
  const answers = {};
  xs.forEach((t, i) => { if (i % 3 === 0) answers[t.id] = t.ans; else if (i % 3 === 1 && t.type === 'single') answers[t.id] = (t.ans + 1) % t.opts.kk.length; });
  const r = C.mockResult(xs, answers);
  assert.equal(r.n, 24); assert.equal(r.ok, 8); assert.equal(r.score, 33);
  assert.equal(r.wrong.length, 16);
  assert.deepEqual(Object.keys(r.modules).sort(), ['aw', 'ct', 'qd', 'rc']);
  const total = Object.entries(r.modules).reduce((a, [m, v]) => a + v * xs.filter(t => C.SKILL[t.skill].module === m).length / 100, 0);
  assert.equal(Math.round(total), 8);
  assert.equal(C.mockResult(xs, {}).ok, 0);
});
