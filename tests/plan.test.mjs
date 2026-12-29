import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessonPlan, keyText } from '../ait/lib/plan.js';
import { CONTENT } from '../ait/content/index.js';

test('every textbook skill gets a full lesson plan in both languages', () => {
  for (const l of CONTENT.lessons) for (const lang of ['kk', 'ru']) {
    const p = lessonPlan(l.skill, CONTENT, lang);
    assert.ok(p, l.skill);
    assert.deepEqual(p.steps.map(s => s.kind), ['warm', 'explain', 'practice', 'exit'], l.skill);
    assert.equal(p.minutes, p.steps.reduce((s, x) => s + x.min, 0));
    const pr = p.steps[2].tasks;
    assert.ok(pr.length >= 1 && pr.length <= 3);
    assert.equal(new Set(pr.map(t => t.id)).size, pr.length, 'no repeated task');
    for (const t of pr) { assert.ok(t.q && t.key, t.id); assert.ok(CONTENT.tasks.find(x => x.id === t.id).skill === l.skill); }
    const ex = p.steps[3];
    if (ex.open) assert.ok(CONTENT.open.find(o => o.id === ex.open.id).skills.includes(l.skill));
  }
});

test('practice prefers different task types', () => {
  const p = lessonPlan('ct.claim', CONTENT, 'ru');
  const types = p.steps[2].tasks.map(t => t.type);
  const bankTypes = new Set(CONTENT.tasks.filter(t => t.skill === 'ct.claim').map(t => t.type));
  assert.equal(new Set(types).size, Math.min(3, bankTypes.size));
});

test('unknown skill returns null; keyText formats each type', () => {
  assert.equal(lessonPlan('nope', CONTENT), null);
  const opts = { kk: ['а', 'б', 'в'], ru: ['a', 'b', 'c'] };
  assert.equal(keyText({ type: 'single', opts, ans: 1 }, 'ru'), 'b');
  assert.equal(keyText({ type: 'multi', opts, ans: [0, 2] }, 'ru'), 'a; c');
  assert.equal(keyText({ type: 'order', opts, ans: [2, 0, 1] }, 'kk'), 'в → а → б');
  assert.equal(keyText({ type: 'number', ans: 12.5, unit: '%' }, 'ru'), '12.5 %');
});
