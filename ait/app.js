import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import {
  tr, MODULES, SKILLS, SKILL, scoreClosed, missNotes, initState, applyClosed, applyOpen, markRead, unlocked, dueSkills,
  buildSession, profile, mastered, streak, replay, sanitizeOpenResult, words, demoCheckOpen, fractionOf, maxOf,
  aiAgreement, reviewQueue, taskStats, classPage, stateFromServer, bankFlags, guessOf,
  isDiag, diagItems, diagRounds, diagNext, diagGrowth, weekReport, reportText,
  assignProgress, assignCounts, assignSession, assignClass, wrongTasks, ASSIGN_N,
  MOCK, mockItems, mockResult, classGrowth, schoolView, attention, attentionText, copyScore, COPY_FLAG, toCSV,
  FIX, fixChecks, fixItems, fixSummary,
} from './lib/core.js';
import { CONTENT } from './content/index.js';
import { lessonPlan } from './lib/plan.js';
import { auditBank, MIN_PER_SKILL } from './lib/audit.js';
import { UI } from './i18n.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
const DEMO = !SUPABASE_URL || !SUPABASE_ANON_KEY;
const DAY = 86400000;
const TASK = Object.fromEntries([...CONTENT.tasks, ...CONTENT.diag].map(t => [t.id, t]));
const OPEN = Object.fromEntries(CONTENT.open.map(o => [o.id, o]));
const LESSON = Object.fromEntries(CONTENT.lessons.map(l => [l.skill, l]));

let lang = localStorage.getItem('ait.lang') || ((navigator.language || '').toLowerCase().startsWith('ru') ? 'ru' : 'kk');
const t = k => UI[lang][k] ?? UI.kk[k] ?? k;
const L = o => tr(o, lang);
const pct = p => Math.round(100 * p);
const colOf = v => v >= .85 ? 'var(--c2)' : v >= .5 ? 'var(--c3)' : v >= .3 ? '#f0a04b' : 'var(--c4)';

/* ======================================================================
   Backend: real (Supabase) or demo (browser + synthetic class)
   ====================================================================== */
async function makeReal() {
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2.49.1');
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  const fnErr = async e => { let m = e.message; try { m = (await e.context.json()).error || m; } catch {} return new Error(m); };
  return {
    async session() { return (await sb.auth.getSession()).data.session; },
    async signUp({ email, password, role, name }) {
      const r = await sb.auth.signUp({ email, password, options: { data: { role, display_name: name } } });
      if (r.error) throw new Error(r.error.message);
      return r.data.session ? 'ok' : 'confirm';
    },
    async signIn({ email, password }) { must(await sb.auth.signInWithPassword({ email, password })); },
    async signOut() { await sb.auth.signOut(); },
    async profile() { const u = (await sb.auth.getUser()).data.user; return must(await sb.from('profiles').select('*').eq('id', u.id).single()); },
    async joinCurator(code) { return must(await sb.rpc('join_curator', { code })); },
    // Оқушы: бүкіл тарих емес, серверде есептелген күй (ait_me)
    async mine() {
      const m = must(await sb.rpc('ait_me'));
      return { state: stateFromServer(m), opens: (m.opens || []).slice().reverse(), diag: m.diag || [], assign: m.assign || [], wrong: m.wrong || [], mocks: m.mocks || [], fix: m.fix || { open: [], closed: [] } };
    },
    async saveMock(me, r) { must(await sb.from('ait_mock').insert({ student_id: me.id, n: r.n, ok: r.ok, seconds: r.seconds, modules: r.modules })); },
    // Мұғалімнің тапсырмалары
    async assignList() { return must(await sb.from('ait_assign').select('*').order('due', { ascending: false }).limit(50)); },
    async assignCreate(me, a) { must(await sb.from('ait_assign').insert({ curator_id: me.id, title: a.title, skills: a.skills, due: a.due, student_id: a.student_id || null })); },
    async assignProgress(id) { return must(await sb.rpc('ait_assign_progress', { aid: id })); },
    // Мұғалім: өз оқушысының карточкасы
    async student(id) {
      const m = must(await sb.rpc('ait_student', { sid: id }));
      return { name: m.name, state: stateFromServer(m), opens: m.opens || [], diag: m.diag || [], mocks: m.mocks || [], fix: m.fix || null };
    },
    // Ата-ана: байланысқан балалар және баланың карточкасы
    async children() { return must(await sb.rpc('ait_children')) || []; },
    async linkParent(code) { return must(await sb.rpc('link_parent', { code })); },
    async child(id) {
      const m = must(await sb.rpc('ait_child', { sid: id }));
      return { name: m.name, state: stateFromServer(m), opens: m.opens || [], diag: m.diag || [], mocks: m.mocks || [], fix: m.fix || null };
    },
    // Әдіскер: мектеп есебі
    async school() { return must(await sb.rpc('ait_school', { na: diagItems(CONTENT, 'A').length, nb: diagItems(CONTENT, 'B').length })); },
    // Жауаптар алдымен телефонда сақталады, интернет болғанда жіберіледі
    async saveAttempt(me, task, answer, correct) {
      const key = 'ait.outbox.' + me.id;
      const box = JSON.parse(localStorage.getItem(key) || '[]');
      box.push({ student_id: me.id, task_id: task.id, skill: task.skill, answer, correct, guess: Math.round(guessOf(task) * 10000) / 10000, created_at: new Date().toISOString() });
      localStorage.setItem(key, JSON.stringify(box.slice(-500)));
      return this.flush(me);
    },
    async flush(me) {
      const key = 'ait.outbox.' + me.id;
      const box = JSON.parse(localStorage.getItem(key) || '[]');
      if (!box.length || navigator.onLine === false) return;
      const r = await sb.from('ait_attempts').insert(box);
      if (r.error) throw new Error(r.error.message);
      const rest = JSON.parse(localStorage.getItem(key) || '[]').slice(box.length);
      localStorage.setItem(key, JSON.stringify(rest));
    },
    async checkOpen(task, text, revisionOf = null) {
      const r = await sb.functions.invoke('check-open-answer', { body: { task_id: task.id, text, lang, ...(revisionOf != null ? { revision_of: revisionOf } : {}) } });
      if (r.error) throw await fnErr(r.error);
      return r.data;
    },
    async klass(q, off, lim) { return must(await sb.rpc('ait_class', { q, off, lim })); },
    async attention() { return must(await sb.rpc('ait_attention', { lim: 7 })); },
    async fixes() { return must(await sb.rpc('ait_fixes', { lim: 7 })); },
    async growth() { return must(await sb.rpc('ait_class_growth', { na: diagItems(CONTENT, 'A').length, nb: diagItems(CONTENT, 'B').length })) || {}; },
    async queue(lim) { return must(await sb.rpc('ait_queue', { lim })); },
    async reviewed() { return must(await sb.rpc('ait_reviewed', { lim: 500 })); },
    async review(id, ok, scores, note) { must(await sb.rpc('ait_review', { open_id: id, ok, marks: ok ? null : scores, note })); },
    async bank(refresh) { return bankFlags(must(await sb.rpc('ait_bank', { refresh: !!refresh }))); },
  };
}

// Детерминді кездейсоқ сандар: синтетикалық сынып әр ашқанда бірдей болады.
function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

const SAMPLE = {
  'ct.open.1': 'Әкімдік Лондонда шара жұмыс істеді, сондықтан бізде де жұмыс істейді деп ойлайды. Бірақ біздің қалада метро аз, автобус толы. Егер қоғамдық көлік жеткіліксіз болса, адамдар ақы төлеп, бәрібір көлікпен жүре береді.',
  'aw.open.2': 'Ауыл жастары қалаға жұмыс іздеп көшеді. Ауылда жалақысы жақсы жұмыс аз. Сондықтан ауылда тек егде адамдар қалады.',
  'qd.open.2': 'Хан Тәңірі 8000 метр емес, шамамен 7000 метр. Мен мұны энциклопедиядан тексерер едім. AI сенімді жазғанымен, сандарды әрқашан тексеру керек.',
  'rc.open.2': 'Кітап оқитындардың балы 7,2, оқымайтындардікі 6,1, айырма 1,1 балл. Бірақ бұл кітап оқу себеп екенін дәлелдемейді, мүмкін олар жалпы көп оқиды.',
  'aw.open.1': 'Менің ойымша, үй тапсырмасын толық алып тастау керек емес, бірақ азайту керек. Себебі оқушылар шаршайды. Мысалы, біздің сыныпта күніне 3 сағат кетеді. Кейбіреулер үй тапсырмасы білімді бекітеді дейді. Алайда аз, бірақ мақсатты тапсырма да жеткілікті. Қорыта айтқанда, сапасы маңызды.',
};

const demoName = role => ({ student: { kk: 'Сіз (демо оқушы)', ru: 'Вы (демо-ученик)' }, curator: { kk: 'Демо мұғалім', ru: 'Демо-учитель' }, methodist: { kk: 'Демо әдіскер', ru: 'Демо-методист' }, parent: { kk: 'Демо ата-ана', ru: 'Демо-родитель' } })[role]?.[lang] || '';

function makeDemo() {
  const KEY = 'ait.demo.v1';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { attempts: [], opens: [] }; } catch { return { attempts: [], opens: [] }; } };
  const save = d => localStorage.setItem(KEY, JSON.stringify(d));
  const users = {
    student: { id: 'me', role: 'student', display_name: lang === 'ru' ? 'Вы (демо-ученик)' : 'Сіз (демо оқушы)' },
    curator: { id: 'c0', role: 'curator', display_name: lang === 'ru' ? 'Демо-учитель' : 'Демо мұғалім', join_code: 'DEMO42' },
    methodist: { id: 'm0', role: 'methodist', display_name: lang === 'ru' ? 'Демо-методист' : 'Демо әдіскер' },
    parent: { id: 'p0', role: 'parent', display_name: lang === 'ru' ? 'Демо-родитель' : 'Демо ата-ана' },
  };
  // 30 синтетикалық оқушы: әр модульге өз қабілеті бар.
  const names = ['Әлібек', 'Аружан', 'Дамир', 'Мадина', 'Ерасыл', 'Айгерім', 'Нұрсұлтан', 'Томирис', 'Ақжол', 'Дильназ', 'Санжар', 'Жансая', 'Арсен', 'Камила', 'Бекзат', 'Аяулым', 'Темірлан', 'Әсел', 'Алихан', 'Зере', 'Ислам', 'Мөлдір', 'Абылай', 'Інжу', 'Ерлан', 'Аида', 'Рамазан', 'Балжан', 'Мирас', 'Назерке'];
  const r = rng(20270101), now = Date.now();
  const syn = names.map((n, i) => {
    const g = 0.3 + 0.6 * r(); const ab = Object.fromEntries(MODULES.map(m => [m.id, Math.min(.95, Math.max(.2, g + 0.3 * (r() - 0.5)))]));
    const attempts = [], opens = [];
    const k = 40 + Math.floor(r() * 40);
    for (let j = 0; j < k; j++) {
      const tk = CONTENT.tasks[Math.floor(r() * CONTENT.tasks.length)];
      let pOk = ab[SKILL[tk.skill].module] * (0.75 + 0.5 * (j / k));
      if (tk.id === 'ct.assume.3') pOk *= 0.2;                               // әдейі тым қиын
      if (tk.id === 'qd.percent.3') pOk = 1.1 - ab.qd;                       // әдейі «кілтті тексер»: әлсіздер жиі дұрыс
      if (tk.id === 'qd.safe.1') pOk = 0.99;                                 // әдейі тым оңай
      attempts.push({ student_id: 's' + i, task_id: tk.id, correct: r() < Math.min(.99, pOk), created_at: new Date(now - (k - j) * DAY / 2 - r() * DAY * (i % 6)).toISOString() });
    }
    // Кіріс диагностика (A) ~30 күн бұрын, үштен екісінде бақылау (B) кеше: жаттығудан кейінгі өсім.
    const diagAt = (form, daysAgo, k, plus = 0) => diagItems(CONTENT, form).forEach((tk, q) => attempts.push({ student_id: 's' + i, task_id: tk.id, skill: tk.skill,
      correct: r() < Math.min(.97, ab[SKILL[tk.skill].module] * k + plus), created_at: new Date(now - daysAgo * DAY + q * 40000).toISOString() }));
    // Мұғалімнің демо тапсырмасы (5 күн бұрын берілген): көп оқушы оны ішінара не толық орындаған.
    for (const sk of ['ct.assume', 'qd.corr']) {
      const m = Math.min(4, Math.floor(r() * 6));
      const pool = CONTENT.tasks.filter(x => x.skill === sk);
      for (let q = 0; q < m; q++) attempts.push({ student_id: 's' + i, task_id: pool[q % pool.length].id, skill: sk,
        correct: r() < ab[SKILL[sk].module], created_at: new Date(now - r() * 4 * DAY).toISOString() });
    }
    diagAt('A', 30 + (i % 4), 0.8);
    if (i % 3) diagAt('B', 1 + (i % 2), 1.0, 0.2);
    for (let j = 0; j < 2; j++) {
      const o = CONTENT.open[Math.floor(r() * CONTENT.open.length)];
      const ai = Object.fromEntries(o.rubric.map(c => [c.id, Math.min(c.max, Math.round(c.max * ab[o.module] * (0.6 + 0.8 * r())))]));
      const roll = r();
      const status = roll < .3 ? 'needs_review' : roll < .75 ? 'confirmed' : roll < .9 ? 'corrected' : 'auto';
      const teacher = status === 'corrected' ? Object.fromEntries(o.rubric.map(c => [c.id, Math.max(0, Math.min(c.max, ai[c.id] + (r() < .5 ? -1 : r() < .5 ? 1 : 0)))])) : null;
      opens.push({ id: 'o' + i + j, student_id: 's' + i, name: n, task_id: o.id, text: SAMPLE[o.id] || (lang === 'ru' ? '(синтетический ответ)' : '(синтетикалық жауап)'),
        scores: ai, teacher_scores: teacher, review_status: status, confidence: r() < .3 ? 'low' : 'medium',
        result: { summary: '', criteria: o.rubric.map(c => ({ id: c.id, score: ai[c.id], max: c.max, feedback: '' })) }, created_at: new Date(now - r() * 6 * DAY).toISOString() });
    }
    // Синтетикалық сынақ тесттер: 20 күн және 3 күн бұрын
    const mocks = [20, 3].map((daysAgo, q) => {
      const mods = Object.fromEntries(MODULES.filter(m => !m.draft).map(m => [m.id, Math.round(100 * Math.min(1, Math.max(0, ab[m.id] * (0.85 + 0.2 * q) + 0.1 * (r() - 0.5))) / (100 / 6)) * (100 / 6)]));
      const okN = Object.values(mods).reduce((a, v) => a + Math.round(v * 6 / 100), 0);
      return { n: 24, ok: okN, seconds: 1200 + Math.floor(r() * 500), modules: Object.fromEntries(Object.entries(mods).map(([k, v]) => [k, Math.round(v)])), created_at: new Date(now - daysAgo * DAY).toISOString() };
    });
    return { id: 's' + i, name: n + ' ' + 'ABDEKMNST'[i % 9] + '.', attempts, opens, mocks };
  });
  // Мұғалімнің тапсырмалары: демо мұғалім жасайды, демо оқушы сол браузерде көреді.
  const AKEY = 'ait.demo.assign.v1';
  const seedAssign = () => [{ id: 'a0', title: lang === 'ru' ? 'Допущения и причины' : 'Болжам мен себеп', skills: ['ct.assume', 'qd.corr'],
    due: new Date(now + 2 * DAY).toISOString().slice(0, 10), created_at: new Date(now - 5 * DAY).toISOString() }];
  const loadA = () => { try { return JSON.parse(localStorage.getItem(AKEY)) || seedAssign(); } catch { return seedAssign(); } };
  const saveA = xs => localStorage.setItem(AKEY, JSON.stringify(xs));
  const MKEY = 'ait.demo.mocks.v1';
  const loadM = () => { try { return JSON.parse(localStorage.getItem(MKEY)) || []; } catch { return []; } };
  const weekOf = atts => { const xs = atts.filter(a => !isDiag(a.task_id) && +new Date(a.created_at) > Date.now() - 7 * DAY); return { n: xs.length, ok: xs.filter(a => a.correct).length }; };
  const stateOf = (atts, opens) => { const st = replay(atts, opens, CONTENT); st.week = weekOf(atts); return st; };
  const allOpens = () => [...load().opens.map(o => ({ ...o, name: demoName('student') })), ...syn.flatMap(s => s.opens)].sort((a, b) => b.created_at.localeCompare(a.created_at));
  let current = null;
  return {
    demo: true,
    async session() { return current ? { user: current } : null; },
    async signUp() { throw new Error('demo'); },
    async signIn({ role }) { current = users[role]; },
    async signOut() { current = null; },
    async profile() { return current && { ...current, display_name: demoName(current.role) }; },
    async joinCurator() { return demoName('curator'); },
    async mine() {
      const d = load();
      const today = new Date().toISOString().slice(0, 10);
      const assign = loadA().filter(a => (!a.student_id || a.student_id === 'me') && (a.due >= new Date(Date.now() - 7 * DAY).toISOString().slice(0, 10) || a.due >= today))
        .map(a => ({ ...a, counts: assignCounts(d.attempts, a, CONTENT) }));
      return { state: stateOf(d.attempts, d.opens), opens: d.opens.slice(), diag: d.attempts.filter(a => isDiag(a.task_id)), assign, wrong: wrongTasks(d.attempts), mocks: loadM(), fix: fixChecks(d.attempts, CONTENT) };
    },
    async saveMock(me, r) { localStorage.setItem(MKEY, JSON.stringify([...loadM(), { n: r.n, ok: r.ok, seconds: r.seconds, modules: r.modules, created_at: new Date().toISOString() }].slice(-20))); },
    async assignList() { return loadA().slice().sort((a, b) => b.due.localeCompare(a.due)); },
    async assignCreate(me, a) { saveA([{ ...a, id: 'a' + Date.now(), created_at: new Date().toISOString() }, ...loadA()]); },
    async assignProgress(id) {
      const a = loadA().find(x => x.id === id);
      const mine = load();
      return assignClass([{ id: 'me', name: demoName('student'), attempts: mine.attempts }, ...syn], a, CONTENT);
    },
    async children() { return [{ id: syn[6].id, name: syn[6].name }]; },
    async linkParent() { return syn[6].name; },
    async child(id) { return this.student(id); },
    async school() {
      const mine = load();
      // Демо мектеп: үш синтетикалық сынып (мұғалімдердің аты ойдан шығарылған)
      const classes = [
        { id: 'c0', name: demoName('curator'), students: [{ attempts: mine.attempts, opens: mine.opens, mocks: loadM() }, ...syn.slice(0, 10)] },
        { id: 'c1', name: lang === 'ru' ? 'Демо-учитель 2' : 'Демо мұғалім 2', students: syn.slice(10, 20) },
        { id: 'c2', name: lang === 'ru' ? 'Демо-учитель 3' : 'Демо мұғалім 3', students: syn.slice(20) },
      ];
      return schoolView(classes, CONTENT);
    },
    async student(id) {
      if (id === 'me') { const d = load(); return { name: demoName('student'), state: stateOf(d.attempts, d.opens), opens: d.opens.slice(), diag: d.attempts.filter(a => isDiag(a.task_id)), mocks: loadM(), fix: fixChecks(d.attempts, CONTENT) }; }
      const s = syn.find(x => x.id === id);
      return { name: s.name, state: stateOf(s.attempts, s.opens), opens: s.opens, diag: s.attempts.filter(a => isDiag(a.task_id)), mocks: s.mocks, fix: fixChecks(s.attempts, CONTENT) };
    },
    async saveAttempt(me, task, answer, correct) { const d = load(); d.attempts.push({ task_id: task.id, skill: task.skill, correct, created_at: new Date().toISOString() }); save(d); },
    async flush() {},
    async checkOpen(task, text, revisionOf = null) {
      await new Promise(res => setTimeout(res, 700));
      const d = load();
      if (revisionOf != null) {
        const prev = d.opens.find(o => o.id === revisionOf);
        if (!prev || prev.task_id !== task.id || prev.revision_of) throw new Error(lang === 'ru' ? 'Нельзя доработать этот ответ' : 'Бұл жауапты жақсартуға болмайды');
        if (d.opens.some(o => o.revision_of === revisionOf)) throw new Error(lang === 'ru' ? 'Этот ответ уже доработан' : 'Бұл жауап жақсартылып қойған');
      }
      const res = demoCheckOpen(task, text, lang);
      res.copy = copyScore(text, task);
      const row = { id: 'me' + Date.now(), student_id: 'me', task_id: task.id, text, result: res, scores: Object.fromEntries(res.criteria.map(c => [c.id, c.score])),
        teacher_scores: null, confidence: res.confidence, review_status: 'needs_review', created_at: new Date().toISOString(), revision_of: revisionOf };
      d.opens.push(row); save(d); return row;
    },
    async klass(q, off, lim) {
      const mine = load();
      const students = [{ id: 'me', name: demoName('student'), attempts: mine.attempts, opens: mine.opens }, ...syn];
      return classPage(students, CONTENT, { q, off, lim });
    },
    async attention() {
      const mine = load();
      // Демода өзіңізді (демо оқушыны) тізімге қоспаймыз: сынып синтетикалық
      return attention(syn, loadA(), CONTENT);
    },
    async fixes() { return fixSummary(syn, CONTENT); },
    async growth() {
      const mine = load();
      return classGrowth([{ attempts: mine.attempts, mocks: loadM() }, ...syn], CONTENT);
    },
    async queue(lim) {
      const os = allOpens(), byId = Object.fromEntries(os.map(o => [o.id, o]));
      const all = reviewQueue(os).map(o => o.revision_of && byId[o.revision_of] ? { ...o, prev_text: byId[o.revision_of].text, prev_scores: byId[o.revision_of].scores } : o);
      return { total: all.length, rows: all.slice(0, lim) };
    },
    async reviewed() { return allOpens().filter(o => o.review_status === 'confirmed' || o.review_status === 'corrected'); },
    async review(id, ok, scores, note) {
      const d = load(); const mineRow = d.opens.find(o => o.id === id);
      const row = mineRow || syn.flatMap(s => s.opens).find(o => o.id === id);
      Object.assign(row, { review_status: ok ? 'confirmed' : 'corrected', teacher_scores: ok ? null : scores, review_note: note });
      if (mineRow) save(d);
    },
    async bank() { return taskStats([...syn.flatMap(s => s.attempts), ...load().attempts.map(a => ({ ...a, student_id: 'me' }))]); },
  };
}

let api, me, state, hist;
const readKey = () => 'ait.read.' + (me?.id || 'x');
async function loadMine() {
  const m = await api.mine(me);
  state = m.state; hist = { opens: m.opens, diag: m.diag || [], assign: m.assign || [], wrong: m.wrong || [], mocks: m.mocks || [], fix: m.fix || { open: [], closed: [] } };
  for (const id of JSON.parse(localStorage.getItem(readKey()) || '[]')) markRead(state, id);
  api.flush(me).catch(() => {});
}
function rememberRead(skill) {
  const xs = new Set(JSON.parse(localStorage.getItem(readKey()) || '[]')); xs.add(skill);
  localStorage.setItem(readKey(), JSON.stringify([...xs])); markRead(state, skill);
}

/* ======================================================================
   Shell
   ====================================================================== */
function header() {
  $('#title').textContent = t('title');
  document.documentElement.lang = lang;
  $('#demoBar').hidden = !DEMO; $('#demoBar').textContent = t('demo');
  $('#foot').textContent = t('disclaimer');
  const langBtns = ['kk', 'ru'].map(l => `<button class="ghost sm${l === lang ? ' on' : ''}" data-lang="${l}">${l === 'kk' ? 'ҚАЗ' : 'РУС'}</button>`).join('');
  $('#who').innerHTML = `${langBtns}${me ? `<span>${esc(me.display_name || '')} · ${esc(t(me.role))}</span><button class="ghost sm" id="out">${t('signOut')}</button>` : ''}`;
  $('#who').querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { lang = b.dataset.lang; localStorage.setItem('ait.lang', lang); route(); });
  $('#out')?.addEventListener('click', async () => { await api.signOut(); me = null; tab = null; route(); });
}

const TABS = {
  student: ['today', 'book', 'profile'],
  curator: ['klass', 'assign', 'book', 'queue', 'accuracy'],
  methodist: ['school', 'bank', 'book'],
  parent: ['child'],
};
let tab = null, refocus = false;

const WEEK_GOAL = 5; // аптасына 5 күн: AIT-ке дейін тұрақты жаттығу
async function route() {
  header();
  if (!me) return renderAuth();
  const tabs = TABS[me.role];
  if (!tabs) { app.innerHTML = `<div class="panel"><p>${lang === 'ru' ? 'Для этой роли тренажёр пока не предусмотрен.' : 'Бұл рөлге тренажёр әзірге жоқ.'}</p></div>`; return; }
  if (!tabs.includes(tab)) tab = tabs[0];
  app.innerHTML = `<nav class="tabs" aria-label="${t('menu')}">${tabs.map(k => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}"${k === tab ? ' aria-current="page"' : ''}>${t(k)}</button>`).join('')}</nav><div id="view"></div>`;
  if (refocus) { refocus = false; app.querySelector('[aria-current="page"]')?.focus(); }
  app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; refocus = true; route(); });
  const view = $('#view');
  try {
    if (me.role === 'student' && !hist) await loadMine();
    await VIEWS[tab](view);
  } catch (e) { view.innerHTML = `<p class="err" role="alert">${esc(e.message)}</p>`; }
}

function renderAuth() {
  if (DEMO) {
    app.innerHTML = `<section class="panel hero"><h1>${t('title')}</h1><p>${t('tagline')}</p><h3>${t('pickRole')}</h3>
      <div class="row">${['student', 'curator', 'methodist', 'parent'].map(r => `<button data-role="${r}">${t(r)}</button>`).join('')}</div>
      <div class="row"><button class="ghost" id="tourGo">${t('tourStart')}</button><span class="note">${t('tourNote')}</span></div></section>`;
    app.querySelectorAll('[data-role]').forEach(b => b.onclick = async () => { await api.signIn({ role: b.dataset.role }); me = await api.profile(); hist = null; route(); });
    $('#tourGo').onclick = () => tourGo(0);
    return;
  }
  app.innerHTML = `<section class="panel hero"><h1>${t('title')}</h1><p>${t('tagline')}</p>
    <label>${t('email')}<input id="em" type="email" autocomplete="email"></label>
    <label>${t('password')}<input id="pw" type="password" autocomplete="current-password"></label>
    <div class="row"><button id="si">${t('signIn')}</button></div>
    <details><summary>${t('signUp')}</summary>
      <label>${t('name')}<input id="nm"></label>
      <label>${t('role')}<select id="rl"><option value="student">${t('student')}</option><option value="curator">${t('curator')}</option><option value="parent">${t('parent')}</option></select></label>
      <button id="su" class="ghost">${t('signUp')}</button></details>
    <p id="am" class="note"></p></section>`;
  const creds = () => ({ email: $('#em').value.trim(), password: $('#pw').value });
  $('#si').onclick = async () => { try { await api.signIn(creds()); me = await api.profile(); hist = null; route(); } catch (e) { $('#am').className = 'err'; $('#am').textContent = e.message; } };
  $('#su').onclick = async () => {
    try { const r = await api.signUp({ ...creds(), role: $('#rl').value, name: $('#nm').value.trim() }); if (r === 'confirm') { $('#am').className = 'ok'; $('#am').textContent = t('confirm'); } else { me = await api.profile(); route(); } }
    catch (e) { $('#am').className = 'err'; $('#am').textContent = e.message; }
  };
}

/* ======================================================================
   Student
   ====================================================================== */
function skillStatus(id) {
  const s = state.skills[id];
  if (!unlocked(state, id)) return 'lock';
  if (!s.n) return 'new';
  if (s.p >= .85) return s.due <= Date.now() ? 'due' : 'ok';
  return 'learn';
}
const bar = (label, v, extra = '') => `<div class="b"><span>${label}</span><div class="t"><div class="f" style="width:${Math.max(3, v)}%;background:${colOf(v / 100)}"></div></div><b>${v}%</b>${extra}</div>`;

const VIEWS = {};
const diagLater = () => sessionStorage.getItem('ait.diagLater.' + (me?.id || 'x')) === '1';
function diagBanner() {
  const nx = diagNext(diagRounds(hist.diag, CONTENT));
  if (!nx || (nx.kind !== 'resume' && diagLater())) return '';
  const items = diagItems(CONTENT, nx.form);
  const left = items.filter(x => !(nx.skip || []).includes(x.id)).length;
  const title = nx.kind === 'control' ? t('diagControl') : nx.kind === 'resume' ? t('diagResume') : t('diagTitle');
  const text = nx.kind === 'control' ? t('diagControlText') : nx.kind === 'resume' ? `${items.length - left} / ${items.length}` : t('diagStartText');
  return `<section class="panel diagb"><p class="kicker">${t('diag')} · ${nx.form} ${t('variant')}</p><h2>${title}</h2><p>${text}</p>
    <div class="row"><button id="dg">${t('start')}</button>${nx.kind === 'resume' ? '' : `<button class="ghost" id="dl">${t('later')}</button>`}</div></section>`;
}
function startDiag() {
  const nx = diagNext(diagRounds(hist.diag, CONTENT));
  if (!nx) return;
  const items = diagItems(CONTENT, nx.form).filter(x => !(nx.skip || []).includes(x.id)).map(x => ({ kind: 'diag', id: x.id }));
  runSession(items, { diag: true });
}

VIEWS.today = async view => {
  const ses = buildSession(state, CONTENT);
  const prof = profile(state);
  const today = new Date().toISOString().slice(0, 10);
  const open = hist.assign.filter(a => !assignProgress(a, a.counts).done);
  const cards = open.map(a => { const pr = assignProgress(a, a.counts); return `<section class="panel asg"><p class="kicker">${t('assignFrom')} · ${a.due < today ? `<span class="warn">${t('overdue')}</span>` : `${t('until')} ${fmtDate(Date.parse(a.due + 'T12:00:00Z'))}`}</p>
    <h2>${esc(a.title)}</h2><p class="note">${a.skills.map(x => esc(L(SKILL[x]?.name || x))).join(', ')} · ${t('perSkill')}</p>
    <div class="prog"><div style="width:${pr.pct}%"></div></div><p class="note">${pr.pct}%</p><button data-asg="${esc(a.id)}">${t('doIt')}</button></section>`; }).join('');
  const wrong = hist.wrong.filter(id => TASK[id]);
  const mist = wrong.length ? `<section class="panel"><p class="kicker">${t('mistakes')} · ${wrong.length}</p><p>${t('mistakesText')}</p><button class="ghost" id="mk">${t('start')}</button></section>` : '';
  const fixDue = hist.fix.open.filter(c => c.stage === 'check' || c.stage === 'practice'), fixWait = hist.fix.open.length - fixDue.length;
  const fixIt = fixItems(hist.fix, state, CONTENT);
  const fixCard = fixDue.length && fixIt.length ? `<section class="panel fixc" data-role="fix"><p class="kicker">${t('fixTitle')} · ${fixDue.length}</p>
    <ul class="fixl">${fixDue.map(c => `<li><b>${esc(L(SKILL[c.skill].name))}</b> · ${c.stage === 'check' ? t('fixCheckLine').replace('{n}', FIX.checkN - c.done) : t('fixPracticeLine')}</li>`).join('')}</ul>
    <p class="note">${t('fixNote')}${fixWait ? ` ${t('fixWaiting').replace('{n}', fixWait)}` : ''}</p><button id="fx">${t('start')}</button></section>` : '';
  const mockCard = `<section class="panel"><p class="kicker">${t('mockTitle')}</p><p>${t('mockText')}</p><button class="ghost" id="mt">${t('start')}</button></section>`;
  const wk = weekReport(state, { now: Date.now(), content: CONTENT });
  view.innerHTML = diagBanner() + cards + fixCard + mist + `<div class="grid2">
    <section class="panel"><p class="kicker">${t('today20')}</p>
      <h2>${esc(L(SKILL[ses.target].name))}</h2>
      <p class="note">${esc(L(MODULES.find(m => m.id === ses.module).name))} · ${Math.round(ses.minutes)} ${t('minutes')}</p>
      <ol class="plan">${ses.items.map(it => `<li><b>${it.kind === 'lesson' ? t('lesson') : it.kind === 'open' ? t('open') : t('task')}</b> ${it.kind === 'lesson' ? esc(L(SKILL[it.skill].name)) : it.kind === 'task' ? esc(L(SKILL[TASK[it.id].skill].name)) + (it.review ? ` · ${t('review')}` : '') : esc(L(OPEN[it.id].prompt)).slice(0, 90) + '…'}</li>`).join('')}</ol>
      <button id="go">${t('start')}</button></section>
    <section class="panel" data-role="progress"><div class="stats"><div><b>${streak(state)}</b><span>${t('streak')}</span></div><div><b>${wk.days}/${WEEK_GOAL}</b><span>${t('weekGoal')}</span></div><div><b>${mastered(state)}/${SKILLS.length}</b><span>${t('masteredN')}</span></div></div>
      <div class="t goal"><div class="f" style="width:${Math.min(100, Math.round(100 * wk.days / WEEK_GOAL))}%"></div></div><p class="note">${wk.days >= WEEK_GOAL ? t('weekGoalDone') : t('weekGoalLeft').replace('{n}', WEEK_GOAL - wk.days)}</p>
      <div class="bars">${prof.map(m => bar(esc(L(MODULES.find(x => x.id === m.id).name)), m.score)).join('')}</div></section></div>` + mockCard;
  $('#go').onclick = () => runSession(ses.items);
  $('#mt').onclick = () => runMock();
  $('#fx')?.addEventListener('click', () => runSession(fixIt));
  $('#dg')?.addEventListener('click', startDiag);
  view.querySelectorAll('[data-asg]').forEach(b => b.onclick = () => { const a = hist.assign.find(x => x.id === b.dataset.asg); const items = assignSession(state, CONTENT, a, a.counts); if (items.length) runSession(items); });
  $('#mk')?.addEventListener('click', () => runSession(wrong.slice(0, 8).map(id => ({ kind: 'task', id }))));
  $('#dl')?.addEventListener('click', () => { sessionStorage.setItem('ait.diagLater.' + me.id, '1'); VIEWS.today(view); });
};

// Тексеріс тапсырмасынан кейін hist.fix-ті жергілікті жаңарту (келесі жүктеуде сервер толық қайта есептейді)
function fixLocal(it, task, correct, now = Date.now()) {
  const c = hist.fix.open.find(x => x.skill === task.skill);
  if (!c) return;
  if (it.fix === 'practice') { c.practiced = true; c.stage = 'week'; return; }
  if (c.err.includes(task.id)) return;
  if (!correct) { Object.assign(c, { t0: now, task: task.id, err: [task.id], practiced: false, done: 0, stage: 'wait' }); hist.fix.closed.push({ skill: c.skill, at: now, status: 'again' }); return; }
  if (++c.done >= FIX.checkN) { hist.fix.open = hist.fix.open.filter(x => x !== c); hist.fix.closed.push({ skill: c.skill, at: now, status: 'fixed' }); }
}

async function runSession(items, { diag = false } = {}) {
  const view = $('#view');
  const before = Object.fromEntries(SKILLS.map(s => [s.id, state.skills[s.id].p]));
  let i = 0, ok = 0, closed = 0;
  const touched = new Set();
  const step = () => {
    if (i >= items.length) return summary();
    const it = items[i];
    const head = `<p class="kicker">${i + 1} / ${items.length}</p><div class="prog"><div style="width:${100 * i / items.length}%"></div></div>`;
    if (it.kind === 'lesson') return lessonView(view, it.skill, head, () => { rememberRead(it.skill); i++; step(); });
    if (it.kind === 'task' || it.kind === 'diag') return taskView(view, TASK[it.id], head, async (answer, correct) => {
      closed++; if (correct) ok++; touched.add(TASK[it.id].skill);
      applyClosed(state, TASK[it.id], correct);
      if (it.kind === 'diag') hist.diag.push({ task_id: it.id, skill: TASK[it.id].skill, correct, created_at: new Date().toISOString() });
      else {
        if (state.week) { state.week.n++; if (correct) state.week.ok++; }
        for (const a of hist.assign) if (a.skills.includes(TASK[it.id].skill)) a.counts[TASK[it.id].skill] = (a.counts[TASK[it.id].skill] | 0) + 1;
        hist.wrong = hist.wrong.filter(x => x !== it.id); if (!correct) hist.wrong.unshift(it.id);
        if (it.fix) fixLocal(it, TASK[it.id], correct);
      }
      api.saveAttempt(me, TASK[it.id], answer, correct).catch(e => console.warn('saved offline', e));
    }, () => { i++; step(); }, { diag: it.kind === 'diag' });
    if (it.kind === 'open') return openView(view, OPEN[it.id], head, row => {
      OPEN[it.id].skills.forEach(s => touched.add(s));
      if (row.revision_of == null) applyOpen(state, OPEN[it.id], fractionOf(row, OPEN[it.id]));
      hist.opens.push(row);
    }, () => { i++; step(); });
  };
  const summary = () => {
    if (diag) return diagSummary(view);
    view.innerHTML = `<section class="panel"><h2>${t('done')}</h2>${closed ? `<p class="big">${ok} / ${closed} ${t('correctOf')}</p>` : ''}
      <h3>${t('skillNow')}</h3><div class="bars">${[...touched].map(id => bar(esc(L(SKILL[id].name)), pct(state.skills[id].p), `<small class="delta">${pct(state.skills[id].p) - pct(before[id]) >= 0 ? '+' : ''}${pct(state.skills[id].p) - pct(before[id])}</small>`)).join('')}</div>
      <button id="home">${t('back')}</button></section>`;
    $('#home').onclick = () => { tab = 'today'; route(); };
  };
  step();
}

function lessonView(view, skill, head, onDone) {
  const l = LESSON[skill];
  view.innerHTML = `<section class="panel lesson">${head}<p class="kicker">${t('lesson')} · ${esc(L(MODULES.find(m => m.id === SKILL[skill].module).name))}</p>
    <h2>${esc(L(SKILL[skill].name))}</h2>${(l.body[lang] || l.body.kk).map(p => `<p>${esc(p)}</p>`).join('')}
    <div class="example"><b>${t('example')}</b><p>${esc(L(l.example))}</p></div><button id="ok">${t('got')}</button></section>`;
  $('#ok').onclick = onDone;
}

function taskView(view, task, head, onAnswer, onNext, { diag = false, mock = false } = {}) {
  const opts = task.opts ? (task.opts[lang] || task.opts.kk) : [];
  let body = '';
  if (task.type === 'single') body = opts.map((o, k) => `<label class="opt"><input type="radio" name="a" value="${k}"> ${esc(o)}</label>`).join('');
  if (task.type === 'multi') body = opts.map((o, k) => `<label class="opt"><input type="checkbox" name="a" value="${k}"> ${esc(o)}</label>`).join('');
  if (task.type === 'order') body = `<p class="note">${t('clickOrder')}</p>${opts.map((o, k) => `<button class="opt ordr ghost" data-k="${k}">${esc(o)}</button>`).join('')}<ol id="seq" class="seq"></ol><button class="ghost sm" id="rs">${t('reset')}</button>`;
  if (task.type === 'number') body = `<label>${t('yourAnswer')}<input id="num" inputmode="decimal" autocomplete="off">${task.unit ? `<small>${esc(task.unit)}</small>` : ''}</label>`;
  view.innerHTML = `<section class="panel">${head}<p class="kicker">${mock ? t('mockTitle') + ' · ' + esc(L(MODULES.find(m => m.id === SKILL[task.skill].module).name)) : (diag ? t('diag') : t('task')) + ' · ' + esc(L(SKILL[task.skill].name))}</p>${diag && head.includes('>1 /') ? `<p class="note">${t('diagNote')}</p>` : ''}
    ${task.stim ? `<blockquote class="stim">${esc(L(task.stim))}</blockquote>` : ''}<h3>${esc(L(task.q))}</h3><div class="opts">${body}</div>
    <div id="fb" role="status" aria-live="polite"></div><div class="row"><button id="ck">${mock ? t('next') : t('check')}</button>${mock ? `<button class="ghost" id="skp">${t('skip')}</button>` : ''}</div></section>`;
  $('#skp')?.addEventListener('click', () => onNext());
  let seq = [];
  if (task.type === 'order') {
    const draw = () => { $('#seq').innerHTML = seq.map(k => `<li>${esc(opts[k])}</li>`).join(''); view.querySelectorAll('.ordr').forEach(b => b.disabled = seq.includes(+b.dataset.k)); };
    view.querySelectorAll('.ordr').forEach(b => b.onclick = () => { seq.push(+b.dataset.k); draw(); });
    $('#rs').onclick = () => { seq = []; draw(); };
  }
  $('#ck').onclick = async () => {
    let answer;
    if (task.type === 'single') answer = view.querySelector('input[name=a]:checked')?.value ?? '';
    if (task.type === 'multi') answer = [...view.querySelectorAll('input[name=a]:checked')].map(x => +x.value);
    if (task.type === 'order') answer = seq;
    if (task.type === 'number') answer = $('#num').value;
    if (answer === '' || (Array.isArray(answer) && !answer.length)) return;
    const correct = scoreClosed(task, answer);
    view.querySelectorAll('input,.ordr,#rs').forEach(x => x.disabled = true);
    if (diag || mock) { await onAnswer(answer, correct); return onNext(); }
    const key = task.type === 'number' ? `${task.ans}${task.unit ? ' ' + task.unit : ''}` : task.type === 'order' ? task.ans.map(k => opts[k]).join(' → ') : [].concat(task.ans).map(k => opts[k]).join('; ');
    $('#fb').innerHTML = `<div class="fb ${correct ? 'good' : 'bad'}"><b>${correct ? t('right') : t('wrong')}</b>${correct ? '' : `<p>${esc(key)}</p>${missHtml(task, answer)}`}<p>${esc(L(task.why))}</p></div>`;
    await onAnswer(answer, correct);
    const b = $('#ck'); b.textContent = t('next'); b.onclick = onNext;
  };
}

function openView(view, task, head, onResult, onNext) {
  const [lo, hi] = task.words;
  view.innerHTML = `<section class="panel">${head}<p class="kicker">${t('open')} · ${task.skills.map(s => esc(L(SKILL[s].name))).join(', ')}</p>
    ${task.stim ? `<blockquote class="stim">${esc(L(task.stim))}</blockquote>` : ''}<h3>${esc(L(task.prompt))}</h3>
    <details class="rub"><summary>${t('criteria')}</summary><ul>${task.rubric.map(c => `<li><b>${esc(L(c.name))}</b> (${c.max}) — ${esc(L(c.desc))}</li>`).join('')}</ul></details>
    <textarea id="tx" rows="9" maxlength="4000" aria-label="${t('yourAnswer')}"></textarea><p class="note"><span id="wc">0</span> ${t('words')} · ${t('target')}: ${lo}–${hi}</p>
    <div id="fb" role="status" aria-live="polite"></div><button id="sb">${t('submit')}</button></section>`;
  const tx = $('#tx'), wc = $('#wc'), dkey = 'ait.draft.' + task.id;
  tx.oninput = () => { const n = words(tx.value); wc.textContent = n; wc.className = n < lo || n > hi ? 'warn' : 'good'; localStorage.setItem(dkey, tx.value); };
  tx.value = localStorage.getItem(dkey) || ''; tx.oninput();
  const render = (row, prev) => {
    const res = row.result ? sanitizeOpenResult(row.result, task) : sanitizeOpenResult({ criteria: task.rubric.map(c => ({ id: c.id, score: row.scores?.[c.id] })) }, task);
    const before = prev ? Math.round(fractionOf(prev, task) * maxOf(task)) : null;
    const copied = (row.result?.copy ?? 0) >= COPY_FLAG ? `<p class="err" role="alert">${t('copyWarn')}</p>` : '';
    return `<div class="fb">${copied}${prev ? `<p><b>${t('revised')}:</b> ${before} → ${res.total} / ${res.max} (${res.total - before >= 0 ? '+' : ''}${res.total - before})</p>` : ''}<p class="big">${t('total')}: ${res.total} / ${res.max}</p>
        <div class="crit">${res.criteria.map(c => { const r = task.rubric.find(x => x.id === c.id); return `<div><div class="b"><span>${esc(L(r.name))}</span><b>${c.score}/${c.max}</b></div>${c.feedback ? `<p>${esc(c.feedback)}</p>` : ''}${c.evidence ? `<p class="note">«${esc(c.evidence)}»</p>` : ''}${c.score < c.max && task.anchors?.[c.id] ? `<details class="anc"><summary>${t('anchorShow')}</summary><p><span class="tag g">${c.max}</span> «${esc(L(task.anchors[c.id].full))}»</p><p><span class="tag y">${t('anchorPart')}</span> «${esc(L(task.anchors[c.id].part))}»</p></details>` : ''}</div>`; }).join('')}</div>
        ${res.summary ? `<p>${esc(res.summary)}</p>` : ''}${res.next_step ? `<p><b>${t('nextStep')}:</b> ${esc(res.next_step)}</p>` : ''}
        ${task.key ? prev || first ? `<p class="note">${esc(L(task.key))}</p>` : `<details class="rub" id="ky"><summary>${t('showKey')}</summary><p class="note">${esc(L(task.key))}</p></details>` : ''}
        <p class="note">${DEMO ? t('demoCheck') + ' ' : ''}${row.review_status === 'needs_review' ? t('lowConf') : ''}</p></div>`;
  };
  let first = null;
  $('#sb').onclick = async () => {
    const text = tx.value.trim(); if (words(text) < 5) return;
    if (navigator.onLine === false) { $('#fb').innerHTML = `<p class="err" role="alert">${t('offline')}</p>`; return; }
    const b = $('#sb'); b.disabled = true; b.textContent = t('checking');
    try {
      const row = await api.checkOpen(task, text, first ? first.id : null);
      tx.disabled = true;
      $('#fb').innerHTML = render(row, first);
      localStorage.removeItem(dkey);
      onResult(row);
      b.disabled = false; b.textContent = t('next'); b.onclick = onNext;
      $('#rv')?.remove();
      $('#ky')?.addEventListener('toggle', () => { if ($('#ky').open) $('#rv')?.remove(); });
      if (!first) {
        first = row;
        b.insertAdjacentHTML('afterend', ` <button class="ghost" id="rv">${t('revise')}</button>`);
        $('#rv').onclick = () => {
          tx.disabled = false; tx.focus();
          $('#fb').insertAdjacentHTML('afterbegin', `<p class="note">${t('reviseNote')}</p>`);
          $('#rv').remove();
          b.textContent = t('sendRevision');
          b.onclick = submitAgain;
        };
      }
    } catch (e) { b.disabled = false; b.textContent = first ? t('sendRevision') : t('submit'); $('#fb').innerHTML = (first ? render(first, null) : '') + `<p class="err" role="alert">${t('errAi')}: ${esc(e.message)}</p>`; }
  };
  const submitAgain = $('#sb').onclick;
}

const modName = id => esc(L(MODULES.find(m => m.id === id).name));
const fmtDate = ms => new Date(ms).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'kk-KZ');

function diagPanel(rounds) {
  const g = diagGrowth(rounds);
  const done = rounds.filter(r => r.done);
  if (!rounds.length) return `<section class="panel"><h2>${t('diag')}</h2><p class="note">${t('noDiag')}</p></section>`;
  const mods = MODULES.filter(m => !m.draft);
  return `<section class="panel scroll"><h2>${t('diag')}</h2>
    ${g ? `<div class="stats"><div><b>${g.before}% → ${g.after}%</b><span>${t('growth')}: ${g.delta >= 0 ? '+' : ''}${g.delta}</span></div></div>` : ''}
    <table class="tbl"><thead><tr><th></th>${mods.map(m => `<th>${modName(m.id)}</th>`).join('')}<th>${t('overall')}</th></tr></thead><tbody>
    ${rounds.map(r => `<tr><td>${fmtDate(r.at)} · ${r.form} ${t('variant')}${r.done ? '' : ` <small class="note">(${t('partial')} ${r.n}/${r.of})</small>`}</td>${mods.map(m => `<td>${r.modules[m.id] ?? '—'}${r.modules[m.id] != null ? '%' : ''}</td>`).join('')}<td><b>${r.score}%</b></td></tr>`).join('')}
    ${g ? `<tr><td><b>${t('growth')}</b></td>${mods.map(m => { const x = g.modules.find(y => y.id === m.id); return `<td class="${x && x.delta >= 0 ? 'good' : 'warn'}">${x ? (x.delta >= 0 ? '+' : '') + x.delta : '—'}</td>`; }).join('')}<td><b>${g.delta >= 0 ? '+' : ''}${g.delta}</b></td></tr>` : ''}
    </tbody></table>${done.length === 1 ? `<p class="note">${t('diagControlText')}</p>` : ''}</section>`;
}

function reportPanel(st, opens, rounds, name, fix = null) {
  const rep = weekReport(st, { opens, rounds, content: CONTENT, fix });
  const text = reportText(rep, lang, name);
  const html = `<section class="panel"><h2>${t('weekReport')}</h2>
    <div class="stats"><div><b>${rep.days}/7</b><span>${t('daysActive')}</span></div><div><b>${rep.tasks}</b><span>${t('tasksWeek')}${rep.accuracy != null ? ` · ${rep.accuracy}% ${t('accW')}` : ''}</span></div><div><b>${rep.mastered}/${rep.of}</b><span>${t('masteredN')}</span></div>${rep.openAvg != null ? `<div><b>${rep.openAvg}%</b><span>${t('openAvg')}</span></div>` : ''}</div>
    ${rep.fix ? `<p class="note"><b>${t('fixTitle')}:</b> ${t('fixWeek').replace('{f}', rep.fix.fixed).replace('{a}', rep.fix.again).replace('{o}', rep.fix.open)}</p>` : ''}
    ${rep.focus.length ? `<p><b>${t('nextFocus')}:</b> ${rep.focus.map(id => esc(L(SKILL[id].name))).join(', ')}</p>` : ''}
    <pre class="rtext">${esc(text)}</pre><button class="ghost sm cp">${t('copyText')}</button></section>`;
  return { html, text };
}
function wireCopy(root, text) {
  root.querySelector('.cp')?.addEventListener('click', async e => {
    try { await navigator.clipboard.writeText(text); } catch { const r = document.createRange(); r.selectNodeContents(root.querySelector('.rtext')); getSelection().removeAllRanges(); getSelection().addRange(r); }
    e.target.textContent = t('copied');
  });
}

function diagSummary(view) {
  const rounds = diagRounds(hist.diag, CONTENT);
  const last = rounds[rounds.length - 1];
  const g = diagGrowth(rounds);
  view.innerHTML = `<section class="panel"><h2>${t('diagDone')}</h2>${last ? `<p class="big">${last.score}%</p>
    <div class="bars">${MODULES.filter(m => last.modules[m.id] != null).map(m => bar(modName(m.id), last.modules[m.id], g ? (() => { const x = g.modules.find(y => y.id === m.id); return x ? `<small class="delta">${x.delta >= 0 ? '+' : ''}${x.delta}</small>` : ''; })() : '')).join('')}</div>` : ''}
    ${g ? `<p>${t('growth')}: ${g.before}% → ${g.after}% (${g.delta >= 0 ? '+' : ''}${g.delta})</p>` : ''}
    <button id="home">${t('back')}</button></section>`;
  $('#home').onclick = () => { tab = 'today'; route(); };
}

let mockTimer = null;
function runMock() {
  const view = $('#view');
  const items = mockItems(state, CONTENT, { seed: Date.now() % 100000 });
  const answers = {};
  const t0 = Date.now(), limit = MOCK.minutes * 60;
  let i = 0, ended = false;
  const left = () => Math.max(0, limit - Math.floor((Date.now() - t0) / 1000));
  const clock = () => { const s = left(); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  clearInterval(mockTimer);
  // Оқушы тесттен басқа бетке кетсе, тест тоқтайды (нәтиже сақталмайды)
  mockTimer = setInterval(() => { const el = $('#tm'); if (!el) { clearInterval(mockTimer); ended = true; return; } el.textContent = clock(); if (!left()) finish(); }, 1000);
  const step = () => {
    if (ended) return;
    if (i >= items.length) return finish();
    const tk = items[i];
    const head = `<div class="row"><p class="kicker" style="margin:0">${i + 1} / ${items.length}</p><b id="tm" class="timer">${clock()}</b><button class="ghost sm" id="fin">${t('finish')}</button></div><div class="prog"><div style="width:${100 * i / items.length}%"></div></div>`;
    taskView(view, tk, head, async (answer, correct) => {
      answers[tk.id] = answer;
      applyClosed(state, tk, correct);
      if (state.week) { state.week.n++; if (correct) state.week.ok++; }
      for (const a of hist.assign) if (a.skills.includes(tk.skill)) a.counts[tk.skill] = (a.counts[tk.skill] | 0) + 1;
      hist.wrong = hist.wrong.filter(x => x !== tk.id); if (!correct) hist.wrong.unshift(tk.id);
      api.saveAttempt(me, tk, answer, correct).catch(e => console.warn('saved offline', e));
    }, () => { i++; step(); }, { mock: true });
    $('#fin').onclick = () => finish();
  };
  const finish = async () => {
    if (ended) return; ended = true; clearInterval(mockTimer);
    const res = { ...mockResult(items, answers), seconds: Math.min(limit, Math.floor((Date.now() - t0) / 1000)) };
    const row = { n: res.n, ok: res.ok, seconds: res.seconds, modules: res.modules, created_at: new Date().toISOString() };
    let saveErr = '';
    // Бірде-бір жауап болмаса, нәтиже сақталмайды
    if (Object.keys(answers).length) { hist.mocks.push(row); try { await api.saveMock(me, row); } catch (e) { saveErr = e.message; } }
    const prev = hist.mocks.length > 1 ? hist.mocks[hist.mocks.length - 2] : null;
    const prevScore = prev ? Math.round(100 * prev.ok / prev.n) : null;
    view.innerHTML = `<section class="panel"><h2>${t('mockDone')}</h2><p class="big">${res.ok} / ${res.n} · ${res.score}%</p>
      ${prevScore != null ? `<p>${t('prevMock')}: ${prevScore}% (${res.score - prevScore >= 0 ? '+' : ''}${res.score - prevScore})</p>` : ''}
      <p class="note">${t('timeUsed')}: ${Math.floor(res.seconds / 60)} ${t('minutes')} ${res.seconds % 60} c</p>
      <div class="bars">${Object.entries(res.modules).map(([m, v]) => bar(modName(m), v)).join('')}</div>
      ${saveErr ? `<p class="err" role="alert">${esc(saveErr)}</p>` : ''}</section>
      ${res.wrong.length ? `<section class="panel"><h2>${t('review_')}</h2>${res.wrong.map(id => { const tk = TASK[id]; const opts = tk.opts ? (tk.opts[lang] || tk.opts.kk) : [];
        const key = tk.type === 'number' ? `${tk.ans}${tk.unit ? ' ' + tk.unit : ''}` : tk.type === 'order' ? tk.ans.map(k => opts[k]).join(' → ') : [].concat(tk.ans).map(k => opts[k]).join('; ');
        return `<details class="skill"><summary><span>${esc(L(tk.q))}</span><span class="tag">${answers[id] === undefined ? t('skipped') : t('wrong')}</span></summary>${tk.stim ? `<blockquote class="stim">${esc(L(tk.stim))}</blockquote>` : ''}<p><b>${esc(key)}</b></p>${answers[id] === undefined ? '' : missHtml(tk, answers[id])}<p>${esc(L(tk.why))}</p></details>`; }).join('')}</section>` : ''}
      <button id="home">${t('back')}</button>`;
    $('#home').onclick = () => { tab = 'today'; route(); };
  };
  step();
}

function mockPanel(mocks = []) {
  if (!mocks.length) return '';
  const mods = MODULES.filter(m => !m.draft);
  return `<section class="panel scroll"><h2>${t('mockTitle')}</h2><table class="tbl"><thead><tr><th></th>${mods.map(m => `<th>${modName(m.id)}</th>`).join('')}<th>${t('overall')}</th><th>${t('timeUsed')}</th></tr></thead><tbody>
    ${mocks.slice().reverse().map(x => `<tr><td>${fmtDate(Date.parse(x.created_at))}</td>${mods.map(m => `<td>${x.modules?.[m.id] ?? '—'}${x.modules?.[m.id] != null ? '%' : ''}</td>`).join('')}<td><b>${Math.round(100 * x.ok / x.n)}%</b> <small class="note">${x.ok}/${x.n}</small></td><td>${Math.round(x.seconds / 60)} ${t('minutes')}</td></tr>`).join('')}
    </tbody></table></section>`;
}

VIEWS.book = async view => {
  const isStu = me.role === 'student';
  view.innerHTML = MODULES.map(m => `<section class="panel"><h2>${esc(L(m.name))}${m.draft ? ` <small class="tag">${t('draft')}</small>` : ''}</h2><p>${esc(L(CONTENT.intro[m.id]))}</p>
    ${SKILLS.filter(s => s.module === m.id).map(s => {
      const st = isStu ? skillStatus(s.id) : null;
      return `<details class="skill"><summary><span>${esc(L(s.name))}</span>${isStu ? `<span class="tag st-${st}">${t('status')[st]} · ${pct(state.skills[s.id].p)}%</span>` : ''}</summary>
        ${(LESSON[s.id].body[lang] || LESSON[s.id].body.kk).map(p => `<p>${esc(p)}</p>`).join('')}<div class="example"><b>${t('example')}</b><p>${esc(L(LESSON[s.id].example))}</p></div>
        ${isStu ? (st === 'lock' ? `<p class="note">${t('locked')}${s.pre.map(p => esc(L(SKILL[p].name))).join(', ')}</p>` : `<button class="ghost sm" data-practice="${s.id}">${t('practice')}</button>`) : `<p class="note">${CONTENT.tasks.filter(x => x.skill === s.id).length} ${lang === 'ru' ? 'задач' : 'тапсырма'}</p>${me.role === 'curator' ? `<button class="ghost sm" data-plan="${s.id}">${t('planTitle')}</button>` : ''}`}
      </details>`; }).join('')}</section>`).join('');
  view.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => planView(view, b.dataset.plan, () => VIEWS.book(view)));
  view.querySelectorAll('[data-practice]').forEach(b => b.onclick = () => {
    const id = b.dataset.practice;
    const ts = CONTENT.tasks.filter(x => x.skill === id).sort((a, c) => (state.seen[a.id] || 0) - (state.seen[c.id] || 0));
    runSession([{ kind: 'lesson', skill: id }, ...ts.map(x => ({ kind: 'task', id: x.id }))]);
  });
};

VIEWS.profile = async view => {
  const due = dueSkills(state);
  const rounds = diagRounds(hist.diag, CONTENT);
  const rp = reportPanel(state, hist.opens, rounds, '', hist.fix);
  view.innerHTML = `<div class="grid2">${rp.html}${diagPanel(rounds)}</div>${mockPanel(hist.mocks)}<div class="grid2"><section class="panel"><h2>${t('modules')}</h2><div class="bars">${profile(state).map(m => bar(esc(L(MODULES.find(x => x.id === m.id).name)), m.score)).join('')}</div>
      <h3>${t('parentCode')}</h3><p><b>${esc(DEMO ? 'DEMO-P7' : me.parent_code || '—')}</b></p><p class="note">${t('parentCodeNote')}</p>
      ${!DEMO && me.curator_id == null ? `<h3>${t('joinCode')}</h3><div class="row"><input id="jc" maxlength="12" aria-label="${t('joinCode')}"><button id="jb" class="ghost">${t('join')}</button></div><p id="jm" aria-live="polite"></p>` : ''}</section>
    <section class="panel"><h2>${t('skills')}</h2><table class="tbl"><tbody>${SKILLS.map(s => { const st = skillStatus(s.id); return `<tr><td>${esc(L(s.name))}</td><td><span class="tag st-${st}">${t('status')[st]}</span></td><td>${pct(state.skills[s.id].p)}%</td></tr>`; }).join('')}</tbody></table>
      ${due.length ? `<p class="note">${t('status').due}: ${due.map(id => esc(L(SKILL[id].name))).join(', ')}</p>` : ''}</section></div>
    <section class="panel"><h2>${t('history')}</h2>${hist.opens.length ? hist.opens.slice().reverse().map(o => { const tk = OPEN[o.task_id]; if (!tk) return ''; const f = fractionOf(o, tk); return `<div class="hrow"><span>${new Date(o.created_at).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'kk-KZ')}</span><span>${esc(L(tk.prompt)).slice(0, 80)}…</span><b>${Math.round(f * maxOf(tk))}/${maxOf(tk)}</b><span class="tag">${o.revision_of != null ? t('revisionTag') + ' ' : ''}${o.review_status === 'needs_review' ? '⏳' : o.review_status === 'corrected' || o.review_status === 'confirmed' ? '✓' : ''}</span></div>`; }).join('') : `<p class="note">${t('empty')}</p>`}</section>`;
  wireCopy(view, rp.text);
  $('#jb')?.addEventListener('click', async () => { try { const n = await api.joinCurator($('#jc').value.trim()); $('#jm').className = 'ok'; $('#jm').textContent = n; me = await api.profile(); } catch (e) { $('#jm').className = 'err'; $('#jm').textContent = e.message; } });
};

/* ======================================================================
   Teacher
   ====================================================================== */
const PAGE = 50;
let kq = '', koff = 0;
const fixPanel = f => {
  const done = f.fixed + f.again, rate = done ? Math.round(100 * f.fixed / done) : null;
  return `<section class="panel" data-role="fixes"><h2>${t('fixesTitle')}</h2><div class="stats">
    <div><b>${rate == null ? '—' : rate + '%'}</b><span>${t('fixesRate')} (${f.fixed}/${done})</span></div><div><b>${f.again}</b><span>${t('fixesAgain')}</span></div><div><b>${f.open}</b><span>${t('fixesOpen')}${f.due ? ` · ${f.due} ${t('fixesDue')}` : ''}</span></div></div>
    <p class="note">${t('fixesNote')}</p>
    ${f.rows.length ? `<h3>${t('fixesList')}${f.total > f.rows.length ? ` · ${t('shownFirst')} ${f.rows.length} ${t('of')} ${f.total}` : ''}</h3>${f.rows.map((r, i) => `<div class="hrow attn"><button class="link" data-sid="${esc(r.id)}">${esc(r.name)}</button><span><span class="tag r">${esc(L(SKILL[r.skill].name))}</span> <span class="note">${fmtDate(r.at)}</span></span><span class="row" style="margin:0"><button class="ghost sm" data-fixgive="${i}">${t('attnGive')}</button></span></div>`).join('')}` : ''}</section>`;
};
const attentionPanel = at => `<section class="panel" data-role="attention"><h2>${t('attnTitle')}</h2>${at.rows.length ? `<p class="note">${t('attnNote')}${at.total > at.rows.length ? ` · ${t('shownFirst')} ${at.rows.length} ${t('of')} ${at.total}` : ''}</p>
  ${at.rows.map((r, i) => `<div class="hrow attn"><button class="link" data-sid="${esc(r.id)}">${esc(r.name)}</button><span>${r.reasons.map(x => `<span class="tag ${x.kind === 'idle' ? 'r' : x.kind === 'assign' ? 'y' : ''}">${x.kind === 'idle' ? (x.days == null ? t('attnNew') : `${x.days} ${t('attnDays')}`) : x.kind === 'assign' ? `${esc(x.title)} ${x.done}/${x.need}` : esc(L(SKILL[x.skill].name))}</span>`).join(' ')}</span><span class="row" style="margin:0">${r.reasons.some(x => x.kind === 'stuck') ? `<button class="ghost sm" data-give="${i}">${t('attnGive')}</button>` : ''}<button class="ghost sm" data-msg="${i}">${t('attnCopy')}</button></span></div>`).join('')}` : `<p class="note">${t('attnEmpty')}</p>`}</section>`;
// Файлды жүктеу (Excel ашады)
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const stamp = () => new Date().toISOString().slice(0, 10);
async function exportClass() {
  const mods = MODULES.filter(m => !m.draft), rows = [];
  for (let off = 0; ; off += 200) {
    const k = await api.klass('', off, 200);
    rows.push(...k.rows);
    if (rows.length >= k.total || !k.rows.length) break;
  }
  download(`oila-class-${stamp()}.csv`, toCSV([[t('student'), ...mods.map(m => L(m.name)), t('masteredN'), t('lastActive')],
    ...rows.map(r => [r.name, ...mods.map(m => r.modules[m.id] ?? ''), r.mastered, r.last ? new Date(r.last).toISOString().slice(0, 10) : ''])]));
}
let gCache = null;
const growthCached = async () => {
  if (gCache && Date.now() - gCache.at < 60000) return gCache.g;
  const g = await api.growth().catch(e => (console.warn('growth', e), null));
  gCache = { at: Date.now(), g }; return g;
};
const growthPanel = g => {
  const part = (title, x) => x ? `<div class="grow"><p class="kicker">${title} · ${x.n} ${t('growthN')}</p>
    <p class="big">${x.before}% → ${x.after}% <small class="delta">${x.after - x.before >= 0 ? '+' : ''}${x.after - x.before}</small></p>
    <div class="bars">${MODULES.filter(m => x.modules[m.id]).map(m => { const v = x.modules[m.id]; return `<div class="b"><span>${modName(m.id)}</span><div class="t"><div class="f" style="width:${v.after}%"></div><i class="mk" style="left:${v.before}%"></i></div><b>${v.before}→${v.after}</b></div>`; }).join('')}</div></div>` : '';
  return `<section class="panel" data-role="growth"><h2>${t('growth')}</h2>${g.diag || g.mock ? part(t('growthDiag'), g.diag) + part(t('growthMock'), g.mock) + `<p class="note">${t('growthNote')}</p>` : `<p class="note">${t('growthEmpty')}</p>`}</section>`;
};
VIEWS.klass = async view => {
  const [k, g, at, fx] = await Promise.all([api.klass(kq, koff, PAGE), growthCached(), koff || kq ? null : api.attention().catch(e => (console.warn('attention', e), null)),
    koff || kq ? null : api.fixes().catch(e => (console.warn('fixes', e), null))]);
  const mods = MODULES.filter(m => !m.draft);
  const now = Date.now();
  const idle = r => r.last ? Math.floor((now - r.last) / DAY) : null;
  view.innerHTML = `<div class="row noprint">${!DEMO && me.join_code ? `<p class="note" style="margin:0">${t('yourCode')}: <b>${esc(me.join_code)}</b></p>` : ''}<button class="ghost sm" id="xcsv">${t('exportCsv')}</button></div>
    <section class="panel"><h2>${t('weakest')}</h2>${k.weak.length ? `<div class="bars">${k.weak.map(w => `<div class="b"><span><button class="link" data-plan="${w.id}" title="${t('planTitle')}">${esc(L(SKILL[w.id].name))}</button></span><div class="t"><div class="f" style="width:${Math.round(100 * w.low / w.of)}%;background:var(--c4)"></div></div><b>${w.low}/${w.of}</b></div>`).join('')}</div><p class="note">${t('lowOf')} · ${t('planHint')}</p>` : `<p class="note">${t('empty')}</p>`}</section>
    ${at ? attentionPanel(at) : ''}${fx ? fixPanel(fx) : ''}
    ${g ? growthPanel(g) : ''}
    <section class="panel scroll"><div class="row"><input id="ks" type="search" aria-label="${t('search')}" placeholder="${t('search')}" value="${esc(kq)}" style="max-width:320px"><span class="note">${t('shown')} ${k.total ? koff + 1 : 0}–${koff + k.rows.length} ${t('of')} ${k.total}</span></div>
      <table class="tbl mtx"><thead><tr><th>${t('student_')}</th>${mods.map(m => `<th>${esc(L(m.name))}</th>`).join('')}<th>${t('masteredN')}</th><th></th></tr></thead><tbody>
      ${k.rows.map(r => `<tr><td><button class="link" data-sid="${esc(r.id)}">${esc(r.name)}</button></td>${mods.map(m => { const v = r.modules[m.id] ?? 20; return `<td class="mcell" style="background:${colOf(v / 100)}">${v}</td>`; }).join('')}<td>${r.mastered}</td><td class="note">${idle(r) == null ? '—' : idle(r) >= 3 ? `${idle(r)} ${t('idle')}` : ''}</td></tr>`).join('')}
      </tbody></table>
      <div class="row"><button class="ghost sm" id="kp" ${koff ? '' : 'disabled'}>← ${t('prev')}</button><button class="ghost sm" id="kn" ${koff + PAGE < k.total ? '' : 'disabled'}>${t('next')} →</button></div></section>`;
  let timer;
  $('#ks').oninput = e => { clearTimeout(timer); timer = setTimeout(() => { kq = e.target.value.trim(); koff = 0; VIEWS.klass(view).then(() => { const i = $('#ks'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); };
  view.querySelectorAll('[data-sid]').forEach(b => b.onclick = () => studentCard(view, b.dataset.sid));
  view.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => planView(view, b.dataset.plan, () => VIEWS.klass(view)));
  $('#xcsv').onclick = () => exportClass().catch(e => alert(e.message));
  view.querySelectorAll('[data-give]').forEach(b => b.onclick = async () => {
    const r = at.rows[+b.dataset.give], sk = r.reasons.find(x => x.kind === 'stuck').skill;
    const due = new Date(Date.now() + 3 * DAY).toISOString().slice(0, 10);
    b.disabled = true;
    try { await api.assignCreate(me, { title: L(SKILL[sk].name), due, skills: [sk], student_id: r.id }); b.textContent = t('attnGiven'); }
    catch (e) { b.disabled = false; b.insertAdjacentHTML('afterend', `<span class="err" role="alert">${esc(e.message)}</span>`); }
  });
  view.querySelectorAll('[data-fixgive]').forEach(b => b.onclick = async () => {
    const r = fx.rows[+b.dataset.fixgive], due = new Date(Date.now() + 3 * DAY).toISOString().slice(0, 10);
    b.disabled = true;
    try { await api.assignCreate(me, { title: L(SKILL[r.skill].name), due, skills: [r.skill], student_id: r.id }); b.textContent = t('attnGiven'); }
    catch (e) { b.disabled = false; b.insertAdjacentHTML('afterend', `<span class="err" role="alert">${esc(e.message)}</span>`); }
  });
  view.querySelectorAll('[data-msg]').forEach(b => b.onclick = async () => {
    const txt = attentionText(at.rows[+b.dataset.msg], lang);
    try { await navigator.clipboard.writeText(txt); b.textContent = t('copied'); } catch { b.insertAdjacentHTML('afterend', `<p class="rtext">${esc(txt)}</p>`); b.remove(); }
  });
  $('#kp').onclick = () => { koff = Math.max(0, koff - PAGE); VIEWS.klass(view); };
  $('#kn').onclick = () => { koff += PAGE; VIEWS.klass(view); };
};

/* Сабақ жоспары: әлсіз дағды бойынша мұғалімге дайын сабақ */
function planTaskHtml(tk, i) {
  const opts = tk.opts.length ? `<ol type="A">${tk.opts.map(o => `<li>${esc(o)}</li>`).join('')}</ol>` : '';
  return `<div class="ptask"><p><b>${i + 1}.</b> ${esc(tk.q)}</p>${tk.stim ? `<blockquote class="stim">${esc(tk.stim)}</blockquote>` : ''}${opts}
    <p class="note"><b>${t('planKey')}:</b> ${esc(tk.key)}. ${esc(tk.why)}</p></div>`;
}
function planView(view, skillId, back) {
  const p = lessonPlan(skillId, CONTENT, lang);
  if (!p) return;
  const st = Object.fromEntries(p.steps.map(s => [s.kind, s]));
  const head = k => `<h3>${t('plan_' + k)} · ${st[k].min} ${t('minutes')}</h3>`;
  const ex = st.exit;
  const exit = !ex ? '' : ex.open ? `${head('exit')}${ex.open.stim ? `<blockquote class="stim">${esc(ex.open.stim)}</blockquote>` : ''}<p><b>${esc(ex.open.prompt)}</b></p>
      <p class="note">${ex.open.words[0]}–${ex.open.words[1]} ${t('words')}</p><table class="tbl"><tbody>${ex.open.rubric.map(c => `<tr><td><b>${esc(c.name)}</b><br><small class="note">${esc(c.desc)}</small></td><td>${c.max}</td></tr>`).join('')}</tbody></table>`
    : `${head('exit')}${planTaskHtml(ex.task, 0)}`;
  view.innerHTML = `<div class="row noprint"><button class="ghost sm" id="bk">${t('planBack')}</button><button class="ghost sm" id="pr">${t('print')}</button><button class="sm" id="pa">${t('planAssign')}</button></div>
    <section class="panel plan"><p class="kicker">${t('planTitle')} · ${p.minutes} ${t('minutes')}</p><h2>${esc(L(SKILL[skillId].name))}</h2>
      ${head('warm')}<div class="example"><p>${esc(st.warm.example)}</p></div>
      ${head('explain')}${st.explain.body.map(x => `<p>${esc(x)}</p>`).join('')}
      ${head('practice')}${st.practice.tasks.map(planTaskHtml).join('')}
      ${exit}<p class="note">${t('planNote')}</p></section>`;
  $('#bk').onclick = back; window.scrollTo(0, 0);
  $('#pr').onclick = () => window.print();
  $('#pa').onclick = async e => {
    const b = e.currentTarget, due = new Date(Date.now() + 7 * DAY).toISOString().slice(0, 10);
    b.disabled = true;
    try { await api.assignCreate(me, { title: L(SKILL[skillId].name), due, skills: [skillId] }); b.textContent = t('planAssigned'); }
    catch (err) { b.disabled = false; b.insertAdjacentHTML('afterend', `<span class="err" role="alert">${esc(err.message)}</span>`); }
  };
}

async function studentCard(view, id, { load = x => api.student(x), back = () => VIEWS.klass(view) } = {}) {
  const s = await load(id);
  const rounds = diagRounds(s.diag, CONTENT);
  const rp = reportPanel(s.state, s.opens, rounds, s.name, s.fix || null);
  view.innerHTML = `<div class="row noprint">${back ? `<button class="ghost sm" id="bk">${t('backToClass')}</button>` : ''}<button class="ghost sm" id="pr">${t('print')}</button></div>
    <section class="panel"><p class="kicker">${t('card')}</p><h2>${esc(s.name)}</h2><div class="bars">${profile(s.state).filter(m => !MODULES.find(x => x.id === m.id).draft).map(m => bar(modName(m.id), m.score)).join('')}</div></section>
    <div class="grid2">${rp.html}${diagPanel(rounds)}</div>${mockPanel(s.mocks)}
    <section class="panel"><h2>${t('skills')}</h2><table class="tbl"><tbody>${SKILLS.filter(x => !MODULES.find(m => m.id === x.module).draft).sort((a, b) => s.state.skills[a.id].p - s.state.skills[b.id].p)
      .map(x => `<tr><td>${esc(L(x.name))}</td><td>${s.state.skills[x.id].n}</td><td style="color:${colOf(s.state.skills[x.id].p)}"><b>${pct(s.state.skills[x.id].p)}%</b></td></tr>`).join('')}</tbody></table></section>`;
  wireCopy(view, rp.text);
  if (back) { $('#bk').onclick = back; window.scrollTo(0, 0); }
  view.querySelector('#pr').onclick = () => window.print();
}

VIEWS.assign = async view => {
  const list = await api.assignList();
  const in7 = new Date(Date.now() + 7 * DAY).toISOString().slice(0, 10);
  const mods = MODULES.filter(m => !m.draft);
  view.innerHTML = `<section class="panel"><h2>${t('assignNew')}</h2>
      <label>${t('aTitle')}<input id="at" maxlength="120"></label>
      <label>${t('due')}<input id="ad" type="date" value="${in7}"></label>
      <p class="note">${t('pickSkills')}</p>
      ${mods.map(m => `<details class="skill"><summary><span>${modName(m.id)}</span></summary>${SKILLS.filter(x => x.module === m.id).map(x => `<label class="opt"><input type="checkbox" name="as" value="${x.id}"> ${esc(L(x.name))}</label>`).join('')}</details>`).join('')}
      <div class="row"><button id="ac">${t('aCreate')}</button></div><p id="am"></p></section>
    <section class="panel"><h2>${t('assign')}</h2>${list.length ? list.map(a => `<div class="hrow"><span>${fmtDate(Date.parse(a.due + 'T12:00:00Z'))}</span><span><b>${esc(a.title)}</b> · ${a.skills.map(x => esc(L(SKILL[x]?.name || x))).join(', ')}${a.student_id ? ` · <span class="tag">${t('forOne')}</span>` : ''}</span><button class="ghost sm" data-ap="${esc(a.id)}">${t('progress')}</button></div><div id="ap-${esc(a.id)}"></div>`).join('') : `<p class="note">${t('noAssign')}</p>`}</section>`;
  $('#ac').onclick = async () => {
    const title = $('#at').value.trim(), due = $('#ad').value, skills = [...view.querySelectorAll('input[name=as]:checked')].map(x => x.value);
    if (!title || !due || !skills.length || skills.length > 8) { $('#am').className = 'err'; $('#am').textContent = t('pickSkills'); return; }
    try { await api.assignCreate(me, { title, due, skills }); VIEWS.assign(view); } catch (e) { $('#am').className = 'err'; $('#am').textContent = e.message; }
  };
  view.querySelectorAll('[data-ap]').forEach(b => b.onclick = async () => {
    const box = $('#ap-' + CSS.escape(b.dataset.ap)), a = list.find(x => x.id === b.dataset.ap);
    if (box.innerHTML) { box.innerHTML = ''; return; }
    const pr = await api.assignProgress(a.id);
    const rows = pr.rows.map(r => ({ ...r, p: assignProgress(a, r.counts) })).sort((x, y) => x.p.pct - y.p.pct || x.name.localeCompare(y.name));
    const done = rows.filter(r => r.p.done).length;
    box.innerHTML = `<p><b>${done} / ${pr.total}</b> ${t('doneN')}</p><table class="tbl"><thead><tr><th>${t('student_')}</th>${a.skills.map(x => `<th>${esc(L(SKILL[x]?.name || x))}</th>`).join('')}<th>%</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${esc(r.name)}</td>${r.p.per.map(q => `<td class="${q.n >= q.need ? 'good' : ''}">${q.n}/${q.need}</td>`).join('')}<td><b>${r.p.pct}%</b></td></tr>`).join('')}</tbody></table>`;
  });
};

VIEWS.queue = async view => {
  const q = await api.queue(30);
  if (!q.rows.length) { view.innerHTML = `<section class="panel"><p>${t('queueEmpty')}</p></section>`; return; }
  view.innerHTML = `<p class="note">${t('inQueue')}: ${q.total}${q.total > q.rows.length ? ` · ${t('shownFirst')} ${q.rows.length}` : ''}</p>` + q.rows.map(o => { const tk = OPEN[o.task_id]; if (!tk) return ''; return `<section class="panel" data-id="${esc(o.id)}"><p class="kicker">${esc(o.name)} · ${new Date(o.created_at).toLocaleString(lang === 'ru' ? 'ru-RU' : 'kk-KZ')} ${o.confidence === 'low' ? '· low' : ''}${(o.copy ?? o.result?.copy ?? 0) >= COPY_FLAG ? ` <span class="tag r">${t('copyTag')} ${Math.round(100 * (o.copy ?? o.result.copy))}%</span>` : ''}</p>
    <h3>${esc(L(tk.prompt))}</h3>${o.revision_of ? `<p class="note"><span class="tag">${t('revisionTag')}</span> ${t('firstVersion')}: ${tk.rubric.reduce((a, c) => a + (o.prev_scores?.[c.id] ?? 0), 0)}/${maxOf(tk)}</p>${o.prev_text ? `<details class="rub"><summary>${t('firstVersion')}</summary><blockquote class="stim">${esc(o.prev_text)}</blockquote></details>` : ''}` : ''}<blockquote class="stim">${esc(o.text)}</blockquote>
    <table class="tbl"><thead><tr><th></th><th>${t('aiScore')}</th><th>${t('teacherScore')}</th></tr></thead><tbody>${tk.rubric.map(c => `<tr><td>${esc(L(c.name))}<br><small class="note">${esc(L(c.desc))}</small></td><td>${o.scores?.[c.id] ?? 0}/${c.max}</td><td><select data-c="${c.id}" aria-label="${esc(t('teacherScore') + ': ' + L(c.name))}">${Array.from({ length: c.max + 1 }, (_, v) => `<option ${v === (o.scores?.[c.id] ?? 0) ? 'selected' : ''}>${v}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>
    <label>${t('note')}<input class="nt" maxlength="500"></label><div class="row"><button class="cf">${t('confirmBtn')}</button><button class="ghost fx">${t('saveFix')}</button></div></section>`; }).join('');
  view.querySelectorAll('section[data-id]').forEach(sec => {
    const id = sec.dataset.id;
    const get = () => Object.fromEntries([...sec.querySelectorAll('select[data-c]')].map(s => [s.dataset.c, +s.value]));
    const go = async ok => { try { await api.review(id, ok, get(), sec.querySelector('.nt').value.trim()); sec.remove(); if (!view.querySelector('section')) VIEWS.queue(view); } catch (e) { sec.insertAdjacentHTML('beforeend', `<p class="err" role="alert">${esc(e.message)}</p>`); } };
    sec.querySelector('.cf').onclick = () => go(true);
    sec.querySelector('.fx').onclick = () => go(false);
  });
};

VIEWS.accuracy = async view => {
  const a = aiAgreement(await api.reviewed(), CONTENT);
  view.innerHTML = `<section class="panel"><div class="stats"><div><b>${a.reviewed}</b><span>${t('reviewed')}</span></div><div><b>${a.exact ?? '—'}${a.exact != null ? '%' : ''}</b><span>${t('exact')} (${a.criteria} ${t('criteriaN')})</span></div><div><b>${a.kappa ?? '—'}</b><span>${t('kappa')}</span></div></div><p class="note">${t('accNote')}</p></section>`;
};

/* ======================================================================
   Methodist
   ====================================================================== */
/* ======================================================================
   Parent
   ====================================================================== */
let childId = null;
VIEWS.child = async view => {
  const kids = await api.children();
  const linkForm = `<section class="panel"><h2>${t('linkChild')}</h2><p class="note">${t('linkChildNote')}</p>
    <div class="row"><input id="pc" maxlength="16" style="max-width:200px" aria-label="${t('linkChild')}"><button id="pl">${t('join')}</button></div><p id="pm" aria-live="polite"></p></section>`;
  if (!kids.length) {
    view.innerHTML = linkForm;
  } else {
    if (!kids.some(k => k.id === childId)) childId = kids[0].id;
    view.innerHTML = `${kids.length > 1 ? `<div class="row">${kids.map(k => `<button class="${k.id === childId ? 'on' : 'ghost'} sm" data-kid="${esc(k.id)}">${esc(k.name)}</button>`).join('')}</div>` : ''}<div id="kc"></div>${DEMO ? '' : `<details class="panel"><summary>${t('linkChild')}</summary>${linkForm}</details>`}`;
    view.querySelectorAll('[data-kid]').forEach(b => b.onclick = () => { childId = b.dataset.kid; VIEWS.child(view); });
    await studentCard($('#kc'), childId, { load: id => api.child(id), back: null });
  }
  $('#pl')?.addEventListener('click', async () => { try { const n = await api.linkParent($('#pc').value.trim()); $('#pm').className = 'ok'; $('#pm').textContent = n; VIEWS.child(view); } catch (e) { $('#pm').className = 'err'; $('#pm').textContent = e.message; } });
};

/* ======================================================================
   Methodist: school
   ====================================================================== */
VIEWS.school = async view => {
  const sc = await api.school();
  const mods = MODULES.filter(m => !m.draft);
  const g = x => x ? `${x.before}→${x.after} <small class="delta">${x.after - x.before >= 0 ? '+' : ''}${x.after - x.before}</small>` : '—';
  view.innerHTML = `<div class="row noprint"><button class="ghost sm" id="xcsv">${t('exportCsv')}</button><button class="ghost sm" id="pr">${t('print')}</button></div><section class="panel"><h2>${t('school')}</h2><div class="stats">
      <div><b>${sc.students}</b><span>${t('schoolStudents')}</span></div>
      <div><b>${sc.active}</b><span>${t('schoolActive')}</span></div>
      <div><b>${sc.rows.length}</b><span>${t('schoolClasses')}</span></div></div></section>
    <section class="panel"><h2>${t('schoolWeak')}</h2>${sc.weak.length ? `<div class="bars">${sc.weak.map(w => `<div class="b"><span>${esc(L(SKILL[w.id].name))}</span><div class="t"><div class="f" style="width:${Math.round(100 * w.low / w.of)}%;background:var(--c4)"></div></div><b>${w.low}/${w.of}</b></div>`).join('')}</div><p class="note">${t('lowOf')}</p>` : `<p class="note">${t('empty')}</p>`}</section>
    <section class="panel scroll" data-role="school"><table class="tbl"><thead><tr><th>${t('curator')}</th><th>${t('schoolStudents')}</th><th>${t('schoolActive')}</th>${mods.map(m => `<th>${modName(m.id)}</th>`).join('')}<th>${t('masteredAvg')}</th><th>${t('growthDiag')}</th><th>${t('growthMock')}</th></tr></thead><tbody>
      ${sc.rows.map(r => `<tr><td><b>${esc(r.name)}</b></td><td>${r.n}</td><td>${r.active}</td>${mods.map(m => `<td style="color:${colOf((r.modules[m.id] ?? 0) / 100)}">${r.modules[m.id] ?? '—'}</td>`).join('')}<td>${r.mastered}</td><td>${g(r.growth?.diag)}</td><td>${g(r.growth?.mock)}</td></tr>`).join('')}</tbody></table>
      <p class="note">${t('schoolNote')}</p></section>`;
  $('#pr').onclick = () => window.print();
  $('#xcsv').onclick = () => {
    const gs = x => x ? `${x.before} → ${x.after}` : '';
    download(`oila-school-${stamp()}.csv`, toCSV([[t('curator'), t('schoolStudents'), t('schoolActive'), ...mods.map(m => L(m.name)), t('masteredAvg'), t('growthDiag'), t('growthMock')],
      ...sc.rows.map(r => [r.name, r.n, r.active, ...mods.map(m => r.modules[m.id] ?? ''), r.mastered, gs(r.growth?.diag), gs(r.growth?.mock)])]));
  };
};

// Банк сапасы: жауапты мағынасын оқымай табуға бола ма (CI-дегі tests/bank.test.mjs-пен бірдей шектер)
// Таңдалған қате нұсқаның талдауы
const missHtml = (task, answer) => missNotes(task, answer, lang).map(m => `<p class="miss"><b>${t('yourPick')}:</b> «${esc(m.opt)}». ${esc(m.text)}</p>`).join('');

let qCache = null;
function qualityPanel() {
  const r = (qCache ||= auditBank(CONTENT, { runs: 100 }))[lang], ps = qCache.perSkill;
  const pc = x => Math.round(100 * x) + '%', ok = c => `<span class="tag ${c ? 'st-ok' : 'st-lock'}">${c ? t('qOk') : t('qBad')}</span>`;
  const few = ps.filter(x => x.n < MIN_PER_SKILL), nmin = Math.min(...ps.map(x => x.n)), nmax = Math.max(...ps.map(x => x.n));
  const dupes = [...r.tasks.duplicates, ...r.diag.duplicates, ...r.tasks.broken, ...r.diag.broken];
  const rows = [
    [t('qLongest'), `${pc(r.tasks.longestShare)} · ${t('diag')} ${pc(r.diag.longestShare)}`, r.tasks.longestShare <= 0.35 && r.diag.longestShare <= 0.35],
    [t('qPos'), r.tasks.posShare.map((x, i) => 'ABCD'[i] + ' ' + pc(x)).join(' · '), r.tasks.posShare.every(x => x <= 0.35)],
    [t('qMock'), `${r.mock.avg.toFixed(1)} / ${r.mock.of}`, r.mock.avg <= 8],
    [t('qPerSkill'), `${nmin}–${nmax}${few.length ? ` · ${few.map(x => esc(L(SKILL[x.skill].name))).join(', ')}` : ''}`, !few.length],
    [t('qDupes'), String(dupes.length), !dupes.length],
  ];
  return `<section class="panel" data-role="quality"><h2>${t('qTitle')}</h2><table class="tbl"><tbody>${rows.map(([a, b, c]) => `<tr><td>${a}</td><td><b>${b}</b></td><td>${ok(c)}</td></tr>`).join('')}</tbody></table>
    <p class="note">${t('qNote')}</p></section>`;
}

VIEWS.bank = async (view, refresh = false) => {
  const st = await api.bank(refresh);
  view.innerHTML = qualityPanel() + `<section class="panel scroll"><div class="row"><p class="note" style="margin:0">${t('bankNote')}</p>${DEMO ? '' : `<button class="ghost sm" id="br">${t('recount')}</button>`}</div><table class="tbl"><thead><tr><th>ID</th><th>${t('task')}</th><th>${t('n')}</th><th>${t('p')}</th><th>${t('disc')}</th><th>${t('flags')}</th></tr></thead><tbody>
    ${st.map(r => `<tr><td><code>${esc(r.id)}</code></td><td>${esc(L(TASK[r.id]?.q || '')).slice(0, 70)}</td><td>${r.n}</td><td>${r.p}</td><td>${r.disc ?? '—'}</td><td>${r.flags.map(f => `<span class="tag st-lock">${t('flag')[f]}</span>`).join(' ')}</td></tr>`).join('')}</tbody></table></section>`;
  $('#br')?.addEventListener('click', () => VIEWS.bank(view, true));
};

/* ======================================================================
   Boot
   ====================================================================== */
(async () => {
  api = DEMO ? makeDemo() : await makeReal();
  try { if (await api.session()) me = await api.profile(); } catch { me = null; }
  route();
  // Интернет қайта қосылғанда сақталған жауаптарды жіберу; қабықты офлайн ашу
  window.addEventListener('online', () => { if (me?.role === 'student') api.flush(me).catch(() => {}); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => {});
})();

/* ======================================================================
   Демо экскурсия: қазылар алқасына 3 минутта рөлдер бойынша
   ====================================================================== */
const TOUR = [
  { role: 'student', tab: 'today', sel: '.diagb', t: { kk: 'Оқушы кіріс диагностикадан бастайды: әр дағдыға бір тапсырма, 20 тапсырма. Нәтижесінен күнделікті жоспар құрылады.', ru: 'Ученик начинает с входной диагностики: по одной задаче на навык, всего 20. По её результату строится ежедневный план.' } },
  { role: 'student', tab: 'today', sel: '#go', t: { kk: 'Күн сайын 20 минут: керек болса сабақ, ең әлсіз дағды бойынша тапсырмалар, қайталау және бір ашық жауап.', ru: 'Каждый день 20 минут: при необходимости урок, задачи по самому слабому навыку, повтор и один открытый ответ.' } },
  { role: 'student', tab: 'today', sel: '[data-role=progress]', t: { kk: 'Күндер сериясы, апталық мақсат (5 күн) және модульдер бойынша профиль.', ru: 'Серия дней подряд, цель недели (5 дней) и профиль по модулям.' } },
  { role: 'student', tab: 'today', sel: '#mt', t: { kk: 'Сынақ тест: 4 модульден 24 тапсырма, 30 минут, көмексіз. Соңында модуль бойынша нәтиже мен қателерді талдау.', ru: 'Пробный тест: 24 задачи из 4 модулей, 30 минут, без подсказок. В конце результат по модулям и разбор ошибок.' } },
  { role: 'student', tab: 'book', sel: 'details.skill', t: { kk: 'Оқулық: әр дағдыға қысқа сабақ, мысал және жиі кездесетін қате.', ru: 'Учебник: по каждому навыку короткий урок, пример и типичная ошибка.' } },
  { role: 'student', tab: 'profile', sel: '.rtext', t: { kk: 'Апталық есеп және ата-анаға арналған код. Ата-ана баласының есебін өзі көреді.', ru: 'Недельный отчёт и код для родителей. Родитель сам видит отчёт своего ребёнка.' } },
  { role: 'curator', tab: 'klass', sel: '[data-role=attention]', t: { kk: 'Мұғалім таңертең кімге жазу керегін көреді: себебі мен дайын хабарлама.', ru: 'Учитель утром видит, кому написать сегодня: причина и готовое сообщение.' } },
  { role: 'curator', tab: 'klass', sel: '[data-role=fixes]', t: { kk: 'Қате шынымен түзелді ме: бір аптадан кейін оқушы басқа екі тапсырманы шешеді. Қайта қателескендер тізімде.', ru: 'Исправлена ли ошибка по-настоящему: через неделю ученик решает две другие задачи. Кто снова ошибся, виден в списке.' } },
  { role: 'curator', tab: 'klass', sel: '[data-role=growth]', t: { kk: 'Сыныптың өсімі: кіріс пен бақылау диагностикасы және сынақ тесттер, модуль бойынша.', ru: 'Рост класса: входная и контрольная диагностика и пробные тесты, по модулям.' } },
  { role: 'curator', tab: 'queue', sel: 'section[data-id]', t: { kk: 'Ашық жауапты AI критерийлер бойынша тексереді. Сенімсіз, үлгіге ұқсас және іріктеме жауаптар мұғалімге түседі.', ru: 'Открытые ответы ИИ проверяет по критериям. Сомнительные, похожие на образец и выборочные попадают к учителю.' } },
  { role: 'curator', tab: 'accuracy', sel: '.stats', t: { kk: 'AI дәлдігі: мұғаліммен сәйкестік және каппа. Осылай AI бағасына қаншалықты сенуге болатынын өлшейміз.', ru: 'Точность ИИ: совпадение с учителем и каппа. Так мы измеряем, насколько можно доверять оценке ИИ.' } },
  { role: 'methodist', tab: 'school', sel: '[data-role=school]', t: { kk: 'Әдіскер бүкіл мектепті көреді: әр мұғалімнің сыныбы, белсенділік, өсім.', ru: 'Методист видит всю школу: класс каждого учителя, активность, рост.' } },
  { role: 'methodist', tab: 'bank', sel: '[data-role=quality]', t: { kk: 'Банк сапасы автоматты тексеріледі: жауапты нұсқаның ұзындығы не орны бойынша табуға болмайды. Төменде әр тапсырманың статистикасы.', ru: 'Качество банка проверяется автоматически: ответ нельзя угадать по длине или месту варианта. Ниже статистика по каждой задаче.' } },
  { role: 'parent', tab: 'child', sel: '.panel', t: { kk: 'Ата-ана тек өз баласының карточкасын көреді: апталық есеп, диагностика, сынақ тест.', ru: 'Родитель видит только карточку своего ребёнка: недельный отчёт, диагностика, пробные тесты.' } },
];
async function tourGo(i) {
  document.querySelector('.tourbar')?.remove();
  document.querySelectorAll('.tour-hl').forEach(e => e.classList.remove('tour-hl'));
  if (i < 0 || i >= TOUR.length) return;
  const st = TOUR[i];
  if (!me || me.role !== st.role) { await api.signIn({ role: st.role }); me = await api.profile(); hist = null; }
  tab = st.tab;
  await route();
  const el = document.querySelector(st.sel);
  const box = el ? (el.closest('.panel') || el) : null;
  if (box) { box.classList.add('tour-hl'); box.scrollIntoView?.({ behavior: 'smooth', block: 'center' }); }
  const bar = document.createElement('div');
  bar.className = 'tourbar';
  bar.innerHTML = `<p class="kicker">${t('tour')} · ${i + 1} / ${TOUR.length} · ${esc(t(st.role))}</p><p>${esc(L(st.t))}</p>
    <div class="row"><button class="ghost sm" id="tbPrev" ${i ? '' : 'disabled'}>${t('tourPrev')}</button>${i < TOUR.length - 1 ? `<button class="sm" id="tbNext">${t('tourNext')}</button>` : `<button class="sm" id="tbEnd">${t('tourEnd')}</button>`}<button class="ghost sm" id="tbClose">${t('tourClose')}</button></div>`;
  document.body.appendChild(bar);
  $('#tbPrev').onclick = () => tourGo(i - 1);
  $('#tbNext')?.addEventListener('click', () => tourGo(i + 1));
  $('#tbEnd')?.addEventListener('click', () => tourGo(-1));
  $('#tbClose').onclick = () => tourGo(-1);
}
