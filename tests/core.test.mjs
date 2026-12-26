import test from 'node:test';
import assert from 'node:assert/strict';
import { skillMap, weakestSkills, riskScore, aggregate, parentMessage, sanitizeResult, dailyPlan } from '../lib/core.js';

const NOW = Date.parse('2027-03-20T12:00:00Z');
const d = n => new Date(NOW - n * 86400000).toISOString();
const c = (days, skill, err = 1, type = 'Жақша ашу') => ({ created_at: d(days), skill, first_error: err, error_type: err === null ? null : type });

test('skillMap санайды', () => {
  const m = skillMap([c(1, 'Пайыз'), c(2, 'Пайыз', null), c(3, 'Модуль')]);
  assert.equal(m['Пайыз'].total, 2);
  assert.equal(m['Пайыз'].errors, 1);
  assert.equal(m['Пайыз'].rate, 0.5);
  assert.equal(m['Модуль'].rate, 1);
});

test('weakestSkills тек қатесі барын қайтарады', () => {
  const w = weakestSkills([c(1, 'Пайыз', null), c(1, 'Модуль'), c(1, 'Модуль'), c(1, 'Көлем'), c(1, 'Көлем', null)]);
  assert.deepEqual(w.map(x => x.skill), ['Модуль', 'Көлем']);
});

test('dailyPlan үш тапсырмадан аспайды', () => {
  const p = dailyPlan([c(1, 'Пайыз'), c(1, 'Модуль'), c(1, 'Көлем'), c(1, 'Дәреже')]);
  assert.equal(p.length, 3);
  assert.equal(p[0].minutes, 6);
});

test('riskScore: бос тізім', () => {
  assert.equal(riskScore([], NOW).score, 60);
});

test('riskScore: белсенді, қатесіз оқушы төмен', () => {
  const list = [0, 1, 2, 3, 8, 9, 10].map(n => c(n, 'Пайыз', null));
  assert.equal(riskScore(list, NOW).score, 0);
});

test('riskScore: кірмей кеткен, қатесін қайталаған оқушы жоғары', () => {
  const list = [5, 6, 7, 8, 9, 10, 11].map(n => c(n, 'Теңсіздік', 1, 'Таңба қатесі'));
  const r = riskScore(list, NOW);
  assert.ok(r.score >= 40, `score ${r.score}`);
  assert.ok(r.reasons.some(x => x.includes('қайталанды')));
  assert.equal(r.lastDays, 5);
});

test('aggregate үлестерді есептейді', () => {
  const a = aggregate([c(1, 'Пайыз'), c(1, 'Пайыз'), c(1, 'Модуль', 1, 'Таңба қатесі'), c(1, 'Модуль', null)]);
  assert.equal(a.total, 4);
  assert.equal(a.errors, 3);
  assert.equal(a.bySkill[0].name, 'Пайыз');
  assert.equal(Math.round(a.bySkill[0].share * 100), 67);
});

test('parentMessage аты мен апталық санды қамтиды', () => {
  const m = parentMessage('Әлібек', [c(1, 'Пайыз'), c(2, 'Пайыз', null), c(9, 'Модуль')], NOW);
  assert.match(m, /Әлібек/);
  assert.match(m, /тексерілген шешім: 2 \(өткен аптада 1\)/);
});

test('sanitizeResult тізімнен тыс мәнді алып тастайды', () => {
  const r = sanitizeResult({ steps: ['a', 'b'], first_error: 5, error_type: 'X', skill: 'Ойдан', confidence: 'өте' });
  assert.equal(r.first_error, null);
  assert.equal(r.skill, null);
  assert.equal(r.confidence, 'төмен');
  const ok = sanitizeResult({ steps: ['a', 'b'], first_error: 1, error_type: 'Жақша ашу', skill: 'Пайыз', confidence: 'жоғары', practice: ['x'] });
  assert.equal(ok.first_error, 1);
  assert.equal(ok.error_type, 'Жақша ашу');
});

import { nextReview, dueReviews, notebookStats, aiAccuracy, reviewQueue, groupInsights, REVIEW_STEPS } from '../lib/core.js';

test('nextReview: шешсе келесі қадамға, шешпесе басына', () => {
  const a = nextReview(0, true, NOW);
  assert.equal(a.step, 1);
  assert.equal(Date.parse(a.due) - NOW, REVIEW_STEPS[1] * 86400000);
  const b = nextReview(2, true, NOW);
  assert.equal(b.mastered, true);
  assert.equal(b.due, null);
  const c = nextReview(2, false, NOW);
  assert.equal(c.step, 0);
  assert.equal(c.mastered, false);
});

test('dueReviews тек мерзімі жеткен және меңгерілмеген қателерді алады', () => {
  const list = [
    { first_error: 1, next_review_at: d(1), mastered: false },
    { first_error: 1, next_review_at: new Date(NOW + 86400000).toISOString(), mastered: false },
    { first_error: 1, next_review_at: d(2), mastered: true },
    { first_error: null, next_review_at: d(2) },
  ];
  assert.equal(dueReviews(list, NOW).length, 1);
  assert.deepEqual(notebookStats(list, NOW), { total: 3, mastered: 1, due: 1 });
});

test('aiAccuracy мен reviewQueue', () => {
  const list = [
    { review_status: 'confirmed' }, { review_status: 'confirmed' }, { review_status: 'corrected' },
    { review_status: 'needs_review', created_at: d(1) }, { review_status: 'needs_review', created_at: d(3) }, { review_status: 'auto' },
  ];
  const a = aiAccuracy(list);
  assert.equal(a.reviewed, 3);
  assert.equal(Math.round(a.rate * 100), 67);
  assert.equal(aiAccuracy([]).rate, null);
  const q = reviewQueue(list);
  assert.equal(q.length, 2);
  assert.equal(q[0].created_at, d(3));
});

test('groupInsights оқушы санымен реттейді', () => {
  const list = [
    { ...c(1, 'Пайыз'), student_id: 'a' }, { ...c(2, 'Пайыз'), student_id: 'b' },
    { ...c(1, 'Модуль'), student_id: 'a' }, { ...c(1, 'Модуль'), student_id: 'a' }, { ...c(1, 'Модуль'), student_id: 'a' },
    { ...c(30, 'Көлем'), student_id: 'c' },
  ];
  const g = groupInsights(list, 14, NOW);
  assert.equal(g[0].skill, 'Пайыз');
  assert.equal(g[0].students, 2);
  assert.equal(g.find(x => x.skill === 'Көлем'), undefined);
});
