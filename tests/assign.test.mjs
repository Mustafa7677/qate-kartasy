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
