// Resumo do dia: uma notificação que fica na tela de bloqueio com as missões e
// tarefas que faltam. É o mais perto de um widget que um app web chega: o
// Android só aceita widget de app nativo. Também trata os atalhos do ícone.
//
// Quem redesenha é o próprio app, a cada mudança (renderAll). Com ele fechado,
// o navegador PODE acordar o service worker de tempos em tempos (periodicsync),
// então os próximos dias ficam prontos num cache que o sw.js lê. Não há garantia
// nenhuma disso, e a tela diz. Por isso o título sempre leva a data.

(function () {
  const KEY = 'mestre-day-summary';   // preferência deste aparelho: não sincroniza
  const TAG = 'resumo-dia';           // os três nomes abaixo se repetem no sw.js
  const CACHE = 'heroi-resumo';
  const PLAN_URL = './resumo-dia.json';
  const DAYS = 7, MAX_LINES = 6;
  let timer = null, lastPlan = '';

  const el = (id) => document.getElementById(id);
  const isOn = () => localStorage.getItem(KEY) === '1';
  const native = PdmNative.active; // no app Android quem mostra é o próprio celular
  const allowed = () => native ? PdmNative.notificationsOn() : 'Notification' in window && Notification.permission === 'granted';
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  async function registration() {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    return reg && reg.active ? reg : null;
  }

  // { title, body, left, done, items } de um dia. Dia futuro soma os hábitos que ainda não viraram
  // missão, sem gerar nenhuma: isto só lê.
  function summaryFor(iso) {
    const today = todayISO();
    const all = PdmHM.listMissionsForDate(iso);
    const missions = all.filter((m) => m.status === 'nao_iniciada' || m.status === 'em_andamento').map((m) => ({ time: m.time || '', text: m.name }));
    if (iso > today) {
      const made = new Set(PdmHM.listMissionsInRange(iso, iso).map((m) => m.habitId));
      PdmHM.listHabits().forEach((h) => { if (!made.has(h.id) && PdmHM.habitOccursOnDate(h, iso)) missions.push({ time: (h.schedule && h.schedule.startTime) || '', text: h.name }); });
    }
    const tasks = PdmProjects.listOpenUntil(iso).map((t) => ({ time: t.date === iso ? t.time || '' : '', text: t.title + (t.date < iso ? ' (atrasada)' : '') }));
    const items = missions.concat(tasks).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
    const d = isoToDate(iso), day = d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    const when = day.charAt(0).toUpperCase() + day.slice(1) + ', ' + iso.slice(8) + '/' + iso.slice(5, 7) + ': ';
    const count = { left: items.length, done: all.filter((m) => m.status === 'concluida').length + PdmProjects.listTasksForDate(iso).filter((t) => t.done).length, items: items.slice(0, 12) };
    if (!items.length) {
      return count.done ? Object.assign(count, { title: when + 'tudo feito!', body: 'Dia completo. Descanse, herói.' }) : Object.assign(count, { title: when + 'nada marcado', body: 'Nenhuma missão ou tarefa pra hoje.' });
    }
    const parts = [missions.length && plural(missions.length, 'missão', 'missões'), tasks.length && plural(tasks.length, 'tarefa', 'tarefas')].filter(Boolean);
    const lines = items.slice(0, MAX_LINES).map((i) => (i.time ? i.time + ' ' : '• ') + i.text);
    if (items.length > MAX_LINES) lines.push('e mais ' + (items.length - MAX_LINES));
    return Object.assign(count, { title: when + (items.length === 1 ? 'falta ' : 'faltam ') + parts.join(' e '), body: lines.join('\n') });
  }

  async function refreshNow() {
    if (!isOn() || !allowed()) return;
    const reg = await registration();
    if (!reg) return;
    const plan = {}, today = todayISO();
    for (let i = 0; i < DAYS; i++) { const iso = addDaysISO(today, i); plan[iso] = summaryFor(iso); }
    const text = JSON.stringify(plan);
    if (text !== lastPlan && 'caches' in window) {
      await (await caches.open(CACHE)).put(PLAN_URL, new Response(text, { headers: { 'content-type': 'application/json' } }));
      lastPlan = text;
    }
    // Já está lá e igual? Não mexe: a pessoa pode estar lendo.
    const now = plan[today], shown = (await reg.getNotifications({ tag: TAG }))[0];
    if (!isOn() || (shown && shown.title === now.title && shown.body === now.body)) return;
    await reg.showNotification(now.title, { body: now.body, tag: TAG, silent: true, requireInteraction: true, icon: './icons/icon-192.png', badge: './icons/icon-192.png', data: { go: 'missoes' }, actions: [{ action: 'nova-tarefa', title: 'Nova tarefa' }] });
  }
  // Riscar uma tarefa redesenha o app mais de uma vez: junta tudo num envio só.
  function refresh() {
    if (native || !isOn()) return;
    clearTimeout(timer);
    timer = setTimeout(() => refreshNow().catch(() => { /* sem notificação o app segue igual */ }), 300);
  }

  async function pdmDaySummaryOn() {
    const answer = await PdmReminders.askPermission();
    if (answer !== 'granted') {
      pdmToast(answer === 'unsupported' ? 'Este navegador não tem notificações.' : 'As notificações do app estão bloqueadas neste aparelho.');
      pdmRenderDaySummary();
      return;
    }
    localStorage.setItem(KEY, '1');
    pdmRenderDaySummary();
    if (native) { PdmNative.refresh(); pdmToast('Resumo do dia ligado. Confira nas notificações.'); return; }
    try { await refreshNow(); pdmToast('Resumo do dia ligado. Confira nas notificações.'); } catch (e) { pdmToast('O aparelho não aceitou a notificação.'); }
    try { const reg = await registration(); if (reg && reg.periodicSync) await reg.periodicSync.register(TAG, { minInterval: 4 * 3600000 }); } catch (e) { /* só app instalado e com uso ganha isto */ }
  }
  async function pdmDaySummaryOff() {
    localStorage.removeItem(KEY);
    clearTimeout(timer);
    lastPlan = '';
    pdmRenderDaySummary();
    pdmToast('Resumo do dia desligado.');
    if (native) { PdmNative.refresh(); return; }
    try {
      const reg = await registration();
      if (reg) (await reg.getNotifications({ tag: TAG })).forEach((n) => n.close());
      if ('caches' in window) await caches.delete(CACHE);
      if (reg && reg.periodicSync) await reg.periodicSync.unregister(TAG);
    } catch (e) { /* nada a desfazer */ }
  }

  function pdmRenderDaySummary() {
    const root = el('pdmDaySummaryStatus');
    if (!root) return;
    if (native) {
      const hint = document.getElementById('pdmDaySummaryHint');
      if (hint) hint.textContent = 'Uma notificação que fica na tela de bloqueio com as missões e tarefas que faltam. Ela se atualiza sozinha, inclusive na virada do dia. Quem olhar a tela bloqueada consegue ler os nomes. Vale só neste aparelho.';
    } else if (!('Notification' in window) || !('serviceWorker' in navigator)) { root.innerHTML = '<p class="pdm-field-hint">Este navegador não tem notificações. No iPhone, elas só aparecem com o app instalado na tela de início.</p>'; return; }
    if (!native && Notification.permission === 'denied') { root.innerHTML = '<p class="pdm-field-hint">As notificações do app estão bloqueadas. Libere nas configurações do celular, em Apps, Herói, Notificações, e volte aqui.</p>'; return; }
    if (!isOn() || !allowed()) { root.innerHTML = '<button type="button" class="pdm-btn" onclick="pdmDaySummaryOn()">Ligar resumo do dia</button>'; return; }
    const now = summaryFor(todayISO());
    root.innerHTML = '<div class="pdm-day-summary"><b>' + escapeHtml(now.title) + '</b><p>' + escapeHtml(now.body) + '</p></div>' +
      '<button type="button" class="pdm-btn-ghost" onclick="pdmDaySummaryOff()">Desligar</button>';
  }

  // ---------------------------------------------------------------
  // ATALHOS: segurar o ícone do app, ou tocar no resumo
  // ---------------------------------------------------------------
  const PLACES = {
    missoes: () => pdmGoto('quests'),
    'nova-tarefa': () => pdmOpenTask(null),
    refeicao: () => { pdmGoto('diet'); pdmOpenDietAddModal('macros', true); },
  };
  // Com uma janela aberta (formulário, conflito, recuperação) ou o passo a passo
  // inicial na tela, o atalho só traz o app pra frente: não atropela nada.
  function go(place) {
    if (!PLACES[place] || document.querySelector('.pdm-modal-bg.open') || (window.PdmOnboarding && !PdmOnboarding.isResolved())) return;
    PLACES[place]();
  }
  function fromHash() {
    const m = /^#ir=([\w-]+)$/.exec(location.hash);
    if (!m) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    go(m[1]);
  }

  let ready = false;
  window.addEventListener('hashchange', () => { if (ready) fromHash(); }); // atalho com o app já aberto
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (ready && e.data && e.data.type === 'go') go(e.data.to); });
  document.addEventListener('visibilitychange', () => { if (ready && document.visibilityState === 'visible') refresh(); });

  window.PdmDaySummary = { summaryFor, isOn, refresh, boot: () => { ready = true; refresh(); fromHash(); } };
  Object.assign(window, { pdmRenderDaySummary, pdmDaySummaryOn, pdmDaySummaryOff });
})();
