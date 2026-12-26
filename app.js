import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { SKILLS, SUBJECTS, ERROR_TYPES, skillMap, dailyPlan, riskScore, aggregate, parentMessage, weakestSkills, nextReview, dueReviews, notebookStats, aiAccuracy, reviewQueue, groupInsights } from './lib/core.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
const DEMO = !SUPABASE_URL || !SUPABASE_ANON_KEY;
const ROLE_KK = { student: 'Оқушы', curator: 'Куратор', parent: 'Ата-ана', methodist: 'Әдіскер' };

/* ---------- colours ---------- */
const stops = [[59, 79, 216], [79, 193, 198], [247, 228, 99], [232, 69, 44]];
const col = v => { v = Math.max(0, Math.min(1, v)) * 3; const i = Math.min(2, Math.floor(v)), t = v - i, a = stops[i], b = stops[i + 1]; return `rgb(${a.map((x, k) => Math.round(x + (b[k] - x) * t)).join(',')})`; };
const txt = v => v < .33 ? '#fff' : '#0b1433';

/* ---------- image: shrink to ≤1600px JPEG ---------- */
async function imageToBase64(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.85);
  return { base64: url.split(',')[1], mediaType: 'image/jpeg', preview: url };
}

/* ======================================================================
   Backend: real (Supabase) or demo (in memory)
   ====================================================================== */
async function makeReal() {
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2.49.1');
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  return {
    async session() { return (await sb.auth.getSession()).data.session; },
    onAuth(cb) { sb.auth.onAuthStateChange(() => cb()); },
    async signUp({ email, password, role, name }) {
      const r = await sb.auth.signUp({ email, password, options: { data: { role, display_name: name } } });
      if (r.error) throw new Error(r.error.message);
      if (!r.data.session) return 'confirm';
      return 'ok';
    },
    async signIn({ email, password }) { must(await sb.auth.signInWithPassword({ email, password })); },
    async signOut() { await sb.auth.signOut(); },
    async profile() { const u = (await sb.auth.getUser()).data.user; return must(await sb.from('profiles').select('*').eq('id', u.id).single()); },
    async joinCurator(code) { return must(await sb.rpc('join_curator', { code })); },
    async linkParent(code) { return must(await sb.rpc('link_parent', { code })); },
    async checksOf(ids) {
      if (!ids.length) return [];
      return must(await sb.from('checks').select('*').in('student_id', ids).order('created_at', { ascending: false }).limit(2000));
    },
    async myStudents(me) { return must(await sb.from('profiles').select('id, display_name').eq('curator_id', me.id).order('display_name')); },
    async myChildren(me) {
      const links = must(await sb.from('parent_links').select('student_id').eq('parent_id', me.id));
      const ids = links.map(l => l.student_id);
      if (!ids.length) return [];
      return must(await sb.from('profiles').select('id, display_name').in('id', ids));
    },
    async allChecks() { return must(await sb.from('checks').select('skill, error_type, first_error, created_at, review_status').order('created_at', { ascending: false }).limit(5000)); },
    async check(payload) {
      const r = await sb.functions.invoke('check-solution', { body: payload });
      if (r.error) { let m = r.error.message; try { m = (await r.error.context.json()).error || m; } catch {} throw new Error(m); }
      return r.data;
    },
    async retry(checkId, solved) { must(await sb.rpc('record_retry', { check_id: checkId, solved })); },
    async review(checkId, ok, fe, sk, et, note) { must(await sb.rpc('review_check', { check_id: checkId, ok, fe, sk, et, note })); },
    async photoUrl(path) { if (!path) return null; const r = await sb.storage.from('solutions').createSignedUrl(path, 600); return r.data?.signedUrl || null; },
    async draft(studentId, question) {
      const r = await sb.functions.invoke('check-solution', { body: { mode: 'draft', student_id: studentId, question } });
      if (r.error) { let m = r.error.message; try { m = (await r.error.context.json()).error || m; } catch {} throw new Error(m); }
      return r.data.text;
    },
  };
}

function makeDemo() {
  const now = Date.now(), DAY = 86400000;
  const names = ['Әлібек Н.', 'Аружан С.', 'Дамир Қ.', 'Мадина Ж.', 'Ерасыл Т.', 'Айгерім Б.', 'Нұрсұлтан А.', 'Томирис Е.'];
  const students = names.map((n, i) => ({ id: 's' + i, display_name: n, role: 'student', curator_id: 'c0', parent_code: 'DEMO0' + i }));
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const checks = []; let id = 1;
  students.forEach((s, i) => {
    const profile = [{ gap: 5, err: .8, weak: ['Қозғалысқа есеп', 'Теңсіздік'] }, { gap: 0, err: .2, weak: ['Ықтималдық'] }, { gap: 7, err: .7, weak: ['Функция графигі', 'Модуль'] }, { gap: 0, err: .15, weak: ['Логарифм'] }, { gap: 2, err: .55, weak: ['Пайыз', 'Пропорция'] }, { gap: 1, err: .4, weak: ['Жұмысқа есеп'] }, { gap: 9, err: .5, weak: ['Комбинаторика'] }, { gap: 0, err: .1, weak: ['Тригонометрия'] }][i];
    for (let k = 0; k < 26; k++) {
      const daysAgo = profile.gap + Math.floor(rnd() * 14);
      const weakPick = rnd() < .6;
      const skill = weakPick ? profile.weak[Math.floor(rnd() * profile.weak.length)] : SKILLS[Math.floor(rnd() * SKILLS.length)];
      const isErr = rnd() < (weakPick ? profile.err : profile.err / 2);
      const created = now - daysAgo * DAY - rnd() * DAY;
      const r = rnd(), step = Math.floor(rnd() * 3);
      checks.push({ id: id++, student_id: s.id, subject: SUBJECTS[0], skill, first_error: isErr ? 1 : null, error_type: isErr ? (weakPick ? 'Шартты дұрыс оқымау' : ERROR_TYPES[Math.floor(rnd() * ERROR_TYPES.length)]) : null,
        task: isErr ? `${skill}: үлгі есеп №${id}` : '', steps: ['Шартты жазу', 'Бірінші түрлендіру', 'Жауап'], explanation: isErr ? 'Үлгі түсіндірме: шарттағы бір мәлімет ескерілмеген.' : '', practice: isErr ? ['Ұқсас есеп 1', 'Ұқсас есеп 2'] : [],
        confidence: r < .15 ? 'төмен' : 'жоғары', review_status: r < .2 ? 'needs_review' : r < .55 ? (rnd() < .86 ? 'confirmed' : 'corrected') : 'auto',
        review_step: isErr ? step : 0, mastered: isErr && rnd() < .2, next_review_at: isErr ? new Date(created + [1, 3, 7][step] * DAY).toISOString() : null,
        created_at: new Date(created).toISOString() });
    }
  });
  const users = {
    student: { id: 's0', role: 'student', display_name: 'Әлібек Н.', curator_id: 'c0', parent_code: 'DEMO00' },
    curator: { id: 'c0', role: 'curator', display_name: 'Демо куратор', join_code: 'DEMO42' },
    parent: { id: 'p0', role: 'parent', display_name: 'Демо ата-ана' },
    methodist: { id: 'm0', role: 'methodist', display_name: 'Демо әдіскер' },
  };
  let current = null;
  const DEMO_RES = { steps: ['3x − 7 = 2(x + 4)', '3x − 7 = 2x + 4', '3x − 2x = 4 + 7', 'x = 11'], first_error: 1, error_type: 'Жақша ашу', skill: 'Сызықтық теңдеу', explanation: 'Жақшаны ашқанда 2-ні жақша ішіндегі екі мүшеге де көбейту керек: 2(x + 4) = 2x + 8. Сіз 4-ті 2-ге көбейтуді ұмытып кеттіңіз, сондықтан жауап 15 орнына 11 шықты.', hint: '2-қадамды қайта жазып көріңіз: 2·x және 2·4 нешеге тең?', practice: ['5(x − 3) = 2x + 6', '4 − 3(2 − x) = x + 10', '2(3x + 1) − 4 = 5x + 7'], confidence: 'жоғары' };
  return {
    demo: true,
    async session() { return current ? { user: current } : null; },
    onAuth() {},
    async signUp() { throw new Error('Демо режимде тіркелу жоқ: төмендегі рөлдердің бірін таңдаңыз'); },
    async signIn({ role }) { current = users[role]; },
    async signOut() { current = null; },
    async profile() { return current; },
    async joinCurator() { return 'Демо куратор'; },
    async linkParent() { return 'Әлібек Н.'; },
    async checksOf(ids) { return checks.filter(c => ids.includes(c.student_id)).sort((a, b) => b.created_at.localeCompare(a.created_at)); },
    async myStudents() { return students; },
    async myChildren() { return [students[0]]; },
    async allChecks() { return checks; },
    async check(p) {
      await new Promise(r => setTimeout(r, 900));
      const row = { id: id++, student_id: current.id, subject: p.subject, task: p.task, ...DEMO_RES, review_status: 'auto', review_step: 0, mastered: false, next_review_at: new Date(Date.now() + DAY).toISOString(), created_at: new Date().toISOString() };
      checks.push(row); return row;
    },
    async retry(checkId, solved) { const c = checks.find(x => x.id === checkId); const n = nextReview(c.review_step, solved); c.review_step = n.step; c.next_review_at = n.due; c.mastered = n.mastered; },
    async review(checkId, ok, fe, sk, et, note) { const c = checks.find(x => x.id === checkId); Object.assign(c, { review_status: ok ? 'confirmed' : 'corrected', corrected_first_error: ok ? null : fe, corrected_skill: ok ? null : sk, corrected_error_type: ok ? null : et, review_note: note }); },
    async photoUrl() { return null; },
    async draft(studentId) {
      const s = students.find(x => x.id === studentId);
      const w = weakestSkills(checks.filter(c => c.student_id === studentId), 1)[0];
      return `Сәлем, ${s.display_name.split(' ')[0]}! Соңғы шешімдеріңде «${w ? w.skill : 'бір тақырып'}» тақырыбында бір қате қайталанып жүр, сондықтан бүгін соған 10 минут бөлейік. Саған 3 қысқа есеп жібердім, шығарып болған соң фотосын жүкте, бірге қараймыз. Сенің қолыңнан келеді!`;
    },
  };
}

let api, me;

/* ======================================================================
   Views
   ====================================================================== */
function mapHtml(checks, hi) {
  const m = skillMap(checks);
  return SKILLS.map(s => {
    const x = m[s];
    if (!x.total) return `<div class="cell empty" title="${esc(s)}"><span>${esc(s)}</span><b>–</b></div>`;
    return `<div class="cell" style="background:${col(x.rate)};color:${txt(x.rate)}${s === hi ? ';outline:3px solid #fff' : ''}" title="${esc(s)}: ${x.errors}/${x.total}"><span>${esc(s)}</span><b>${Math.round(x.rate * 100)}%</b></div>`;
  }).join('');
}

function resultHtml(r) {
  const steps = Array.isArray(r.steps) ? r.steps : [];
  const fe = Number.isInteger(r.first_error) ? r.first_error : null;
  let h = '<h2>' + (fe === null ? 'Қате табылмады' : 'Бірінші қате: ' + (fe + 1) + '-қадам') + '</h2><div>';
  if (r.error_type) h += `<span class="tag r">${esc(r.error_type)}</span>`;
  if (r.skill) h += `<span class="tag">${esc(r.skill)}</span>`;
  if (r.confidence) h += `<span class="tag ${r.confidence === 'жоғары' ? 'g' : 'y'}">Сенімділік: ${esc(r.confidence)}</span>`;
  h += '</div><ol class="steps">' + steps.map((s, i) => `<li class="${fe === null || i < fe ? 'ok' : i === fe ? 'bad' : ''}">${i + 1}. ${esc(s)}</li>`).join('') + '</ol>';
  if (r.explanation) h += '<h3>Неге қате</h3><p>' + esc(r.explanation) + '</p>';
  if (r.hint) h += '<h3>Кеңес</h3><p>' + esc(r.hint) + '</p>';
  const pr = Array.isArray(r.practice) ? r.practice : [];
  if (pr.length) h += '<h3>Осы қатеге жаттығу</h3><ol>' + pr.map(p => '<li>' + esc(p) + '</li>').join('') + '</ol>';
  if (r.confidence === 'төмен') h += '<p class="note">Сенімділік төмен: куратор бұл шешімді өзі қарайды.</p>';
  return h;
}

function header() {
  $('#who').innerHTML = me ? `<span>${esc(me.display_name || '')} · ${esc(ROLE_KK[me.role] || '')}</span><button class="ghost" id="out">Шығу</button>` : '';
  $('#out')?.addEventListener('click', async () => { await api.signOut(); me = null; render(); });
}

function authView() {
  if (api.demo) {
    app.innerHTML = `<div class="auth panel"><h1>Қате картасы</h1><p>Демо режимде кез келген рөлмен кіріп көріңіз.</p>
      <div class="row">${Object.entries(ROLE_KK).map(([k, v]) => `<button class="ghost" data-role="${k}">${v}</button>`).join('')}</div></div>`;
    app.querySelectorAll('[data-role]').forEach(b => b.addEventListener('click', async () => { await api.signIn({ role: b.dataset.role }); me = await api.profile(); render(); }));
    return;
  }
  app.innerHTML = `<div class="auth panel">
    <h1>Қате картасы</h1>
    <nav class="tabs"><button class="on" data-t="in">Кіру</button><button data-t="up">Тіркелу</button></nav>
    <form id="f">
      <div id="upOnly" hidden>
        <label for="name">Аты-жөніңіз (немесе лақап ат)</label><input id="name" maxlength="60">
        <label for="role">Рөліңіз</label><select id="role"><option value="student">Оқушы</option><option value="curator">Куратор</option><option value="parent">Ата-ана</option></select>
      </div>
      <label for="email">Email</label><input id="email" type="email" autocomplete="email" required>
      <label for="pw">Құпиясөз (кемінде 8 таңба)</label><input id="pw" type="password" autocomplete="current-password" minlength="8" required>
      <div class="row"><button id="go">Кіру</button></div>
      <p class="note" id="msg"></p>
    </form></div>`;
  let mode = 'in';
  app.querySelectorAll('[data-t]').forEach(b => b.addEventListener('click', e => {
    e.preventDefault(); mode = b.dataset.t;
    app.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x === b));
    $('#upOnly').hidden = mode !== 'up'; $('#go').textContent = mode === 'up' ? 'Тіркелу' : 'Кіру';
  }));
  $('#f').addEventListener('submit', async e => {
    e.preventDefault(); const msg = $('#msg'); msg.className = 'note'; msg.textContent = '…'; $('#go').disabled = true;
    try {
      const creds = { email: $('#email').value.trim(), password: $('#pw').value };
      if (mode === 'up') {
        const r = await api.signUp({ ...creds, role: $('#role').value, name: $('#name').value.trim() });
        if (r === 'confirm') { msg.textContent = 'Поштаңызға растау хаты жіберілді. Растаған соң кіріңіз.'; return; }
      } else await api.signIn(creds);
      me = await api.profile(); render();
    } catch (err) { msg.className = 'err'; msg.textContent = err.message; }
    finally { $('#go').disabled = false; }
  });
}

/* ---------- student ---------- */
async function studentView() {
  let checks = await api.checksOf([me.id]);
  let photo = null;
  app.innerHTML = `
  ${me.curator_id ? '' : `<div class="panel"><h3>Куратордың кодын енгізіңіз</h3><p class="note">Куратор шешімдеріңізді көріп, көмектесе алуы үшін.</p><div class="row"><input id="jc" placeholder="Мысалы: A1B2C3" style="max-width:220px"><button id="jb">Қосылу</button></div><p class="note" id="jm"></p></div>`}
  <div class="grid2">
    <div class="panel">
      <h2>Шешімді тексеру</h2>
      <p class="note">Дәптердегі шешімді суретке түсіріңіз. Жүйе дайын жауапты бермейді: бірінші қате қадамды тауып, түсіндіреді.</p>
      <label for="subj">Пән</label><select id="subj">${SUBJECTS.map(s => `<option>${esc(s)}</option>`).join('')}</select>
      <label for="task">Есептің шарты (міндетті емес)</label><textarea id="task" maxlength="1000"></textarea>
      <label for="key">Дұрыс жауап, кілттен (міндетті емес)</label><input id="key" maxlength="200">
      <label for="photo">Шешімнің фотосы</label><div class="drop"><input id="photo" type="file" accept="image/*" capture="environment"><div id="prev"></div></div>
      <label for="typed">Немесе қадамдарды теріп жазыңыз</label><textarea id="typed" maxlength="3000" placeholder="Әр қадам жаңа жолда"></textarea>
      <div class="row"><button id="check">Тексеру</button></div>
      <p class="note" id="cm"></p>
    </div>
    <div class="panel" id="result"><h2>Нәтиже</h2><p class="note">Тексеру нәтижесі осында шығады.</p></div>
  </div>
  <div class="panel" id="nb"></div>
  <div class="panel"><h2>Менің қате картам</h2>
    <div class="scale"></div><div class="scalel"><span>Қате аз</span><span>Қате көп</span></div>
    <div class="map" id="map"></div>
    <h3 style="margin-top:16px">Бүгінгі 15 минуттық жоспар</h3><ol id="plan"></ol>
  </div>
  <div class="grid2">
    <div class="panel"><h3>Ата-анаңызға арналған код</h3><p class="note">Ата-анаңыз қосымшаға осы кодпен қосылып, апталық хабар алады.</p><p class="code">${esc(me.parent_code || '—')}</p></div>
    <div class="panel"><h3>Соңғы тексерулер</h3><ul class="hist" id="hist"></ul></div>
  </div>`;
  const drawMine = hi => {
    $('#map').innerHTML = mapHtml(checks, hi);
    const plan = dailyPlan(checks);
    $('#plan').innerHTML = plan.length ? plan.map(p => `<li><b>${esc(p.skill)}</b>: ${p.minutes} минут, ${p.tasks} есеп.${p.video ? ' Алдымен қысқа бейне түсіндірме.' : ''}</li>`).join('') : '<li>Алғашқы шешіміңізді жіберіңіз, жоспар осында шығады.</li>';
    $('#hist').innerHTML = checks.slice(0, 8).map(c => `<li>${new Date(c.created_at).toLocaleDateString('kk-KZ')} · ${esc(c.skill || '—')} · ${Number.isInteger(c.first_error) ? '<span class="err">' + esc(c.error_type || 'қате') + '</span>' : '<span class="ok">дұрыс</span>'}</li>`).join('') || '<li class="note">Әлі жоқ</li>';
  };
  const drawNotebook = () => {
    const st = notebookStats(checks), due = dueReviews(checks);
    $('#nb').innerHTML = `<h2>Қате дәптері: бүгін қайталау</h2>
      <p class="note">Әр қате 1, 3 және 7 күннен кейін қайта шығарылады. Үш рет қатарынан шешсеңіз, меңгерілді деп саналады.</p>
      <div class="kpis"><div class="kpi"><span>Бүгін қайталау</span><div class="big">${st.due}</div></div><div class="kpi"><span>Меңгерілген қате</span><div class="big" style="color:#4fc1c6">${st.mastered}</div></div><div class="kpi"><span>Барлық қате</span><div class="big">${st.total}</div></div></div>
      ${due.slice(0, 5).map(c => `<div class="rev"><div><b>${esc(c.skill || 'Тақырып')}</b> · <span class="note">${esc(c.error_type || '')}</span>${c.task ? `<p>${esc(c.task)}</p>` : ''}${c.explanation ? `<p class="note">${esc(c.explanation)}</p>` : ''}${Array.isArray(c.practice) && c.practice[0] ? `<p>Жаттығу: ${esc(c.practice[0])}</p>` : ''}</div><div class="row"><button data-ok="${c.id}">Шештім</button><button class="ghost" data-no="${c.id}">Әлі қиын</button></div></div>`).join('') || '<p class="ok">Бүгін қайталайтын қате жоқ. Жарайсыз!</p>'}`;
    $('#nb').querySelectorAll('[data-ok],[data-no]').forEach(b => b.addEventListener('click', async () => {
      const idv = +(b.dataset.ok || b.dataset.no), solved = !!b.dataset.ok;
      b.disabled = true;
      try { await api.retry(idv, solved); const c = checks.find(x => x.id === idv); const n = nextReview(c.review_step, solved); Object.assign(c, { review_step: n.step, next_review_at: n.due, mastered: n.mastered }); drawNotebook(); }
      catch (e) { b.disabled = false; alert(e.message); }
    }));
  };
  drawNotebook();
  drawMine();
  $('#jb')?.addEventListener('click', async () => { try { const n = await api.joinCurator($('#jc').value); me = await api.profile(); $('#jm').className = 'ok'; $('#jm').textContent = 'Қосылдыңыз: ' + n; } catch (e) { $('#jm').className = 'err'; $('#jm').textContent = e.message; } });
  $('#photo').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try { photo = await imageToBase64(f); $('#prev').innerHTML = `<img alt="Жүктелген шешім" src="${photo.preview}">`; }
    catch { photo = null; $('#cm').textContent = 'Суретті оқи алмадым, басқа фото таңдаңыз.'; }
  });
  $('#check').addEventListener('click', async () => {
    const typed = $('#typed').value.trim(), cm = $('#cm');
    if (!photo && !typed) { cm.className = 'err'; cm.textContent = 'Фото жүктеңіз немесе қадамдарды жазыңыз.'; return; }
    $('#check').disabled = true; cm.className = 'note'; cm.textContent = 'Шешім оқылып жатыр, бұл 10–40 секунд алады…';
    try {
      const row = await api.check({ subject: $('#subj').value, task: $('#task').value, answer_key: $('#key').value, typed_steps: typed, image_base64: photo?.base64 || '', media_type: photo?.mediaType || '' });
      $('#result').innerHTML = resultHtml(row); cm.textContent = '';
      checks = [row, ...checks]; drawMine(row.skill); drawNotebook();
    } catch (e) { cm.className = 'err'; cm.textContent = e.message; }
    finally { $('#check').disabled = false; }
  });
}

/* ---------- curator ---------- */
async function curatorView() {
  const students = await api.myStudents(me);
  const checks = await api.checksOf(students.map(s => s.id));
  const rows = students.map(s => { const cs = checks.filter(c => c.student_id === s.id); return { ...s, cs, r: riskScore(cs), weak: weakestSkills(cs, 2).map(w => w.skill) }; }).sort((a, b) => b.r.score - a.r.score);
  const hi = rows.filter(x => x.r.score >= 55).length, mid = rows.filter(x => x.r.score >= 30 && x.r.score < 55).length;
  app.innerHTML = `
  <div class="panel"><h3>Оқушыларыңызға арналған код</h3><p class="note">Оқушы тіркелген соң осы кодты енгізіп, сізге қосылады.</p><p class="code">${esc(me.join_code || '—')}</p></div>
  <h2>Бүгін кімге көмек керек</h2>
  <div class="kpis"><div class="kpi"><span>Хабарласу керек</span><div class="big" style="color:#e8452c">${hi}</div></div><div class="kpi"><span>Бақылауда</span><div class="big">${mid}</div></div><div class="kpi"><span>Барлық оқушы</span><div class="big">${rows.length}</div></div></div>
  <div class="grid2">
    <div class="panel bars" id="grp"></div>
    <div class="panel" id="rq"></div>
  </div>
  <h2>Оқушылар</h2>
  <div class="panel" style="padding:0">${rows.length ? rows.map((x, i) => `<div class="stu"><div><b>${esc(x.display_name || 'Атсыз оқушы')}</b><div class="note">${x.weak.map(esc).join(', ') || 'әлсіз тақырып әлі жоқ'}</div></div><div class="risk" style="background:${col(x.r.score / 100)};color:${txt(x.r.score / 100)}">${x.r.score}</div><div class="why note">${x.r.reasons.map(esc).join(' · ') || 'бәрі қалыпты'}</div><div class="act"><button class="ghost" data-i="${i}">Ашу</button></div></div>`).join('') : '<p class="note" style="padding:16px">Әлі оқушы жоқ. Жоғарыдағы кодты оқушыларыңызға беріңіз.</p>'}</div>
  <div id="detail"></div>`;
  const g = groupInsights(checks).slice(0, 6);
  $('#grp').innerHTML = '<h3>Топ бойынша әлсіз тақырыптар (14 күн)</h3>' + (g.length ? g.map(x => `<div class="b"><span>${esc(x.skill)}</span><div class="t"><div class="f" style="width:${Math.round(x.students / Math.max(1, rows.length) * 100)}%;background:${col(x.students / Math.max(1, rows.length))}"></div></div><b>${x.students} оқ.</b></div>`).join('') + (g[0] && g[0].students >= 3 ? `<p class="note">«${esc(g[0].skill)}» тақырыбында ${g[0].students} оқушы қиналып жүр: жеке хабарласудың орнына бір топтық сабақ өткізген тиімді.</p>` : '') : '<p class="note">Дерек әлі жоқ.</p>');
  const nameOf = idv => rows.find(r => r.id === idv)?.display_name || 'Оқушы';
  const drawQueue = () => {
    const q = reviewQueue(checks), acc = aiAccuracy(checks);
    $('#rq').innerHTML = `<h3>Тексеру кезегі: AI нәтижесін растау</h3>
      <p class="note">AI-дың сенімділігі төмен шешімдер мен кездейсоқ іріктелген 10% осында түседі. Сіздің шешіміңіз AI дәлдігін өлшейді${acc.rate !== null ? `: қазір ${Math.round(acc.rate * 100)}% (${acc.reviewed} шешім)` : ''}.</p>
      ${q.slice(0, 4).map(c => `<div class="rev" data-c="${c.id}"><div><b>${esc(nameOf(c.student_id))}</b> · ${esc(c.skill || '—')} · ${Number.isInteger(c.first_error) ? 'AI: ' + (c.first_error + 1) + '-қадам, ' + esc(c.error_type || '') : 'AI: қате жоқ'} <span class="tag ${c.confidence === 'жоғары' ? 'g' : 'y'}">${esc(c.confidence || '')}</span>
        ${Array.isArray(c.steps) && c.steps.length ? `<ol class="steps">${c.steps.map((s, i) => `<li class="${i === c.first_error ? 'bad' : ''}">${i + 1}. ${esc(s)}</li>`).join('')}</ol>` : ''}
        ${c.image_path ? `<button class="ghost" data-ph="${c.id}">Фотоны ашу</button>` : ''}</div>
        <div class="row"><button data-yes="${c.id}">AI дұрыс</button><button class="ghost" data-fix="${c.id}">Түзету</button></div><div class="fix" hidden></div></div>`).join('') || '<p class="ok">Кезек бос.</p>'}`;
    $('#rq').querySelectorAll('[data-yes]').forEach(b => b.addEventListener('click', async () => {
      b.disabled = true; try { await api.review(+b.dataset.yes, true); Object.assign(checks.find(c => c.id === +b.dataset.yes), { review_status: 'confirmed' }); drawQueue(); } catch (e) { b.disabled = false; alert(e.message); }
    }));
    $('#rq').querySelectorAll('[data-ph]').forEach(b => b.addEventListener('click', async () => {
      const c = checks.find(x => x.id === +b.dataset.ph); const u = await api.photoUrl(c.image_path);
      if (u) b.outerHTML = `<img alt="Оқушы шешімі" src="${esc(u)}" style="max-width:100%;border-radius:10px;margin-top:8px">`; else b.textContent = 'Фото ашылмады';
    }));
    $('#rq').querySelectorAll('[data-fix]').forEach(b => b.addEventListener('click', () => {
      const idv = +b.dataset.fix, c = checks.find(x => x.id === idv), box = b.closest('.rev').querySelector('.fix');
      const n = Array.isArray(c.steps) ? c.steps.length : 0;
      box.hidden = false;
      box.innerHTML = `<label>Бірінші қате қадам</label><select class="ffe"><option value="">Қате жоқ</option>${Array.from({ length: n }, (_, i) => `<option value="${i}" ${i === c.first_error ? 'selected' : ''}>${i + 1}-қадам</option>`).join('')}</select>
        <label>Дағды</label><select class="fsk">${SKILLS.map(s => `<option ${s === c.skill ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <label>Қате түрі</label><select class="fet"><option value="">—</option>${ERROR_TYPES.map(s => `<option ${s === c.error_type ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <label>Ескертпе</label><input class="fnt" maxlength="500"><div class="row"><button class="fsave">Сақтау</button></div>`;
      box.querySelector('.fsave').addEventListener('click', async ev => {
        ev.target.disabled = true;
        const fe = box.querySelector('.ffe').value === '' ? null : +box.querySelector('.ffe').value;
        try { await api.review(idv, false, fe, box.querySelector('.fsk').value, box.querySelector('.fet').value || null, box.querySelector('.fnt').value); c.review_status = 'corrected'; drawQueue(); }
        catch (e) { ev.target.disabled = false; alert(e.message); }
      });
    }));
  };
  drawQueue();
  app.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => {
    const x = rows[+b.dataset.i], d = $('#detail');
    d.innerHTML = `<div class="panel"><h2>${esc(x.display_name || 'Оқушы')}</h2>
      <div class="map">${mapHtml(x.cs)}</div>
      <h3 style="margin-top:16px">Жауап жобасы</h3>
      <label for="q">Оқушының сұрағы (бар болса)</label><textarea id="q" maxlength="500"></textarea>
      <div class="row"><button id="dr">Жобаны жазу</button><button class="ghost" id="cp" hidden>Көшіру</button></div>
      <pre class="msg" id="dm" hidden></pre><p class="note" id="dn"></p></div>`;
    $('#dr').addEventListener('click', async () => {
      $('#dr').disabled = true; $('#dn').textContent = 'Жазылып жатыр…';
      try { const t = await api.draft(x.id, $('#q').value); $('#dm').hidden = false; $('#dm').textContent = t; $('#cp').hidden = false; $('#dn').textContent = 'Тексеріп, өзгертіп барып жіберіңіз.'; }
      catch (e) { $('#dn').className = 'err'; $('#dn').textContent = e.message; }
      finally { $('#dr').disabled = false; }
    });
    $('#cp').addEventListener('click', () => navigator.clipboard?.writeText($('#dm').textContent).catch(() => {}));
    d.scrollIntoView({ behavior: 'smooth' });
  }));
}

/* ---------- parent ---------- */
async function parentView() {
  const kids = await api.myChildren(me);
  const checks = await api.checksOf(kids.map(k => k.id));
  app.innerHTML = `
  <div class="panel"><h3>Баланы қосу</h3><p class="note">Баланың қосымшасындағы «Ата-анаңызға арналған кодты» енгізіңіз.</p><div class="row"><input id="pc" style="max-width:220px"><button id="pb">Қосу</button></div><p class="note" id="pm"></p></div>
  ${kids.map(k => { const cs = checks.filter(c => c.student_id === k.id); return `<div class="panel"><h2>${esc(k.display_name || 'Бала')}</h2><pre class="msg">${esc(parentMessage(k.display_name || 'Бала', cs))}</pre><div class="map" style="margin-top:12px">${mapHtml(cs)}</div></div>`; }).join('') || '<p class="note">Әзірге бала қосылмаған.</p>'}`;
  $('#pb').addEventListener('click', async () => { try { const n = await api.linkParent($('#pc').value); $('#pm').className = 'ok'; $('#pm').textContent = 'Қосылды: ' + n; setTimeout(render, 800); } catch (e) { $('#pm').className = 'err'; $('#pm').textContent = e.message; } });
}

/* ---------- methodist ---------- */
async function methodistView() {
  const all = await api.allChecks();
  const a = aggregate(all), acc = aiAccuracy(all);
  const bars = list => list.slice(0, 10).map(x => `<div class="b"><span>${esc(x.name)}</span><div class="t"><div class="f" style="width:${Math.round(x.share / (list[0]?.share || 1) * 100)}%;background:${col(x.share * 3)}"></div></div><b>${Math.round(x.share * 100)}%</b></div>`).join('') || '<p class="note">Дерек әлі жоқ.</p>';
  app.innerHTML = `<h2>Қай тақырып ең көп балды жоғалтады</h2>
  <div class="kpis"><div class="kpi"><span>Тексерілген шешім</span><div class="big">${a.total}</div></div><div class="kpi"><span>Қатесі бар</span><div class="big">${a.errors}</div></div><div class="kpi"><span>AI дәлдігі (куратор растаған)</span><div class="big" style="color:#4fc1c6">${acc.rate === null ? '—' : Math.round(acc.rate * 100) + '%'}</div><span>${acc.reviewed} шешім тексерілді</span></div></div>
  <div class="panel bars"><h3>Қателердің дағды бойынша үлесі</h3>${bars(a.bySkill)}</div>
  <div class="panel bars"><h3>Қате түрлері</h3>${bars(a.byType)}</div>`;
}

/* ---------- router ---------- */
async function render() {
  header();
  if (!me) return authView();
  try {
    if (me.role === 'student') await studentView();
    else if (me.role === 'curator') await curatorView();
    else if (me.role === 'parent') await parentView();
    else await methodistView();
  } catch (e) { app.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

(async () => {
  try { api = DEMO ? makeDemo() : await makeReal(); }
  catch { app.innerHTML = '<p class="err">Серверге қосыла алмадым. Интернетті тексеріп, бетті жаңартыңыз.</p>'; return; }
  $('#demoBar').hidden = !api.demo;
  const s = await api.session();
  if (s) { try { me = await api.profile(); } catch { me = null; } }
  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
