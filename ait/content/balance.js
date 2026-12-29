// Дұрыс жауаптың орнын теңестіру. Бастапқы файлдарда дұрыс жауап көбіне A не B орнында тұрды,
// бұл жауапты ашып қоятын белгі. Мұнда әр тапсырманың нұсқалары тұрақты түрде (id бойынша) қайта
// реттеледі: тапсырмалар id-хэші бойынша сұрыпталып, дұрыс жауап кезекпен A, B, C, D орындарына қойылады.
// Нәтиже әр жүктеуде бірдей, сондықтан сақталған жауаптар мен статистика өзгермейді.

export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const move = (arr, from, to) => { const a = arr.slice(); const [x] = a.splice(from, 1); a.splice(to, 0, x); return a; };
const rot = (arr, k) => arr.map((_, i) => arr[(i - k + arr.length) % arr.length]);

export function balance(tasks) {
  const singles = tasks.filter(t => t.type === 'single').sort((a, b) => hash(a.id) - hash(b.id) || (a.id < b.id ? -1 : 1));
  const target = new Map(singles.map((t, k) => [t.id, k % t.opts.kk.length]));
  return tasks.map(t => {
    if (t.type === 'single') {
      const to = target.get(t.id), from = t.ans;
      if (to === from) return t;
      return { ...t, ans: to, opts: { kk: move(t.opts.kk, from, to), ru: move(t.opts.ru, from, to) },
        ...(t.miss ? { miss: { kk: move(t.miss.kk, from, to), ru: move(t.miss.ru, from, to) } } : {}) };
    }
    if (t.type === 'multi') {
      const n = t.opts.kk.length, k = hash(t.id) % n;
      if (!k) return t;
      return { ...t, ans: t.ans.map(i => (i + k) % n).sort((a, b) => a - b), opts: { kk: rot(t.opts.kk, k), ru: rot(t.opts.ru, k) },
        ...(t.miss ? { miss: { kk: rot(t.miss.kk, k), ru: rot(t.miss.ru, k) } } : {}) };
    }
    return t;
  });
}
