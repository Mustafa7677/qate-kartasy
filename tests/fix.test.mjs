import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../ait/lib/core.js';
import { CONTENT } from '../ait/content/index.js';

const DAY = 86400000, T0 = Date.parse('2027-02-01T08:00:00Z');
const pool = sk => CONTENT.tasks.filter(t => t.skill === sk);
const at = (t, ok, ms) => ({ task_id: t.id, skill: t.skill, correct: ok, created_at: new Date(ms).toISOString() });
const [a, b, c, d] = pool('ct.assume');

test('stages: wait → practice → week → check, then two other tasks right = fixed', () => {
  const xs = [at(a, false, T0)];
  assert.equal(C.fixChecks(xs, CONTENT, { now: T0 + DAY }).open[0].stage, 'wait');
  assert.equal(C.fixChecks(xs, CONTENT, { now: T0 + 3 * DAY }).open[0].stage, 'practice');
  xs.push(at(a, true, T0 + 3 * DAY + 1000));
  const w = C.fixChecks(xs, CONTENT, { now: T0 + 4 * DAY }).open[0];
  assert.equal(w.stage, 'week'); assert.equal(w.practiced, true);
  assert.equal(C.fixChecks(xs, CONTENT, { now: T0 + 7 * DAY }).open[0].stage, 'check');
  xs.push(at(a, true, T0 + 7 * DAY + 1000));                 // the same task again does not count
  xs.push(at(b, true, T0 + 7 * DAY + 2000));
  assert.equal(C.fixChecks(xs, CONTENT, { now: T0 + 8 * DAY }).open[0].done, 1);
  xs.push(at(c, true, T0 + 7 * DAY + 3000));
  const f = C.fixChecks(xs, CONTENT, { now: T0 + 8 * DAY });
  assert.deepEqual(f.open, []);
  assert.deepEqual(f.closed, [{ skill: 'ct.assume', t0: T0, at: T0 + 7 * DAY + 3000, status: 'fixed' }]);
});

test('a wrong answer in the check = again, and a new check starts from it', () => {
  const xs = [at(a, false, T0), at(b, false, T0 + DAY), at(c, true, T0 + 8 * DAY), at(d, false, T0 + 8 * DAY + 1000)];
  const f = C.fixChecks(xs, CONTENT, { now: T0 + 9 * DAY });
  assert.deepEqual(f.closed, [{ skill: 'ct.assume', t0: T0, at: T0 + 8 * DAY + 1000, status: 'again' }]);
  assert.equal(f.open.length, 1);
  assert.equal(f.open[0].t0, T0 + 8 * DAY + 1000);
  assert.equal(f.open[0].stage, 'wait');
});

test('errors during the week join the same check; diagnostics are ignored', () => {
  const dg = CONTENT.diag[0];
  const xs = [at(a, false, T0), at(b, false, T0 + 2 * DAY), { task_id: dg.id, skill: dg.skill, correct: false, created_at: new Date(T0).toISOString() }];
  const f = C.fixChecks(xs, CONTENT, { now: T0 + 8 * DAY });
  assert.equal(f.open.length, 1);
  assert.deepEqual(f.open[0].err, [a.id, b.id]);
  const items = C.fixItems(f, C.initState(), CONTENT);
  assert.equal(items.length, 2);
  assert.ok(items.every(it => it.fix === 'check' && ![a.id, b.id].includes(it.id) && CONTENT.tasks.find(t => t.id === it.id).skill === 'ct.assume'));
  const p = C.fixItems(C.fixChecks([at(a, false, T0)], CONTENT, { now: T0 + 3 * DAY }), C.initState(), CONTENT);
  assert.deepEqual(p, [{ kind: 'task', id: a.id, fix: 'practice' }]);
});

test('class summary counts fixed and again, and lists who failed the check', () => {
  const [x] = pool('qd.corr'), [y, z] = pool('qd.corr').slice(1);
  const s1 = { id: 's1', name: 'Bek', attempts: [at(a, false, T0), at(b, true, T0 + 8 * DAY), at(c, true, T0 + 8 * DAY + 1)] };
  const s2 = { id: 's2', name: 'Aru', attempts: [at(x, false, T0), at(y, false, T0 + 8 * DAY)] };
  const s3 = { id: 's3', name: 'Dana', attempts: [at(a, false, T0 + 5 * DAY)] };
  const r = C.fixSummary([s1, s2, s3], CONTENT, { now: T0 + 9 * DAY });
  assert.deepEqual({ fixed: r.fixed, again: r.again, open: r.open, due: r.due, total: r.total }, { fixed: 1, again: 1, open: 2, due: 0, total: 1 });
  assert.deepEqual(r.rows, [{ id: 's2', name: 'Aru', skill: 'qd.corr', at: T0 + 8 * DAY }]);
  // a later fix removes the student from the list
  s2.attempts.push(at(z, true, T0 + 16 * DAY), at(pool('qd.corr')[3] || x, true, T0 + 16 * DAY + 1));
  const r2 = C.fixSummary([s2], CONTENT, { now: T0 + 17 * DAY });
  assert.equal(r2.total, 0); assert.equal(r2.fixed, 1);
});

test('weekly report counts checks closed in the last 7 days and adds a line for parents', () => {
  const xs = [at(a, false, T0), at(b, true, T0 + 8 * DAY), at(c, true, T0 + 8 * DAY + 1)];
  const fix = C.fixChecks(xs, CONTENT, { now: T0 + 9 * DAY });
  const rep = C.weekReport(C.replay(xs, [], CONTENT), { now: T0 + 9 * DAY, content: CONTENT, fix });
  assert.deepEqual(rep.fix, { fixed: 1, again: 0, open: 0 });
  assert.ok(C.reportText(rep, 'ru').includes('исправлено 1, снова ошибка 0'));
  assert.ok(C.reportText(rep, 'kk').includes('түзелді 1, қайта қате 0'));
  const old = C.weekReport(C.replay(xs, [], CONTENT), { now: T0 + 30 * DAY, content: CONTENT, fix });
  assert.deepEqual(old.fix, { fixed: 0, again: 0, open: 0 });
  assert.ok(!C.reportText(old, 'ru').includes('Проверка через неделю'));
  assert.equal(C.weekReport(C.initState(), { content: CONTENT }).fix, null);
});
