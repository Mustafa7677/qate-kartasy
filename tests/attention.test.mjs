// «Бүгін кімге жазу керек» және ашық жауаптағы көшіру.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../ait/lib/core.js';
import { CONTENT } from '../ait/content/index.js';

const DAY = 86400000;
const NOW = Date.parse('2027-02-01T09:00:00Z');
const at = (tk, t, correct) => ({ task_id: tk.id, skill: tk.skill, correct, created_at: new Date(t).toISOString() });
const pool = sk => CONTENT.tasks.filter(t => t.skill === sk);

test('кімге жазу: жаттықпағандар, аяқталмаған тапсырма, тұрып қалған дағды; реті мен себептері', () => {
  const A = { id: 'a1', title: 'Болжам', skills: ['ct.assume'], due: '2027-02-02', created_at: new Date(NOW - 3 * DAY).toISOString() };
  const far = { id: 'a2', title: 'Кейін', skills: ['qd.corr'], due: '2027-02-20', created_at: new Date(NOW - 3 * DAY).toISOString() };
  const ok = { id: 'ok', name: 'Әли', attempts: [...pool('ct.assume').slice(0, 3).map((t, i) => at(t, NOW - DAY + i, true))] };
  const idle = { id: 'i', name: 'Бота', attempts: [at(pool('ct.claim')[0], NOW - 6 * DAY, true)] };
  const fresh = { id: 'n', name: 'Ваня', attempts: [] };
  const stuck = { id: 's', name: 'Гүл', attempts: [...pool('qd.corr').slice(0, 4), ...pool('qd.corr').slice(0, 2)].map((t, i) => at(t, NOW - DAY + i, false)) };
  const a = C.attention([ok, idle, fresh, stuck], [far, A], CONTENT, { now: NOW });
  assert.equal(a.total, 3);
  assert.deepEqual(a.rows.map(r => r.name), ['Бота', 'Ваня', 'Гүл']);
  assert.deepEqual(a.rows[0].reasons.map(r => r.kind), ['idle', 'assign']);
  assert.equal(a.rows[0].reasons[0].days, 6);
  assert.deepEqual(a.rows[1].reasons[0], { kind: 'idle', days: null });
  assert.deepEqual(a.rows[2].reasons.map(r => r.kind), ['assign', 'stuck']);
  assert.equal(a.rows[2].reasons[1].skill, 'qd.corr');
  assert.equal(a.rows[2].reasons[0].done, 0); assert.equal(a.rows[2].reasons[0].need, 3);
  for (const lang of ['kk', 'ru']) {
    const txt = C.attentionText(a.rows[0], lang);
    assert.ok(txt.includes('Бота') && txt.includes('6') && txt.includes('Болжам'), txt);
  }
  assert.ok(C.attentionText(a.rows[2], 'ru').includes(C.tr(C.SKILL['qd.corr'].name, 'ru')));
});

test('көшіру: үлгіні не шартты қайталаған жауап белгіленеді, өз сөзімен жазылғаны жоқ', () => {
  const o = CONTENT.open.find(x => x.id === 'ct.open.1');
  const copied = o.anchors.assume.full.ru + ' ' + o.anchors.data.full.ru;
  assert.ok(C.copyScore(copied, o) >= C.COPY_FLAG);
  const stim = o.stim.kk;
  assert.ok(C.copyScore(stim, o) >= C.COPY_FLAG);
  const own = 'Мне кажется, что плата за въезд ударит прежде всего по тем, кто живёт в пригороде и каждый день возит детей в школу. Сначала надо узнать, сколько автобусов ходит в центр в час пик и сколько людей в них помещается.';
  assert.ok(C.copyScore(own, o) < 0.2, String(C.copyScore(own, o)));
  assert.equal(C.copyScore('коротко', o), 0);
});
