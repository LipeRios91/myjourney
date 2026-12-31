// Home — tela principal, ponto de entrada diário.
//
// Propositalmente sem regras de negócio: só lê dos módulos existentes
// (window.PdmHM, window.PdmGoals) via suas funções de consulta já expostas
// e monta a apresentação. Nenhuma mutação de dados acontece aqui — toda
// ação (concluir, reagendar, criar...) delega pros handlers já existentes
// dos outros módulos (pdmOpenMissionForm, pdmQuickToggleMission, etc.).
//
// Atualização automática: qualquer mutação no app já chama window.pdmRenderAll(),
// que inclui pdmRenderHome() — não existe listener/estado próprio aqui.

(function () {
  function greetingText() {
    const hour = new Date().getHours();
    if (hour < 12) return 'Bom dia';
    if (hour < 18) return 'Boa tarde';
    return 'Boa noite';
  }

  function renderHomeGreeting() {
    const greetingEl = document.getElementById('pdmHomeGreeting');
    const dateEl = document.getElementById('pdmHomeDate');
    if (!greetingEl || !dateEl) return;
    greetingEl.textContent = greetingText();
    const d = new Date(), week = d.toLocaleDateString('pt-BR', { weekday: 'long' }).split('-')[0];
    dateEl.setAttribute('role', 'img');
    dateEl.setAttribute('aria-label', d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }));
    dateEl.innerHTML = '<div class="pdm-cal-num"><b>' + d.getDate() + '</b><span>/' + (d.getMonth() + 1) + '</span></div><div class="pdm-cal-week">' +
      Array.from(week).map((ch, i) => '<span class="pdm-cut pdm-cut-' + (i * 3 + 1) % 5 + '">' + ch.toUpperCase() + '</span>').join('') + '</div>';
  }

  // O pôster é montado uma vez só: redesenhar a cada toque recomeçaria o
  // brilho da lente. As camadas são as mesmas do personagem (js/hero-art.js),
  // mais o contorno recortado, que é um desenho à parte.
  const AURA = 'M-330 921 L-196 846 -168 862 -84 796 -52 812 0 788 72 745 108 737 150 709 189 706 238 656 270 663 308 624 340 630 352 548 410 555 344 544 386 502 349 434 343 400 323 361 339 325 346 276 364 261 347 182 406 199 415 149 444 163 510 103 534 95 581 58 587 89 631 25 669 71 725 72 757 93 827 77 833 131 869 143 891 173 946 221 945 264 990 337 979 367 992 448 941 433 904 516 879 507 918 492 934 531 993 529 1001 581 1056 604 1057 641 1102 716 1073 760 1130 775 1094 811 1141 856 1121 890 1219 921 Z';
  function renderHomeFigure() {
    const el = document.getElementById('pdmHomeFigure');
    if (el && !el.firstChild) el.innerHTML = '<svg viewBox="0 0 1189 916" preserveAspectRatio="none"><path d="' + AURA + '"/><path style="fill:#000" d="M-246 917L2 800V917Z"/></svg><i></i><b></b><u></u>';
  }

  // A prova, o prazo ou o objetivo com data mais próxima. Sem nenhum, some.
  function renderHomeCountdown(goals) {
    const today = todayISO();
    const items = PdmProjects.listProjects().map((p) => ({ date: p.targetDate, name: p.title, open: 'pdmOpenProject(\'' + p.id + '\')' }))
      .concat(goals.filter((g) => g.status !== 'concluido').map((g) => ({ date: g.targetDate, name: g.name, open: 'pdmOpenGoalDetail(\'' + g.id + '\')' })))
      .filter((x) => x.date && x.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1));
    const next = items[0], left = next && daysBetween(today, next.date);
    document.getElementById('pdmHomeCountdown').innerHTML = !next ? '' :
      '<button type="button" class="pdm-poster-count" onclick="' + next.open + '"><b>' + (left || 'Hoje') + '</b><span>' +
      (left ? (left === 1 ? 'dia para' : 'dias para') : 'é o dia') + '<small>' + escapeHtml(next.name) + '</small></span></button>';
  }

  // As habilidades mais evoluídas, em faixas com o rank.
  function renderHomeRanks() {
    const list = PdmGamification.getActiveSkills().map((s) => Object.assign({ name: s.name }, PdmGamification.getSkillLevelInfo(s.key)))
      .sort((a, b) => b.xp - a.xp).slice(0, 4);
    const el = document.getElementById('pdmHomeRanks');
    el.style.display = list.length ? '' : 'none';
    el.innerHTML = '<div class="pdm-section-head"><div class="pdm-eyebrow">Habilidades</div></div>' + list.map((s, i) =>
      '<button type="button" class="pdm-rank' + (!i && s.xp ? ' top' : '') + '" style="--i:' + i + '" onclick="pdmGoto(\'habilidades\')">' +
        '<span class="pdm-rank-kind">' + s.xp + ' XP</span><span class="pdm-rank-name">' + escapeHtml(s.name) + '</span>' +
        '<span class="pdm-rank-num">Rank <b>' + s.level + '</b></span><span class="pdm-rank-bar"><i style="width:' + s.progressPct + '%"></i></span></button>').join('');
  }

  function homeStatTile(value, label, hot) {
    return '<div class="pdm-stat-tile"><div class="pdm-stat-tile-text' + (hot ? ' hot' : '') + '"><b>' + value + '</b><span>' + label + '</span></div></div>';
  }

  function renderHomeSummary(missions) {
    const grid = document.getElementById('pdmHomeSummary');
    if (!grid) return;
    const nowHM = new Date().toTimeString().slice(0, 5);
    const completed = missions.filter((m) => m.status === 'concluida').length;
    const pendingList = missions.filter((m) => !['concluida', 'cancelada'].includes(m.status));
    const late = pendingList.filter((m) => m.time && m.time < nowHM).length;
    const consideredTotal = missions.filter((m) => m.status !== 'cancelada').length;
    const pct = consideredTotal ? Math.round((completed / consideredTotal) * 100) : 0;
    grid.innerHTML = homeStatTile(completed, 'Concluídas') + homeStatTile(pendingList.length, 'Pendentes') +
      homeStatTile(late, 'Atrasadas', late > 0) + homeStatTile(pct + '%', 'Do dia');
  }

  function nextMissionId(missions) {
    const nowHM = new Date().toTimeString().slice(0, 5);
    const open = missions.filter((m) => !['concluida', 'cancelada'].includes(m.status));
    if (!open.length) return null;
    const upcoming = open.find((m) => !m.time || m.time >= nowHM);
    return (upcoming || open[0]).id;
  }

  function renderHomeMissions(missions) {
    const wrap = document.getElementById('pdmHomeMissions');
    if (!wrap) return;
    if (!missions.length) {
      wrap.innerHTML = '<div class="pdm-empty-state">' + pdmArtHtml('empty', 'descanso') + '<div>Nenhuma missão pra hoje. Toque no + pra criar uma.</div></div>';
      return;
    }
    const nextId = nextMissionId(missions);
    wrap.innerHTML = missions.map((m) => window.pdmMissionRowHtml(m, { highlight: m.id === nextId })).join('');
  }

  // Atrasadas e de hoje (até 5) e a etapa atual de cada plano de estudo. Sem
  // nada disso o painel some: a Home não ganha bloco vazio.
  function renderHomeTasks() {
    const tasks = PdmProjects.listInbox('hoje'), study = pdmStudyNowHtml();
    document.getElementById('pdmHomeTasksPanel').style.display = tasks.length || study ? '' : 'none';
    document.getElementById('pdmHomeTasks').innerHTML = study + tasks.slice(0, 5).map((t) => pdmTaskRowHtml(t, { showProject: true })).join('') +
      (tasks.length > 5 ? '<p class="pdm-field-hint">Mais ' + (tasks.length - 5) + ' em Projetos.</p>' : '');
  }

  function renderHomeGoals(goals) {
    const wrap = document.getElementById('pdmHomeGoals');
    const seeAllBtn = document.getElementById('pdmHomeGoalsSeeAll');
    if (!wrap) return;
    if (!goals.length) {
      wrap.innerHTML = '<div class="pdm-empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M5 21V4"/><path d="M5 4h13l-3 4.5L18 13H5"/></svg><div>Nenhum objetivo ativo ainda.</div></div>';
      if (seeAllBtn) seeAllBtn.style.display = 'none';
      return;
    }
    const shown = goals.slice(0, 3);
    wrap.innerHTML = shown.map((g) => window.pdmGoalRowHtml(g)).join('');
    if (seeAllBtn) seeAllBtn.style.display = goals.length > 3 ? 'flex' : 'none';
  }

  function renderHomeHabits(habits, today) {
    const wrap = document.getElementById('pdmHomeHabits');
    if (!wrap) return;
    if (!habits.length) {
      wrap.innerHTML = '<p class="pdm-field-hint">Nenhum hábito previsto pra hoje.</p>';
      return;
    }
    const labels = window.pdmMissionStatusLabels || {};
    wrap.innerHTML = habits.map((h) => {
      const history = PdmHM.getHabitMissionHistory(h.id);
      const todayMission = history.find((m) => m.scheduledDate === today);
      const statusText = todayMission ? (labels[todayMission.status] || todayMission.status) : 'Missão ainda não gerada';
      return (
        '<div class="pdm-habit" style="--habit-color:' + habitColorHex(h.color) + '; cursor:pointer;" role="button" tabindex="0" onclick="pdmOpenHabitDetail(\'' + h.id + '\')">' +
          '<div class="pdm-habit-icon">' + habitIconSvg(h.icon) + '</div>' +
          '<div class="pdm-habit-body">' +
            '<div class="pdm-habit-name">' + escapeHtml(h.name) + '</div>' +
            '<div class="pdm-habit-meta">' + escapeHtml(statusText) + '</div>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }

  function renderHomeStreak() {
    const s = PdmGamification.getStreak();
    document.getElementById('pdmHomeBest').textContent = s.best > s.count ? 'Recorde: ' + s.best + ' dias' : '';
  }

  function renderHomeEmptyState() {
    const el = document.getElementById('pdmHomeEmptyState');
    if (!el) return;
    el.innerHTML =
      '<div class="pdm-panel" style="text-align:center;padding:40px 20px;">' + pdmArtHtml('empty', 'apontar') +
        '<div class="pdm-eyebrow" style="justify-content:center;">Comece por aqui</div>' +
        '<p style="font-size:13px;color:var(--dim);margin:0 0 20px;">Ainda não há nada cadastrado. A Jornada do Herói funciona assim: um Objetivo dá propósito aos seus Hábitos, que geram Missões, as ações do dia a dia.</p>' +
        '<div style="display:flex;flex-direction:column;gap:10px;max-width:280px;margin:0 auto;">' +
          '<button class="pdm-btn" onclick="pdmOpenGoalForm()">Criar meu primeiro objetivo</button>' +
          '<button class="pdm-btn-ghost" onclick="pdmOpenHabitForm()">Criar meu primeiro hábito</button>' +
          '<button class="pdm-btn-ghost" onclick="pdmOpenMissionForm()">Criar minha primeira missão</button>' +
          '<button class="pdm-btn-ghost" onclick="pdmGoto(\'projetos\')">Só anotar uma tarefa</button>' +
        '</div>' +
      '</div>';
  }

  function pdmRenderHome() {
    const emptyEl = document.getElementById('pdmHomeEmptyState');
    const contentEl = document.getElementById('pdmHomeContent');
    if (!emptyEl || !contentEl) return;
    if (!window.PdmHM || !window.PdmGoals) return; // ainda carregando — init() vai rechamar renderAll() ao terminar

    try {
      const today = todayISO();
      const missions = PdmHM.listMissionsForDate(today);
      const allHabits = PdmHM.listHabits();
      const todaysHabits = allHabits.filter((h) => PdmHM.habitOccursOnDate(h, today));
      const activeGoals = PdmGoals.listGoals();

      const hasNothing = activeGoals.length === 0 && allHabits.length === 0 && missions.length === 0 &&
        !PdmProjects.listProjects().length && !PdmProjects.listInbox('hoje').length;
      emptyEl.style.display = hasNothing ? 'block' : 'none';
      contentEl.style.display = hasNothing ? 'none' : '';
      if (hasNothing) { renderHomeEmptyState(); return; }

      renderHomeFigure();
      renderHomeGreeting();
      renderHomeCountdown(activeGoals);
      renderHomeSummary(missions);
      renderHomeMissions(missions);
      renderHomeTasks();
      renderHomeGoals(activeGoals);
      renderHomeHabits(todaysHabits, today);
      renderHomeRanks();
      renderHomeStreak();
    } catch (e) {
      contentEl.style.display = '';
      emptyEl.style.display = 'none';
      contentEl.innerHTML = '<div class="pdm-panel"><p style="color:var(--rose-pale);font-size:13px;margin:0;">Não foi possível carregar a Home agora. Tente novamente em instantes.</p></div>';
    }
  }

  window.pdmRenderHome = pdmRenderHome;
})();
