import { TASKS } from './tasks.js';
import { TASKS2 } from './tasks2.js';
import { TASKS3 } from './tasks3.js';
import { DIAG } from './diag.js';
import { OPEN } from './open.js';
import { LESSONS, INTRO } from './lessons.js';
import { balance } from './balance.js';
export const CONTENT = { tasks: balance([...TASKS, ...TASKS2, ...TASKS3]), diag: balance(DIAG), open: OPEN, lessons: LESSONS, intro: INTRO };
