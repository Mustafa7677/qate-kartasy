// Сабақ жоспары: бір дағды бойынша оқулық + тапсырмалар банкінен 25–30 минуттық сабақ.
// Тек бар мазмұннан құралады, жаңа мәтін ойдан шығарылмайды.

const pick = (o, lang) => (o == null ? '' : typeof o === 'string' ? o : o[lang] ?? o.kk);

export function keyText(task, lang) {
  const opts = task.opts ? pick(task.opts, lang) : [];
  if (task.type === 'number') return `${task.ans}${task.unit ? ' ' + pick(task.unit, lang) : ''}`;
  if (task.type === 'order') return task.ans.map(k => opts[k]).join(' → ');
  return [].concat(task.ans).map(k => opts[k]).join('; ');
}

// Тапсырмаларды түрі бойынша алмастырып таңдайды: алдымен әр түрден біреуден, сосын реті бойынша.
function varied(tasks, n) {
  const out = [], seen = new Set();
  for (const t of tasks) if (out.length < n && !seen.has(t.type)) { out.push(t); seen.add(t.type); }
  for (const t of tasks) if (out.length < n && !out.includes(t)) out.push(t);
  return out;
}

export function lessonPlan(skillId, content, lang = 'kk', { n = 3, perTask = 2 } = {}) {
  const lesson = content.lessons.find(l => l.skill === skillId);
  if (!lesson) return null;
  const bank = content.tasks.filter(t => t.skill === skillId);
  const practice = varied(bank, n);
  const open = content.open.find(o => o.skills.includes(skillId)) || null;
  const spare = bank.find(t => !practice.includes(t)) || null;
  const steps = [
    { kind: 'warm', min: 3, example: pick(lesson.example, lang) },
    { kind: 'explain', min: 7, body: pick(lesson.body, lang) },
    { kind: 'practice', min: perTask * practice.length, tasks: practice.map(t => ({
      id: t.id, type: t.type, stim: pick(t.stim, lang), q: pick(t.q, lang),
      opts: t.opts ? pick(t.opts, lang) : [], key: keyText(t, lang), why: pick(t.why, lang) })) },
  ];
  if (open) steps.push({ kind: 'exit', min: open.minutes || 7, open: {
    id: open.id, stim: pick(open.stim, lang), prompt: pick(open.prompt, lang), words: open.words,
    rubric: open.rubric.map(c => ({ name: pick(c.name, lang), desc: pick(c.desc, lang), max: c.max })) } });
  else if (spare) steps.push({ kind: 'exit', min: perTask, task: {
    id: spare.id, type: spare.type, stim: pick(spare.stim, lang), q: pick(spare.q, lang),
    opts: spare.opts ? pick(spare.opts, lang) : [], key: keyText(spare, lang), why: pick(spare.why, lang) } });
  return { skill: skillId, minutes: steps.reduce((s, x) => s + x.min, 0), steps };
}
