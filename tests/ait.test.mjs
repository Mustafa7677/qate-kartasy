import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../ait/lib/core.js';
import { CONTENT } from '../ait/content/index.js';

const DAY = 86400000;
const NOW = Date.parse('2027-02-01T08:00:00Z');

test('мазмұн: әр дағдыға сабақ, кемінде 2 тапсырма, екі тіл', () => {
  const ids = new Set();
  for (const s of C.SKILLS) {
    assert.ok(CONTENT.lessons.find(l => l.skill === s.id), 'lesson ' + s.id);
    assert.ok(CONTENT.tasks.filter(t => t.skill === s.id).length >= 2, 'tasks ' + s.id);
  }
  for (const m of C.MODULES) assert.ok(CONTENT.intro[m.id]?.kk && CONTENT.intro[m.id]?.ru, 'intro ' + m.id);
  for (const l of CONTENT.lessons) { assert.ok(l.body.kk.length && l.body.ru.length && l.example.kk && l.example.ru, l.skill); }
  for (const t of CONTENT.tasks) {
    assert.ok(!ids.has(t.id), 'dup ' + t.id); ids.add(t.id);
    assert.ok(C.SKILL[t.skill], 'skill ' + t.id);
    assert.ok(t.q.kk && t.q.ru && t.why.kk && t.why.ru, 'text ' + t.id);
    if (t.stim) assert.ok(t.stim.kk && t.stim.ru, 'stim ' + t.id);
    if (t.type !== 'number') {
      assert.equal(t.opts.kk.length, t.opts.ru.length, 'opts ' + t.id);
      const n = t.opts.kk.length;
      for (const k of [].concat(t.ans)) assert.ok(Number.isInteger(k) && k >= 0 && k < n, 'ans ' + t.id);
      if (t.type === 'order') assert.deepEqual([...t.ans].sort(), [...Array(n).keys()], 'order perm ' + t.id);
    } else assert.ok(Number.isFinite(t.ans), 'num ' + t.id);
  }
  for (const o of CONTENT.open) {
    assert.ok(!ids.has(o.id)); ids.add(o.id);
    assert.ok(C.MODULES.find(m => m.id === o.module), o.id);
    for (const s of o.skills) assert.ok(C.SKILL[s], o.id + ' ' + s);
    assert.ok(o.prompt.kk && o.prompt.ru && o.next.kk && o.next.ru, o.id);
    for (const c of o.rubric) assert.ok(c.max >= 1 && c.name.kk && c.name.ru && c.desc.kk && c.desc.ru && c.hint.kk && c.hint.ru, o.id + ' ' + c.id);
  }
  for (const m of C.MODULES) assert.ok(CONTENT.open.some(o => o.module === m.id), 'open for ' + m.id);
});

test('жабық тапсырмалар: жауап кілті өз-өзімен дұрыс тексеріледі', () => {
  for (const t of CONTENT.tasks) assert.equal(C.scoreClosed(t, t.ans), true, t.id);
  const num = CONTENT.tasks.find(t => t.id === 'qd.percent.2');
  assert.equal(C.scoreClosed(num, '5 000'), true);
  assert.equal(C.scoreClosed(num, '4999'), false);
  assert.equal(C.scoreClosed({ type: 'number', ans: 0.5, tol: 0 }, '0,5'), true);
  const multi = CONTENT.tasks.find(t => t.type === 'multi');
  assert.equal(C.scoreClosed(multi, [...multi.ans].reverse()), true);
  assert.equal(C.scoreClosed(multi, multi.ans.slice(1)), false);
  assert.equal(C.scoreClosed(multi, ''), false);
});

test('BKT: дұрыс жауап ықтималдықты арттырады, қате азайтады', () => {
  let p = 0.3;
  const up = C.bkt(p, true, 0.25), down = C.bkt(p, false, 0.25);
  assert.ok(up > p && down < up);
  for (let i = 0; i < 8; i++) p = C.bkt(p, true, 0.25);
  assert.ok(p > 0.9);
  // Болжау мүмкіндігі аз тапсырмадағы дұрыс жауап көбірек дәлел береді.
  assert.ok(C.bkt(0.3, true, 0.02) > C.bkt(0.3, true, 0.25));
});

test('сессия 20 минуттан аспайды, әлсіз дағдыға сабақ береді', () => {
  const st = C.initState();
  const s = C.buildSession(st, CONTENT, { now: NOW });
  assert.ok(s.minutes <= 20);
  assert.equal(s.items[0].kind, 'lesson');
  assert.ok(s.items.some(i => i.kind === 'open'));
  assert.ok(s.items.filter(i => i.kind === 'task').length >= 3);
  for (const it of s.items) if (it.kind === 'task') assert.ok(CONTENT.tasks.find(t => t.id === it.id));
});

test('сессия: оқылған әрі меңгерілген дағдыға сабақ қоспайды, келесі дағдыға көшеді', () => {
  const st = C.initState();
  const claim = CONTENT.tasks.filter(t => t.skill === 'ct.claim');
  for (let i = 0; i < 4; i++) for (const t of claim) C.applyClosed(st, t, true, NOW - DAY);
  C.markRead(st, 'ct.claim');
  assert.ok(st.skills['ct.claim'].p >= 0.85);
  const s = C.buildSession(st, CONTENT, { now: NOW });
  assert.notEqual(s.target, 'ct.claim');
});

test('сессия: басталып, 50%-ға жетпеген дағды қайта беріледі', () => {
  const st = C.initState();
  for (const t of CONTENT.tasks.filter(t => t.skill === 'qd.chart')) C.applyClosed(st, t, false, NOW - DAY);
  assert.equal(C.buildSession(st, CONTENT, { now: NOW }).target, 'qd.chart');
});

test('құлыптау: алғышарты әлсіз дағды жабық', () => {
  const st = C.initState();
  assert.equal(C.unlocked(st, 'ct.assume'), false);
  st.skills['ct.claim'].p = 0.5;
  assert.equal(C.unlocked(st, 'ct.assume'), true);
});

test('аралықпен қайталау: 1 → 3 → 7 → 14 күн, қате болса 1 күнге оралады', () => {
  const st = C.initState();
  const t = CONTENT.tasks.find(x => x.skill === 'aw.link');
  const gaps = [];
  for (let i = 0; i < 5; i++) { C.applyClosed(st, t, true, NOW); gaps.push((st.skills['aw.link'].due - NOW) / DAY); }
  assert.deepEqual(gaps, [1, 3, 7, 14, 14]);
  C.applyClosed(st, t, false, NOW);
  assert.equal((st.skills['aw.link'].due - NOW) / DAY, 1);
  assert.ok(C.dueSkills(st, NOW + 2 * DAY).includes('aw.link'));
});

test('replay тарихтан бірдей күйді құрады', () => {
  const st = C.initState();
  const xs = CONTENT.tasks.slice(0, 10).map((t, i) => ({ task_id: t.id, correct: i % 3 !== 0, created_at: new Date(NOW + i * 1000).toISOString() }));
  xs.forEach(a => C.applyClosed(st, CONTENT.tasks.find(t => t.id === a.task_id), a.correct, +new Date(a.created_at)));
  const r = C.replay(xs, [], CONTENT);
  for (const s of C.SKILLS) assert.equal(r.skills[s.id].p, st.skills[s.id].p);
});

test('ашық жауап: мұғалім баласы AI баласынан басым', () => {
  const o = CONTENT.open[0];
  const ai = Object.fromEntries(o.rubric.map(c => [c.id, c.max]));
  const te = Object.fromEntries(o.rubric.map(c => [c.id, 0]));
  assert.equal(C.fractionOf({ scores: ai }, o), 1);
  assert.equal(C.fractionOf({ scores: ai, teacher_scores: te }, o), 0);
});

test('sanitizeOpenResult шектерді ұстайды', () => {
  const o = CONTENT.open[0];
  const r = C.sanitizeOpenResult({ criteria: [{ id: o.rubric[0].id, score: 99, feedback: 'x'.repeat(900) }, { id: 'junk', score: 5 }], confidence: 'sure' }, o);
  assert.equal(r.criteria.length, o.rubric.length);
  assert.equal(r.criteria[0].score, o.rubric[0].max);
  assert.equal(r.criteria[1].score, 0);
  assert.equal(r.criteria[0].feedback.length, 500);
  assert.equal(r.confidence, 'low');
  assert.equal(r.max, C.maxOf(o));
  assert.equal(C.sanitizeOpenResult(null, o).total, 0);
});

test('демо тексеру: балл шекте, күшті мәтін әлсізден жоғары', () => {
  for (const o of CONTENT.open) {
    const weak = C.demoCheckOpen(o, 'Не знаю.', 'ru');
    const strong = C.demoCheckOpen(o, 'Я считаю, что нужно проверить, потому что это не доказывает причину. Например, в исследовании 40 учеников и источник не указан, выборка маленькая. Однако возможно, связь есть? Таким образом, вывод осторожный. '.repeat(2), 'ru');
    for (const r of [weak, strong]) { assert.ok(r.total >= 0 && r.total <= r.max); assert.equal(r.confidence, 'low'); }
    assert.ok(strong.total > weak.total, o.id);
  }
});

test('qwk: толық келісім 1, қарама-қарсы теріс', () => {
  assert.equal(C.qwk([0, 1, 2, 2], [0, 1, 2, 2], 2), 1);
  assert.ok(C.qwk([0, 0, 2, 2], [2, 2, 0, 0], 2) < 0);
  assert.equal(C.qwk([], [], 2), null);
});

test('aiAgreement тек тексерілген жауаптарды санайды', () => {
  const o = CONTENT.open[0];
  const sc = Object.fromEntries(o.rubric.map(c => [c.id, 1]));
  const rows = [
    { task_id: o.id, scores: sc, review_status: 'confirmed' },
    { task_id: o.id, scores: sc, teacher_scores: { ...sc, [o.rubric[0].id]: 2 }, review_status: 'corrected' },
    { task_id: o.id, scores: sc, review_status: 'needs_review' },
  ];
  const a = C.aiAgreement(rows, CONTENT);
  assert.equal(a.reviewed, 2);
  assert.equal(a.criteria, 2 * o.rubric.length);
  assert.equal(a.exact, Math.round(100 * (2 * o.rubric.length - 1) / (2 * o.rubric.length)));
});

test('taskStats: тым оңай, тым қиын және теріс ажырату белгіленеді', () => {
  const att = [];
  for (let s = 0; s < 30; s++) {
    const strong = s < 15;
    for (let k = 0; k < 6; k++) att.push({ student_id: 's' + s, task_id: 'mid' + k, correct: strong ? k < 5 : k < 1 });
    att.push({ student_id: 's' + s, task_id: 'easy', correct: true });
    att.push({ student_id: 's' + s, task_id: 'hard', correct: s === 0 });
    att.push({ student_id: 's' + s, task_id: 'key', correct: !strong });
  }
  const st = Object.fromEntries(C.taskStats(att).map(r => [r.id, r]));
  assert.ok(st.easy.flags.includes('easy'));
  assert.ok(st.hard.flags.includes('hard'));
  assert.ok(st.key.flags.includes('key'));
  assert.deepEqual(st.mid2.flags, []);
  assert.ok(st.mid2.disc > 0.5);
  assert.equal(C.taskStats(att.slice(0, 5), { minN: 20 }).every(r => !r.flags.length), true);
});

test('classView әр оқушыны және әлсіз дағдыларды береді', () => {
  const t = CONTENT.tasks.find(x => x.skill === 'qd.percent');
  const studs = [0, 1, 2].map(i => ({ id: 's' + i, name: 'S' + i, attempts: [{ task_id: t.id, correct: false, created_at: new Date(NOW - 5 * DAY).toISOString() }], opens: [] }));
  const cv = C.classView(studs, CONTENT, NOW);
  assert.equal(cv.rows.length, 3);
  assert.equal(cv.rows[0].idle, 5);
  assert.equal(cv.weak[0].id, 'qd.percent');
  assert.equal(cv.weak[0].low, 3);
});
