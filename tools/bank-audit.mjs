// Тапсырмалар банкінің сапа есебі: node tools/bank-audit.mjs
import { CONTENT } from '../ait/content/index.js';
import { auditBank } from '../ait/lib/audit.js';
const pc = x => (100 * x).toFixed(1) + '%';
const r = auditBank(CONTENT);
for (const [lang, g] of Object.entries(r)) {
  if (lang === 'perSkill') continue;
  console.log(`\n== ${lang.toUpperCase()}`);
  for (const k of ['tasks', 'diag']) {
    const a = g[k];
    console.log(`${k}: ${a.n} бір жауапты · ең ұзыны дұрыс ${pc(a.longestShare)} (кездейсоқ ~25%) · орындар A–D ${a.posShare.map(pc).join(' / ')}`);
    if (a.bigGap.length) console.log('  дұрыс нұсқа басқалардан 1,5 есе ұзын:', a.bigGap.join(', '));
    if (a.duplicates.length) console.log('  қайталанған нұсқалар:', a.duplicates.join(', '));
    if (a.broken.length) console.log('  ақау:', a.broken.join('; '));
  }
  console.log(`сынақ тест, «ең ұзынын таңда» стратегиясы: орта есеппен ${g.mock.avg.toFixed(2)} / ${g.mock.of}`);
}
const ns = r.perSkill.map(x => x.n);
console.log(`\n== Дағдыға тапсырма: ${Math.min(...ns)}–${Math.max(...ns)} (${ns.length} дағды)`);
