// Ponte com o app Android (pasta android/). Dentro do APK existe um objeto
// `HeroiNative`, que o próprio app põe na página; no navegador ele não existe e
// tudo aqui vira "não faz nada". Nenhum dado nasce aqui: isto só conta pro
// celular o que avisar, o que mostrar no widget e qual a cor do tema.
//
// Mensagens: hello, plan, login, logout, notifications, save, open, haptic, back
// (daqui pra lá) e info, go, login, saved, back (de lá pra cá). A lista do outro lado é
// fechada: ver onMessage em MainActivity.java.

(function () {
  const port = window.HeroiNative;
  const active = !!(port && port.postMessage);
  const DAYS = 14; // por quantos dias lembretes e widget funcionam sem abrir o app
  const TIP_KEY = 'mestre-native-tip'; // "depois" no aviso da Home: preferência deste aparelho
  let info = null, ready = false, timer = null, lastPlan = '', waiting = {};

  const post = (type, data) => { if (active) port.postMessage(JSON.stringify(Object.assign({ type }, data))); };
  // Uma pergunta por vez de cada tipo; a resposta chega por onmessage.
  const ask = (type, data, reply) => new Promise((resolve) => { waiting[reply || type] = resolve; post(type, data); });
  const answer = (type, value) => { const done = waiting[type]; delete waiting[type]; if (done) done(value); };

  if (active) port.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch (err) { return; }
    if (m.type === 'info') { info = m; answer('info', m); render(); }
    if (m.type === 'login') answer('login', m);
    if (m.type === 'saved') answer('saved', m);
    if (m.type === 'back') post('back', { handled: !!window.pdmNavBack() });
    if (m.type === 'go' && /^#(ir|dose|item)=/.test(m.hash)) {
      // Troca o endereço sem criar entrada no histórico: o Voltar não pode
      // passar por um atalho já usado.
      history.replaceState(history.state, '', m.hash);
      if (m.hash.indexOf('#dose=') === 0) window.pdmHealthBoot();
      else if (m.hash.indexOf('#item=') === 0) PdmReminders.boot();
      else window.dispatchEvent(new HashChangeEvent('hashchange'));
    }
  };

  function buildPlan() {
    const today = todayISO(), days = {};
    for (let i = 0; i < DAYS; i++) { const iso = addDaysISO(today, i); days[iso] = PdmDaySummary.summaryFor(iso); }
    const level = PdmGamification.getLevelInfo();
    return {
      days, reminders: PdmReminders.collect(DAYS).map((r) => ({ id: r.tag, title: r.text, text: r.detail, dose: r.dose || '', done: !!r.item, alarm: !!r.alarm, at: r.at.getTime() })),
      summary: PdmDaySummary.isOn(),
      accent: getComputedStyle(document.documentElement).getPropertyValue('--user-gold').trim(),
      heroTitle: level.current.name, streak: PdmGamification.getStreak().count || 0,
    };
  }
  function sendPlan() {
    const plan = JSON.stringify(buildPlan());
    if (plan === lastPlan) return;
    lastPlan = plan;
    post('plan', { plan });
  }
  // Chamado a cada redesenho do app: junta várias mudanças num envio só.
  function refresh() {
    if (!active || !ready) return;
    clearTimeout(timer);
    timer = setTimeout(sendPlan, 250);
  }
  // Fim do boot: a partir daqui os dados na memória são os de verdade.
  function boot() {
    if (!active) return;
    document.documentElement.classList.add('in-apk');
    ready = true;
    post('hello');
    refresh();
  }

  async function askNotifications() {
    const now = await ask('notifications', null, 'info');
    return now.notifications ? 'granted' : 'denied';
  }
  // Login pelo próprio Android: o Google recusa login dentro de app embutido.
  async function login(clientId) {
    const r = await ask('login', { clientId });
    if (r.idToken) return r.idToken;
    throw Object.assign(new Error('native-login'), { code: 'native/' + (r.error || 'falha') });
  }

  // ---------------------------------------------------------------
  // Painel "No seu celular" (Configurações) e aviso na Home
  // ---------------------------------------------------------------
  const row = (ok, title, text, label, call) => '<div class="pdm-native-row"><div><b>' + title + '</b><span>' + text + '</span></div>' +
    (ok ? '<em class="pdm-tag">Pronto</em>' : '<button type="button" class="pdm-btn-ghost" onclick="' + call + '">' + label + '</button>') + '</div>';
  function render() {
    const panel = document.getElementById('pdmNativePanel'), tip = document.getElementById('pdmNativeTip');
    if (!active || !panel || !info) return;
    panel.hidden = false;
    panel.querySelector('[data-rows]').innerHTML =
      row(info.notifications, 'Avisos', info.notifications ? 'Lembretes tocam mesmo com o app fechado.' : 'Sem isto, nenhum lembrete toca.', 'Ligar', 'pdmNativeNotify()') +
      (info.exact ? '' : row(false, 'Hora certa', 'O Android pode atrasar os lembretes até você permitir.', 'Permitir', 'pdmNativeOpen(\'alarms\')')) +
      (info.xiaomi ? row(false, 'Início automático', 'Na Xiaomi, ligue o Herói nesta lista. Sem isso ela pode calar os lembretes. O app não consegue conferir se já está ligado.', 'Abrir', 'pdmNativeOpen(\'autostart\')') : '') +
      (info.alarm && !info.fullscreen ? row(false, 'Alarme na tela', 'Sem isto, o alarme toca mas não acende a tela com os botões.', 'Permitir', 'pdmNativeOpen(\'fullscreen\')') : '') +
      (info.alarm && info.xiaomi ? row(false, 'Alarme com a tela bloqueada', 'Na Xiaomi, libere "Mostrar na tela de bloqueio" e "Abrir novas janelas em segundo plano". O app não consegue conferir.', 'Abrir', 'pdmNativeOpen(\'lockscreen\')') : '') +
      row(info.battery, 'Bateria', info.battery ? 'O Android não vai pausar os lembretes.' : 'Escolha "Todos os apps", depois Herói, e marque "Não otimizar".', 'Abrir', 'pdmNativeOpen(\'battery\')') +
      row(info.widgets > 0, 'Widget', info.widgets > 0 ? 'Na tela inicial. Segure nele pra mudar o tamanho.' : 'Suas missões na tela inicial, com você reagindo ao dia.', 'Adicionar', 'pdmNativeOpen(\'widget\')') +
      row(info.wallpaper, 'Papel de parede', info.wallpaper ? 'Muda de dia, à noite e com o dia completo.' : 'Você animado na tela inicial, mudando conforme o dia.', 'Usar', 'pdmNativeOpen(\'wallpaper\')') +
      '<p class="pdm-field-hint">Versão do app: ' + escapeHtml(info.version) + (info.alarm ? '' : ' (a 1.1 já existe, com alarme e botões nos avisos)') + '. Lembretes e widget conhecem os próximos ' + DAYS + ' dias: abra o app de vez em quando.</p>';
    if (tip) tip.innerHTML = info.notifications || localStorage.getItem(TIP_KEY) || !PdmOnboarding.isResolved() ? '' :
      '<div class="pdm-panel pdm-cloud-alert"><div class="pdm-eyebrow">Falta ligar os avisos</div><p>Com eles, os lembretes tocam mesmo com o app fechado.</p><div class="pdm-modal-row"><button class="pdm-btn" onclick="pdmNativeNotify()">Ligar avisos</button><button class="pdm-btn-ghost" onclick="pdmNativeTipLater()">Agora não</button></div></div>';
    if (window.pdmRenderHealth) pdmRenderHealth();
    if (window.pdmRenderDaySummary) pdmRenderDaySummary();
  }

  window.PdmNative = {
    active, boot, refresh, login, askNotifications,
    notificationsOn: () => !!(info && info.notifications),
    canAlarm: () => !!(info && info.alarm), // APK 1.1 em diante
    logout: () => post('logout'),
    haptic: (kind) => post('haptic', { kind }),
    saveFile: (name, text) => ask('save', { name, text }, 'saved'),
  };
  Object.assign(window, {
    pdmNativeOpen: (what) => post('open', { what }),
    pdmNativeNotify: async () => { if ((await askNotifications()) !== 'granted') pdmToast('Os avisos continuam desligados.'); },
    pdmNativeTipLater: () => { localStorage.setItem(TIP_KEY, '1'); render(); },
  });
})();
