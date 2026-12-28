// Доработка (ашық жауапты қайта жіберу) және сыныптың өсімі.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../ait/lib/core.js';
import { CONTENT } from '../ait/content/index.js';

const DAY = 86400000;
const NOW = Date.parse('2027-02-01T09:00:00Z');
const A = C.diagItems(CONTENT, 'A'), B = C.diagItems(CONTENT, 'B');
const at = (tk, t, correct) => ({ task_id: tk.id, skill: tk.skill, correct, created_at: new Date(t).toISOString() });

test('доработка шеберлікке де, апталық есепке де кірмейді', () => {
  const o = CONTENT.open[0];
  const full = Object.fromEntries(o.rubric.map(c => [c.id, c.max]));
  const zero = Object.fromEntries(o.rubric.map(c => [c.id, 0]));
  const first = { id: 1, task_id: o.id, scores: zero, created_at: new Date(NOW - DAY).toISOString() };
  const rev = { id: 2, task_id: o.id, scores: full, revision_of: 1, created_at: new Date(NOW - DAY + 60000).toISOString() };
  const s1 = C.replay([], [first], CONTENT), s2 = C.replay([], [first, rev], CONTENT);
  assert.deepEqual(s2.skills, s1.skills);
  const rep = C.weekReport(s2, { opens: [first, rev], now: NOW, content: CONTENT });
  assert.equal(rep.opens, 1); assert.equal(rep.openAvg, 0);
});

test('сыныптың өсімі: A-ның алғашқы, B-ның соңғы жауабы; толық тапсырмағандар және бір тесті барлар саналмайды', () => {
  const s1 = { attempts: [...A.map((tk, i) => at(tk, NOW - 30 * DAY + i, i % 2 === 0)),       // 50%
                          ...A.map((tk, i) => at(tk, NOW - 20 * DAY + i, true)),            // A қайталанды: алғашқысы саналады
                          ...B.map((tk, i) => at(tk, NOW - 2 * DAY + i, false)),
                          ...B.map((tk, i) => at(tk, NOW - DAY + i, true))],                // B-ның соңғысы: 100%
    mocks: [{ n: 24, ok: 12, modules: { ct: 50, qd: 40 }, created_at: new Date(NOW - 20 * DAY).toISOString() },
            { n: 24, ok: 6, modules: { ct: 10, qd: 30 }, created_at: new Date(NOW - 10 * DAY).toISOString() },
            { n: 24, ok: 18, modules: { ct: 80, qd: 70 }, created_at: new Date(NOW - DAY).toISOString() }] };
  const s2 = { attempts: [...A.map((tk, i) => at(tk, NOW - 30 * DAY + i, false)), ...B.map((tk, i) => at(tk, NOW - DAY + i, i < B.length / 2))], // 0% → 50%
    mocks: [{ n: 24, ok: 6, modules: { ct: 20, qd: 10 }, created_at: new Date(NOW - 9 * DAY).toISOString() }] };
  const s3 = { attempts: [...A.map((tk, i) => at(tk, NOW - 30 * DAY + i, true)), ...B.slice(1).map((tk, i) => at(tk, NOW - DAY + i, true))] }; // B толық емес
  const g = C.classGrowth([s1, s2, s3], CONTENT);
  assert.equal(g.diag.n, 2); assert.equal(g.diag.before, 25); assert.equal(g.diag.after, 75);
  assert.ok(Object.keys(g.diag.modules).length >= 3);
  for (const v of Object.values(g.diag.modules)) assert.ok(v.after >= v.before);
  assert.deepEqual(g.mock, { n: 1, before: 50, after: 75, modules: { ct: { before: 50, after: 80 }, qd: { before: 40, after: 70 } } });
  assert.deepEqual(C.classGrowth([s3], CONTENT), {});
});

test('деңгей үлгілері: әр ашық тапсырманың әр критерийінде толық және ішінара үлгі бар, екі тілде', () => {
  for (const o of CONTENT.open) for (const c of o.rubric) {
    const a = o.anchors?.[c.id];
    assert.ok(a, `${o.id}.${c.id}`);
    for (const k of ['full', 'part']) for (const l of ['kk', 'ru']) assert.ok(a[k][l]?.length > 5, `${o.id}.${c.id}.${k}.${l}`);
  }
});

test('мектеп есебі: сынып бойынша белсенділік, модуль орташасы, өсім; бос сынып көрсетілмейді', () => {
  const tk = CONTENT.tasks.find(t => t.skill === 'ct.claim');
  const s1 = { attempts: [at(tk, NOW - DAY, true), at(tk, NOW - DAY + 1, true)] };
  const s2 = { attempts: [at(tk, NOW - 10 * DAY, false)] };
  const s3 = { attempts: [] };
  const sc = C.schoolView([{ id: 'b', name: 'B', students: [s3] }, { id: 'a', name: 'A', students: [s1, s2] }, { id: 'z', name: 'Z', students: [] }], CONTENT, NOW);
  assert.deepEqual(sc.rows.map(r => r.name), ['A', 'B']);
  assert.equal(sc.students, 3); assert.equal(sc.active, 1);
  const A0 = sc.rows[0];
  assert.equal(A0.n, 2); assert.equal(A0.active, 1); assert.ok(A0.modules.ct > sc.rows[1].modules.ct);
  assert.deepEqual(Object.keys(A0.modules).sort(), ['aw', 'ct', 'qd', 'rc']);
  assert.deepEqual(A0.growth, {});
  assert.equal(sc.weak.find(w => w.id === 'ct.claim').of, 2);
});

test('апталық есеп: күн сайын оқыса да белсенді күн 7-ден аспайды', () => {
  const st = C.initState();
  for (let i = 0; i < 10; i++) C.applyClosed(st, CONTENT.tasks[i], true, NOW - i * DAY);
  assert.equal(C.weekReport(st, { now: NOW, content: CONTENT }).days, 7);
});
