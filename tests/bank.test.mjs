import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../ait/content/index.js';
import { TASKS } from '../ait/content/tasks.js';
import { TASKS2 } from '../ait/content/tasks2.js';
import { TASKS3 } from '../ait/content/tasks3.js';
import { DIAG } from '../ait/content/diag.js';
import { auditBank, MIN_PER_SKILL } from '../ait/lib/audit.js';
import { balance } from '../ait/content/balance.js';

const report = auditBank(CONTENT);

for (const lang of ['kk', 'ru']) for (const g of ['tasks', 'diag']) {
  test(`${lang}/${g}: answer is not given away by length or position`, () => {
    const a = report[lang][g];
    assert.ok(a.longestShare <= 0.35, `longest option is correct in ${(100 * a.longestShare).toFixed(1)}% (limit 35%)`);
    for (const [i, s] of a.posShare.entries()) assert.ok(s <= 0.35, `position ${'ABCD'[i]} holds ${(100 * s).toFixed(1)}% of answers`);
    assert.ok(a.bigGap.length <= 2, `correct option 1.5× longer than the rest: ${a.bigGap.join(', ')}`);
    assert.deepEqual(a.duplicates, []);
    assert.deepEqual(a.broken, []);
  });
}

test('"pick the longest" scores close to chance on the mock test', () => {
  for (const lang of ['kk', 'ru']) {
    const m = report[lang].mock;
    assert.ok(m.avg <= 8, `${lang}: ${m.avg.toFixed(2)} / ${m.of} (limit 8)`);
  }
});

test('balancing keeps the correct answer text and is stable', () => {
  const raw = [...TASKS, ...TASKS2, ...TASKS3, ...DIAG], by = Object.fromEntries([...CONTENT.tasks, ...CONTENT.diag].map(t => [t.id, t]));
  for (const t of raw) {
    const b = by[t.id];
    if (t.type === 'single') for (const l of ['kk', 'ru']) assert.equal(b.opts[l][b.ans], t.opts[l][t.ans], t.id);
    if (t.type === 'multi') for (const l of ['kk', 'ru']) assert.deepEqual(b.ans.map(i => b.opts[l][i]).sort(), t.ans.map(i => t.opts[l][i]).sort(), t.id);
    if (t.opts) for (const l of ['kk', 'ru']) assert.deepEqual([...b.opts[l]].sort(), [...t.opts[l]].sort(), t.id);
  }
  assert.deepEqual(balance([...TASKS, ...TASKS2, ...TASKS3]).map(t => t.ans), CONTENT.tasks.map(t => t.ans));
});

test(`every ready skill has at least ${MIN_PER_SKILL} practice tasks, unique ids`, () => {
  const ps = auditBank(CONTENT, { runs: 1 }).perSkill;
  assert.equal(ps.length, 20);
  for (const x of ps) assert.ok(x.n >= MIN_PER_SKILL, `${x.skill}: ${x.n}`);
  const ids = CONTENT.tasks.map(t => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const t of CONTENT.tasks) assert.ok(t.why?.kk && t.why?.ru && t.q?.kk && t.q?.ru, t.id);
});
