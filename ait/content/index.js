import { TASKS } from './tasks.js';
import { TASKS2 } from './tasks2.js';
import { TASKS3 } from './tasks3.js';
import { DIAG } from './diag.js';
import { OPEN } from './open.js';
import { LESSONS, INTRO } from './lessons.js';
import { balance } from './balance.js';
import { MISS } from './miss.js';

// Қате нұсқаның талдауын balance-ке дейін қосамыз: ол нұсқалармен бірге жылжиды.
const withMiss = ts => ts.map(t => MISS[t.id] ? { ...t, miss: { kk: MISS[t.id].map(x => x && x[0]), ru: MISS[t.id].map(x => x && x[1]) } } : t);
export const CONTENT = { tasks: balance(withMiss([...TASKS, ...TASKS2, ...TASKS3])), diag: balance(withMiss(DIAG)), open: OPEN, lessons: LESSONS, intro: INTRO };
