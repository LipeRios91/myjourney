// Lembretes de missões, tarefas e remédios — melhor esforço via Notification API.
//
// LIMITAÇÃO IMPORTANTE: isso só dispara enquanto o app está aberto (aba/app em
// primeiro ou segundo plano vivo no navegador). PWA sem backend não tem como
// mandar notificação push de verdade com o app fechado — isso exigiria um
// servidor de push (Web Push) e está fora do escopo atual. Ver CLAUDE.md.
// No app Android (js/native.js) isso não vale: quem toca é o próprio celular,
// com a mesma lista montada aqui. No navegador, pra avisar com o app fechado, o caminho é a tarefa ir pro Google Agenda.

(function () {
  const MAX_DELAY = 24 * 3600000, SNOOZE_MIN = 15;
  const SNOOZED = 'mestre-snoozed'; // só deste aparelho; no APK quem adia é o próprio celular
  const TIMES = [['', 'Sem lembrete'], ['0', 'Na hora'], ['10', '10 min antes'], ['30', '30 min antes'], ['60', '1 hora antes'], ['1440', '1 dia antes']];
  let scheduledTimers = [];

  function minutesFor(reminder) {
    if (!reminder || reminder.type === 'none') return null;
    if (reminder.type === 'ontime') return 0;
    if (reminder.type === '10min') return 10;
    if (reminder.type === '30min') return 30;
    if (reminder.type === '1h') return 60;
    if (reminder.type === 'custom') return reminder.customMinutes || 10;
    return null;
  }

  // Chrome no Android recusa `new Notification()` (lança erro): lá a
  // notificação só sai pelo service worker. O construtor fica como reserva
  // pra onde não houver service worker ativo.
  // Os botões ("Tomei" ou "Feito", e "Adiar") voltam pro app pelo service
  // worker. Dose e alarme ficam na tela até ser respondidos.
  async function notify({ text, tag, dose, item, alarm }) {
    const options = { body: text, tag, icon: './icons/icon-192.png', badge: './icons/icon-192.png' };
    const rich = dose || item ? { data: dose ? { dose } : { item }, requireInteraction: !!(dose || alarm), renotify: true, actions: [dose ? { action: 'taken', title: 'Tomei' } : { action: 'done', title: 'Feito' }, { action: 'snooze', title: 'Adiar ' + SNOOZE_MIN + ' min' }] } : {};
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      if (reg && reg.active) { await reg.showNotification('Jornada do Herói', Object.assign(rich, options)); return; }
      new Notification('Jornada do Herói', options);
    } catch (e) { /* navegador pode bloquear notificação com a aba em foco */ }
  }

  // [{ tag, text, detail, at: Date, dose? | item?, alarm? }] de hoje (inclusive o que já
  // tocou e continua sem resposta) até `days` dias. `item` é uma missão ou tarefa que
  // dá pra concluir pelo aviso: ver fromNotification.
  function collect(days) {
    const today = todayISO(), out = [];
    const add = (tag, name, detail, date, time, mins, alarm) => {
      const at = isoToDate(date);
      const [h, m] = time.split(':').map(Number);
      at.setHours(h, m - mins, 0, 0);
      const fires = dateToISO(at), when = fires === date ? ' às ' : addDaysISO(fires, 1) === date ? ' amanhã às ' : ' dia ' + date.slice(8) + '/' + date.slice(5, 7) + ' às ';
      out.push({ tag, text: name + when + time, detail, at, item: tag, alarm: !!alarm });
    };
    for (let i = 0; i < days; i++) {
      const day = addDaysISO(today, i);
      if (window.PdmHM) {
        const made = new Set(PdmHM.listMissionsInRange(day, day).map((m) => m.habitId));
        PdmHM.listMissionsForDate(day).forEach((m) => {
          if (!m.time || !PdmHM.isOpenMission(m)) return;
          // Missão de hábito segue o lembrete do hábito; a avulsa tem o próprio.
          const habit = m.habitId ? PdmHM.getHabit(m.habitId) : null, mins = habit ? minutesFor(habit.reminder) : m.remind;
          if (mins != null) add(habit ? habit.id + '|' + m.scheduledDate : m.id, m.name, 'Sua missão está esperando.', day, m.time, mins, habit ? habit.reminder.alarm : m.alarm);
        });
        // Hábito de um dia que ainda não virou missão: mesmo nome de lembrete, pra não tocar duas vezes.
        if (day > today) PdmHM.listHabits().forEach((h) => {
          const mins = minutesFor(h.reminder), time = h.schedule && h.schedule.startTime;
          if (mins != null && time && !made.has(h.id) && PdmHM.habitOccursOnDate(h, day)) add(h.id + '|' + day, h.name, 'Sua missão está esperando.', day, time, mins, h.reminder.alarm);
        });
      }
      if (window.PdmProjects) PdmProjects.listTasksForDate(day).forEach((t) => {
        if (!t.done && t.time && t.remind != null) add(t.id, t.title, 'Tarefa marcada por você.', day, t.time, t.remind, t.alarm);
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
    const now = Date.now(), late = snoozed(); // amanhã entra por causa do aviso "1 dia antes"
    const reminders = collect(2).map((r) => (r.at <= now && late[r.tag] ? Object.assign({}, r, { at: new Date(late[r.tag]) }) : r)).filter((r) => r.at > now && r.at - now <= MAX_DELAY);
    // Sem nada pra avisar não há por que pedir permissão.
    if (!reminders.length || (await askPermission()) !== 'granted') return;
    scheduledTimers.forEach(clearTimeout); // outra chamada pode ter entrado enquanto a pessoa respondia
    // Concluído ou apagado nesse meio tempo: não avisa mais.
    scheduledTimers = reminders.map((r) => setTimeout(() => { if (collect(2).some((x) => x.tag === r.tag)) notify(r); }, r.at - Date.now()));
  }

  // ---------------------------------------------------------------
  // RESPOSTA PELO AVISO: "Feito" e "Adiar"
  // ---------------------------------------------------------------
  function snoozed() {
    let map = {};
    try { map = JSON.parse(localStorage.getItem(SNOOZED)) || {}; } catch (e) { /* recomeça */ }
    Object.keys(map).forEach((k) => { if (!(map[k] > Date.now())) delete map[k]; });
    return map;
  }
  function snooze(tag) {
    localStorage.setItem(SNOOZED, JSON.stringify(Object.assign(snoozed(), { [tag]: Date.now() + SNOOZE_MIN * 60000 })));
    scheduleTodayReminders();
    pdmToast('Adiado por ' + SNOOZE_MIN + ' minutos.');
  }
  // A etiqueta do lembrete diz de quem ele é: hábito|data, missão ou tarefa.
  function fromNotification(tag, act) {
    if (act === 'snooze') { snooze(tag); return; }
    if (act === 'open' && !document.querySelector('.pdm-modal-bg.open')) pdmGoto('quests'); // tocou no alarme
    if (act !== 'done') return;
    const task = PdmProjects.getTask(tag), [habitId, date] = tag.split('|');
    const mission = task ? null : date ? PdmHM.listMissionsInRange(date, date).find((m) => m.habitId === habitId) : PdmHM.getMission(tag);
    if (!task && !mission) { pdmToast('Este item não existe mais.'); return; }
    // Com um formulário aberto, marca sem tirar a pessoa de onde está.
    if (!document.querySelector('.pdm-modal-bg.open')) { if (task) pdmGotoTasks(); else pdmGoto('quests'); }
    if (task ? task.done : !['nao_iniciada', 'em_andamento', 'adiada', 'perdida'].includes(mission.status)) { pdmToast('Já estava resolvido.'); return; }
    if (task) pdmToggleTask(task.id); else pdmQuickToggleMission(mission.id);
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'item') fromNotification(e.data.id, e.data.act); });
  // Aviso respondido com o app fechado chega pelo endereço: #item=...&act=...
  function boot() {
    const m = /^#item=([^&]+)&act=(\w+)$/.exec(location.hash);
    if (!m) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    fromNotification(decodeURIComponent(m[1]), m[2]);
  }

  // ---------------------------------------------------------------
  // CAMPOS DE FORMULÁRIO (tarefa, missão, hábito e remédio)
  // ---------------------------------------------------------------
  const selectHtml = (id, value) => '<select class="pdm-select" id="' + id + '">' + TIMES.map(([v, l]) => '<option value="' + v + '"' + (String(value == null ? '' : value) === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>';
  // `select`: id do campo acima. Ligar o alarme sem lembrete escolhido vira "Na hora".
  const alarmHtml = (id, on, select) => '<label class="pdm-checkbox-row"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + (select ? ' onchange="pdmAlarmPick(this, \'' + select + '\')"' : '') + '><span>Tocar como alarme</span></label><p class="pdm-field-hint">' +
    (PdmNative.canAlarm() ? 'Toca e vibra como um despertador, mesmo no silencioso, até você responder. Depois de 10 minutos vira um aviso comum.'
      : PdmNative.active ? 'Precisa da versão 1.1 do app. Até lá, é um aviso comum.'
        : 'Vale no celular com o app Android. Aqui no navegador é um aviso comum.') + '</p>';
  function pdmAlarmPick(box, select) { const s = document.getElementById(select); if (box.checked && s && !s.value) s.value = '0'; }
  async function askAfterSave() {
    if ((await askPermission()) !== 'granted') pdmToast('Sem permissão de notificação: o lembrete só aparece aqui no app.');
  }

  // Voltou pro app no dia seguinte: os avisos de ontem não servem mais.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && window.PdmHM && 'Notification' in window && Notification.permission === 'granted') scheduleTodayReminders();
  });

  window.PdmReminders = { scheduleTodayReminders, askPermission, askAfterSave, collect, boot, selectHtml, alarmHtml };
  window.pdmAlarmPick = pdmAlarmPick;
})();
