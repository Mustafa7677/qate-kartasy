// Тапсырмалар банкінің сапа аудиті: жауапты мағынасын оқымай-ақ табуға мүмкіндік беретін белгілерді іздейді.
// CI тесті (tests/bank.test.mjs) шектен асса құлайды, `node tools/bank-audit.mjs` толық есепті шығарады.
import { mockItems, mockResult, initState, SKILLS, MODULES } from './core.js';

const LANGS = ['kk', 'ru'];
const longestIdx = opts => { let b = 0; opts.forEach((o, i) => { if (o.length > opts[b].length) b = i; }); return b; };

export function guessLongest(task, lang) {
  if (task.type === 'single') return longestIdx(task.opts[lang]);
  if (task.type === 'multi') return [longestIdx(task.opts[lang])];
  return undefined;
}

export function auditGroup(tasks, lang) {
  const singles = tasks.filter(t => t.type === 'single');
  const pos = [0, 0, 0, 0, 0, 0];
  let longest = 0; const gaps = [], dup = [], bad = [];
  for (const t of tasks) {
    if (!t.opts) continue;
    const o = t.opts[lang];
    if (o.length !== t.opts[LANGS.find(l => l !== lang)].length) bad.push(t.id + ': kk/ru нұсқа саны әртүрлі');
    if (o.some(x => !String(x).trim())) bad.push(t.id + ': бос нұсқа');
    if (new Set(o.map(x => x.trim().toLowerCase())).size !== o.length) dup.push(t.id);
  }
  for (const t of singles) {
    pos[t.ans]++;
    const L = t.opts[lang].map(x => x.length), c = L[t.ans], other = Math.max(...L.filter((_, i) => i !== t.ans));
    if (c > other) { longest++; if (c / other >= 1.5) gaps.push(t.id); }
  }
  const n = singles.length;
  return { n, longestShare: n ? longest / n : 0, posShare: pos.slice(0, 4).map(x => (n ? x / n : 0)), bigGap: gaps, duplicates: dup, broken: bad };
}

// «Ең ұзын нұсқаны таңда» стратегиясымен сынақ тесттің орташа нәтижесі (тапсырмалар саны бойынша).
export function longestMockScore(content, lang, runs = 300) {
  let sum = 0, n = 0;
  for (let seed = 1; seed <= runs; seed++) {
    const items = mockItems(initState(), content, { seed });
    const answers = Object.fromEntries(items.map(t => [t.id, guessLongest(t, lang)]));
    const r = mockResult(items, answers);
    sum += r.ok; n = r.n;
  }
  return { avg: sum / runs, of: n };
}

// Әр дағдыға кемінде осынша жаттығу: 7-күнгі тексеріске оқушы көрмеген тапсырма қалуы үшін
export const MIN_PER_SKILL = 8;

export function auditBank(content, { runs = 300 } = {}) {
  const out = {};
  for (const lang of LANGS) out[lang] = {
    tasks: auditGroup(content.tasks, lang), diag: auditGroup(content.diag, lang), mock: longestMockScore(content, lang, runs),
  };
  // Дайын модульдердегі әр дағдыға жаттығу тапсырмаларының саны (7-күнгі тексеріске жаңа тапсырма керек)
  out.perSkill = SKILLS.filter(s => !MODULES.find(m => m.id === s.module)?.draft)
    .map(s => ({ skill: s.id, n: content.tasks.filter(t => t.skill === s.id).length }));
  return out;
}
