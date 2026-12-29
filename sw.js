// Қате картасы: офлайн қабық. Деректер мен AI сұраныстары кэштелмейді.
const CACHE = 'qk-v22';
const SHELL = ['./', 'index.html', 'app.js', 'style.css', 'config.js', 'lib/core.js', 'icon.svg', 'manifest.webmanifest',
  'ait/', 'ait/index.html', 'ait/app.js', 'ait/style.css', 'ait/i18n.js', 'ait/lib/core.js', 'ait/lib/plan.js', 'ait/lib/audit.js',
  'ait/content/index.js', 'ait/content/lessons.js', 'ait/content/tasks.js', 'ait/content/open.js', 'ait/content/tasks2.js', 'ait/content/tasks3.js', 'ait/content/diag.js', 'ait/content/balance.js', 'ait/content/miss.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // Supabase, AI, шрифттер — желіден
  // Алдымен желі, болмаса кэш: жаңа нұсқа бірден келеді, интернет жоқта қабық ашылады
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
