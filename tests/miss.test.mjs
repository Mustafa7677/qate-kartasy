import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../ait/content/index.js';
import { MISS } from '../ait/content/miss.js';
import { TASKS } from '../ait/content/tasks.js';
import { TASKS2 } from '../ait/content/tasks2.js';
import { TASKS3 } from '../ait/content/tasks3.js';
import { DIAG } from '../ait/content/diag.js';
import { missNotes } from '../ait/lib/core.js';

const RAW = Object.fromEntries([...TASKS, ...TASKS2, ...TASKS3, ...DIAG].map(t => [t.id, t]));
const ALL = [...CONTENT.tasks, ...CONTENT.diag];

test('every wrong option of every critical-thinking task has a note in both languages', () => {
  const ct = Object.values(RAW).filter(t => t.skill.startsWith('ct.') && (t.type === 'single' || t.type === 'multi'));
  assert.ok(ct.length >= 50);
  for (const t of ct) {
    const m = MISS[t.id]; assert.ok(m, `no notes for ${t.id}`);
    assert.equal(m.length, t.opts.kk.length, t.id);
    const right = [].concat(t.ans);
    m.forEach((x, i) => {
      if (right.includes(i)) assert.equal(x, null, `${t.id}[${i}] is correct and must have no note`);
      else assert.ok(x && x[0]?.trim() && x[1]?.trim(), `${t.id}[${i}] needs kk and ru`);
    });
  }
  for (const id of Object.keys(MISS)) assert.ok(RAW[id], `notes for unknown task ${id}`);
});

test('balancing moves each note together with its option', () => {
  for (const t of ALL.filter(t => t.miss)) {
    const raw = RAW[t.id];
    for (const lang of ['kk', 'ru']) t.opts[lang].forEach((o, i) => {
      const j = raw.opts[lang].indexOf(o), note = MISS[t.id][j];
      assert.equal(t.miss[lang][i], note ? note[lang === 'kk' ? 0 : 1] : null, `${t.id} ${lang} ${i}`);
    });
  }
});

test('missNotes returns the note for the picked wrong option only', () => {
  const t = CONTENT.tasks.find(x => x.id === 'ct.fallacy.7');
  const wrong = [0, 1, 2, 3].find(i => i !== t.ans);
  const r = missNotes(t, String(wrong), 'ru');
  assert.equal(r.length, 1);
  assert.equal(r[0].opt, t.opts.ru[wrong]);
  assert.equal(r[0].text, t.miss.ru[wrong]);
  assert.deepEqual(missNotes(t, String(t.ans), 'ru'), []);
  assert.deepEqual(missNotes(t, '', 'ru'), []);
  const m = CONTENT.tasks.find(x => x.id === 'ct.claim.6');
  const bad = [0, 1, 2, 3].filter(i => !m.ans.includes(i));
  assert.equal(missNotes(m, [...m.ans, bad[0]], 'kk').length, 1);
  assert.deepEqual(missNotes(CONTENT.tasks.find(x => x.id === 'qd.stats.7'), '7', 'ru'), []);
});
