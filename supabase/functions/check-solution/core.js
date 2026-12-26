// Қате картасы: таза функциялар (браузерде де, Node тесттерінде де жұмыс істейді)

export const SKILLS = ['Бөлшектер','Пайыз','Пропорция','Сызықтық теңдеу','Квадрат теңдеу','Теңсіздік','Модуль','Дәреже','Түбір','Логарифм','Прогрессия','Функция графигі','Тригонометрия','Аудан мен периметр','Көлем','Үшбұрыштар','Ықтималдық','Комбинаторика','Орта мән','Қозғалысқа есеп','Жұмысқа есеп','Диаграмма оқу','Логикалық есеп','Бірлік түрлендіру'];
export const ERROR_TYPES = ['Таңба қатесі','Жақша ашу','Есептеу қатесі','Шартты дұрыс оқымау','Формуланы қате қолдану','Бірлікті ұмыту','Логикалық секіріс','Аяқталмаған шешім'];
export const SUBJECTS = ['Математикалық сауаттылық','Математика','Физика'];

const DAY = 86400000;

/** Тексерулерден дағды картасы: әр дағдыдағы қате үлесі (0..1) және тексеру саны. */
export function skillMap(checks) {
  const m = {};
  for (const s of SKILLS) m[s] = { total: 0, errors: 0, rate: 0 };
  for (const c of checks || []) {
    if (!c || !m[c.skill]) continue;
    m[c.skill].total++;
    if (Number.isInteger(c.first_error)) m[c.skill].errors++;
  }
  for (const s of SKILLS) { const x = m[s]; x.rate = x.total ? x.errors / x.total : 0; }
  return m;
}

/** Ең әлсіз дағдылар: тек кем дегенде 1 қатесі барлар, үлесі мен саны бойынша. */
export function weakestSkills(checks, n = 3) {
  const m = skillMap(checks);
  return Object.entries(m)
    .filter(([, v]) => v.errors > 0)
    .sort((a, b) => b[1].rate - a[1].rate || b[1].errors - a[1].errors)
    .slice(0, n)
    .map(([skill, v]) => ({ skill, ...v }));
}

/** 15 минуттық жоспар. */
export function dailyPlan(checks) {
  const minutes = [6, 5, 4], tasks = [3, 3, 2];
  return weakestSkills(checks, 3).map((w, i) => ({
    skill: w.skill, minutes: minutes[i], tasks: tasks[i], video: w.rate > 0.6,
  }));
}

/**
 * Ерте ескерту: 0..100 қауіп балы және себептері.
 * now — мс; checks — бір оқушының тексерулері (created_at ISO).
 */
export function riskScore(checks, now = Date.now()) {
  const list = (checks || []).map(c => ({ ...c, t: new Date(c.created_at).getTime() })).filter(c => !Number.isNaN(c.t));
  const reasons = [];
  if (!list.length) return { score: 60, reasons: ['әлі бірде-бір шешім жібермеді'], lastDays: null };
  const last = Math.max(...list.map(c => c.t));
  const lastDays = Math.floor((now - last) / DAY);
  const w1 = list.filter(c => now - c.t < 7 * DAY);
  const w2 = list.filter(c => now - c.t >= 7 * DAY && now - c.t < 14 * DAY);
  let score = 0;
  if (lastDays >= 3) { score += Math.min(30, lastDays * 4); reasons.push(`${lastDays} күн шешім жіберген жоқ`); }
  if (w2.length >= 3 && w1.length < w2.length * 0.6) {
    const drop = Math.round((1 - w1.length / w2.length) * 100);
    score += Math.min(25, Math.round(drop / 3)); reasons.push(`белсенділік ${drop}%-ға төмендеді`);
  }
  const er = a => a.length ? a.filter(c => Number.isInteger(c.first_error)).length / a.length : 0;
  if (w1.length >= 3 && w2.length >= 3 && er(w1) - er(w2) > 0.15) {
    score += 20; reasons.push(`қате үлесі ${Math.round(er(w2) * 100)}%-дан ${Math.round(er(w1) * 100)}%-ға өсті`);
  }
  const recent = list.filter(c => now - c.t < 14 * DAY && Number.isInteger(c.first_error));
  const counts = {};
  for (const c of recent) { const k = `${c.skill} · ${c.error_type}`; counts[k] = (counts[k] || 0) + 1; }
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 3) { score += Math.min(25, top[1] * 5); reasons.push(`бір қате ${top[1]} рет қайталанды: ${top[0]}`); }
  return { score: Math.max(0, Math.min(100, score)), reasons, lastDays };
}

/** Әдіскерге: дағды мен қате түрі бойынша жиынтық. */
export function aggregate(checks) {
  const bySkill = {}, byType = {};
  let errors = 0;
  for (const c of checks || []) {
    if (!Number.isInteger(c.first_error)) continue;
    errors++;
    if (c.skill) bySkill[c.skill] = (bySkill[c.skill] || 0) + 1;
    if (c.error_type) byType[c.error_type] = (byType[c.error_type] || 0) + 1;
  }
  const sort = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n, share: errors ? n / errors : 0 }));
  return { total: (checks || []).length, errors, bySkill: sort(bySkill), byType: sort(byType) };
}

/** Ата-анаға апталық хабар (қысымсыз, қарапайым). */
export function parentMessage(name, checks, now = Date.now()) {
  const w1 = (checks || []).filter(c => now - new Date(c.created_at).getTime() < 7 * DAY);
  const w2 = (checks || []).filter(c => { const d = now - new Date(c.created_at).getTime(); return d >= 7 * DAY && d < 14 * DAY; });
  const er = a => a.length ? Math.round(a.filter(c => Number.isInteger(c.first_error)).length / a.length * 100) : null;
  const weak = weakestSkills(w1.length ? w1 : checks, 2).map(w => w.skill);
  const r = riskScore(checks, now);
  const lines = [
    `Сәлеметсіз бе! ${name} оқушының осы аптадағы дайындығы туралы қысқаша:`,
    '',
    `• Осы аптада тексерілген шешім: ${w1.length} (өткен аптада ${w2.length}).`,
  ];
  const a = er(w1), b = er(w2);
  if (a !== null && b !== null) lines.push(`• Қате үлесі: ${a}% (өткен аптада ${b}%) — ${a < b ? 'жақсарып келеді' : a > b ? 'біраз өсті' : 'өзгерген жоқ'}.`);
  else if (a !== null) lines.push(`• Қате үлесі: ${a}%.`);
  lines.push(`• Қиындық тудырып жүрген тақырып: ${weak.length ? weak.join(', ') : 'әзірге анық емес'}.`);
  lines.push('', 'Үйде қалай қолдауға болады:', '• Бағаны емес, еңбекті мақтаңыз: «бүгін қанша есеп шығардың?» деп сұраңыз.', '• Күніне 15 минут тыныш уақыт беріңіз, жоспар қосымшада дайын.');
  lines.push(r.score >= 55 ? '• Куратор бұл аптада оқушымен жеке сөйлеседі.' : '• Бағыты дұрыс, жалғастыра берсін.');
  return lines.join('\n');
}

/** AI жауабын тексеру: тізімнен тыс мәндерді null етеді. */
export function sanitizeResult(r) {
  const steps = Array.isArray(r?.steps) ? r.steps.filter(s => typeof s === 'string').slice(0, 30) : [];
  let fe = Number.isInteger(r?.first_error) ? r.first_error : null;
  if (fe !== null && (fe < 0 || fe >= steps.length)) fe = null;
  return {
    steps,
    first_error: fe,
    error_type: fe !== null && ERROR_TYPES.includes(r?.error_type) ? r.error_type : null,
    skill: SKILLS.includes(r?.skill) ? r.skill : null,
    explanation: typeof r?.explanation === 'string' ? r.explanation.slice(0, 1500) : '',
    hint: typeof r?.hint === 'string' ? r.hint.slice(0, 600) : '',
    practice: Array.isArray(r?.practice) ? r.practice.filter(s => typeof s === 'string').slice(0, 5) : [],
    confidence: ['жоғары', 'орташа', 'төмен'].includes(r?.confidence) ? r.confidence : 'төмен',
  };
}

/* ---------- Қате дәптері: аралықпен қайталау ---------- */
export const REVIEW_STEPS = [1, 3, 7]; // күн; үш рет қатарынан шешсе — меңгерілді

/** Қайталау нәтижесінен кейінгі қадам. step: 0..2, mastered — step 3. */
export function nextReview(step, solved, now = Date.now()) {
  const s = Number.isInteger(step) ? step : 0;
  if (!solved) return { step: 0, due: new Date(now + REVIEW_STEPS[0] * DAY).toISOString(), mastered: false };
  const ns = s + 1;
  if (ns >= REVIEW_STEPS.length) return { step: ns, due: null, mastered: true };
  return { step: ns, due: new Date(now + REVIEW_STEPS[ns] * DAY).toISOString(), mastered: false };
}

/** Бүгін қайталайтын қателер (мерзімі жеткен, әлі меңгерілмеген). */
export function dueReviews(checks, now = Date.now()) {
  return (checks || [])
    .filter(c => Number.isInteger(c.first_error) && c.next_review_at && !c.mastered && new Date(c.next_review_at).getTime() <= now)
    .sort((a, b) => new Date(a.next_review_at) - new Date(b.next_review_at));
}

/** Қате дәптерінің жиынтығы. */
export function notebookStats(checks, now = Date.now()) {
  const errs = (checks || []).filter(c => Number.isInteger(c.first_error));
  return { total: errs.length, mastered: errs.filter(c => c.mastered).length, due: dueReviews(checks, now).length };
}

/* ---------- AI дәлдігі (куратор тексерген шешімдер бойынша) ---------- */
export function aiAccuracy(checks) {
  const reviewed = (checks || []).filter(c => c.review_status === 'confirmed' || c.review_status === 'corrected');
  const ok = reviewed.filter(c => c.review_status === 'confirmed').length;
  return { reviewed: reviewed.length, confirmed: ok, rate: reviewed.length ? ok / reviewed.length : null };
}

/** Куратор кезегі: тексеруді күтіп тұрған шешімдер, ескісі бірінші. */
export function reviewQueue(checks) {
  return (checks || []).filter(c => c.review_status === 'needs_review').sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
}

/* ---------- Топтық талдау: бір тақырыпта қанша оқушы қиналады ---------- */
export function groupInsights(checks, days = 14, now = Date.now()) {
  const by = {};
  for (const c of checks || []) {
    if (!Number.isInteger(c.first_error) || !c.skill) continue;
    if (now - new Date(c.created_at).getTime() > days * DAY) continue;
    (by[c.skill] ||= { skill: c.skill, errors: 0, students: new Set() });
    by[c.skill].errors++; by[c.skill].students.add(c.student_id);
  }
  return Object.values(by)
    .map(x => ({ skill: x.skill, errors: x.errors, students: x.students.size }))
    .sort((a, b) => b.students - a.students || b.errors - a.errors);
}
