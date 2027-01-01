// Lembretes de missões, tarefas e remédios — melhor esforço via Notification API.
//
// LIMITAÇÃO IMPORTANTE: isso só dispara enquanto o app está aberto (aba/app em
// primeiro ou segundo plano vivo no navegador). PWA sem backend não tem como
// mandar notificação push de verdade com o app fechado — isso exigiria um
// servidor de push (Web Push) e está fora do escopo atual. Ver CLAUDE.md.
// Pra avisar com o app fechado, o caminho é a tarefa ir pro Google Agenda.

(function () {
  const MAX_DELAY = 24 * 3600000;
  let scheduledTimers = [];

  function minutesFor(reminder) {
    if (!reminder || reminder.type === 'none') return null;
    if (reminder.type === '10min') return 10;
    if (reminder.type === '30min') return 30;
    if (reminder.type === '1h') return 60;
    if (reminder.type === 'custom') return reminder.customMinutes || 10;
    return null;
  }

  // Chrome no Android recusa `new Notification()` (lança erro): lá a
  // notificação só sai pelo service worker. O construtor fica como reserva
  // pra onde não houver service worker ativo.
  // Dose de remédio ganha os botões "Tomei" e "Adiar", que o service worker
  // devolve pro app (js/health-ui.js), e fica na tela até ser respondida.
  async function notify({ text, tag, dose }) {
    const options = { body: text, tag, icon: './icons/icon-192.png', badge: './icons/icon-192.png' };
    const rich = dose ? { data: { dose }, requireInteraction: true, renotify: true, actions: [{ action: 'taken', title: 'Tomei' }, { action: 'snooze', title: 'Adiar 15 min' }] } : {};
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      if (reg && reg.active) { await reg.showNotification('Jornada do Herói', Object.assign(rich, options)); return; }
      new Notification('Jornada do Herói', options);
    } catch (e) { /* navegador pode bloquear notificação com a aba em foco */ }
  }

  // [{ tag, text, at: Date, dose? }] de tudo que ainda vai tocar.
  function collect() {
    const today = todayISO(), out = [];
    const add = (tag, text, date, time, mins) => {
      const at = isoToDate(date);
      const [h, m] = time.split(':').map(Number);
      at.setHours(h, m - mins, 0, 0);
      out.push({ tag, text, at });
    };
    if (window.PdmHM) {
      PdmHM.listMissionsForDate(today).forEach((m) => {
        if (!m.time || ['concluida', 'cancelada'].includes(m.status)) return;
        const habit = m.habitId ? PdmHM.getHabit(m.habitId) : null;
        const mins = minutesFor(habit ? habit.reminder : null);
        if (mins != null) add(m.id, m.name + ' às ' + m.time, today, m.time, mins);
      });
    }
    if (window.PdmProjects) {
      // Aviso "1 dia antes" toca hoje pra uma tarefa de amanhã.
      [today, addDaysISO(today, 1)].forEach((day) => PdmProjects.listTasksForDate(day).forEach((t) => {
        if (t.done || !t.time || t.remind == null) return;
        add(t.id, t.title + (day === today ? ' às ' : ' amanhã às ') + t.time, day, t.time, t.remind);
      }));
    }
    if (window.PdmHealth) out.push(...PdmHealth.upcomingReminders());
    const now = Date.now();
    return out.filter((r) => r.at > now && r.at - now <= MAX_DELAY);
  }

  // 'granted' | 'denied' | 'unsupported'. Chame a partir de um toque: fora
  // disso o navegador pode esconder a pergunta.
  async function askPermission() {
    if (!('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch (e) { /* usuário pode negar */ }
    }
    return Notification.permission === 'granted' ? 'granted' : 'denied';
  }

  async function scheduleTodayReminders() {
    scheduledTimers.forEach(clearTimeout);
    scheduledTimers = [];
    const reminders = collect();
    // Sem nada pra avisar não há por que pedir permissão.
    if (!reminders.length || (await askPermission()) !== 'granted') return;
    scheduledTimers.forEach(clearTimeout); // outra chamada pode ter entrado enquanto a pessoa respondia
    scheduledTimers = reminders.map((r) => setTimeout(() => notify(r), r.at - Date.now()));
  }

  // Voltou pro app no dia seguinte: os avisos de ontem não servem mais.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && window.PdmHM && 'Notification' in window && Notification.permission === 'granted') scheduleTodayReminders();
  });

  window.PdmReminders = { scheduleTodayReminders, askPermission };
})();
