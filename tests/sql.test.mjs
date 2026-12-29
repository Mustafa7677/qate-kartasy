// Supabase схемасын PGlite-та (Postgres WASM) тексеру: RLS, серверлік BKT-ның core.js-пен бірдейлігі,
// мұғалім мен әдіскер RPC-лері және синтетикалық жүктеме.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import * as C from '../ait/lib/core.js';
import { CONTENT } from '../ait/content/index.js';

const R = new URL('../supabase/', import.meta.url);
const DAY = 86400000;
const T0 = Date.parse('2027-01-10T08:00:00Z');

async function makeDb() {
  const db = new PGlite();
  await db.exec(`
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table storage.buckets(id text primary key, name text, public boolean);
    create table storage.objects(id serial, bucket_id text, name text);
    create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
    create role authenticated; create role anon;
    grant usage on schema public to authenticated, anon;
    -- Supabase әдепкі құқықтары сияқты: жаңа кестелер мен функциялар authenticated-ке ашық
    alter default privileges in schema public grant all on tables to authenticated, anon;
    alter default privileges in schema public grant all on sequences to authenticated, anon;
    alter default privileges in schema public grant all on functions to authenticated, anon;`);
  const schema = fs.readFileSync(new URL('schema.sql', R), 'utf8')
    .replace(/create extension[^;]+;/g, '')
    .replace(/gen_random_bytes\(4\)/g, "decode(md5(random()::text), 'hex')");
  await db.exec(schema);
  const ait = fs.readFileSync(new URL('ait.sql', R), 'utf8');
  await db.exec(ait);
  await db.exec(ait); // қайта іске қосуға болады
  return db;
}
const uid = i => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
async function as(db, id, sql, params) {
  await db.exec(`reset role; select set_config('test.uid', '${id}', false); set role authenticated;`);
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role'); }
}
async function users(db, list) {
  for (const [id, role, name] of list) await db.query('insert into auth.users values ($1, $2, $3)', [id, id + '@x', { role, display_name: name }]);
}

// Детерминді синтетикалық сынып
function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
function synth(nStud, perStudent, seed = 7) {
  const r = rng(seed), events = [];
  for (let s = 0; s < nStud; s++) {
    const g = 0.3 + 0.6 * r();
    for (let k = 0; k < perStudent; k++) {
      const t = CONTENT.tasks[Math.floor(r() * CONTENT.tasks.length)];
      events.push({ s, kind: 'a', task: t, correct: r() < g, at: T0 + (k * 3 + s % 7) * 3600_000 });
    }
    const o = CONTENT.open[s % CONTENT.open.length];
    const scores = Object.fromEntries(o.rubric.map(c => [c.id, Math.min(c.max, Math.round(c.max * g))]));
    events.push({ s, kind: 'o', task: o, scores, at: T0 + (perStudent * 3 + 8) * 3600_000 + s * 1000 }); // жауаптар келу ретімен: триггер уақыт ретімен қолданады
  }
  return events;
}
async function load(db, events, curator) {
  for (const e of events) {
    if (e.kind === 'a') await db.query('insert into ait_attempts(student_id, task_id, skill, correct, guess, created_at) values ($1,$2,$3,$4,$5,$6)',
      [uid(100 + e.s), e.task.id, e.task.skill, e.correct, C.guessOf(e.task), new Date(e.at).toISOString()]);
    else await db.query('insert into ait_open(student_id, task_id, text, result, scores, skills, max_total, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8)',
      [uid(100 + e.s), e.task.id, 'x', {}, e.scores, e.task.skills, C.maxOf(e.task), new Date(e.at).toISOString()]);
  }
}
function coreStudents(events, n) {
  return Array.from({ length: n }, (_, s) => ({
    id: uid(100 + s), name: 'S' + String(s).padStart(3, '0'),
    attempts: events.filter(e => e.s === s && e.kind === 'a').map(e => ({ task_id: e.task.id, correct: e.correct, created_at: new Date(e.at).toISOString(), student_id: uid(100 + s) })),
    opens: events.filter(e => e.s === s && e.kind === 'o').map(e => ({ task_id: e.task.id, scores: e.scores, created_at: new Date(e.at).toISOString() })),
  }));
}

test('SQL: дағдылар тізімі core.js-пен бірдей', async () => {
  const db = await makeDb();
  const rows = (await db.query('select id, module from ait_skills_meta order by id')).rows;
  assert.deepEqual(rows, C.SKILLS.map(s => ({ id: s.id, module: s.module })).sort((a, b) => a.id.localeCompare(b.id)));
});

test('SQL: серверлік BKT core.js replay-мен бірдей, мұғалім түзетуі күйді қайта құрады', async () => {
  const db = await makeDb();
  const N = 12, curator = uid(1);
  await users(db, [[curator, 'curator', 'T'], ...Array.from({ length: N }, (_, s) => [uid(100 + s), 'student', 'S' + String(s).padStart(3, '0')])]);
  await db.query('update profiles set curator_id = $1 where role = $2', [curator, 'student']);
  const ev = synth(N, 25);
  await load(db, ev, curator);
  const studs = coreStudents(ev, N);
  for (const st of studs) {
    const core = C.replay(st.attempts, st.opens, CONTENT);
    const srv = (await db.query('select skill, p, n, ok, step, due from ait_skill where student_id = $1', [st.id])).rows;
    for (const r of srv) {
      const c = core.skills[r.skill];
      assert.ok(Math.abs(c.p - r.p) < 1e-9, `${st.id} ${r.skill} p ${c.p} vs ${r.p}`);
      assert.equal(c.n, r.n); assert.equal(c.ok, r.ok); assert.equal(c.step, r.step);
      assert.equal(c.due, +new Date(r.due), `${r.skill} due`);
    }
    assert.equal(srv.length, C.SKILLS.filter(s => core.skills[s.id].n > 0).length);
  }
  // ait_me бір оқушыға
  const me = (await as(db, studs[0].id, 'select ait_me() as m'))[0].m;
  const st0 = C.stateFromServer(me), core0 = C.replay(studs[0].attempts, studs[0].opens, CONTENT);
  for (const s of C.SKILLS) assert.ok(Math.abs(st0.skills[s.id].p - core0.skills[s.id].p) < 1e-9);
  assert.equal(Object.values(me.seen).reduce((a, b) => a + b, 0), studs[0].attempts.length + studs[0].opens.length);
  // мұғалім балды түзетеді → ait_skill қайта есептеледі
  const o = (await db.query('select id, task_id from ait_open where student_id = $1', [studs[0].id])).rows[0];
  const task = CONTENT.open.find(x => x.id === o.task_id);
  const zero = Object.fromEntries(task.rubric.map(c => [c.id, 0]));
  await as(db, curator, 'select ait_review($1, false, $2, null)', [o.id, zero]);
  studs[0].opens[0].teacher_scores = zero;
  const core1 = C.replay(studs[0].attempts, studs[0].opens, CONTENT);
  const after = (await db.query('select skill, p from ait_skill where student_id = $1', [studs[0].id])).rows;
  for (const r of after) assert.ok(Math.abs(core1.skills[r.skill].p - r.p) < 1e-9, 'after review ' + r.skill);
});

test('SQL: ait_class беттейді, іздейді және core.js classPage-пен сәйкес', async () => {
  const db = await makeDb();
  const N = 40, curator = uid(1), other = uid(2);
  await users(db, [[curator, 'curator', 'T'], [other, 'curator', 'T2'], ...Array.from({ length: N }, (_, s) => [uid(100 + s), 'student', 'S' + String(s).padStart(3, '0')])]);
  await db.query('update profiles set curator_id = $1 where role = $2', [curator, 'student']);
  const ev = synth(N, 20, 11);
  await load(db, ev, curator);
  const now = T0 + 30 * DAY;
  const core = C.classPage(coreStudents(ev, N), CONTENT, { lim: 10, now });
  const srv = (await as(db, curator, "select ait_class('', 0, 10) as c"))[0].c;
  assert.equal(srv.total, N);
  assert.equal(srv.rows.length, 10);
  assert.deepEqual(srv.rows.map(r => r.name), core.rows.map(r => r.name));
  assert.deepEqual(srv.rows.map(r => r.modules), core.rows.map(r => r.modules));
  assert.deepEqual(srv.rows.map(r => r.mastered), core.rows.map(r => r.mastered));
  assert.deepEqual(srv.weak, core.weak);
  const page2 = (await as(db, curator, "select ait_class('', 10, 10) as c"))[0].c;
  assert.deepEqual(page2.rows.map(r => r.name), C.classPage(coreStudents(ev, N), CONTENT, { off: 10, lim: 10, now }).rows.map(r => r.name));
  const found = (await as(db, curator, "select ait_class('S03', 0, 50) as c"))[0].c;
  assert.equal(found.total, 10);
  assert.equal((await as(db, other, "select ait_class('', 0, 50) as c"))[0].c.total, 0);
  await assert.rejects(as(db, uid(100), "select ait_class('', 0, 50)"));
  const q = (await as(db, curator, 'select ait_queue(30) as q'))[0].q;
  assert.equal(q.total, 0);
});

test('SQL: RLS — оқушы, мұғалім және әдіскер тек өзіне тиістіні көреді', async () => {
  const db = await makeDb();
  const T = uid(1), M = uid(3), A = uid(100), B = uid(101);
  await users(db, [[T, 'curator', 'T'], [M, 'student', 'M'], [A, 'student', 'A'], [B, 'student', 'B']]);
  await db.query("update profiles set role = 'methodist' where id = $1", [M]);
  await db.query('update profiles set curator_id = $1 where id = $2', [T, A]);
  await as(db, A, "insert into ait_attempts(student_id, task_id, skill, correct) values ($1, 'ct.claim.1', 'ct.claim', true)", [A]);
  await assert.rejects(as(db, A, "insert into ait_attempts(student_id, task_id, skill, correct) values ($1, 'ct.claim.1', 'ct.claim', true)", [B]));
  await assert.rejects(as(db, A, "insert into ait_attempts(student_id, task_id, skill, correct, guess) values ($1, 'ct.claim.1', 'ct.claim', true, 0.9)", [A]));
  await assert.rejects(as(db, A, "insert into ait_skill(student_id, skill, p) values ($1, 'ct.claim', 0.99)", [A]));
  await assert.rejects(as(db, A, "insert into ait_open(student_id, task_id, text, result, scores) values ($1, 'ct.open.1', 'x', '{}', '{}')", [A]));
  await as(db, B, "insert into ait_attempts(student_id, task_id, skill, correct) values ($1, 'qd.ai.1', 'qd.ai', false)", [B]);
  assert.equal((await as(db, T, 'select count(*)::int c from ait_skill'))[0].c, 1);
  assert.equal((await as(db, A, 'select count(*)::int c from ait_attempts'))[0].c, 1);
  assert.equal((await as(db, M, 'select count(*)::int c from ait_attempts'))[0].c, 2);
  await assert.rejects(as(db, T, 'select * from ait_bank_stats'));
  await assert.rejects(as(db, T, 'select ait_bank(false)'));
  await assert.rejects(as(db, A, "select ait_apply_closed($1, 'ct.claim', true, 0.25, now())", [A]));
});

test('SQL: ait_bank core.js taskStats-пен бірдей нәтиже береді', async () => {
  const db = await makeDb();
  const N = 30, M = uid(3);
  await users(db, [[M, 'student', 'M'], ...Array.from({ length: N }, (_, s) => [uid(100 + s), 'student', 'S' + s])]);
  await db.query("update profiles set role = 'methodist' where id = $1", [M]);
  const now = Date.now();
  const ev = synth(N, 40, 5).filter(e => e.kind === 'a').map(e => ({ ...e, at: now - 5 * DAY + (e.at - T0) / 50 }));
  await load(db, ev);
  const srv = C.bankFlags((await as(db, M, 'select ait_bank(true) as b'))[0].b);
  const core = C.taskStats(ev.map(e => ({ student_id: uid(100 + e.s), task_id: e.task.id, correct: e.correct })));
  const byId = Object.fromEntries(core.map(r => [r.id, r]));
  assert.equal(srv.length, core.length);
  for (const r of srv) {
    const c = byId[r.id];
    assert.equal(r.n, c.n, r.id); assert.equal(r.p, c.p, r.id);
    if (c.disc === null) assert.equal(r.disc, null); else assert.ok(Math.abs(r.disc - c.disc) <= 0.011, `${r.id} disc ${r.disc} vs ${c.disc}`);
    assert.deepEqual(r.flags, c.flags, r.id);
  }
});

test('SQL: диагностика ait_me-де қайтады, күй core.js-пен бірдей; ait_student тек өз мұғаліміне', async () => {
  const db = await makeDb();
  const T = uid(1), T2 = uid(2), A = uid(100), B = uid(101);
  await users(db, [[T, 'curator', 'T'], [T2, 'curator', 'T2'], [A, 'student', 'Аружан'], [B, 'student', 'Дамир']]);
  await db.query('update profiles set curator_id = $1 where id in ($2, $3)', [T, A, B]);
  const now = Date.now();
  const rows = [
    ...C.diagItems(CONTENT, 'A').map((t, i) => ({ t, ok: i % 2 === 0, at: now - 30 * DAY + i * 30000 })),
    ...CONTENT.tasks.slice(0, 6).map((t, i) => ({ t, ok: i !== 2, at: now - 3 * DAY + i * 60000 })),
    ...C.diagItems(CONTENT, 'B').map((t, i) => ({ t, ok: i % 4 !== 3, at: now - DAY + i * 30000 })),
  ];
  for (const r of rows) await as(db, A, 'insert into ait_attempts(student_id, task_id, skill, correct, guess, created_at) values ($1,$2,$3,$4,$5,$6)',
    [A, r.t.id, r.t.skill, r.ok, Math.round(C.guessOf(r.t) * 10000) / 10000, new Date(r.at).toISOString()]);
  const me = (await as(db, A, 'select ait_me() as m'))[0].m;
  assert.equal(me.diag.length, 40);
  assert.deepEqual(me.week, { n: 6, ok: 5 });                  // соңғы 7 күн: тек жаттығу, диагностика есепке кірмейді
  const rounds = C.diagRounds(me.diag, CONTENT);
  assert.equal(rounds.length, 2); assert.equal(rounds[0].score, 50); assert.equal(rounds[1].score, 75);
  assert.equal(C.diagGrowth(rounds).delta, 25);
  const core = C.replay(rows.map(r => ({ task_id: r.t.id, correct: r.ok, created_at: new Date(r.at).toISOString() })), [], CONTENT);
  const st = C.stateFromServer(me);
  for (const s of C.SKILLS) assert.ok(Math.abs(st.skills[s.id].p - core.skills[s.id].p) < 1e-4, s.id); // guess 4 таңбаға дейін дөңгелектенеді
  // мұғалім карточкасы
  const card = (await as(db, T, 'select ait_student($1) as s', [A]))[0].s;
  assert.equal(card.name, 'Аружан'); assert.equal(card.diag.length, 40);
  assert.deepEqual(card.skills, me.skills);
  await assert.rejects(as(db, T2, 'select ait_student($1)', [A]));       // басқа мұғалім
  await assert.rejects(as(db, B, 'select ait_student($1)', [A]));        // оқушы
  await assert.rejects(as(db, A, 'select ait_state($1)', [B]));          // ішкі функция жабық
});

test('SQL: мұғалім тапсырмасы — құқықтар, оқушыға көрінуі, прогресс core.js-пен бірдей; қателер тізімі', async () => {
  const db = await makeDb();
  const T = uid(1), T2 = uid(2), A = uid(100), B = uid(101), X = uid(102);
  await users(db, [[T, 'curator', 'T'], [T2, 'curator', 'T2'], [A, 'student', 'Аружан'], [B, 'student', 'Дамир'], [X, 'student', 'Бөтен']]);
  await db.query('update profiles set curator_id = $1 where id in ($2, $3)', [T, A, B]);
  await db.query('update profiles set curator_id = $1 where id = $2', [T2, X]);
  // тек мұғалім, тек өз атынан, тек бар дағдылар
  await assert.rejects(as(db, A, "insert into ait_assign(curator_id, title, skills, due) values ($1, 'x', '{ct.assume}', current_date)", [A]));
  await assert.rejects(as(db, T, "insert into ait_assign(curator_id, title, skills, due) values ($1, 'x', '{ct.assume}', current_date)", [T2]));
  await assert.rejects(as(db, T, "insert into ait_assign(curator_id, title, skills, due) values ($1, 'x', '{no.such}', current_date)", [T]));
  const created = new Date(Date.now() - 2 * DAY).toISOString();
  await as(db, T, "insert into ait_assign(curator_id, title, skills, due, created_at) values ($1, 'Болжам', '{ct.assume,qd.corr}', current_date + 3, $2)", [T, created]);
  await assert.rejects(as(db, T, "update ait_assign set title = 'y'"));
  const aid = (await db.query('select id from ait_assign')).rows[0].id;
  assert.equal((await as(db, A, 'select count(*)::int c from ait_assign'))[0].c, 1);
  assert.equal((await as(db, X, 'select count(*)::int c from ait_assign'))[0].c, 0);   // басқа мұғалімнің оқушысы
  // жауаптар
  const ev = [['ct.assume.1', -3 * DAY, true], ['ct.assume.1', -DAY, false], ['ct.assume.2', -DAY + 1000, true], ['qd.corr.1', -DAY + 2000, true],
    ['dA.qd.corr', -DAY + 3000, false], ['aw.link.1', -DAY + 4000, false], ['ct.assume.3', -DAY + 5000, true]];
  const rows = ev.map(([id, dt, ok]) => ({ task_id: id, skill: (CONTENT.tasks.find(t => t.id === id) || CONTENT.diag.find(t => t.id === id)).skill, correct: ok, created_at: new Date(Date.now() + dt).toISOString() }));
  for (const r of rows) await as(db, A, 'insert into ait_attempts(student_id, task_id, skill, correct, created_at) values ($1,$2,$3,$4,$5)', [A, r.task_id, r.skill, r.correct, r.created_at]);
  const me = (await as(db, A, 'select ait_me() as m'))[0].m;
  assert.equal(me.assign.length, 1);
  const a = { ...me.assign[0], created_at: created };
  assert.deepEqual(me.assign[0].counts, C.assignCounts(rows, a, CONTENT));
  assert.deepEqual(me.assign[0].counts, { 'ct.assume': 3, 'qd.corr': 1 });
  assert.deepEqual(me.wrong, C.wrongTasks(rows));
  assert.deepEqual(me.wrong, ['aw.link.1', 'ct.assume.1']);
  // мұғалімнің прогресі
  const pr = (await as(db, T, 'select ait_assign_progress($1) as p', [aid]))[0].p;
  assert.equal(pr.total, 2);
  assert.deepEqual(pr.rows.find(r => r.name === 'Аружан').counts, { 'ct.assume': 3, 'qd.corr': 1 });
  assert.deepEqual(pr.rows.find(r => r.name === 'Дамир').counts, { 'ct.assume': 0, 'qd.corr': 0 });
  await assert.rejects(as(db, T2, 'select ait_assign_progress($1)', [aid]));
  await assert.rejects(as(db, A, 'select ait_assign_progress($1)', [aid]));
  await assert.rejects(as(db, A, 'select ait_state2($1)', [B]));
  // мұғалім өз тапсырмасын жоя алады, басқасы жоя алмайды
  await as(db, T2, 'delete from ait_assign');
  assert.equal((await db.query('select count(*)::int c from ait_assign')).rows[0].c, 1);
  await as(db, T, 'delete from ait_assign');
  assert.equal((await db.query('select count(*)::int c from ait_assign')).rows[0].c, 0);
});

test('SQL: сынақ тест нәтижесі — оқушы өзіне ғана жазады, өз мұғалімі көреді; әлсіз дағдыларда әзірлеудегі модуль жоқ', async () => {
  const db = await makeDb();
  const T = uid(1), T2 = uid(2), A = uid(100), B = uid(101);
  await users(db, [[T, 'curator', 'T'], [T2, 'curator', 'T2'], [A, 'student', 'Аружан'], [B, 'student', 'Дамир']]);
  await db.query('update profiles set curator_id = $1 where id in ($2, $3)', [T, A, B]);
  const ins = "insert into ait_mock(student_id, n, ok, seconds, modules) values ($1, $2, $3, $4, $5)";
  await as(db, A, ins, [A, 24, 15, 1500, { ct: 67, aw: 50, rc: 67, qd: 67 }]);
  await assert.rejects(as(db, A, ins, [B, 24, 24, 10, {}]));        // басқаның атынан
  await assert.rejects(as(db, A, ins, [A, 24, 30, 10, {}]));        // ok > n
  await assert.rejects(as(db, T, ins, [A, 24, 20, 10, {}]));        // мұғалім жаза алмайды
  await assert.rejects(as(db, A, 'update ait_mock set ok = 24'));
  const me = (await as(db, A, 'select ait_me() as m'))[0].m;
  assert.equal(me.mocks.length, 1); assert.equal(me.mocks[0].ok, 15); assert.deepEqual(me.mocks[0].modules, { ct: 67, aw: 50, rc: 67, qd: 67 });
  assert.equal((await as(db, T, 'select ait_student($1) as s', [A]))[0].s.mocks.length, 1);
  assert.equal((await as(db, T, 'select count(*)::int c from ait_mock'))[0].c, 1);
  assert.equal((await as(db, T2, 'select count(*)::int c from ait_mock'))[0].c, 0);
  assert.equal((await as(db, B, 'select count(*)::int c from ait_mock'))[0].c, 0);
  // cr дағдыларында әлсіз нәтиже болса да, сынып тізіміне кірмейді
  for (const t of CONTENT.tasks.filter(x => x.skill.startsWith('cr.'))) await as(db, A, 'insert into ait_attempts(student_id, task_id, skill, correct) values ($1,$2,$3,false)', [A, t.id, t.skill]);
  await as(db, B, "insert into ait_attempts(student_id, task_id, skill, correct) values ($1,'qd.ai.1','qd.ai',false)", [B]);
  const weak = (await as(db, T, "select ait_class('', 0, 50) as c"))[0].c.weak;
  assert.ok(weak.length && weak.every(w => !w.id.startsWith('cr.')), JSON.stringify(weak));
});

test('Жүктеме: 600 оқушы, 36 мыңнан астам жауап — мұғалім беті мен әдіскер статистикасы', async () => {
  const db = await makeDb();
  const N = 600, PER = 60, curator = uid(1), M = uid(3);
  await users(db, [[curator, 'curator', 'T'], [M, 'student', 'M'], ...Array.from({ length: N }, (_, s) => [uid(100 + s), 'student', 'S' + String(s).padStart(4, '0')])]);
  await db.query("update profiles set role = 'methodist' where id = $1", [M]);
  await db.query('update profiles set curator_id = $1 where role = $2', [curator, 'student']);
  const r = rng(3), now = Date.now();
  const rows = [];
  for (let s = 0; s < N; s++) for (let k = 0; k < PER; k++) {
    const t = CONTENT.tasks[Math.floor(r() * CONTENT.tasks.length)];
    rows.push(`('${uid(100 + s)}','${t.id}','${t.skill}',${r() < 0.6},${C.guessOf(t).toFixed(4)},'${new Date(now - 20 * DAY + (s * PER + k) * 20_000).toISOString()}')`);
  }
  let t = performance.now();
  for (let i = 0; i < rows.length; i += 2000)
    await db.exec(`insert into ait_attempts(student_id, task_id, skill, correct, guess, created_at) values ${rows.slice(i, i + 2000).join(',')}`);
  const insertMs = performance.now() - t;
  t = performance.now();
  const page = (await as(db, curator, "select ait_class('', 0, 50) as c"))[0].c;
  const classMs = performance.now() - t;
  t = performance.now();
  const me = (await as(db, uid(150), 'select ait_me() as m'))[0].m;
  const meMs = performance.now() - t;
  t = performance.now();
  const bank = (await as(db, M, 'select ait_bank(true) as b'))[0].b;
  const bankMs = performance.now() - t;
  console.log(`# load: ${rows.length} attempts inserted in ${Math.round(insertMs)} ms (${Math.round(rows.length / insertMs * 1000)}/s with trigger); ait_class(600 students) ${Math.round(classMs)} ms; ait_me ${Math.round(meMs)} ms; ait_bank refresh ${Math.round(bankMs)} ms`);
  assert.equal(page.total, N);
  assert.equal(page.rows.length, 50);
  assert.equal(Object.keys(me.skills).length > 10, true);
  assert.equal(bank.length, CONTENT.tasks.length);
  // PGlite — бір ағынды WASM; нақты Postgres бұдан жылдам. Шек тек қатты баяулауды ұстау үшін.
  assert.ok(classMs < 5000 && meMs < 1000);
});


test('SQL: доработка бір рет, шеберлікке кірмейді, кезекте алғашқы нұсқамен; сыныптың өсімі core.js-пен бірдей', async () => {
  const db = await makeDb();
  const T = uid(1), T2 = uid(2);
  const S = Array.from({ length: 6 }, (_, i) => uid(100 + i));
  await users(db, [[T, 'curator', 'T'], [T2, 'curator', 'T2'], ...S.map((id, i) => [id, 'student', 'S' + i])]);
  await db.query(`update profiles set curator_id = $1 where id = any($2)`, [T, S]);
  // доработка
  const o = CONTENT.open[0], zero = Object.fromEntries(o.rubric.map(c => [c.id, 0])), full = Object.fromEntries(o.rubric.map(c => [c.id, c.max]));
  const ins = 'insert into ait_open(student_id, task_id, text, result, scores, skills, max_total, revision_of, review_status) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id';
  const id1 = (await db.query(ins, [S[0], o.id, 'бірінші', {}, zero, o.skills, C.maxOf(o), null, 'auto'])).rows[0].id;
  const before = (await db.query('select skill, p from ait_skill where student_id = $1 order by skill', [S[0]])).rows;
  await db.query(ins, [S[0], o.id, 'екінші', {}, full, o.skills, C.maxOf(o), id1, 'needs_review']);
  await assert.rejects(db.query(ins, [S[0], o.id, 'үшінші', {}, full, o.skills, C.maxOf(o), id1, 'auto']));
  assert.deepEqual((await db.query('select skill, p from ait_skill where student_id = $1 order by skill', [S[0]])).rows, before);
  await db.query('select ait_rebuild($1)', [S[0]]);
  assert.deepEqual((await db.query('select skill, p from ait_skill where student_id = $1 order by skill', [S[0]])).rows, before);
  const q = (await as(db, T, 'select ait_queue(30) as q'))[0].q;
  const row = q.rows.find(r => r.revision_of != null);
  assert.equal(row.prev_text, 'бірінші'); assert.deepEqual(row.prev_scores, zero);
  // сыныптың өсімі
  const A = C.diagItems(CONTENT, 'A'), B = C.diagItems(CONTENT, 'B'), T0 = Date.parse('2027-01-10T08:00:00Z');
  const r = (seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(11);
  const studs = S.map((id, i) => {
    const attempts = [];
    A.forEach((tk, j) => attempts.push({ task_id: tk.id, skill: tk.skill, correct: r() < 0.4, created_at: new Date(T0 + j * 1000).toISOString() }));
    if (i % 3) A.slice(0, 5).forEach((tk, j) => attempts.push({ task_id: tk.id, skill: tk.skill, correct: true, created_at: new Date(T0 + DAY + j * 1000).toISOString() }));
    const bs = i === 5 ? B.slice(2) : B;
    bs.forEach((tk, j) => attempts.push({ task_id: tk.id, skill: tk.skill, correct: r() < 0.7, created_at: new Date(T0 + 20 * DAY + j * 1000).toISOString() }));
    if (i % 2) bs.slice(0, 4).forEach((tk, j) => attempts.push({ task_id: tk.id, skill: tk.skill, correct: false, created_at: new Date(T0 + 21 * DAY + j * 1000).toISOString() }));
    const mocks = i === 4 ? [] : [0, 1, 2].slice(0, 2 + (i % 2)).map(k => {
      const modules = { ct: Math.round(100 * r()), aw: Math.round(100 * r()), rc: Math.round(100 * r()), qd: Math.round(100 * r()) };
      return { n: 24, ok: Math.floor(24 * r()), seconds: 1200, modules, created_at: new Date(T0 + (5 + 10 * k) * DAY).toISOString() };
    });
    return { id, attempts, mocks };
  });
  for (const s of studs) {
    for (const a of s.attempts) await db.query('insert into ait_attempts(student_id, task_id, skill, correct, created_at) values ($1,$2,$3,$4,$5)', [s.id, a.task_id, a.skill, a.correct, a.created_at]);
    for (const m of s.mocks) await db.query('insert into ait_mock(student_id, n, ok, seconds, modules, created_at) values ($1,$2,$3,$4,$5,$6)', [s.id, m.n, m.ok, m.seconds, m.modules, m.created_at]);
  }
  const g = (await as(db, T, 'select ait_class_growth($1, $2) as g', [A.length, B.length]))[0].g;
  const want = C.classGrowth(studs, CONTENT);
  assert.equal(want.diag.n, 5); assert.equal(want.mock.n, 5);
  assert.deepEqual(g, want);
  assert.deepEqual((await as(db, T2, 'select ait_class_growth($1, $2) as g', [A.length, B.length]))[0].g, {});
  await assert.rejects(as(db, S[0], 'select ait_class_growth()'));
});

test('SQL: әдіскердің мектеп есебі core.js schoolView-мен бірдей; ата-ана тек өз баласын көреді', async () => {
  const db = await makeDb();
  const T1 = uid(1), T2 = uid(2), M = uid(3), P = uid(4), P2 = uid(5);
  const S = Array.from({ length: 8 }, (_, i) => uid(100 + i));
  await users(db, [[T1, 'curator', 'Alpha'], [T2, 'curator', 'Beta'], [P, 'parent', 'P'], [P2, 'parent', 'P2'], ...S.map((id, i) => [id, 'student', 'S' + i])]);
  await db.query("insert into auth.users values ($1, $2, $3)", [M, 'm@x', { role: 'student', display_name: 'M' }]);
  await db.query("update profiles set role = 'methodist' where id = $1", [M]);
  await db.query('update profiles set curator_id = $1 where id = any($2)', [T1, S.slice(0, 5)]);
  await db.query('update profiles set curator_id = $1 where id = any($2)', [T2, S.slice(5)]);
  const ev = synth(8, 25, 5).map(e => ({ ...e, at: Date.now() - (e.s % 2 ? 12 : 1) * DAY + (e.at - T0) / 100 }));
  await load(db, ev, T1);
  const A = C.diagItems(CONTENT, 'A'), B = C.diagItems(CONTENT, 'B');
  const extra = {};
  for (const i of [0, 1, 5]) {
    const xs = [...A.map((tk, j) => ({ task_id: tk.id, skill: tk.skill, correct: (i + j) % 3 === 0, created_at: new Date(Date.now() - DAY / 4 + j * 1000).toISOString() })),  // триггер жазу ретімен қолданады: ev-тен кейін
                ...B.map((tk, j) => ({ task_id: tk.id, skill: tk.skill, correct: (i + j) % 2 === 0, created_at: new Date(Date.now() - DAY / 8 + j * 1000).toISOString() }))];
    for (const a of xs) await db.query('insert into ait_attempts(student_id, task_id, skill, correct, guess, created_at) values ($1,$2,$3,$4,$5,$6)', [S[i], a.task_id, a.skill, a.correct, C.guessOf(CONTENT.diag.find(t => t.id === a.task_id)), a.created_at]);
    extra[i] = xs;
  }
  const studs = coreStudents(ev, 8).map((s, i) => ({ ...s, attempts: [...s.attempts, ...(extra[i] || []).map(a => ({ ...a, student_id: s.id }))] }));
  const want = C.schoolView([{ id: T1, name: 'Alpha', students: studs.slice(0, 5) }, { id: T2, name: 'Beta', students: studs.slice(5) }], CONTENT);
  const got = (await as(db, M, 'select ait_school($1, $2) as s', [A.length, B.length]))[0].s;
  assert.deepEqual(got.rows.map(r => ({ ...r, id: undefined })), want.rows.map(r => ({ ...r, id: undefined })));
  assert.equal(got.students, 8); assert.equal(got.active, want.active); assert.deepEqual(got.weak, want.weak);
  assert.equal(got.rows[0].growth.diag.n, 2);
  await assert.rejects(as(db, T1, 'select ait_school()'));
  await assert.rejects(as(db, T1, 'select ait_growth_of($1, 20, 20)', [T2]));
  // ата-ана
  const code = (await db.query('select parent_code from profiles where id = $1', [S[2]])).rows[0].parent_code;
  assert.ok(code);
  assert.equal((await as(db, P, 'select link_parent($1) as n', [code]))[0].n, 'S2');
  const kids = (await as(db, P, 'select ait_children() as k'))[0].k;
  assert.deepEqual(kids, [{ id: S[2], name: 'S2' }]);
  const ch = (await as(db, P, 'select ait_child($1) as c', [S[2]]))[0].c;
  assert.equal(ch.name, 'S2'); assert.ok(ch.skills);
  await assert.rejects(as(db, P, 'select ait_child($1)', [S[3]]));
  await assert.rejects(as(db, P2, 'select ait_child($1)', [S[2]]));
  await assert.rejects(as(db, T1, 'select ait_child($1)', [S[2]]));
  assert.deepEqual((await as(db, P2, 'select ait_children() as k'))[0].k, []);
});

test('SQL: «кімге жазу» тізімі core.js attention-пен бірдей және тек өз оқушылары', async () => {
  const db = await makeDb();
  const T = uid(1), T2 = uid(2);
  const S = Array.from({ length: 6 }, (_, i) => uid(100 + i));
  await users(db, [[T, 'curator', 'T'], [T2, 'curator', 'T2'], ...S.map((id, i) => [id, 'student', 'S' + i])]);
  await db.query('update profiles set curator_id = $1 where id = any($2)', [T, S]);
  const now = Date.now(), H = 3600000;
  const pool = sk => CONTENT.tasks.filter(t => t.skill === sk);
  const plan = [
    [...pool('ct.assume').slice(0, 3).map((t, i) => [t, now - 30 * H + i * 1000, true])],                        // бәрі жақсы
    [[pool('ct.claim')[0], now - 6 * 24 * H - 5 * H, true]],                                                      // 6 күн
    [],                                                                                                            // бастамаған
    [...pool('qd.corr'), ...pool('qd.corr')].slice(0, 6).map((t, i) => [t, now - 30 * H + i * 1000, false]),      // тұрып қалған
    [[pool('ct.assume')[0], now - 30 * H, true], [pool('rc.source')[0], now - 30 * H + 1000, true]],              // тапсырма ішінара
    [[pool('aw.thesis')[0], now - 10 * 24 * H - 5 * H, false]],                                                   // 10 күн
  ];
  for (let i = 0; i < S.length; i++) for (const [tk, t, ok] of plan[i])
    await db.query('insert into ait_attempts(student_id, task_id, skill, correct, guess, created_at) values ($1,$2,$3,$4,$5,$6)', [S[i], tk.id, tk.skill, ok, C.guessOf(tk), new Date(t).toISOString()]);
  const due = new Date(now + 24 * H).toISOString().slice(0, 10);
  const created = new Date(now - 3 * 24 * H).toISOString();
  const aid = (await as(db, T, 'insert into ait_assign(curator_id, title, skills, due, created_at) values ($1, $2, $3, $4, $5) returning id', [T, 'Болжам', ['ct.assume'], due, created]))[0].id;
  await as(db, T, 'insert into ait_assign(curator_id, title, skills, due, created_at) values ($1, $2, $3, $4, $5)', [T, 'Кейін', ['qd.corr'], new Date(now + 20 * 24 * H).toISOString().slice(0, 10), created]);
  // жеке тапсырма: S0-ге ғана (басқа мұғалімнің оқушысына беруге болмайды)
  const due2 = new Date(now + 2 * 24 * H).toISOString().slice(0, 10);
  const pid = (await as(db, T, 'insert into ait_assign(curator_id, title, skills, due, created_at, student_id) values ($1, $2, $3, $4, $5, $6) returning id', [T, 'Жеке', ['qd.stats'], due2, created, S[0]]))[0].id;
  await db.query("insert into auth.users values ($1, 'z@x', $2)", [uid(99), { role: 'student', display_name: 'Z' }]);
  await assert.rejects(as(db, T, 'insert into ait_assign(curator_id, title, skills, due, student_id) values ($1, $2, $3, $4, $5)', [T, 'X', ['qd.stats'], due2, uid(99)]));
  assert.equal((await as(db, S[0], 'select count(*)::int c from ait_assign where id = $1', [pid]))[0].c, 1);
  assert.equal((await as(db, S[1], 'select count(*)::int c from ait_assign where id = $1', [pid]))[0].c, 0);
  assert.equal((await as(db, S[1], 'select ait_me() as m'))[0].m.assign.length, 2);   // сыныптың екі тапсырмасы
  assert.equal((await as(db, S[0], 'select ait_me() as m'))[0].m.assign.length, 3);   // және жеке тапсырма
  assert.deepEqual((await as(db, T, 'select ait_assign_progress($1) as p', [pid]))[0].p.rows.map(r => r.id), [S[0]]);
  const got = (await as(db, T, 'select ait_attention(7) as a'))[0].a;
  const studs = S.map((id, i) => ({ id, name: 'S' + i, attempts: plan[i].map(([tk, t, ok]) => ({ task_id: tk.id, skill: tk.skill, correct: ok, created_at: new Date(t).toISOString() })) }));
  const want = C.attention(studs, [{ id: aid, title: 'Болжам', skills: ['ct.assume'], due, created_at: created },
    { id: pid, title: 'Жеке', skills: ['qd.stats'], due: due2, created_at: created, student_id: S[0] }], CONTENT, { now: Date.now() });
  assert.equal(want.total, 6);
  assert.equal(want.rows.find(r => r.id === S[0]).reasons[0].title, 'Жеке');
  assert.deepEqual(got, want);
  assert.deepEqual((await as(db, T2, 'select ait_attention(7) as a'))[0].a, { total: 0, rows: [] });
  await assert.rejects(as(db, S[0], 'select ait_attention(7)'));
});

test('SQL: қатені тексеру core.js fixChecks/fixSummary-мен бірдей, тек өз оқушылары', async () => {
  const db = await makeDb();
  const T = uid(1), T2 = uid(2);
  const S = Array.from({ length: 6 }, (_, i) => uid(200 + i));
  await users(db, [[T, 'curator', 'T'], [T2, 'curator', 'T2'], ...S.map((id, i) => [id, 'student', 'S' + i])]);
  await db.query('update profiles set curator_id = $1 where id = any($2)', [T, S]);
  const now = Date.now(), H = 3600000;
  let x = 7; const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const skills = ['ct.assume', 'qd.corr', 'rc.source'];
  const studs = [];
  for (let i = 0; i < S.length; i++) {
    const attempts = [];
    for (let k = 0; k < 34; k++) {
      const sk = skills[Math.floor(rnd() * skills.length)], pool = CONTENT.tasks.filter(t => t.skill === sk);
      const tk = pool[Math.floor(rnd() * pool.length)];
      const t = now - 26 * 24 * H + k * 18 * H + i * 1000;
      attempts.push({ task_id: tk.id, skill: tk.skill, correct: rnd() < 0.55 + i * 0.05, created_at: new Date(t).toISOString(), guess: C.guessOf(tk) });
    }
    if (i === 0) { const d = CONTENT.diag[0]; attempts.push({ task_id: d.id, skill: d.skill, correct: false, created_at: new Date(now - 20 * 24 * H).toISOString(), guess: 0.25 }); }
    attempts.sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (const a of attempts) await db.query('insert into ait_attempts(student_id, task_id, skill, correct, guess, created_at) values ($1,$2,$3,$4,$5,$6)', [S[i], a.task_id, a.skill, a.correct, a.guess, a.created_at]);
    studs.push({ id: S[i], name: 'S' + i, attempts });
  }
  const at = new Date(now).toISOString();
  for (const s of studs) {
    await db.exec('reset role');
    const got = (await db.query('select public.ait_fix_checks($1, $2) f', [s.id, at])).rows[0].f;
    assert.deepEqual(got, C.fixChecks(s.attempts, CONTENT, { now }), s.name);
  }
  const want = C.fixSummary(studs, CONTENT, { now: Date.now() });
  assert.ok(want.fixed + want.again > 0 && want.total > 0, 'scenario covers fixed and again');
  assert.deepEqual((await as(db, T, 'select ait_fixes(7) as f'))[0].f, want);
  const me = (await as(db, S[1], 'select ait_me() as m'))[0].m;
  assert.deepEqual(me.fix, C.fixChecks(studs[1].attempts, CONTENT, { now: Date.now() }));
  assert.deepEqual((await as(db, T2, 'select ait_fixes(7) as f'))[0].f, { fixed: 0, again: 0, open: 0, due: 0, total: 0, rows: [] });
  assert.deepEqual((await as(db, T, 'select ait_student($1) as s', [S[2]]))[0].s.fix, C.fixChecks(studs[2].attempts, CONTENT, { now: Date.now() }));
  await assert.rejects(as(db, T2, 'select ait_student($1)', [S[2]]));
  await assert.rejects(as(db, S[0], 'select ait_fixes(7)'));
  await assert.rejects(as(db, S[0], 'select ait_fix_checks($1)', [S[1]]));
});
