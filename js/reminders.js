// Lembretes de missões, tarefas e remédios — melhor esforço via Notification API.
//
// LIMITAÇÃO IMPORTANTE: isso só dispara enquanto o app está aberto (aba/app em
// primeiro ou segundo plano vivo no navegador). PWA sem backend não tem como
// mandar notificação push de verdade com o app fechado — isso exigiria um
// servidor de push (Web Push) e está fora do escopo atual. Ver CLAUDE.md.
// No app Android (js/native.js) isso não vale: quem toca é o próprio celular,
// com a mesma lista montada aqui. No navegador, pra avisar com o app fechado, o caminho é a tarefa ir pro Google Agenda.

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

  // [{ tag, text, detail, at: Date, dose? }] de hoje (inclusive o que já tocou e
  // continua sem resposta) até `days` dias.
  function collect(days) {
    const today = todayISO(), out = [];
    const add = (tag, name, detail, date, time, mins) => {
      const at = isoToDate(date);
      const [h, m] = time.split(':').map(Number);
      at.setHours(h, m - mins, 0, 0);
      const fires = dateToISO(at), when = fires === date ? ' às ' : addDaysISO(fires, 1) === date ? ' amanhã às ' : ' dia ' + date.slice(8) + '/' + date.slice(5, 7) + ' às ';
      out.push({ tag, text: name + when + time, detail, at });
    };
    for (let i = 0; i < days; i++) {
      const day = addDaysISO(today, i);
      if (window.PdmHM) {
        const made = new Set(PdmHM.listMissionsInRange(day, day).map((m) => m.habitId));
        PdmHM.listMissionsForDate(day).forEach((m) => {
          if (!m.time || !['nao_iniciada', 'em_andamento'].includes(m.status)) return;
          const habit = m.habitId ? PdmHM.getHabit(m.habitId) : null, mins = minutesFor(habit ? habit.reminder : null);
          if (mins != null) add(habit ? habit.id + '|' + m.scheduledDate : m.id, m.name, 'Sua missão está esperando.', day, m.time, mins);
        });
        // Hábito de um dia que ainda não virou missão: mesmo nome de lembrete, pra não tocar duas vezes.
        if (day > today) PdmHM.listHabits().forEach((h) => {
          const mins = minutesFor(h.reminder), time = h.schedule && h.schedule.startTime;
          if (mins != null && time && !made.has(h.id) && PdmHM.habitOccursOnDate(h, day)) add(h.id + '|' + day, h.name, 'Sua missão está esperando.', day, time, mins);
        });
      }
      if (window.PdmProjects) PdmProjects.listTasksForDate(day).forEach((t) => {
        if (!t.done && t.time && t.remind != null) add(t.id, t.title, 'Tarefa marcada por você.', day, t.time, t.remind);
      });
    }
    if (window.PdmHealth) out.push(...PdmHealth.upcomingReminders(days));
    return out;
  }

  // 'granted' | 'denied' | 'unsupported'. Chame a partir de um toque: fora
  // disso o navegador pode esconder a pergunta.
  async function askPermission() {
    if (PdmNative.active) return PdmNative.askNotifications();
    if (!('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch (e) { /* usuário pode negar */ }
    }
    return Notification.permission === 'granted' ? 'granted' : 'denied';
  }

  async function scheduleTodayReminders() {
    if (PdmNative.active) { PdmNative.refresh(); return; }
    scheduledTimers.forEach(clearTimeout);
    scheduledTimers = [];
    const now = Date.now(); // amanhã entra por causa do aviso "1 dia antes"
    const reminders = collect(2).filter((r) => r.at > now && r.at - now <= MAX_DELAY);
    // Sem nada pra avisar não há por que pedir permissão.
    if (!reminders.length || (await askPermission()) !== 'granted') return;
    scheduledTimers.forEach(clearTimeout); // outra chamada pode ter entrado enquanto a pessoa respondia
    scheduledTimers = reminders.map((r) => setTimeout(() => notify(r), r.at - Date.now()));
  }

  // Voltou pro app no dia seguinte: os avisos de ontem não servem mais.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && window.PdmHM && 'Notification' in window && Notification.permission === 'granted') scheduleTodayReminders();
  });

  window.PdmReminders = { scheduleTodayReminders, askPermission, collect };
})();
