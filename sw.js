const CACHE_NAME = 'jornada-do-heroi-v64';
const SUMMARY = { cache: 'heroi-resumo', url: './resumo-dia.json', tag: 'resumo-dia' }; // mesmo de js/day-summary.js
// Cenas animadas da Home (js/scene.js): 2,6 MB que não mudam de versão pra versão.
// Moram num cache à parte pra baixar uma vez só. Trocou um arquivo? Suba o número.
const SCENES = { cache: 'heroi-cenas-1', urls: ['./art/cena-dia.bin', './art/cena-noite.bin', './art/cena-vitoria.bin'] };
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png',
  './icons/atalho-tarefa.png',
  './icons/atalho-missoes.png',
  './icons/atalho-refeicao.png',
  './fonts/anton.woff2',
  './fonts/oswald.woff2',
  './fonts/inter.woff2',
  './fonts/space-mono-400.woff2',
  './fonts/space-mono-700.woff2',
  './js/utils.js',
  './js/native.js',
  './js/nav-ui.js',
  './js/hero-art.js',
  './art/heroi-tinta.webp',
  './art/heroi-silhueta.webp',
  './art/heroi-olhos.webp',
  './art/poster-tinta.webp',
  './art/poster-silhueta.webp',
  './art/estrelas.webp',
  './art/anim-apontar-silhueta.webp',
  './art/anim-apontar-tinta.webp',
  './art/anim-estudo-silhueta.webp',
  './art/anim-estudo-tinta.webp',
  './art/anim-oculos-silhueta.webp',
  './art/anim-oculos-tinta.webp',
  './art/anim-treino-silhueta.webp',
  './art/anim-treino-tinta.webp',
  './art/anim-vitoria-silhueta.webp',
  './art/anim-vitoria-tinta.webp',
  './art/pose-bracos-silhueta.webp',
  './art/pose-bracos-tinta.webp',
  './art/pose-comer-silhueta.webp',
  './art/pose-comer-tinta.webp',
  './art/pose-descanso-silhueta.webp',
  './art/pose-descanso-tinta.webp',
  './art/pose-lista-silhueta.webp',
  './art/pose-lista-tinta.webp',
  './art/pose-relogio-silhueta.webp',
  './art/pose-relogio-tinta.webp',
  './js/icons.js',
  './js/theme.js',
  './js/gamification-data.js',
  './js/habits-missions-data.js',
  './js/goals-data.js',
  './js/onboarding-data.js',
  './js/stats-data.js',
  './js/diet-data.js',
  './js/body-data.js',
  './js/body-ui.js',
  './js/line-chart.js',
  './js/health-data.js',
  './js/health-ai.js',
  './js/health-ui.js',
  './js/projects-data.js',
  './js/study-plans.js',
  './js/projects-ui.js',
  './js/workouts-data.js',
  './js/workouts-ui.js',
  './js/diet-foodsearch.js',
  './js/diet-ai.js',
  './js/gcal.js',
  './js/habits-missions-ui.js',
  './js/goals-ui.js',
  './js/diet-ui.js',
  './js/gcal-ui.js',
  './js/gamification-ui.js',
  './js/stats-ui.js',
  './js/scene.js',
  './js/home-ui.js',
  './js/onboarding-ui.js',
  './js/reminders.js',
  './js/day-summary.js',
  './js/backup.js',
  './js/sync-defaults.js',
  './js/merge.js',
  './js/sync.js',
  './js/sync-ui.js',
  './js/backup-ui.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    // 'reload' ignora o cache HTTP: o GitHub Pages manda guardar por 10 min,
    // e sem isto a versão nova podia nascer com arquivos da antiga misturados.
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting())
  );
  // Sem as cenas o app funciona igual (fica o retrato), então falhar aqui não
  // impede a versão nova: elas são pedidas de novo quando a Home precisar.
  event.waitUntil(caches.open(SCENES.cache).then((cache) => Promise.all(SCENES.urls.map(async (url) => {
    if (!(await cache.match(url))) await cache.add(new Request(url, { cache: 'reload' }));
  }))).catch(() => {}));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => ![CACHE_NAME, SUMMARY.cache, SCENES.cache].includes(k)).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Toque no lembrete: volta pro app aberto ou abre um novo (js/reminders.js).
// Leva junto o que era (dose, missão ou tarefa) e o botão tocado.
self.addEventListener('notificationclick', (event) => {
  // Resumo do dia (js/day-summary.js): abre a tela certa e continua na barra.
  const place = event.notification.data && event.notification.data.go;
  if (place) {
    const to = event.action || place;
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      if (!list.length) return self.clients.openWindow('./#ir=' + to);
      list[0].postMessage({ type: 'go', to });
      return list[0].focus();
    }));
    return;
  }
  event.notification.close();
  const data = event.notification.data || {}, kind = data.dose ? 'dose' : 'item', id = data.dose || (event.action ? data.item : null), act = event.action || 'open';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      if (!list.length) return self.clients.openWindow(id ? './#' + kind + '=' + encodeURIComponent(id) + '&act=' + act : './');
      if (id) list[0].postMessage({ type: kind, id, act });
      return id && act !== 'open' ? undefined : list[0].focus(); // "Tomei", "Feito" e "Adiar" não interrompem
    })
  );
});

// Virou o dia com o app fechado: troca o resumo pelo do dia, que o app deixou
// pronto. Só quando o navegador resolve acordar o service worker.
async function refreshSummary() {
  const saved = await (await caches.open(SUMMARY.cache)).match(SUMMARY.url);
  if (!saved) return;
  const d = new Date(), iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const now = (await saved.json())[iso];
  const shown = (await self.registration.getNotifications({ tag: SUMMARY.tag }))[0];
  if (!now || (shown && shown.title === now.title)) return;
  await self.registration.showNotification(now.title, { body: now.body, tag: SUMMARY.tag, silent: true, requireInteraction: true, icon: './icons/icon-192.png', badge: './icons/icon-192.png', data: { go: 'missoes' }, actions: [{ action: 'nova-tarefa', title: 'Nova tarefa' }] });
}
self.addEventListener('periodicsync', (event) => { if (event.tag === SUMMARY.tag) event.waitUntil(refreshSummary()); });

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  // Só cacheia o próprio app shell — pedidos de terceiros (Google Identity
  // Services, Calendar API, Firebase, Open Food Facts, Gemini) sempre vão
  // direto pra rede, sem cache-first.
  if (new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(/\/art\/cena-/.test(event.request.url) ? SCENES.cache : CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => (event.request.mode === 'navigate' ? caches.match('./index.html') : undefined));
    })
  );
});
