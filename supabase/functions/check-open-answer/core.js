// Ойла: AIT-тренажёр. Таза логика (браузерде, Node тесттерінде және Edge Function-да бірдей).
// Бұл файлдың көшірмесі supabase/functions/check-open-answer/core.js: CI екеуінің бірдей екенін тексереді.

export const LANGS = ['kk', 'ru'];
export const tr = (o, lang) => (o && typeof o === 'object' && !Array.isArray(o)) ? (o[lang] ?? o.kk ?? o.ru ?? '') : (o ?? '');

// AIT модульдері: Ұлттық тестілеу орталығы мен ETS жариялаған жоба құрылымы бойынша (Informburo, 15.10.2026).
export const MODULES = [
  { id: 'ct', name: { kk: 'Сыни ойлау', ru: 'Критическое мышление' } },
  { id: 'aw', name: { kk: 'Академиялық жазу', ru: 'Академическое письмо' } },
  { id: 'rc', name: { kk: 'Зерттеу және коммуникация', ru: 'Исследование и коммуникация' } },
  { id: 'qd', name: { kk: 'Сандық, цифрлық және AI сауаттылығы', ru: 'Количественная, цифровая и ИИ-грамотность' } },
  { id: 'cr', name: { kk: 'Шығармашылық және дизайн ойлау', ru: 'Креативное и дизайн-мышление' }, draft: true },
];

export const SKILLS = [
  { id: 'ct.claim', module: 'ct', pre: [], name: { kk: 'Тезис пен дәлелді ажырату', ru: 'Отличать тезис от аргумента' } },
  { id: 'ct.assume', module: 'ct', pre: ['ct.claim'], name: { kk: 'Жасырын болжамды табу', ru: 'Находить скрытое допущение' } },
  { id: 'ct.fallacy', module: 'ct', pre: ['ct.claim'], name: { kk: 'Логикалық қатені тану', ru: 'Распознавать логическую ошибку' } },
  { id: 'ct.evidence', module: 'ct', pre: ['ct.claim'], name: { kk: 'Дәлелдің күшін бағалау', ru: 'Оценивать силу доказательства' } },
  { id: 'ct.infer', module: 'ct', pre: ['ct.claim'], name: { kk: 'Мәтіннен қорытынды шығару', ru: 'Делать вывод из текста' } },
  { id: 'aw.thesis', module: 'aw', pre: [], name: { kk: 'Тезис құру', ru: 'Формулировать тезис' } },
  { id: 'aw.para', module: 'aw', pre: ['aw.thesis'], name: { kk: 'Абзац құрылымы', ru: 'Строить абзац' } },
  { id: 'aw.counter', module: 'aw', pre: ['aw.para'], name: { kk: 'Қарсы пікірмен жұмыс', ru: 'Работать с контраргументом' } },
  { id: 'aw.link', module: 'aw', pre: [], name: { kk: 'Байланыстырғыш сөздер', ru: 'Связки и логика текста' } },
  { id: 'aw.cite', module: 'aw', pre: [], name: { kk: 'Дереккөзді дұрыс келтіру', ru: 'Корректно ссылаться на источник' } },
  { id: 'rc.question', module: 'rc', pre: [], name: { kk: 'Зерттеу сұрағын құру', ru: 'Формулировать исследовательский вопрос' } },
  { id: 'rc.source', module: 'rc', pre: [], name: { kk: 'Дереккөз сенімділігі', ru: 'Надёжность источника' } },
  { id: 'rc.design', module: 'rc', pre: ['rc.question'], name: { kk: 'Тәжірибе дизайны', ru: 'Дизайн эксперимента' } },
  { id: 'rc.summary', module: 'rc', pre: ['rc.question'], name: { kk: 'Нәтижені нақты жеткізу', ru: 'Точно сообщать результат' } },
  { id: 'qd.chart', module: 'qd', pre: [], name: { kk: 'Кесте мен диаграмма оқу', ru: 'Чтение таблиц и диаграмм' } },
  { id: 'qd.percent', module: 'qd', pre: [], name: { kk: 'Пайыз және өзгеріс', ru: 'Проценты и изменения' } },
  { id: 'qd.stats', module: 'qd', pre: ['qd.percent'], name: { kk: 'Орташа, медиана, шығарынды', ru: 'Среднее, медиана, выбросы' } },
  { id: 'qd.corr', module: 'qd', pre: ['qd.chart'], name: { kk: 'Корреляция және себеп', ru: 'Корреляция и причина' } },
  { id: 'qd.ai', module: 'qd', pre: [], name: { kk: 'AI жауабын тексеру', ru: 'Проверка ответа ИИ' } },
  { id: 'qd.safe', module: 'qd', pre: [], name: { kk: 'Цифрлық қауіпсіздік', ru: 'Цифровая безопасность' } },
  { id: 'cr.ideas', module: 'cr', pre: [], name: { kk: 'Көп идея ұсыну', ru: 'Генерировать идеи' } },
  { id: 'cr.constraint', module: 'cr', pre: ['cr.ideas'], name: { kk: 'Шектеуде шешім табу', ru: 'Решение в ограничениях' } },
  { id: 'cr.user', module: 'cr', pre: [], name: { kk: 'Пайдаланушыны түсіну', ru: 'Понять пользователя' } },
];
export const SKILL = Object.fromEntries(SKILLS.map(s => [s.id, s]));

/* ---------------- Тексеру: жабық тапсырмалар ---------------- */
// Оқушы таңдаған қате нұсқалардың талдауы (content/miss.js). Дұрыс нұсқа мен талдауы жоқ нұсқа қайтпайды.
export function missNotes(task, answer, lang = 'kk') {
  if (!task?.miss || (task.type !== 'single' && task.type !== 'multi')) return [];
  const m = task.miss[lang] || task.miss.kk, opts = task.opts[lang] || task.opts.kk;
  const right = [].concat(task.ans);
  const picked = task.type === 'single' ? (answer === '' || answer == null ? [] : [Number(answer)]) : [].concat(answer ?? []).map(Number);
  return picked.filter(i => !right.includes(i) && m[i]).map(i => ({ opt: opts[i], text: m[i] }));
}

export function scoreClosed(task, answer) {
  if (answer === null || answer === undefined || answer === '') return false;
  switch (task.type) {
    case 'single': return Number(answer) === task.ans;
    case 'multi': {
      const a = [...new Set((answer || []).map(Number))].sort((x, y) => x - y);
      const k = [...task.ans].sort((x, y) => x - y);
      return a.length === k.length && a.every((v, i) => v === k[i]);
    }
    case 'order': return Array.isArray(answer) && answer.length === task.ans.length && answer.every((v, i) => Number(v) === task.ans[i]);
    case 'number': {
      const v = Number(String(answer).replace(/\s/g, '').replace(',', '.'));
      return Number.isFinite(v) && Math.abs(v - task.ans) <= (task.tol ?? 0);
    }
    default: return false;
  }
}

/* ---------------- Меңгеру моделі: Bayesian Knowledge Tracing ---------------- */
export const BKT = { p0: 0.2, learn: 0.15, slip: 0.1 };
export const guessOf = task => task.type === 'single' ? 1 / Math.max(2, task.opts?.kk?.length || 4)
  : task.type === 'multi' ? 0.08 : task.type === 'order' ? 0.05 : 0.02;

export function bkt(p, correct, guess = 0.25, { learn = BKT.learn, slip = BKT.slip } = {}) {
  const post = correct
    ? p * (1 - slip) / (p * (1 - slip) + (1 - p) * guess)
    : p * slip / (p * slip + (1 - p) * (1 - guess));
  return Math.min(0.999, Math.max(0.001, post + (1 - post) * learn));
}

export const REVIEW_DAYS = [1, 3, 7, 14];
const DAY = 86400000;

export function emptySkill() { return { p: BKT.p0, n: 0, ok: 0, last: 0, step: 0, due: 0, read: false }; }
export function initState() { return { skills: Object.fromEntries(SKILLS.map(s => [s.id, emptySkill()])), seen: {}, days: [] }; }

function touchDay(state, now) {
  const d = new Date(now).toISOString().slice(0, 10);
  if (!state.days.includes(d)) state.days.push(d);
}

export function applyClosed(state, task, correct, now = Date.now()) {
  const s = state.skills[task.skill] ||= emptySkill();
  s.p = bkt(s.p, correct, guessOf(task));
  s.n++; if (correct) s.ok++;
  s.last = now;
  s.step = correct ? Math.min(REVIEW_DAYS.length - 1, s.step + (s.n > 1 ? 1 : 0)) : 0;
  s.due = now + REVIEW_DAYS[s.step] * DAY;
  state.seen[task.id] = (state.seen[task.id] || 0) + 1;
  touchDay(state, now);
  return s.p;
}

// Ашық жауап бірнеше дағдыға дәлел болады: үлесі 60%-дан жоғары болса «дұрыс» саналады.
export function applyOpen(state, task, fraction, now = Date.now()) {
  for (const id of task.skills) {
    const s = state.skills[id] ||= emptySkill();
    s.p = bkt(s.p, fraction >= 0.6, 0.05);
    s.n++; if (fraction >= 0.6) s.ok++;
    s.last = now;
    s.due = now + REVIEW_DAYS[fraction >= 0.6 ? Math.min(s.step + 1, REVIEW_DAYS.length - 1) : 0] * DAY;
  }
  state.seen[task.id] = (state.seen[task.id] || 0) + 1;
  touchDay(state, now);
}

export function markRead(state, skill) { (state.skills[skill] ||= emptySkill()).read = true; }

export const unlocked = (state, id) => SKILL[id].pre.every(p => (state.skills[p]?.p ?? 0) >= 0.4 || (state.skills[p]?.n ?? 0) >= 3);
export const dueSkills = (state, now = Date.now()) =>
  SKILLS.filter(s => { const x = state.skills[s.id]; return x && x.n > 0 && x.due <= now; }).map(s => s.id);

export function targetSkill(state, now = Date.now()) {
  const cand = SKILLS.filter(s => unlocked(state, s.id) && (state.skills[s.id]?.p ?? 0) < 0.85);
  if (!cand.length) return dueSkills(state, now)[0] || SKILLS[0].id;
  // Басталып, әлі 50%-ға жетпеген дағды бірінші: оқушы қиын дағдыны тастап кетпейді.
  // Қалғанда ең әлсіз дағды; тең болса, ұзақ қаралмағаны.
  const by = (a, b) => (state.skills[a.id].p - state.skills[b.id].p) || (state.skills[a.id].last - state.skills[b.id].last);
  const stuck = cand.filter(s => state.skills[s.id].n > 0 && state.skills[s.id].p < 0.5).sort(by);
  return (stuck[0] || cand.sort(by)[0]).id;
}

export const MIN = { lesson: 4, task: 1.5 };

function pickTasks(state, tasks, skill, k) {
  return tasks.filter(t => t.skill === skill)
    .sort((a, b) => (state.seen[a.id] || 0) - (state.seen[b.id] || 0) || a.id.localeCompare(b.id))
    .slice(0, k);
}

// Күнделікті сессия: сабақ (керек болса) → мақсатты дағды тапсырмалары → қайталау → бір ашық тапсырма.
export function buildSession(state, content, { now = Date.now(), minutes = 20 } = {}) {
  const T = targetSkill(state, now);
  const mod = SKILL[T].module;
  const items = [];
  let used = 0;
  const st = state.skills[T];
  if (!st.read || st.p < 0.4) { items.push({ kind: 'lesson', skill: T }); used += MIN.lesson; }
  const main = pickTasks(state, content.tasks, T, 3);
  // Сол модульдегі келесі әлсіз дағдыдан тағы бір тапсырма.
  const sib = SKILLS.filter(s => s.module === mod && s.id !== T && unlocked(state, s.id))
    .sort((a, b) => state.skills[a.id].p - state.skills[b.id].p)[0];
  const extra = sib ? pickTasks(state, content.tasks, sib.id, 1) : [];
  const due = dueSkills(state, now).filter(id => id !== T && id !== sib?.id).slice(0, 2);
  const review = due.flatMap(id => pickTasks(state, content.tasks, id, 1));
  const open = content.open
    .filter(o => o.module === mod)
    .sort((a, b) => (b.skills.includes(T) - a.skills.includes(T)) || (state.seen[a.id] || 0) - (state.seen[b.id] || 0))[0];
  for (const t of [...main, ...extra]) { items.push({ kind: 'task', id: t.id }); used += MIN.task; }
  const openMin = open?.minutes ?? 0;
  for (const t of review) { if (used + MIN.task + openMin <= minutes) { items.push({ kind: 'task', id: t.id, review: true }); used += MIN.task; } }
  if (open && used + openMin <= minutes) { items.push({ kind: 'open', id: open.id }); used += openMin; }
  return { target: T, module: mod, items, minutes: used };
}

export const moduleScore = (state, m) => {
  const xs = SKILLS.filter(s => s.module === m).map(s => state.skills[s.id]?.p ?? BKT.p0);
  return Math.round(100 * xs.reduce((a, b) => a + b, 0) / xs.length);
};
export const profile = state => MODULES.map(m => ({ id: m.id, score: moduleScore(state, m.id) }));
export const mastered = state => SKILLS.filter(s => (state.skills[s.id]?.p ?? 0) >= 0.85).length;

export function streak(state, now = Date.now()) {
  const set = new Set(state.days);
  let n = 0;
  for (let d = new Date(now); ; d = new Date(d - DAY)) {
    const key = d.toISOString().slice(0, 10);
    if (set.has(key)) n++; else if (n || key !== new Date(now).toISOString().slice(0, 10)) break;
  }
  return n;
}

// Тарихтан күйді қайта құру (нақты режимде дерекқордағы жазбалардан).
export function replay(attempts = [], opens = [], content) {
  const state = initState();
  const byId = Object.fromEntries([...content.tasks, ...(content.diag || [])].map(t => [t.id, t]));
  const openById = Object.fromEntries(content.open.map(o => [o.id, o]));
  const ev = [
    ...attempts.map(a => ({ t: +new Date(a.created_at), f: () => byId[a.task_id] && applyClosed(state, byId[a.task_id], !!a.correct, +new Date(a.created_at)) })),
    ...opens.filter(o => o.revision_of == null).map(o => ({ t: +new Date(o.created_at), f: () => openById[o.task_id] && applyOpen(state, openById[o.task_id], fractionOf(o, openById[o.task_id]), +new Date(o.created_at)) })),
  ].sort((a, b) => a.t - b.t);
  ev.forEach(e => e.f());
  return state;
}

/* ---------------- Ашық жауап ---------------- */
export const maxOf = task => task.rubric.reduce((a, c) => a + c.max, 0);

// Мұғалім түзеткен балл AI баласынан басым.
export function fractionOf(row, task) {
  const sc = row.teacher_scores || row.scores || {};
  const total = task.rubric.reduce((a, c) => a + Math.min(c.max, Math.max(0, Number(sc[c.id]) || 0)), 0);
  return total / maxOf(task);
}

export function sanitizeOpenResult(raw, task) {
  const byId = Object.fromEntries((raw?.criteria || []).map(c => [c.id, c]));
  const criteria = task.rubric.map(c => {
    const r = byId[c.id] || {};
    const score = Math.min(c.max, Math.max(0, Math.round(Number(r.score) || 0)));
    return { id: c.id, score, max: c.max, evidence: String(r.evidence || '').slice(0, 300), feedback: String(r.feedback || '').slice(0, 500) };
  });
  const conf = ['high', 'medium', 'low'].includes(raw?.confidence) ? raw.confidence : 'low';
  return {
    criteria,
    total: criteria.reduce((a, c) => a + c.score, 0),
    max: maxOf(task),
    summary: String(raw?.summary || '').slice(0, 600),
    next_step: String(raw?.next_step || '').slice(0, 300),
    confidence: conf,
  };
}

export const words = s => (String(s || '').trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;

// Демо режимдегі ережеге негізделген тексеру. Нақты режимде мұны Claude рубрика бойынша жасайды.
const MARK = {
  thesis: /(менің ойымша|менің пікірімше|меніңше|деп ойлаймын|деп санаймын|по-моему|я считаю|я думаю|на мой взгляд|моя позиция|керек|қажет|нужно|следует|должн)/iu,
  because: /(себебі|өйткені|сондықтан|себеп|потому что|так как|поэтому|причина|из-за)/iu,
  example: /(мысалы|мысал ретінде|атап айтқанда|например|к примеру|в частности|\d)/iu,
  counter: /(алайда|бірақ|дегенмен|керісінше|кейбіреулер|однако|но |хотя|с другой стороны|некоторые считают|возражение)/iu,
  conclude: /(қорыта айтқанда|қорытындылай|сонымен|осылайша|демек|таким образом|итак|в итоге|в заключение|следовательно)/iu,
  source: /(дереккөз|сайт|зерттеу|ресми|статистика|источник|исследован|официальн|проверить|тексеру|тексер)/iu,
  caution: /(себеп емес|дәлелдемейді|міндетті түрде емес|мүмкін|байланыс|не означает|не доказывает|возможно|корреляц|связь|необязательно)/iu,
  question: /(\?|қалай|неге|қандай|бар ма|как |почему|какой|ли )/iu,
  limit: /(шектеу|кемшілік|тек |іріктеме аз|ограничен|недостат|выборк|только )/iu,
  number: /\d/u,
};
const LEVEL = { kk: ['Әлі жоқ', 'Ішінара бар', 'Жақсы'], ru: ['Пока нет', 'Частично', 'Хорошо'] };

export function demoCheckOpen(task, text, lang = 'kk') {
  const n = words(text);
  const [lo, hi] = task.words;
  const criteria = task.rubric.map(c => {
    const hits = (c.signals || []).filter(k => MARK[k]?.test(text)).length;
    let score = Math.min(c.max, Math.round((hits / Math.max(1, (c.signals || []).length)) * c.max));
    if (n < lo * 0.6) score = Math.min(score, Math.floor(c.max / 2));
    const lvl = LEVEL[lang][Math.min(2, Math.round(2 * score / c.max))];
    return { id: c.id, score, evidence: '', feedback: `${lvl}. ${tr(c.hint, lang)}` };
  });
  const lenNote = n < lo
    ? (lang === 'kk' ? `Мәтін қысқа: ${n} сөз, кемінде ${lo} керек.` : `Текст короткий: ${n} слов, нужно не меньше ${lo}.`)
    : n > hi ? (lang === 'kk' ? `Мәтін ұзын: ${n} сөз, ${hi}-ден аспағаны жөн.` : `Текст длинный: ${n} слов, лучше не больше ${hi}.`)
      : (lang === 'kk' ? `Көлемі дұрыс: ${n} сөз.` : `Объём подходит: ${n} слов.`);
  return sanitizeOpenResult({
    criteria,
    summary: lenNote,
    next_step: tr(task.next, lang),
    confidence: 'low',
  }, task);
}

/* ---------------- Мұғалім: AI дәлдігі ---------------- */
// Quadratic weighted kappa: екі бағалаушының келісімі (1 = толық, 0 = кездейсоқ деңгейде).
export function qwk(a, b, maxScore) {
  const n = a.length; if (!n) return null;
  const K = maxScore + 1;
  const O = Array.from({ length: K }, () => Array(K).fill(0));
  const ha = Array(K).fill(0), hb = Array(K).fill(0);
  for (let i = 0; i < n; i++) { O[a[i]][b[i]]++; ha[a[i]]++; hb[b[i]]++; }
  let num = 0, den = 0;
  for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) {
    const w = K === 1 ? 0 : ((i - j) ** 2) / ((K - 1) ** 2);
    num += w * O[i][j];
    den += w * ha[i] * hb[j] / n;
  }
  return den === 0 ? 1 : 1 - num / den;
}

export function aiAgreement(rows, content) {
  const openById = Object.fromEntries(content.open.map(o => [o.id, o]));
  const done = rows.filter(r => r.review_status === 'confirmed' || r.review_status === 'corrected');
  let same = 0, tot = 0; const pairsA = [], pairsB = []; let maxS = 0;
  for (const r of done) {
    const t = openById[r.task_id]; if (!t) continue;
    for (const c of t.rubric) {
      const ai = Number(r.scores?.[c.id]) || 0;
      const te = r.review_status === 'confirmed' ? ai : Number(r.teacher_scores?.[c.id] ?? ai) || 0;
      // Әр критерийді 0..2 шкаласына келтіреміз, сонда kappa бір кестеде есептеледі.
      const na = Math.round(2 * ai / c.max), nb = Math.round(2 * te / c.max);
      pairsA.push(na); pairsB.push(nb); maxS = 2;
      tot++; if (ai === te) same++;
    }
  }
  return { reviewed: done.length, criteria: tot, exact: tot ? Math.round(100 * same / tot) : null, kappa: tot ? Math.round(100 * qwk(pairsA, pairsB, maxS)) / 100 : null };
}

export function reviewQueue(rows) {
  return rows.filter(r => r.review_status === 'needs_review')
    .sort((a, b) => (a.confidence === 'low' ? 0 : 1) - (b.confidence === 'low' ? 0 : 1) || new Date(a.created_at) - new Date(b.created_at));
}

/* ---------------- Әдіскер: тапсырма банкінің сапасы ---------------- */
// p = дұрыс жауап үлесі; disc = тапсырманы дұрыс орындау мен оқушының басқа тапсырмалардағы дәлдігі арасындағы корреляция.
export function taskStats(attempts, { minN = 20 } = {}) {
  const byStu = {};
  for (const a of attempts) { (byStu[a.student_id] ||= []).push(a); }
  const acc = {};
  for (const [sid, xs] of Object.entries(byStu)) acc[sid] = { ok: xs.filter(x => x.correct).length, n: xs.length };
  const byTask = {};
  for (const a of attempts) (byTask[a.task_id] ||= []).push(a);
  return Object.entries(byTask).map(([id, xs]) => {
    const n = xs.length, p = xs.filter(x => x.correct).length / n;
    const pts = xs.map(x => {
      const s = acc[x.student_id];
      const rest = s.n > 1 ? (s.ok - (x.correct ? 1 : 0)) / (s.n - 1) : 0.5;
      return [x.correct ? 1 : 0, rest];
    });
    const disc = pearson(pts.map(v => v[0]), pts.map(v => v[1]));
    return { id, n, p: Math.round(100 * p), disc: disc === null ? null : Math.round(100 * disc) / 100 };
  }).map(r => ({ ...r, flags: flagsOf(r, minN) })).sort(byFlags);
}

// Белгілер: p пайызбен (0–100). Серверден келген жолдарға да қолданылады (ait_bank).
export function flagsOf(r, minN = 20) {
  const f = [];
  if (r.n >= minN && r.p > 95) f.push('easy');
  if (r.n >= minN && r.p < 20) f.push('hard');
  if (r.n >= minN && r.disc !== null && r.disc !== undefined && r.disc < -0.15) f.push('key'); // теріс ажырату: кілт қате болуы мүмкін
  return f;
}
const byFlags = (a, b) => b.flags.length - a.flags.length || a.p - b.p;
export const bankFlags = (rows, { minN = 20 } = {}) => rows.map(r => ({ ...r, flags: flagsOf(r, minN) })).sort(byFlags);

function pearson(x, y) {
  const n = x.length; if (n < 3) return null;
  const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

// Сынып: әр оқушының модуль бойынша профилі және сыныптағы ең әлсіз дағдылар.
export function classView(students, content, now = Date.now()) {
  const rows = students.map(s => {
    const st = replay(s.attempts, s.opens, content);
    const last = Math.max(0, ...s.attempts.map(a => +new Date(a.created_at)), ...s.opens.map(o => +new Date(o.created_at)));
    return { id: s.id, name: s.name, profile: profile(st), mastered: mastered(st), idle: last ? Math.floor((now - last) / DAY) : null, state: st };
  });
  const weak = SKILLS.filter(sk => !MODULES.find(m => m.id === sk.module)?.draft).map(sk => {
    const xs = rows.map(r => r.state.skills[sk.id]).filter(x => x.n > 0);
    const low = xs.filter(x => x.p < 0.5).length;
    return { id: sk.id, low, of: xs.length };
  }).filter(w => w.of).sort((a, b) => b.low - a.low || a.id.localeCompare(b.id)).slice(0, 5);
  return { rows, weak };
}

/* ---------------- Масштаб: сервердегі күй және беттеп көрсету ---------------- */
// ait_me() RPC жауабынан күй құру (бүкіл тарихты жүктемей).
export function stateFromServer(me = {}) {
  const st = initState();
  for (const [id, x] of Object.entries(me.skills || {})) {
    if (!st.skills[id]) continue;
    Object.assign(st.skills[id], { p: Number(x.p), n: x.n | 0, ok: x.ok | 0, step: x.step | 0, last: Number(x.last) || 0, due: Number(x.due) || 0 });
  }
  st.seen = { ...(me.seen || {}) };
  st.days = [...(me.days || [])];
  st.week = me.week ? { n: me.week.n | 0, ok: me.week.ok | 0 } : null;
  return st;
}

// ait_class() RPC-мен бірдей пішін: демо режимде және тесттерде қолданылады.
export function classPage(students, content, { q = '', off = 0, lim = 50, now = Date.now() } = {}) {
  const cv = classView(students, content, now);
  const needle = q.trim().toLowerCase();
  const all = cv.rows.filter(r => !needle || r.name.toLowerCase().includes(needle)).map(r => ({
    id: r.id, name: r.name, mastered: r.mastered,
    modules: Object.fromEntries(r.profile.map(m => [m.id, m.score])),
    last: Math.max(0, ...SKILLS.map(sk => r.state.skills[sk.id].last || 0)) || null,
    tot: r.profile.reduce((a, m) => a + m.score, 0),
  })).sort((a, b) => a.tot - b.tot || a.name.localeCompare(b.name));
  return { total: all.length, rows: all.slice(off, off + lim).map(({ tot, ...r }) => r), weak: cv.weak };
}

/* ---------------- Диагностика: кіріс және бақылау ---------------- */
// Екі параллель нұсқа (A, B), әр дағдыға бір тапсырма. Жаттығуда шықпайды.
export const DIAG_EVERY = 28;                              // бақылау диагностикасы 4 аптада бір
const DIAG_GAP = 2 * DAY;                                  // 2 күннен ұзақ үзіліс = жаңа раунд
export const isDiag = id => /^d[AB]\./.test(String(id));
export const formOf = id => String(id)[1];
export const diagItems = (content, form) => (content.diag || []).filter(t => formOf(t.id) === form)
  .sort((a, b) => SKILLS.findIndex(s => s.id === a.skill) - SKILLS.findIndex(s => s.id === b.skill));

// Диагностика жауаптарынан раундтар: әр раундта модуль бойынша дұрыс үлесі.
export function diagRounds(rows = [], content) {
  const size = { A: diagItems(content, 'A').length, B: diagItems(content, 'B').length };
  const byId = Object.fromEntries((content.diag || []).map(t => [t.id, t]));
  const xs = rows.filter(r => isDiag(r.task_id) && byId[r.task_id]).map(r => ({ ...r, t: +new Date(r.created_at) })).sort((a, b) => a.t - b.t);
  const rounds = [];
  for (const r of xs) {
    const form = formOf(r.task_id);
    let cur = rounds[rounds.length - 1];
    if (!cur || cur.form !== form || r.t - cur.end > DIAG_GAP || cur.ids.has(r.task_id)) {
      cur = { form, start: r.t, end: r.t, ids: new Set(), mods: {} };
      rounds.push(cur);
    }
    cur.end = r.t; cur.ids.add(r.task_id);
    const m = SKILL[byId[r.task_id].skill].module;
    const x = cur.mods[m] ||= { ok: 0, n: 0 };
    x.n++; if (r.correct) x.ok++;
  }
  return rounds.map(r => {
    const n = r.ids.size, ok = Object.values(r.mods).reduce((a, m) => a + m.ok, 0);
    return {
      form: r.form, at: r.start, end: r.end, n, of: size[r.form], done: n >= size[r.form], answered: [...r.ids],
      score: n ? Math.round(100 * ok / n) : 0,
      modules: Object.fromEntries(Object.entries(r.mods).map(([m, v]) => [m, Math.round(100 * v.ok / v.n)])),
    };
  });
}

// Не ұсыну керек: кіріс диагностика, жалғастыру, бақылау немесе ештеңе.
export function diagNext(rounds, now = Date.now()) {
  const last = rounds[rounds.length - 1];
  if (!last) return { kind: 'start', form: 'A' };
  if (!last.done && now - last.end <= DIAG_GAP) return { kind: 'resume', form: last.form, skip: last.answered };
  const done = rounds.filter(r => r.done);
  const lastDone = done[done.length - 1];
  if (!lastDone) return { kind: 'start', form: last.form === 'A' ? 'B' : 'A' };
  if (now - lastDone.end >= DIAG_EVERY * DAY) return { kind: 'control', form: lastDone.form === 'A' ? 'B' : 'A' };
  return null;
}

// Бірінші және соңғы аяқталған раунд арасындағы өсім.
export function diagGrowth(rounds) {
  const done = rounds.filter(r => r.done);
  if (done.length < 2) return null;
  const a = done[0], b = done[done.length - 1];
  return {
    from: a.at, to: b.at, before: a.score, after: b.score, delta: b.score - a.score,
    modules: MODULES.filter(m => a.modules[m.id] != null && b.modules[m.id] != null)
      .map(m => ({ id: m.id, before: a.modules[m.id], after: b.modules[m.id], delta: b.modules[m.id] - a.modules[m.id] })),
  };
}

/* ---------------- Апталық есеп (оқушы, ата-ана, мұғалім) ---------------- */
export function weekReport(state, { opens = [], rounds = [], now = Date.now(), content, fix = null } = {}) {
  const since = now - 7 * DAY;
  // Соңғы 7 күнтізбелік күн: бүгін және алдыңғы 6 күн (бұрын 8 күн саналып, «8/7» шығатын)
  const from = new Date(now - 6 * DAY).toISOString().slice(0, 10), to = new Date(now).toISOString().slice(0, 10);
  const days = new Set(state.days.filter(d => d >= from && d <= to)).size;
  const week = state.week || { n: 0, ok: 0 };
  const openMap = Object.fromEntries((content?.open || []).map(o => [o.id, o]));
  const ow = opens.filter(o => o.revision_of == null && +new Date(o.created_at) >= since && openMap[o.task_id]);
  const openAvg = ow.length ? Math.round(100 * ow.reduce((a, o) => a + fractionOf(o, openMap[o.task_id]), 0) / ow.length) : null;
  const focus = SKILLS.filter(s => !MODULES.find(m => m.id === s.module)?.draft && unlocked(state, s.id) && state.skills[s.id].p < 0.85)
    .sort((a, b) => state.skills[a.id].p - state.skills[b.id].p || a.id.localeCompare(b.id)).slice(0, 3).map(s => s.id);
  const strong = SKILLS.filter(s => state.skills[s.id].p >= 0.85).map(s => s.id);
  return {
    days, tasks: week.n, accuracy: week.n ? Math.round(100 * week.ok / week.n) : null,
    opens: ow.length, openAvg, mastered: strong.length, of: SKILLS.length,
    modules: profile(state), focus, due: dueSkills(state, now).length, growth: diagGrowth(rounds),
    // Соңғы 7 күнде 7-күнгі тексерістен өткен және қайта қателескен қателер (fixChecks нәтижесі берілсе)
    fix: fix ? { fixed: fix.closed.filter(c => c.status === 'fixed' && c.at >= since && c.at <= now).length,
      again: fix.closed.filter(c => c.status === 'again' && c.at >= since && c.at <= now).length, open: fix.open.length } : null,
  };
}

// Ата-анаға жіберуге болатын қысқа мәтін (оқушы не мұғалім өзі жібереді).
export function reportText(rep, lang = 'kk', name = '') {
  const N = o => tr(o, lang);
  const ru = lang === 'ru';
  const lines = [];
  lines.push(ru ? `«Ойла», отчёт за неделю${name ? ': ' + name : ''}` : `«Ойла», апталық есеп${name ? ': ' + name : ''}`);
  lines.push(ru ? `Занимался(-ась) ${rep.days} из 7 дней, решено задач: ${rep.tasks}${rep.accuracy != null ? `, верно ${rep.accuracy}%` : ''}.`
    : `7 күннің ${rep.days} күні оқыды, шешілген тапсырма: ${rep.tasks}${rep.accuracy != null ? `, дұрысы ${rep.accuracy}%` : ''}.`);
  if (rep.opens) lines.push(ru ? `Открытых ответов: ${rep.opens}, средний балл ${rep.openAvg}%.` : `Ашық жауап: ${rep.opens}, орташа балл ${rep.openAvg}%.`);
  lines.push(ru ? `Освоено навыков: ${rep.mastered} из ${rep.of}.` : `Меңгерілген дағды: ${rep.of}-нің ${rep.mastered}.`);
  lines.push((ru ? 'Модули: ' : 'Модульдер: ') + rep.modules.filter(m => !MODULES.find(x => x.id === m.id).draft)
    .map(m => `${N(MODULES.find(x => x.id === m.id).name)} ${m.score}%`).join('; ') + '.');
  if (rep.growth) lines.push(ru ? `Диагностика: ${rep.growth.before}% → ${rep.growth.after}% (${rep.growth.delta >= 0 ? '+' : ''}${rep.growth.delta}).`
    : `Диагностика: ${rep.growth.before}% → ${rep.growth.after}% (${rep.growth.delta >= 0 ? '+' : ''}${rep.growth.delta}).`);
  if (rep.fix && (rep.fix.fixed || rep.fix.again)) lines.push(ru ? `Проверка через неделю после ошибки: исправлено ${rep.fix.fixed}, снова ошибка ${rep.fix.again}.`
    : `Қатеден бір апта өткен соңғы тексеріс: түзелді ${rep.fix.fixed}, қайта қате ${rep.fix.again}.`);
  if (rep.focus.length) lines.push((ru ? 'На следующей неделе: ' : 'Келесі аптада: ') + rep.focus.map(id => N(SKILL[id].name)).join(', ') + '.');
  return lines.join('\n');
}

/* ---------------- Мұғалімнің тапсырмасы ---------------- */
// Тапсырма орындалды: әр дағдыға кемінде ASSIGN_N жаттығу жауабы (тапсырма берілгеннен кейін).
export const ASSIGN_N = 3;
export function assignProgress(a, counts = {}) {
  const per = a.skills.map(s => ({ skill: s, n: Math.min(ASSIGN_N, counts[s] | 0), need: ASSIGN_N }));
  const got = per.reduce((x, p) => x + p.n, 0), all = per.length * ASSIGN_N;
  return { per, done: got >= all, pct: all ? Math.round(100 * got / all) : 0 };
}
// Тапсырма берілгеннен кейінгі жауаптарды санау (демо және тест үшін; серверде ait_assign_counts).
export function assignCounts(attempts, a, content) {
  const t0 = +new Date(a.created_at);
  const skillOf = Object.fromEntries([...content.tasks, ...(content.diag || [])].map(t => [t.id, t.skill]));
  const c = Object.fromEntries(a.skills.map(s => [s, 0]));
  for (const x of attempts) {
    if (isDiag(x.task_id) || +new Date(x.created_at) < t0) continue;
    const s = x.skill || skillOf[x.task_id];
    if (s in c) c[s]++;
  }
  return c;
}
// Тапсырманы орындау сессиясы: әр аяқталмаған дағдыға жетпей тұрған тапсырмалар (керек болса, алдымен сабақ).
export function assignSession(state, content, a, counts = {}) {
  const items = [];
  for (const p of assignProgress(a, counts).per) {
    const left = p.need - p.n;
    if (left <= 0) continue;
    const st = state.skills[p.skill];
    if (st && !st.read && st.p < 0.4) items.push({ kind: 'lesson', skill: p.skill });
    for (const t of pickTasks(state, content.tasks, p.skill, left)) items.push({ kind: 'task', id: t.id });
  }
  return items;
}
export function assignClass(students, a, content) {
  const rows = students.filter(s => !a.student_id || s.id === a.student_id).map(s => ({ id: s.id, name: s.name, counts: assignCounts(s.attempts, a, content) }))
    .sort((x, y) => x.name.localeCompare(y.name));
  return { total: rows.length, rows };
}

/* ---------------- Қателермен жұмыс ---------------- */
// Соңғы жауабы қате жаттығу тапсырмалары, жаңасы бірінші (серверде ait_state2.wrong).
export function wrongTasks(attempts = [], lim = 30) {
  const last = new Map();
  for (const a of attempts) {
    if (isDiag(a.task_id)) continue;
    const t = +new Date(a.created_at), cur = last.get(a.task_id);
    if (!cur || t >= cur.t) last.set(a.task_id, { t, ok: !!a.correct });
  }
  return [...last.entries()].filter(([, v]) => !v.ok).sort((x, y) => y[1].t - x[1].t).slice(0, lim).map(([id]) => id);
}

/* ---------------- Сынақ тест ---------------- */
// AIT ресми форматы әлі жарияланбаған: мұнда әр дайын модульден тең тапсырма, араласқан ретпен, уақытпен.
export const MOCK = { perModule: 6, minutes: 30 };
export function mockItems(state, content, { perModule = MOCK.perModule, seed = 1 } = {}) {
  const r = (() => { let x = (seed % 2147483646) + 1; return () => (x = (x * 16807) % 2147483647) / 2147483647; })();
  const out = [];
  for (const m of MODULES.filter(m => !m.draft)) {
    const skills = SKILLS.filter(s => s.module === m.id);
    // Әр дағдыдан кезекпен, аз көргені бірінші; тең болса кездейсоқ
    const pools = skills.map(s => content.tasks.filter(t => t.skill === s.id)
      .map(t => ({ t, k: (state.seen[t.id] || 0) + r() * 0.5 })).sort((a, b) => a.k - b.k).map(x => x.t));
    for (let i = 0; out.filter(t => SKILL[t.skill].module === m.id).length < perModule && i < 50; i++) {
      const pool = pools[i % pools.length];
      const t = pool.shift();
      if (t) out.push(t);
    }
  }
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
// Нәтиже: жауап берілмегені қате саналады.
export function mockResult(items, answers = {}) {
  const mods = {};
  let ok = 0;
  for (const t of items) {
    const m = SKILL[t.skill].module;
    const x = mods[m] ||= { ok: 0, n: 0 };
    x.n++;
    if (answers[t.id] !== undefined && scoreClosed(t, answers[t.id])) { x.ok++; ok++; }
  }
  return {
    n: items.length, ok, score: items.length ? Math.round(100 * ok / items.length) : 0,
    modules: Object.fromEntries(Object.entries(mods).map(([m, v]) => [m, Math.round(100 * v.ok / v.n)])),
    wrong: items.filter(t => !(answers[t.id] !== undefined && scoreClosed(t, answers[t.id]))).map(t => t.id),
  };
}

/* ---------------- Сыныптың өсімі (ait_class_growth-пен бірдей) ---------------- */
// Диагностика: A формасының әр тапсырмасына алғашқы жауап, B формасына соңғы жауап; екі форманы толық тапсырғандар ғана.
// Сынақ тест: екі және одан көп тесті барлар, алғашқысы мен соңғысы. Модуль бойынша: модуль ішіндегі пайыздың орташасы.
export function classGrowth(students, content) {
  const size = { A: diagItems(content, 'A').length, B: diagItems(content, 'B').length };
  const avg = xs => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
  const pct = xs => 100 * xs.filter(x => x.correct).length / xs.length;
  const mod = a => a.skill ? a.skill.split('.')[0] : SKILL[(content.diag || []).find(t => t.id === a.task_id)?.skill]?.module;
  const pick = (atts, form, last) => {
    const xs = atts.filter(a => isDiag(a.task_id) && formOf(a.task_id) === form)
      .sort((a, b) => (+new Date(a.created_at) - +new Date(b.created_at)) * (last ? -1 : 1));
    const seen = new Map();
    for (const a of xs) if (!seen.has(a.task_id)) seen.set(a.task_id, a);
    return [...seen.values()];
  };
  const out = {};
  const pairs = students.map(s => [pick(s.attempts || [], 'A', false), pick(s.attempts || [], 'B', true)])
    .filter(([a, b]) => a.length >= size.A && b.length >= size.B);
  if (pairs.length) {
    const modules = {};
    const ms = [...new Set(pairs.flatMap(([a, b]) => [...a, ...b].map(mod)))].filter(Boolean).sort();
    for (const m of ms) {
      const bs = pairs.map(([a]) => a.filter(x => mod(x) === m)).filter(x => x.length).map(pct);
      const as = pairs.map(([, b]) => b.filter(x => mod(x) === m)).filter(x => x.length).map(pct);
      if (bs.length && as.length) modules[m] = { before: avg(bs), after: avg(as) };
    }
    out.diag = { n: pairs.length, before: avg(pairs.map(([a]) => pct(a))), after: avg(pairs.map(([, b]) => pct(b))), modules };
  }
  const mp = students.map(s => (s.mocks || []).slice().sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at)))
    .filter(xs => xs.length >= 2).map(xs => [xs[0], xs[xs.length - 1]]);
  if (mp.length) {
    const modules = {};
    const ks = [...new Set(mp.flatMap(([f]) => Object.keys(f.modules || {})))].sort();
    for (const k of ks) {
      const ps = mp.filter(([f, l]) => f.modules?.[k] != null && l.modules?.[k] != null);
      if (ps.length) modules[k] = { before: avg(ps.map(([f]) => +f.modules[k])), after: avg(ps.map(([, l]) => +l.modules[k])) };
    }
    out.mock = { n: mp.length, before: avg(mp.map(([f]) => 100 * f.ok / f.n)), after: avg(mp.map(([, l]) => 100 * l.ok / l.n)), modules };
  }
  return out;
}

/* ---------------- Әдіскер: мектеп есебі (ait_school-пен бірдей) ---------------- */
// classes: [{ id, name, students: [{ attempts, opens, mocks }] }]
export function schoolView(classes, content, now = Date.now()) {
  const live = MODULES.filter(m => !m.draft).map(m => m.id);
  const r1 = x => Math.round(10 * x) / 10;
  const all = [];
  const rows = classes.map(c => {
    const st = c.students.map(s => {
      const state = replay(s.attempts || [], s.opens || [], content);
      const last = Math.max(0, ...SKILLS.map(k => state.skills[k.id].last || 0));
      const raw = Object.fromEntries(live.map(m => {
        const xs = SKILLS.filter(k => k.module === m).map(k => state.skills[k.id]?.p ?? BKT.p0);
        return [m, xs.reduce((a, b) => a + b, 0) / xs.length];
      }));
      const x = { state, last, raw, mastered: mastered(state) };
      all.push(x); return x;
    });
    if (!st.length) return null;
    return {
      id: c.id, name: c.name, n: st.length,
      active: st.filter(x => x.last >= now - 7 * DAY).length,
      mastered: r1(st.reduce((a, x) => a + x.mastered, 0) / st.length),
      modules: Object.fromEntries(live.map(m => [m, Math.round(100 * st.reduce((a, x) => a + x.raw[m], 0) / st.length)])),
      growth: classGrowth(c.students, content),
    };
  }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  const weak = SKILLS.filter(k => !MODULES.find(m => m.id === k.module)?.draft).map(k => {
    const xs = all.map(x => x.state.skills[k.id]).filter(x => x.n > 0);
    return { id: k.id, low: xs.filter(x => x.p < 0.5).length, of: xs.length };
  }).filter(w => w.of).sort((a, b) => b.low - a.low || a.id.localeCompare(b.id)).slice(0, 5);
  return { rows, students: all.length, active: all.filter(x => x.last >= now - 7 * DAY).length, weak };
}

/* ---------------- Мұғалім: бүгін кімге жазу керек (ait_attention-пен бірдей) ---------------- */
export const ATTN = { idleDays: 4, stuckN: 4, stuckP: 0.3, dueDays: 2 };
// students: [{ id, name, attempts, opens }], assigns: мұғалімнің тапсырмалары
export function attention(students, assigns, content, { now = Date.now(), lim = 7 } = {}) {
  const today = new Date(now).toISOString().slice(0, 10), until = new Date(now + ATTN.dueDays * DAY).toISOString().slice(0, 10);
  const near = assigns.filter(a => a.due >= today && a.due <= until).sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title));
  const flagged = students.map(s => {
    const st = replay(s.attempts || [], s.opens || [], content);
    const last = Math.max(0, ...SKILLS.map(k => st.skills[k.id].last || 0));
    const reasons = [];
    let score = 0;
    if (!last || last < now - ATTN.idleDays * DAY) {
      const days = last ? Math.floor((now - last) / DAY) : null;
      reasons.push({ kind: 'idle', days }); score += 100 + (days || 0);
    }
    for (const a of near.filter(a => !a.student_id || a.student_id === s.id)) {
      const p = assignProgress(a, assignCounts(s.attempts || [], a, content));
      const done = p.per.reduce((x, q) => x + q.n, 0), need = p.per.length * ASSIGN_N;
      // аяқталмаған ең жақын тапсырма ғана
      if (done < need) { reasons.push({ kind: 'assign', id: a.id, title: a.title, due: a.due, done, need }); score += 50; break; }
    }
    const stuck = SKILLS.filter(k => !MODULES.find(m => m.id === k.module)?.draft)
      .filter(k => st.skills[k.id].n >= ATTN.stuckN && st.skills[k.id].p < ATTN.stuckP)
      .sort((a, b) => st.skills[a.id].p - st.skills[b.id].p || a.id.localeCompare(b.id))[0];
    if (stuck) { reasons.push({ kind: 'stuck', skill: stuck.id, p: Math.round(100 * st.skills[stuck.id].p) / 100 }); score += 10; }
    return reasons.length ? { id: s.id, name: s.name, reasons, score } : null;
  }).filter(Boolean).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return { total: flagged.length, rows: flagged.slice(0, lim).map(({ score, ...r }) => r) };
}

// Мұғалімге дайын хабарлама (мұғалім өзі көшіріп жібереді)
export function attentionText(row, lang = 'kk') {
  const ru = lang === 'ru', first = String(row.name || '').split(' ')[0];
  const dm = d => String(d).slice(8, 10) + '.' + String(d).slice(5, 7);
  const parts = [ru ? `Привет, ${first}!` : `Сәлем, ${first}!`];
  for (const r of row.reasons) {
    if (r.kind === 'idle') parts.push(r.days == null
      ? (ru ? 'Ты ещё не начал(а) занятия в «Ойле». Начни с диагностики, это 15 минут.' : '«Ойлада» әлі бастамадың. Диагностикадан баста, бар болғаны 15 минут.')
      : (ru ? `Ты не занимался(-ась) в «Ойле» ${r.days} дн. 20 минут сегодня помогут не потерять результат.` : `«Ойлада» ${r.days} күн жаттықпадың. Бүгін 20 минут нәтижені сақтап қалуға көмектеседі.`));
    if (r.kind === 'assign') parts.push(ru ? `До ${dm(r.due)} нужно закончить задание «${r.title}»: сделано ${r.done} из ${r.need}.` : `«${r.title}» тапсырмасын ${dm(r.due)} дейін аяқтау керек: ${r.need}-нің ${r.done}-і орындалды.`);
    if (r.kind === 'stuck') parts.push(ru ? `Навык «${tr(SKILL[r.skill].name, lang)}» пока даётся трудно. Открой урок в учебнике и реши ещё 3 задачи, я посмотрю.` : `«${tr(SKILL[r.skill].name, lang)}» дағдысы әзірге қиын. Оқулықтағы сабақты ашып, тағы 3 тапсырма шығар, мен қараймын.`);
  }
  return parts.join(' ');
}

/* ---------------- Ашық жауап: үлгіден не шарттан көшіру ---------------- */
// Жауаптағы 5 сөзден тұратын тізбектердің қанша бөлігі дереккөздерде (шарт, тапсырма, үлгілер, бағдар) бар.
const grams = (s, n = 5) => {
  const w = (String(s || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
  const out = new Set();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(' '));
  return out;
};
export const COPY_FLAG = 0.5;
export function copyScore(text, task) {
  const mine = grams(text);
  if (mine.size < 6) return 0; // тым қысқа: бағаламаймыз
  const src = new Set();
  const add = o => { if (!o) return; for (const v of (typeof o === 'object' ? Object.values(o) : [o])) for (const g of grams(v)) src.add(g); };
  add(task.stim); add(task.prompt); add(task.key);
  for (const a of Object.values(task.anchors || {})) { add(a.full); add(a.part); }
  let hit = 0;
  for (const g of mine) if (src.has(g)) hit++;
  return Math.round(100 * hit / mine.size) / 100;
}

/* ---------------- Excel-ге шығару (CSV) ---------------- */
// Excel орыс/қазақ локалінде ';' бөлгішін күтеді; BOM кириллицаны дұрыс ашады.
export function toCSV(rows) {
  // =, +, -, @ деп басталған мәтін Excel-де формула болып кетпеуі үшін (сандар өзгермейді)
  const cell = v => { let x = v == null ? '' : String(v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(x)) x = "'" + x; return /[;"\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
  return '\uFEFF' + rows.map(r => r.map(cell).join(';')).join('\r\n') + '\r\n';
}

/* ---------------- Қатенің шынымен түзелгенін тексеру ---------------- */
// Қате кеткен дағды бойынша: 3-күні қайталау (сол тапсырма), 7-күннен бастап басқа екі тапсырма.
// Екеуі де дұрыс болса, қате «түзелді»; біреуі қате болса, «қайта қате» және жаңа тексеріс басталады.
// Тексеріс аптасындағы басқа қателер сол тексеріске қосылады (бір дағдыда бір уақытта бір тексеріс).
export const FIX = { practiceDay: 3, checkDay: 7, checkN: 2 };

export function fixStage(c, now = Date.now()) {
  if (now >= c.t0 + FIX.checkDay * DAY) return 'check';
  if (now < c.t0 + FIX.practiceDay * DAY) return 'wait';
  return c.practiced ? 'week' : 'practice';
}

// attempts: [{ task_id, skill?, correct, created_at }] уақыт бойынша кез келген ретпен
export function fixChecks(attempts = [], content, { now = Date.now() } = {}) {
  const skillOf = Object.fromEntries([...(content?.tasks || [])].map(t => [t.id, t.skill]));
  const ev = attempts.filter(a => !isDiag(a.task_id))
    .map((a, i) => ({ id: a.task_id, skill: a.skill || skillOf[a.task_id], ok: !!a.correct, t: +new Date(a.created_at), i }))
    .filter(e => e.skill).sort((a, b) => a.t - b.t || a.i - b.i);
  const open = {}, closed = [];
  const start = e => ({ skill: e.skill, t0: e.t, task: e.id, err: [e.id], practiced: null, done: 0 });
  for (const e of ev) {
    const c = open[e.skill];
    if (!c) { if (!e.ok) open[e.skill] = start(e); continue; }
    if (e.t < c.t0 + FIX.checkDay * DAY) {
      if (!e.ok && !c.err.includes(e.id)) c.err.push(e.id);
      if (c.practiced == null && e.t >= c.t0 + FIX.practiceDay * DAY) c.practiced = e.t;
      continue;
    }
    if (c.err.includes(e.id)) continue;                       // қате кеткен тапсырманы қайта шешу тексеріске саналмайды
    if (!e.ok) { closed.push({ skill: e.skill, t0: c.t0, at: e.t, status: 'again' }); open[e.skill] = start(e); continue; }
    if (++c.done >= FIX.checkN) { closed.push({ skill: e.skill, t0: c.t0, at: e.t, status: 'fixed' }); delete open[e.skill]; }
  }
  return {
    open: Object.values(open).sort((a, b) => a.t0 - b.t0 || a.skill.localeCompare(b.skill))
      .map(c => ({ skill: c.skill, t0: c.t0, task: c.task, err: c.err, practiced: c.practiced != null, done: c.done, stage: fixStage(c, now) })),
    closed,
  };
}

// Оқушының бүгінгі «қатені тексеру» тапсырмалары: 3-күні сол тапсырманы қайталау, 7-күні басқа екі тапсырма
// (алдымен қатеден кейін көрмегендері).
export function fixItems(fix, state, content, { max = 6 } = {}) {
  const items = [];
  for (const c of fix.open.filter(x => x.stage === 'check')) {
    const need = FIX.checkN - c.done;
    const pool = content.tasks.filter(t => t.skill === c.skill && !c.err.includes(t.id))
      .sort((a, b) => (state.seen[a.id] || 0) - (state.seen[b.id] || 0) || a.id.localeCompare(b.id));
    for (const t of pool.slice(0, need)) items.push({ kind: 'task', id: t.id, fix: 'check' });
  }
  for (const c of fix.open.filter(x => x.stage === 'practice')) items.push({ kind: 'task', id: c.task, fix: 'practice' });
  return items.slice(0, max);
}

// Мұғалімге: сынып бойынша қанша қате шынымен түзелді және кім 7-күнгі тексерісте қайта қателесті.
export function fixSummary(students, content, { now = Date.now(), lim = 7 } = {}) {
  let fixed = 0, again = 0, open = 0, due = 0;
  const rows = [];
  for (const s of students) {
    const f = fixChecks(s.attempts || [], content, { now });
    open += f.open.length; due += f.open.filter(c => c.stage === 'check').length;
    const last = {};
    for (const c of f.closed) { if (c.status === 'fixed') fixed++; else again++; if (!last[c.skill] || c.at >= last[c.skill].at) last[c.skill] = c; }
    for (const c of Object.values(last)) if (c.status === 'again') rows.push({ id: s.id, name: s.name, skill: c.skill, at: c.at });
  }
  rows.sort((a, b) => b.at - a.at || a.name.localeCompare(b.name) || a.skill.localeCompare(b.skill));
  return { fixed, again, open, due, total: rows.length, rows: rows.slice(0, lim) };
}
