// UI de Projetos: caixa de tarefas, listas, página de projeto e plano de
// estudo. Só apresentação e formulários; regra e dado são de
// js/projects-data.js (window.PdmProjects).
//
// Atende duas telas: Projetos (projetos, planos e as tarefas deles) e Missões,
// onde ficam, abaixo da agenda, as tarefas do dia a dia e as listas. Um item
// aberto (openId) vira uma "página" dentro da tela dele, registrada na navegação
// (pdmNavSetSubpage) pra o Voltar do Android retornar a ela, e não à Home.

(function () {
  const svg = (d, w) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 2) + '">' + d + '</svg>';
  const ICON = {
    back: svg('<path d="M15 18l-6-6 6-6"/>', 2.6), edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
    bell: svg('<path d="M6 16V10a6 6 0 0112 0v6l2 2H4zM10 21h4"/>'), plus: svg('<path d="M12 5v14M5 12h14"/>', 3),
    calendar: svg('<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>'),
  };
  const PRIORITIES = [['baixa', 'Baixa'], ['normal', 'Normal'], ['alta', 'Alta']];
  const REMINDERS = [['', 'Sem lembrete'], ['0', 'Na hora'], ['10', '10 min antes'], ['30', '30 min antes'], ['60', '1 hora antes'], ['1440', '1 dia antes']];

  const el = (id) => document.getElementById(id);
  const val = (id) => (el(id) ? el(id).value.trim() : '');
  const color = (p) => habitColorHex(p.color);
  const shortDate = (iso) => isoToDate(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

  let openId = null;       // projeto aberto
  let inboxFilter = 'dia';
  let backTo = 0;          // rolagem da tela antes de abrir o item
  let studyTab = 'plano';
  let openSections = {};   // etapa -> aberta? (só o que a pessoa mexeu)
  let revealed = null;     // erro cuja regra já foi mostrada na revisão
  let quiz = null;         // respostas escondidas em "Suas regras": Set do que já foi aberto
  let justRevealed = false; // só no desenho em que ela aparece: é o que anima

  // ---------------------------------------------------------------
  // LINHA DE TAREFA — usada aqui, na Home e na Agenda
  // ---------------------------------------------------------------
  function pdmTaskRowHtml(t, opts) {
    opts = opts || {};
    const p = t.projectId ? PdmProjects.getProject(t.projectId) : null;
    const late = PdmProjects.isLate(t);
    const meta = [];
    if (late) meta.push('<em class="pdm-tag late">Atrasada</em>');
    if (t.date) meta.push('<span>' + escapeHtml(formatDateLabel(t.date) + (t.time ? ' ' + t.time : '')) + '</span>');
    if (t.remind != null && !t.done) meta.push('<span class="pdm-task-bell" aria-label="Com lembrete">' + ICON.bell + '</span>');
    if (t.checklist.length) meta.push('<span>' + t.checklist.filter((c) => c.done).length + '/' + t.checklist.length + '</span>');
    if (t.notes) meta.push('<span>Nota</span>');
    if (p && opts.showProject) meta.push('<span class="pdm-task-proj" style="--habit-color:' + color(p) + '">' + escapeHtml(p.title) + '</span>');
    // Em lista, tocar em qualquer lugar risca o item (é o que se faz no
    // mercado); editar fica no lápis. No resto, tocar abre a tarefa.
    const isList = p && p.kind === 'lista' && !opts.showProject;
    return '<div class="pdm-task' + (t.done ? ' done' : '') + (t.priority === 'alta' && !t.done ? ' alta' : '') + (opts.next ? ' next' : '') + '" data-row="' + t.id + '" role="button" tabindex="0" onclick="' + (isList ? 'pdmToggleTask' : 'pdmOpenTask') + '(\'' + t.id + '\')">' +
      '<div class="pdm-task-body"><div class="pdm-task-title"><span>' + escapeHtml(t.title) + '</span></div>' + (meta.length ? '<div class="pdm-task-meta">' + meta.join('') + '</div>' : '') + '</div>' +
      (isList ? '<button type="button" class="pdm-task-edit" aria-label="Editar ' + escapeHtml(t.title) + '" onclick="event.stopPropagation(); pdmOpenTask(\'' + t.id + '\')">' + ICON.edit + '</button>' : '') +
      '<button type="button" class="pdm-mission-check" aria-pressed="' + t.done + '" aria-label="' + escapeHtml((t.done ? 'Reabrir ' : 'Concluir ') + t.title) + '" onclick="event.stopPropagation(); pdmToggleTask(\'' + t.id + '\')">✓</button>' +
    '</div>';
  }

  function quickAddHtml(id, placeholder, args) {
    return '<form class="pdm-quick-add" onsubmit="event.preventDefault(); pdmQuickAddTask(\'' + id + '\'' + (args || '') + ')">' +
      '<input class="pdm-input" id="' + id + '" data-keep autocomplete="off" enterkeyhint="done" placeholder="' + placeholder + '" aria-label="' + placeholder + '">' +
      '<button class="pdm-quick-add-btn" aria-label="Adicionar">' + ICON.plus + '</button></form>';
  }

  // ---------------------------------------------------------------
  // PÁGINA PRINCIPAL
  // ---------------------------------------------------------------
  // Canto do cartão: com prazo, os dias que faltam; sem prazo, o quanto andou.
  function daysHtml(left) {
    if (left == null) return '';
    if (left <= 0) return '<span class="pdm-proj-days hot"><b>' + (left ? 'Fim' : 'Hoje') + '</b></span>';
    return '<span class="pdm-proj-days' + (left <= 7 ? ' hot' : '') + '"><b>' + left + '</b>' + (left === 1 ? 'dia' : 'dias') + '</span>';
  }
  function projectCardHtml(p) {
    const pr = PdmProjects.progress(p.id), left = PdmProjects.daysLeft(p);
    const meta = [PdmProjects.KINDS[p.kind].name];
    if (pr.total) meta.push(pr.done + ' de ' + pr.total);
    if (left != null && left < 0) meta.push('prazo passou');
    return '<div class="pdm-habit pdm-proj-card" style="--habit-color:' + color(p) + '" role="button" tabindex="0" onclick="pdmOpenProject(\'' + p.id + '\')">' +
      '<div class="pdm-habit-icon">' + habitIconSvg(p.icon) + '</div>' +
      '<div class="pdm-habit-body"><div class="pdm-habit-name">' + escapeHtml(p.title) + '</div><div class="pdm-habit-meta">' + escapeHtml(meta.join(' · ')) + '</div>' +
      '<div class="pdm-skill-bar"><div class="pdm-skill-bar-fill" style="width:' + pr.pct + '%"></div></div></div>' +
      (daysHtml(left) || '<b class="pdm-proj-pct">' + pr.pct + '%</b>') + '</div>';
  }
  function listTileHtml(p) {
    const tasks = PdmProjects.listTasks(p.id), open = tasks.filter((t) => !t.done);
    return '<div class="pdm-list-tile' + (tasks.length && !open.length ? ' all-done' : '') + '" style="--habit-color:' + color(p) + '" role="button" tabindex="0" onclick="pdmOpenProject(\'' + p.id + '\')">' +
      '<div class="pdm-list-tile-head">' + habitIconSvg(p.icon) + '<b>' + (tasks.length && !open.length ? '✓' : open.length) + '</b></div>' +
      '<div class="pdm-list-tile-name">' + escapeHtml(p.title) + '</div>' +
      '<div class="pdm-list-tile-items">' + (open.length ? open.slice(0, 3).map((t) => escapeHtml(t.title)).join('<br>') : tasks.length ? 'Tudo riscado' : 'Lista vazia') + '</div></div>';
  }

  function archivedHtml(list, key) {
    if (!list.length) return '';
    return '<details class="pdm-stats-section" ' + keepOpen(key) + '><summary>Arquivados</summary><div class="pdm-stats-section-body">' + list.map((p) =>
      '<div class="pdm-stats-list-row"><div class="pdm-stats-list-row-head"><span>' + escapeHtml(p.title) + '</span></div><div class="pdm-btn-pair">' +
      '<button type="button" class="pdm-btn-ghost" onclick="pdmRestoreProject(\'' + p.id + '\')">Restaurar</button>' +
      '<button type="button" class="pdm-btn-ghost pdm-ghost-danger" onclick="pdmDeleteProject(\'' + p.id + '\')">Excluir de vez</button></div></div>').join('') + '</div></details>';
  }

  // Tela Projetos: só projetos, planos e as tarefas que pertencem a eles.
  function mainHtml() {
    const projects = PdmProjects.listProjects().filter((p) => p.kind !== 'lista');
    const tasks = PdmProjects.listFromProjects(), SHOWN = 12;
    let html = '<div class="pdm-panel"><div class="pdm-eyebrow">Projetos e estudos</div>' +
      (projects.length ? projects.map(projectCardHtml).join('') : '<div class="pdm-empty-state">' + pdmArtHtml('empty', 'apontar') + '<div>Um projeto junta várias tarefas com o mesmo fim. Um plano de estudo ainda divide tudo em semanas até a prova.</div></div>') +
      '<div class="pdm-btn-pair"><button type="button" class="pdm-btn-ghost" onclick="pdmOpenProjectForm(\'projeto\')">Novo projeto</button><button type="button" class="pdm-btn-ghost" onclick="pdmOpenProjectForm(\'estudo\')">Novo plano</button></div></div>';
    if (projects.length) {
      html += '<div class="pdm-panel"><div class="pdm-eyebrow">Tarefas dos projetos</div><div class="pdm-task-list">' +
        (tasks.length ? tasks.slice(0, SHOWN).map((t) => pdmTaskRowHtml(t, { showProject: true })).join('') : '<p class="pdm-field-hint">Nada em aberto. Abra um projeto pra criar a próxima tarefa.</p>') + '</div>' +
        (tasks.length > SHOWN ? '<p class="pdm-field-hint">Mais ' + (tasks.length - SHOWN) + ' dentro dos projetos.</p>' : '') + '</div>';
    }
    return html + archivedHtml(PdmProjects.listArchived().filter((p) => p.kind !== 'lista'), 'arquivados');
  }

  // Tela Missões, abaixo da agenda: tarefas (a primeira aba segue o dia
  // escolhido na faixa da semana) e listas.
  function questsHtml() {
    const day = pdmAgendaDate(), today = day === todayISO(), lists = PdmProjects.listProjects('lista');
    const get = (f) => (f === 'dia' ? PdmProjects.listForDay(day) : PdmProjects.listInbox(f));
    const filters = [['dia', today ? 'Hoje' : shortDate(day)], ['proximas', 'Próximas'], ['sem-data', 'Sem data'], ['feitas', 'Feitas']].map(([k, l]) => {
      const n = k === 'feitas' ? 0 : get(k).filter((t) => !t.done).length;
      return [k, l + (n ? ' ' + n : '')];
    });
    const tasks = get(inboxFilter);
    const nothing = !lists.length && !['dia', 'proximas', 'sem-data', 'feitas'].some((f) => get(f).length);
    const emptyText = { dia: today ? 'Nenhuma tarefa pra hoje. Escreva acima o que não pode esquecer.' : 'Nenhuma tarefa nesse dia.', proximas: 'Nenhuma tarefa marcada pra frente.', 'sem-data': 'Nenhuma tarefa solta.', feitas: 'O que você concluir aparece aqui.' }[inboxFilter];
    return '<div class="pdm-panel" id="pdmTasksPanel"><div class="pdm-eyebrow">Tarefas</div>' +
      quickAddHtml('pdmInboxAdd', day > todayISO() && inboxFilter === 'dia' ? 'Nova tarefa pra ' + shortDate(day) : 'Ex.: pagar a luz amanhã 9h') +
      buildSegmented(filters, inboxFilter, 'pdmInboxFilter') +
      '<div class="pdm-task-list">' + (tasks.length ? tasks.map((t, i) => pdmTaskRowHtml(t, { showProject: true, next: inboxFilter === 'dia' && today && !i && !t.done })).join('') :
        nothing ? '<div class="pdm-empty-state">' + pdmArtHtml('empty', 'lista') + '<div>Tire da cabeça e ponha aqui. Escreva acima ou toque no + pra criar uma lista.</div></div>'
          : '<p class="pdm-field-hint">' + emptyText + '</p>') + '</div></div>' +
      '<div class="pdm-panel"><div class="pdm-eyebrow">Listas</div><div class="pdm-list-grid">' + lists.map(listTileHtml).join('') +
      '<div class="pdm-list-tile pdm-list-tile-new" role="button" tabindex="0" onclick="pdmOpenProjectForm(\'lista\')">' + ICON.plus + '<div class="pdm-list-tile-name">Nova lista</div></div></div></div>' +
      archivedHtml(PdmProjects.listArchived().filter((p) => p.kind === 'lista'), 'listas-arquivadas');
  }

  // ---------------------------------------------------------------
  // PÁGINA DO PROJETO
  // ---------------------------------------------------------------
  function keepOpen(id, byDefault) {
    const isOpen = openSections[id] != null ? openSections[id] : !!byDefault;
    return (isOpen ? 'open ' : '') + 'ontoggle="pdmKeepSection(\'' + id + '\', this.open)"';
  }

  // Contagem regressiva: os dias em letras recortadas, sobre uma placa de cor.
  // No plano de estudo o personagem estuda ao lado.
  function countdownHtml(p, left) {
    if (left == null) return '';
    const date = isoToDate(p.targetDate).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
    const study = p.kind === 'estudo';
    if (left < 0) return '<p class="pdm-field-hint">O prazo terminou em ' + date + '.</p>';
    const label = left ? (left === 1 ? 'dia' : 'dias') + ' até ' + date : date;
    return '<div class="pdm-countdown' + (study ? ' study' : '') + (left <= 7 ? ' hot' : '') + '" role="img" aria-label="' + (left ? left + ' ' : 'É hoje, ') + label + '">' +
      '<div class="pdm-countdown-num" style="--n:' + (left ? String(left).length : 4) + '">' + pdmCutoutHtml(left ? String(left) : 'Hoje') + '</div><span>' + label + '</span>' +
      (study ? pdmArtHtml('study', 'estudo') : '') + '</div>';
  }

  function heroHtml(p) {
    const pr = PdmProjects.progress(p.id), left = PdmProjects.daysLeft(p);
    const goal = p.goalId && window.PdmGoals ? PdmGoals.getGoal(p.goalId) : null;
    return '<button type="button" class="pdm-modal-back page" onclick="pdmCloseProject()">' + ICON.back + (p.kind === 'lista' ? 'Missões' : 'Projetos') + '</button>' +
      '<div class="pdm-panel pdm-proj-hero" style="--habit-color:' + color(p) + '">' +
        '<div class="pdm-proj-hero-head"><div class="pdm-habit-icon">' + habitIconSvg(p.icon) + '</div><h2>' + escapeHtml(p.title) + '</h2>' +
        '<button type="button" class="pdm-task-edit" aria-label="Editar" onclick="pdmOpenProjectForm(\'' + p.kind + '\', \'' + p.id + '\')">' + ICON.edit + '</button></div>' +
        (p.description ? '<p class="pdm-proj-desc">' + escapeHtml(p.description) + '</p>' : '') +
        (goal ? '<p class="pdm-field-hint">Faz parte do objetivo ' + escapeHtml(goal.name) + '</p>' : '') +
        countdownHtml(p, left) +
        (p.kind !== 'lista' || pr.total ? '<div class="pdm-xpbar-row"><span>' + pr.done + ' de ' + (p.kind === 'lista' ? plural(pr.total, 'riscado', 'riscados') : plural(pr.total, 'tarefa', 'tarefas')) + '</span><b>' + pr.pct + '%</b></div><div class="pdm-xpbar"><div class="pdm-xpbar-fill" style="width:' + pr.pct + '%"></div></div>' : '') +
      '</div>';
  }

  function sectionHtml(p, s, tasks, isNow) {
    const done = tasks.filter((t) => t.done).length, allDone = tasks.length && done === tasks.length;
    const dates = s.start ? shortDate(s.start) + (s.end ? ' a ' + shortDate(s.end) : '') : '';
    return '<details class="pdm-stats-section pdm-sec' + (isNow ? ' now' : '') + (allDone ? ' all-done' : '') + '" ' + keepOpen(s.id, isNow || (!s.start && p.sections.length < 4)) + '>' +
      '<summary><b class="pdm-sec-n" aria-hidden="true">' + (allDone ? '✓' : p.sections.indexOf(s) + 1) + '</b><span class="pdm-sec-title">' + (isNow ? '<em class="pdm-tag">Agora</em>' : '') + escapeHtml(s.title) + '<small>' + (dates ? escapeHtml(dates) + ' · ' : '') + done + ' de ' + tasks.length + '</small></span></summary>' +
      '<div class="pdm-stats-section-body">' + tasks.map((t) => pdmTaskRowHtml(t)).join('') +
      quickAddHtml('pdmSecAdd_' + s.id, 'Nova tarefa', ', \'' + p.id + '\', \'' + s.id + '\'') +
      '<button type="button" class="pdm-link-btn" onclick="pdmOpenSectionForm(\'' + p.id + '\', \'' + s.id + '\')">Editar etapa</button></div></details>';
  }

  function planHtml(p) {
    const all = PdmProjects.listTasks(p.id);
    const loose = all.filter((t) => !t.sectionId || !p.sections.some((s) => s.id === t.sectionId));
    const now = PdmProjects.currentSection(p);
    let html = '';
    if ((p.routine || []).length) {
      const total = p.routine.reduce((sum, r) => sum + (r.minutes || 0), 0);
      html += '<details class="pdm-stats-section" ' + keepOpen('rotina_' + p.id) + '><summary><span class="pdm-sec-title">Todo dia: ' + total + ' min</span></summary><div class="pdm-stats-section-body">' +
        '<ol class="pdm-routine">' + p.routine.map((r) => '<li><b>' + r.minutes + '</b><span>' + escapeHtml(r.label) + '</span></li>').join('') + '</ol></div></details>';
    }
    if (loose.length || !p.sections.length) {
      html += '<div class="pdm-panel">' + (p.sections.length ? '<div class="pdm-eyebrow">Sem etapa</div>' : '') + quickAddHtml('pdmProjAdd', 'Nova tarefa', ', \'' + p.id + '\'') +
        '<div class="pdm-task-list">' + loose.slice().sort((a, b) => a.done - b.done).map((t) => pdmTaskRowHtml(t)).join('') + '</div></div>';
    }
    const section = (s) => sectionHtml(p, s, all.filter((t) => t.sectionId === s.id), now && now.id === s.id);
    // Da quarta etapa em diante, as que já passaram se recolhem numa linha só:
    // a de agora fica no alto da tela. O que ficou pra trás é dito, não escondido.
    const cut = now ? p.sections.indexOf(now) : 0, past = cut > 2 ? p.sections.slice(0, cut) : [];
    if (past.length) {
      const open = all.filter((t) => !t.done && past.some((s) => s.id === t.sectionId)).length;
      html += '<details class="pdm-stats-section pdm-sec" ' + keepOpen('passadas_' + p.id) + '><summary><b class="pdm-sec-n" aria-hidden="true">' + (open ? '!' : '✓') + '</b><span class="pdm-sec-title">Já passou: ' + past.length + ' etapas<small>' + (open ? plural(open, 'tarefa ficou', 'tarefas ficaram') + ' pra trás' : 'Tudo feito') + '</small></span></summary><div class="pdm-stats-section-body pdm-sec-past">' + past.map(section).join('') + '</div></details>';
    }
    html += p.sections.slice(past.length).map(section).join('');
    return html + '<button type="button" class="pdm-btn-ghost" onclick="pdmOpenSectionForm(\'' + p.id + '\')">Nova etapa</button>';
  }

  function listHtml(p) {
    const all = PdmProjects.listTasks(p.id), done = all.filter((t) => t.done);
    const clear = done.length ? '<button type="button" class="' + (done.length === all.length ? 'pdm-btn' : 'pdm-btn-ghost') + '" onclick="pdmClearDone(\'' + p.id + '\')">Limpar ' + plural(done.length, 'riscado', 'riscados') + '</button>' : '';
    const zeroed = done.length > 1 && done.length === all.length;
    return '<div class="pdm-panel">' + quickAddHtml('pdmProjAdd', 'Novo item', ', \'' + p.id + '\'') +
      (zeroed ? '<div class="pdm-list-clear">' + pdmArtHtml('proud', 'bracos') + '<b>Tudo riscado!</b>' + clear + '</div>' : '') +
      '<div class="pdm-task-list">' + (all.length ? all.filter((t) => !t.done).concat(done).map((t) => pdmTaskRowHtml(t)).join('') : '<div class="pdm-empty-state">' + pdmArtHtml('empty', 'lista') + '<div>Lista vazia. Escreva um item e toque em concluir no teclado pra emendar o próximo.</div></div>') + '</div>' +
      (zeroed ? '' : clear) + '</div>';
  }

  // ---------------------------------------------------------------
  // PLANO DE ESTUDO: simulados e caderno de erros
  // ---------------------------------------------------------------
  function domainScoresHtml(p, m) {
    const rows = (p.domains || []).filter((d) => (m.scores || {})[d.id] != null);
    return rows.length ? '<div class="pdm-mock-domains">' + rows.map((d) => '<span>' + escapeHtml(d.name) + ' <b>' + m.scores[d.id] + '%</b></span>').join('') + '</div>' : '';
  }
  // Ponto de partida, sempre em primeiro: é contra ele que as notas se comparam.
  function baselineHtml(p, base, score) {
    const open = '<div class="pdm-mock pdm-mock-base" role="button" tabindex="0" onclick="pdmOpenBaselineForm(\'' + p.id + '\')"><div class="pdm-mock-head"><span>';
    if (!base) return open + 'Linha de base</span><strong>Registrar</strong></div><div class="pdm-habit-meta">Quantas questões você acerta antes de estudar? É daqui que seu avanço é medido.</div></div>';
    return open + '<em class="pdm-tag">Ponto de partida</em>Linha de base</span><b>' + (score != null ? score + '%' : '') + '</b></div>' +
      '<div class="pdm-mock-bar"><i style="width:' + (score || 0) + '%"></i></div>' +
      '<div class="pdm-habit-meta">' + [base.date ? shortDate(base.date) : '', base.total && base.total[1] ? base.total[0] + ' de ' + plural(base.total[1], 'questão', 'questões') : ''].filter(Boolean).join(' · ') + '</div>' + domainScoresHtml(p, base) + '</div>';
  }
  function mocksHtml(p) {
    const mocks = PdmProjects.listMocks(p).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
    const base = PdmProjects.getBaseline(p), baseScore = base ? PdmProjects.mockScore(p, base) : null;
    const since = (score) => { const d = score - baseScore; return d ? (d > 0 ? '+' : '−') + plural(Math.abs(d), 'ponto', 'pontos') + ' desde a linha de base' : 'igual à linha de base'; };
    let html = '<div class="pdm-panel"><div class="pdm-eyebrow">Simulados</div>' + baselineHtml(p, base, baseScore);
    const next = mocks.find((m) => PdmProjects.mockScore(p, m) == null); // o que espera nota
    html += mocks.length ? mocks.map((m) => {
      const score = PdmProjects.mockScore(p, m), days = m.date ? daysBetween(todayISO(), m.date) : null;
      const hit = score != null && m.target != null && score >= m.target;
      const verdict = m === next ? '<em class="pdm-tag">Próximo</em>' : score == null || m.target == null ? '' : hit ? '<em class="pdm-tag">Meta batida</em>' : '<em class="pdm-tag late">' + (m.target - score === 1 ? 'Faltou ' : 'Faltaram ') + plural(m.target - score, 'ponto', 'pontos') + '</em>';
      const corner = score != null ? score + '%' : m === next && days > 0 ? days + '<small>' + (days === 1 ? 'dia' : 'dias') + '</small>' : '';
      return '<div class="pdm-mock' + (hit ? ' hit' : '') + (m === next ? ' next' : '') + '" role="button" tabindex="0" onclick="pdmOpenMockForm(\'' + p.id + '\', \'' + m.id + '\')">' +
        '<div class="pdm-mock-head"><span>' + verdict + escapeHtml(m.title) + '</span><b>' + corner + '</b></div>' +
        '<div class="pdm-mock-bar"><i style="width:' + (score || 0) + '%"></i>' + (m.target != null ? '<u style="left:' + clampPct(m.target) + '%"></u>' : '') + '</div>' +
        '<div class="pdm-habit-meta">' + escapeHtml([m.date ? shortDate(m.date) : '', m.target != null ? 'meta ' + m.target + '%' : '', score != null ? (baseScore != null ? since(score) : '') : m === next ? 'toque pra lançar a nota' : 'sem nota ainda'].filter(Boolean).join(' · ')) + '</div>' +
        (score != null ? domainScoresHtml(p, m) : '') + '</div>';
    }).join('') : '<p class="pdm-field-hint">Marque seus simulados com uma meta pra ver se está no ritmo.</p>';
    html += '<div class="pdm-btn-pair"><button type="button" class="pdm-btn" onclick="pdmOpenMockForm(\'' + p.id + '\')">Novo simulado</button><button type="button" class="pdm-btn-ghost" onclick="pdmOpenDomainsForm(\'' + p.id + '\')">Áreas e pesos</button></div>';
    if ((p.domains || []).length) html += '<p class="pdm-field-hint">A nota é a média pelos pesos: ' + escapeHtml(p.domains.map((d) => d.name + ' ' + d.weight + '%').join(', ')) + '.</p>';
    return html + '</div>';
  }

  function domainName(p, id) { const d = (p.domains || []).find((x) => x.id === id); return d ? d.name : ''; }
  function tallyHtml(rows) {
    const max = rows.length ? rows[0][1] : 1;
    return rows.map(([name, n]) => '<div class="pdm-tally"><span>' + escapeHtml(name) + '</span><b>' + n + '</b><div class="pdm-skill-bar"><div class="pdm-skill-bar-fill" style="width:' + (n / max) * 100 + '%"></div></div></div>').join('');
  }
  // A pista é a pergunta e a regra, a resposta. Com as respostas escondidas, tocar
  // abre a resposta; à mostra (ou sem pista, que não dá pra perguntar), edita.
  function ruleHtml(p, e) {
    const ask = quiz && !!e.cue, open = !ask || quiz.has(e.id);
    return '<div class="pdm-stats-list-row pdm-stats-skill-row pdm-qa" id="qa-' + e.id + '" role="button" tabindex="0"' + (ask ? ' aria-expanded="' + open + '" onclick="pdmFlipRule(\'' + e.id + '\')"' : ' onclick="pdmOpenErrorForm(\'' + p.id + '\', \'' + e.id + '\')"') + '>' +
      (e.cue ? '<div class="pdm-qa-ask">' + escapeHtml(e.cue) + '</div>' : '') +
      (open ? '<div class="pdm-error-rule">' + escapeHtml(e.rule) + '</div>' : '<div class="pdm-qa-hint">Toque pra ver a resposta</div>') +
      (e.cue ? '' : '<div class="pdm-qa-hint">Sem pista. Toque pra escrever a pergunta.</div>') +
      '<div class="pdm-stats-list-row-meta">' + escapeHtml([domainName(p, e.domain), e.cause, e.reviewAt ? 'volta ' + (e.reviewAt <= todayISO() ? 'hoje' : shortDate(e.reviewAt)) : 'dominada'].filter(Boolean).join(' · ')) + '</div></div>';
  }
  function errorsHtml(p) {
    const due = PdmProjects.errorsToReview(p), errors = (p.errors || []).slice().sort((a, b) => (b.at || '').localeCompare(a.at || ''));
    let html = '';
    if (due.length) {
      const e = due[0], shown = revealed === e.id || !e.cue;
      html += '<div class="pdm-panel pdm-review"><div class="pdm-eyebrow">Revisar: ' + due.length + '</div>' +
        '<div class="pdm-review-card' + (shown ? '' : ' ask') + '"><p class="pdm-review-cue">' + escapeHtml(e.cue || e.rule) + '</p>' +
        (e.cue && shown ? '<p class="pdm-review-rule' + (justRevealed ? ' in' : '') + '">' + escapeHtml(e.rule) + '</p>' : '') + '</div>' +
        (shown ? '<div class="pdm-btn-pair"><button type="button" class="pdm-btn" onclick="pdmReviewError(\'' + p.id + '\', \'' + e.id + '\', true)">Lembrei</button><button type="button" class="pdm-btn-ghost" onclick="pdmReviewError(\'' + p.id + '\', \'' + e.id + '\', false)">Não lembrei</button></div>'
          : '<button type="button" class="pdm-btn" onclick="pdmRevealError(\'' + e.id + '\')">Mostrar a regra</button>') + '</div>';
    }
    html += '<div class="pdm-panel"><div class="pdm-eyebrow">Caderno de erros</div><p class="pdm-proj-desc">Não copie a questão. Escreva a regra que resolve a próxima, com suas palavras. Ela volta pra revisão em 2, 7, 21 e 45 dias.</p>' +
      '<button type="button" class="pdm-btn" onclick="pdmOpenErrorForm(\'' + p.id + '\')">Guardar erro</button>';
    if (errors.length) {
      html += '<div class="pdm-stats-chart-title">Por que você erra</div>' + tallyHtml(PdmProjects.countBy(p, 'cause'));
      if ((p.domains || []).length) html += '<div class="pdm-stats-chart-title">Onde você erra</div>' + tallyHtml(PdmProjects.countBy(p, 'domain').map(([id, n]) => [domainName(p, id) || 'Outra área', n]));
      html += '<div class="pdm-stats-chart-title">Suas regras</div>';
      if (errors.some((e) => e.cue)) html += '<button type="button" class="pdm-btn-ghost pdm-qa-toggle" id="pdmQuizToggle" onclick="pdmToggleQuiz()">' + (quiz ? 'Mostrar respostas' : 'Esconder respostas') + '</button>';
      html += errors.map((e) => ruleHtml(p, e)).join('');
    }
    return html + '</div>';
  }

  function projectHtml(p) {
    if (p.kind === 'lista') return heroHtml(p) + listHtml(p);
    if (p.kind === 'projeto') return heroHtml(p) + planHtml(p);
    const due = PdmProjects.errorsToReview(p).length;
    return heroHtml(p) + '<div class="pdm-page-tabs">' + buildSegmented([['plano', 'Plano'], ['simulados', 'Simulados'], ['erros', 'Erros' + (due ? ' ' + due : '')]], studyTab, 'pdmStudyTab') + '</div>' +
      (studyTab === 'simulados' ? mocksHtml(p) : studyTab === 'erros' ? errorsHtml(p) : planHtml(p));
  }

  // Redesenhar troca todo o HTML: guarda o que está sendo digitado (campos
  // com data-keep) e devolve o foco, senão riscar uma tarefa apagaria a outra
  // que a pessoa estava escrevendo e fecharia o teclado.
  function pdmRenderProjects() {
    const view = document.querySelector('.pdm-view.active'), quests = !!view && view.dataset.view === 'quests';
    if (!window.PdmProjects || !view || (!quests && view.dataset.view !== 'projetos')) return;
    const root = el(quests ? 'pdmQuestsRoot' : 'pdmProjectsRoot');
    const p = openId ? PdmProjects.getProject(openId) : null;
    if (openId && (!p || p.archivedAt)) { openId = null; pdmNavSetSubpage(null); }
    const typed = {}, focused = document.activeElement && root.contains(document.activeElement) ? document.activeElement.id : '';
    root.querySelectorAll('[data-keep]').forEach((i) => { if (i.value) typed[i.id] = i.value; });
    root.innerHTML = openId ? projectHtml(p) : quests ? questsHtml() : mainHtml();
    if (quests) el('pdmAgendaPanel').style.display = openId ? 'none' : '';
    view.querySelector('.pdm-fab').style.display = openId ? 'none' : '';
    Object.keys(typed).forEach((id) => { if (el(id)) el(id).value = typed[id]; });
    if (focused && el(focused)) el(focused).focus({ preventScroll: true });
  }

  function pdmOpenProject(id) {
    const p = PdmProjects.getProject(id);
    if (!p) return;
    const host = p.kind === 'lista' ? 'quests' : 'projetos'; // cada um abre na tela em que mora
    backTo = document.querySelector('.pdm-view.active[data-view="' + host + '"]') && !openId ? window.scrollY : 0;
    pdmGoto(host);
    openId = id; revealed = null; quiz = null; studyTab = 'plano';
    pdmNavSetSubpage(closed);
    pdmRenderProjects();
  }
  function closed() { openId = null; pdmRenderProjects(); window.scrollTo(0, backTo); }
  function pdmCloseProject() { pdmNavSetSubpage(null); closed(); }
  // Chamado por pdmGoto: entrar pela barra ou pelo menu sempre cai na principal.
  function pdmEnterProjects() { openId = null; inboxFilter = 'dia'; pdmRenderProjects(); }
  // "Ver todas" da Home: direto nas tarefas, sem passar pela agenda.
  function pdmGotoTasks(write) {
    pdmAgendaGoToday();
    pdmGoto('quests');
    el('pdmTasksPanel').scrollIntoView({ block: 'start' });
    if (write) el('pdmInboxAdd').focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------
  // AÇÕES DE TAREFA
  // ---------------------------------------------------------------
  function changed() {
    window.pdmRenderAll();
    if (window.PdmReminders) PdmReminders.scheduleTodayReminders();
  }

  function pdmQuickAddTask(inputId, projectId, sectionId) {
    const input = el(inputId), text = input.value.trim();
    if (!text) { input.focus(); return; }
    const p = projectId ? PdmProjects.getProject(projectId) : null;
    // Em lista o texto entra como está: "2 leite 1/2 gordo" não é uma data.
    const t = p && p.kind === 'lista' ? { title: text } : PdmProjects.parseQuickTask(text);
    const today = todayISO(), day = pdmAgendaDate();
    if (!projectId && !t.date && inboxFilter === 'dia' && day > today) t.date = day; // olhando um dia à frente, é pra ele
    PdmProjects.createTask(Object.assign({ projectId, sectionId, remind: t.time ? 0 : null }, t));
    input.value = '';
    if (!projectId) inboxFilter = !t.date ? 'sem-data' : t.date === day || (t.date < today && day === today) ? 'dia' : t.date > today ? 'proximas' : inboxFilter;
    changed();
    if (t.date) pdmToast('Marcada pra ' + formatDateLabel(t.date).toLowerCase() + (t.time ? ' às ' + t.time : '') + '.');
  }

  // Risca a linha onde ela está e só depois rearruma a tela: sumir na hora não
  // deixava ver o que foi feito. O dado já foi salvo antes disto.
  let settle = null;
  function strikeThenSettle(id) {
    document.querySelectorAll('.pdm-view.active [data-row="' + id + '"]').forEach((row) => {
      row.classList.add('done');
      row.querySelector('.pdm-mission-check').setAttribute('aria-pressed', 'true');
    });
    pdmPlayDone(id);
    clearTimeout(settle);
    settle = setTimeout(changed, 430);
  }
  function pdmToggleTask(id) {
    const before = PdmProjects.getTask(id);
    if (!before) return;
    const p = before.projectId ? PdmProjects.getProject(before.projectId) : null;
    const result = PdmProjects.toggleTask(id);
    if (PdmProjects.getTask(id).done && !matchMedia('(prefers-reduced-motion: reduce)').matches) strikeThenSettle(id); else changed();
    if (result && window.pdmShowGamificationFeedback) {
      window.pdmShowGamificationFeedback(result, { undoLabel: 'Desfazer', onUndo: () => { PdmProjects.toggleTask(id); changed(); } });
    }
    if (p && p.kind !== 'lista' && PdmProjects.getTask(id).done) {
      const pr = PdmProjects.progress(p.id);
      if (pr.total > 2 && pr.done === pr.total) pdmShowCutin(p.kind === 'estudo' ? 'Plano completo!' : 'Projeto completo!', p.title, 'vitoria');
    }
  }
  function pdmClearDone(projectId) {
    const gone = PdmProjects.clearDone(projectId);
    changed();
    pdmToast(plural(gone.length, 'item removido.', 'itens removidos.'), 'Desfazer', () => { gone.forEach(PdmProjects.putTask); changed(); });
  }

  // ---------------------------------------------------------------
  // FORMULÁRIO DE TAREFA
  // ---------------------------------------------------------------
  let taskDraft = null;
  const TASK_FIELDS = ['tkTitle', 'tkPlace', 'tkDate', 'tkTime', 'tkRemind', 'tkNotes', 'tkCheck'];

  function placeOptions(current) {
    let html = '<option value="">Tarefas soltas</option>';
    PdmProjects.listProjects().forEach((p) => {
      const opt = (v, label) => '<option value="' + v + '"' + (v === current ? ' selected' : '') + '>' + escapeHtml(label) + '</option>';
      html += opt(p.id, p.title) + p.sections.map((s) => opt(p.id + '|' + s.id, p.title + ' › ' + s.title)).join('');
    });
    return html;
  }
  function pdmOpenTask(id, preset) {
    const t = id ? PdmProjects.getTask(id) : null;
    if (id && !t) return;
    const src = t || Object.assign({ title: '', notes: '', date: null, time: null, remind: null, priority: 'normal', checklist: [], projectId: null, sectionId: null }, preset);
    taskDraft = { id: id || null, priority: src.priority, checklist: src.checklist.map((c) => Object.assign({}, c)) };
    el('pdmTaskModalTitle').textContent = t ? 'Tarefa' : 'Nova tarefa';
    drawTaskForm(src);
    el('pdmTaskModal').classList.add('open');
    if (!t) el('tkTitle').focus();
  }
  function drawTaskForm(src) {
    const d = taskDraft;
    const kept = src ? null : captureFormValues(TASK_FIELDS);
    const s = src || {};
    const place = s.projectId ? s.projectId + (s.sectionId ? '|' + s.sectionId : '') : '';
    const day = (n) => addDaysISO(todayISO(), n);
    let html = field('O que fazer', '<input class="pdm-input" id="tkTitle" value="' + escapeHtml(s.title) + '" placeholder="Ex.: revisar o capítulo 3">');
    html += field('Onde', '<select class="pdm-select" id="tkPlace">' + placeOptions(kept ? kept.tkPlace : place) + '</select>');
    html += field('Quando', '<div class="pdm-segmented">' + [[day(0), 'Hoje'], [day(1), 'Amanhã'], [day(7), 'Em 7 dias'], ['', 'Sem data']].map(([v, l]) => '<button type="button" onclick="pdmTaskSetDate(\'' + v + '\')">' + l + '</button>').join('') + '</div>');
    html += '<div class="pdm-field-row">' + field('Dia', '<input class="pdm-input" type="date" id="tkDate" value="' + (s.date || '') + '">') + field('Hora', '<input class="pdm-input" type="time" id="tkTime" value="' + (s.time || '') + '">') + '</div>';
    html += field('Lembrete', '<select class="pdm-select" id="tkRemind">' + REMINDERS.map(([v, l]) => '<option value="' + v + '"' + (String(s.remind == null ? '' : s.remind) === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
      '<p class="pdm-field-hint">' + (PdmNative.active ? 'O celular avisa mesmo com o app fechado.' : 'O app só consegue avisar enquanto está aberto. Pra tocar com ele fechado, mande a tarefa pra sua agenda do Google.') + '</p>' +
      '<button type="button" class="pdm-head-btn" onclick="pdmTaskToCalendar()">' + ICON.calendar + 'Salvar e pôr na agenda</button>');
    html += field('Prioridade', buildSegmented(PRIORITIES, d.priority, 'pdmTaskSetPriority'));
    html += field('Passos', d.checklist.map((c, i) => '<div class="pdm-check-item"><label class="pdm-checkbox-row"><input type="checkbox"' + (c.done ? ' checked' : '') + ' onchange="pdmTaskCheck(' + i + ', this.checked)"><span>' + escapeHtml(c.text) + '</span></label><button type="button" class="pdm-task-edit" aria-label="Remover ' + escapeHtml(c.text) + '" onclick="pdmTaskCheck(' + i + ')">×</button></div>').join('') +
      '<div class="pdm-quick-add"><input class="pdm-input" id="tkCheck" placeholder="Adicionar um passo" onkeydown="if(event.key===\'Enter\'){event.preventDefault();pdmTaskAddCheck();}"><button type="button" class="pdm-quick-add-btn" aria-label="Adicionar passo" onclick="pdmTaskAddCheck()">' + ICON.plus + '</button></div>');
    html += field('Notas', '<textarea class="pdm-textarea" id="tkNotes" placeholder="Links, detalhes, o que não quer esquecer">' + escapeHtml(s.notes) + '</textarea>');
    if (d.id) html += '<button type="button" class="pdm-btn-ghost pdm-ghost-danger" onclick="pdmDeleteTask()">Excluir tarefa</button>';
    el('pdmTaskModalBody').innerHTML = html;
    if (kept) restoreFormValues(TASK_FIELDS, kept);
  }
  function pdmTaskSetDate(v) { el('tkDate').value = v; if (!v) { el('tkTime').value = ''; el('tkRemind').value = ''; } }
  function pdmTaskSetPriority(v) { taskDraft.priority = v; drawTaskForm(); }
  function pdmTaskCheck(i, done) { if (done == null) taskDraft.checklist.splice(i, 1); else taskDraft.checklist[i].done = done; drawTaskForm(); }
  function pdmTaskAddCheck() {
    const text = val('tkCheck');
    if (!text) return;
    taskDraft.checklist.push({ id: uid('ck'), text, done: false });
    el('tkCheck').value = '';
    drawTaskForm();
    el('tkCheck').focus();
  }

  function saveTaskForm() {
    const title = val('tkTitle');
    if (!title) { pdmToast('Escreva o que precisa ser feito.'); el('tkTitle').focus(); return null; }
    let date = val('tkDate') || null;
    const time = val('tkTime') || null, remind = val('tkRemind') === '' ? null : Number(val('tkRemind'));
    if (time && !date) date = todayISO();
    if (remind != null && !time) { pdmToast('Escolha a hora pra eu poder lembrar.'); el('tkTime').focus(); return null; }
    if (val('tkCheck')) { taskDraft.checklist.push({ id: uid('ck'), text: val('tkCheck'), done: false }); } // digitou e não tocou no +
    const [projectId, sectionId] = val('tkPlace').split('|');
    const data = { title, notes: val('tkNotes'), date, time, remind, priority: taskDraft.priority, checklist: taskDraft.checklist, projectId: projectId || null, sectionId: sectionId || null };
    const t = taskDraft.id ? PdmProjects.updateTask(taskDraft.id, data) : PdmProjects.createTask(data);
    taskDraft.id = t.id;
    return t;
  }
  function pdmSubmitTask() {
    const t = saveTaskForm();
    if (!t) return;
    pdmCloseModal('pdmTaskModal');
    // Pede a permissão aqui, dentro do toque, que é quando o navegador deixa.
    if (t.remind != null && window.PdmReminders) PdmReminders.askPermission().then((r) => { if (r !== 'granted') pdmToast('Sem permissão de notificação: o lembrete só aparece aqui no app.'); });
    changed();
  }
  function pdmDeleteTask() {
    const t = PdmProjects.deleteTask(taskDraft.id);
    pdmCloseModal('pdmTaskModal');
    changed();
    pdmToast('Tarefa excluída.', 'Desfazer', () => { PdmProjects.putTask(t); changed(); });
  }

  // Com o Client ID configurado, cria o evento direto. Sem ele, abre a tela
  // de novo evento do Google já preenchida: não exige configurar nada.
  function calendarLink(t) {
    const compact = (iso) => iso.replace(/-/g, '');
    let dates;
    if (t.time) {
      const end = isoToDate(t.date), [h, m] = t.time.split(':').map(Number);
      end.setHours(h, m + 30);
      const hm = (d) => String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '00';
      dates = compact(t.date) + 'T' + t.time.replace(':', '') + '00/' + compact(dateToISO(end)) + 'T' + hm(end);
    } else dates = compact(t.date) + '/' + compact(addDaysISO(t.date, 1));
    return 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: t.title, dates, details: t.notes || '', ctz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  }
  async function pdmTaskToCalendar() {
    if (!val('tkDate')) { pdmToast('Escolha o dia primeiro.'); el('tkDate').focus(); return; }
    const t = saveTaskForm();
    if (!t) return;
    pdmCloseModal('pdmTaskModal');
    changed();
    if (!window.PdmGCal || !PdmGCal.isConfigured()) { window.open(calendarLink(t), '_blank', 'noopener'); return; }
    pdmToast('Enviando pro Google Agenda...');
    try {
      const eventId = await PdmGCal.pushMission({ name: t.title, notes: t.notes, date: t.date, time: t.time, remind: t.time ? t.remind || 0 : null, gcalEventId: t.gcalEventId });
      PdmProjects.updateTask(t.id, { gcalEventId: eventId });
      pdmToast('Tarefa na sua agenda do Google.');
    } catch (e) { pdmToast('Não deu pra enviar agora. A tarefa está salva aqui.'); }
  }

  // ---------------------------------------------------------------
  // FORMULÁRIO DE PROJETO / LISTA / PLANO DE ESTUDO
  // ---------------------------------------------------------------
  let projDraft = null;
  const PROJ_FIELDS = ['pjTitle', 'pjDesc', 'pjTarget', 'pjGoal', 'pjSkill', 'pjPaste'];

  function pdmOpenProjectForm(kind, id) {
    const p = id ? PdmProjects.getProject(id) : null;
    projDraft = { id: id || null, kind, icon: p ? p.icon : PdmProjects.KINDS[kind].icon, color: p ? p.color : { projeto: 'orange', estudo: 'blue', lista: 'teal' }[kind], mode: 'modelo', template: 'pmp', loading: false };
    const name = PdmProjects.KINDS[kind].name.toLowerCase();
    el('pdmProjectFormTitle').textContent = p ? 'Editar ' + name : (kind === 'lista' ? 'Nova ' : 'Novo ') + name;
    el('pdmProjectFormBtn').textContent = p ? 'Salvar' : 'Criar';
    drawProjectForm(p || {});
    el('pdmProjectFormModal').classList.add('open');
  }

  function planPreviewText() {
    const tpl = PdmStudyPlans.TEMPLATES.find((t) => t.key === projDraft.template), target = val('pjTarget');
    if (!target) return tpl.sections.length + ' etapas. Com a data, eu distribuo cada uma no calendário.';
    if (target <= todayISO()) return 'Escolha uma data daqui pra frente.';
    const start = PdmStudyPlans.idealStart(tpl, target), days = daysBetween(start, target) + 1, each = Math.round(days / tpl.sections.length);
    if (days < tpl.sections.length) return 'O prazo é curto demais pra datar as ' + tpl.sections.length + ' etapas. Elas entram sem data, na ordem.';
    return tpl.sections.length + ' etapas de cerca de ' + plural(each, 'dia', 'dias') + ', começando ' + (start === todayISO() ? 'hoje' : 'em ' + shortDate(start)) + '.' + (each < 6 ? ' O modelo pede uma semana por etapa, então vai ser puxado.' : '');
  }
  function pdmPlanPreview() { const h = el('pjPlanHint'); if (h) h.textContent = planPreviewText(); }

  function drawProjectForm(src) {
    const d = projDraft, kept = src ? null : captureFormValues(PROJ_FIELDS), s = src || {};
    const study = d.kind === 'estudo', creatingStudy = study && !d.id;
    let html = '';
    if (creatingStudy) {
      html += field('Como começar', buildSegmented([['modelo', 'Modelo'], ['texto', 'Colar texto'], ['ia', 'Pedir à IA'], ['branco', 'Do zero']], d.mode, 'pdmProjectMode'));
      if (d.mode === 'modelo') {
        html += '<div class="pdm-choice-list">' + PdmStudyPlans.TEMPLATES.map((t) => '<button type="button" class="pdm-choice' + (t.key === d.template ? ' active' : '') + '" aria-pressed="' + (t.key === d.template) + '" onclick="pdmProjectTemplate(\'' + t.key + '\')"><b>' + escapeHtml(t.name) + '</b><span>' + escapeHtml(t.hint) + '</span></button>').join('') + '</div>';
      }
    }
    html += field(d.mode === 'ia' && creatingStudy ? 'O que você quer estudar' : 'Nome', '<input class="pdm-input" id="pjTitle" value="' + escapeHtml(s.title) + '" placeholder="' + { projeto: 'Ex.: reforma do quarto', estudo: 'Ex.: Plano PMP', lista: 'Ex.: mercado' }[d.kind] + '">');
    if (d.kind !== 'lista') {
      html += field(study ? 'Data da prova ou do fim' : 'Prazo (opcional)', '<input class="pdm-input" type="date" id="pjTarget" value="' + (s.targetDate || '') + '" onchange="pdmPlanPreview()">' + (creatingStudy && d.mode === 'modelo' ? '<p class="pdm-field-hint" id="pjPlanHint"></p>' : ''));
    }
    if (creatingStudy && d.mode === 'ia') html += '<button type="button" class="pdm-btn-ghost"' + (d.loading ? ' disabled' : '') + ' onclick="pdmProjectAskAI()">' + (d.loading ? 'Montando o plano...' : 'Montar com a IA') + '</button><p class="pdm-field-hint">Usa a mesma chave da IA da Dieta. O plano aparece como texto pra você ajustar antes de criar.</p>';
    if (creatingStudy && d.mode === 'texto') {
      html += field('Cole o plano', '<textarea class="pdm-textarea pdm-textarea-tall" id="pjPaste" placeholder="## Semana 1 (04/01 a 10/01)&#10;- Ler o capítulo 1&#10;- 15 questões&#10;## Semana 2 (11/01 a 17/01)&#10;- ..."></textarea>' +
        '<p class="pdm-field-hint">Cada linha com ## vira uma etapa, com ou sem datas. As outras viram tarefas.</p>');
    }
    if (d.id || !study) html += field('Descrição (opcional)', '<textarea class="pdm-textarea" id="pjDesc">' + escapeHtml(s.description) + '</textarea>');
    if (d.kind !== 'lista') {
      const goals = window.PdmGoals ? PdmGoals.listGoals() : [], skills = PdmGamification.getActiveSkills();
      const options = (list, cur, none, k) => '<option value="">' + none + '</option>' + list.map((x) => '<option value="' + x[k] + '"' + (x[k] === cur ? ' selected' : '') + '>' + escapeHtml(x.name) + '</option>').join('');
      if (goals.length) html += field('Objetivo', '<select class="pdm-select" id="pjGoal">' + options(goals, s.goalId, 'Nenhum', 'id') + '</select>');
      html += field('Habilidade que evolui', '<select class="pdm-select" id="pjSkill">' + options(skills, s.skill, 'Nenhuma (só XP geral)', 'key') + '</select>');
    }
    html += field('Cor', '<div class="pdm-color-picker">' + HABIT_COLORS.map((c) => '<button type="button" class="pdm-color-swatch' + (c.key === d.color ? ' active' : '') + '" style="background:' + c.hex + '" aria-label="Cor ' + c.name + '" aria-pressed="' + (c.key === d.color) + '" onclick="pdmProjectPick(\'color\',\'' + c.key + '\')"></button>').join('') + '</div>');
    html += field('Ícone', '<div class="pdm-icon-picker">' + HABIT_ICON_KEYS.map((k) => '<button type="button" class="pdm-icon-swatch' + (k === d.icon ? ' active' : '') + '" aria-label="Ícone ' + HABIT_ICON_NAMES[k] + '" aria-pressed="' + (k === d.icon) + '" onclick="pdmProjectPick(\'icon\',\'' + k + '\')">' + HABIT_ICONS[k] + '</button>').join('') + '</div>');
    if (d.id) {
      html += '<div class="pdm-btn-pair"><button type="button" class="pdm-btn-ghost" onclick="pdmArchiveProject()">Arquivar</button>' +
        '<button type="button" class="pdm-btn-ghost pdm-ghost-danger" onclick="pdmDeleteProject(\'' + d.id + '\')">Excluir</button></div>' +
        '<p class="pdm-field-hint">Arquivar guarda tudo no fim da tela. Excluir apaga de vez.</p>';
    }
    el('pdmProjectFormBody').innerHTML = html;
    if (kept) restoreFormValues(PROJ_FIELDS, kept);
    pdmPlanPreview();
  }
  function pdmProjectMode(m) { projDraft.mode = m; drawProjectForm(); }
  function pdmProjectTemplate(k) { projDraft.template = k; drawProjectForm(); }
  function pdmProjectPick(what, v) { projDraft[what] = v; drawProjectForm(); }

  async function pdmProjectAskAI() {
    const subject = val('pjTitle'), target = val('pjTarget');
    if (!subject) { pdmToast('Diga o que você quer estudar.'); el('pjTitle').focus(); return; }
    if (!window.PdmDietAI || !PdmDietAI.isConfigured()) { pdmToast('Cole sua chave da IA uma vez e peça de novo.'); window.pdmOpenGeminiConfigModal(); return; }
    const draft = projDraft;
    draft.loading = true; drawProjectForm();
    try {
      const plan = PdmStudyPlans.fromAi(await PdmDietAI.askJson([{ text: PdmStudyPlans.aiPrompt(subject, todayISO(), target > todayISO() ? target : '') }]));
      if (!plan) throw new Error('plano-vazio');
      if (projDraft !== draft) return; // fechou e abriu outro formulário nesse meio tempo
      const dated = PdmStudyPlans.schedule(plan, target > todayISO() ? todayISO() : null, target);
      const br = (iso) => iso.split('-').reverse().join('/');
      draft.loading = false; draft.mode = 'texto'; drawProjectForm();
      el('pjPaste').value = dated.sections.map((s) => '## ' + s.title + (s.start ? ' (' + br(s.start) + ' a ' + br(s.end) + ')' : '') + '\n' + s.tasks.map((t) => '- ' + t.title).join('\n')).join('\n\n');
      if (plan.title) el('pjTitle').value = plan.title;
      pdmToast('Plano pronto. Ajuste o que quiser e toque em Criar.');
    } catch (e) {
      draft.loading = false;
      if (projDraft === draft) drawProjectForm();
      pdmToast('A IA não respondeu agora. Tente de novo ou use um modelo.');
    }
  }

  function pdmSubmitProject() {
    const d = projDraft, target = val('pjTarget') || null;
    const data = { kind: d.kind, title: val('pjTitle'), description: val('pjDesc'), icon: d.icon, color: d.color, targetDate: target, goalId: val('pjGoal') || null, skill: val('pjSkill') || null };
    if (d.id) {
      if (!data.title) { pdmToast('Dê um nome.'); el('pjTitle').focus(); return; }
      PdmProjects.updateProject(d.id, data);
      pdmCloseModal('pdmProjectFormModal');
      changed();
      return;
    }
    let plan = null;
    if (d.kind === 'estudo' && d.mode === 'modelo') {
      const tpl = PdmStudyPlans.TEMPLATES.find((t) => t.key === d.template), valid = target && target > todayISO();
      plan = PdmStudyPlans.schedule(tpl, valid ? PdmStudyPlans.idealStart(tpl, target) : null, valid ? target : null);
      data.title = data.title || tpl.title; data.description = tpl.description;
    } else if (d.kind === 'estudo' && d.mode === 'texto') {
      plan = PdmProjects.parsePlanText(val('pjPaste'));
      if (!plan.sections.length) { pdmToast('Cole o texto do plano primeiro.'); el('pjPaste').focus(); return; }
      data.title = data.title || plan.title; data.targetDate = target || plan.targetDate;
    }
    if (!data.title) { pdmToast('Dê um nome.'); el('pjTitle').focus(); return; }
    const p = plan ? PdmProjects.createFromPlan(data, plan) : PdmProjects.createProject(data);
    pdmCloseModal('pdmProjectFormModal');
    changed();
    pdmOpenProject(p.id);
  }

  function pdmArchiveProject() {
    const p = PdmProjects.getProject(projDraft.id);
    pdmCloseModal('pdmProjectFormModal');
    PdmProjects.archiveProject(p.id);
    pdmCloseProject();
    changed();
    pdmToast('Arquivado. Continua no fim da tela.', 'Desfazer', () => { PdmProjects.restoreProject(p.id); changed(); });
  }
  function pdmRestoreProject(id) { PdmProjects.restoreProject(id); changed(); pdmToast('Restaurado.'); }
  function pdmDeleteProject(id) {
    const p = PdmProjects.getProject(id), pr = PdmProjects.progress(id);
    const parts = [p.kind === 'lista' ? plural(pr.total, 'item', 'itens') : plural(pr.total, 'tarefa', 'tarefas')];
    const mocks = PdmProjects.listMocks(p).filter((m) => PdmProjects.mockScore(p, m) !== null).length, errors = (p.errors || []).length;
    if (PdmProjects.getBaseline(p)) parts.push('a linha de base');
    if (mocks) parts.push(plural(mocks, 'nota de simulado', 'notas de simulado'));
    if (errors) parts.push(plural(errors, 'erro do caderno', 'erros do caderno'));
    const what = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' e ' + parts[parts.length - 1] : parts[0];
    pdmConfirmGeneric('Excluir de vez', 'Apaga "' + p.title + '", com ' + what + '. O XP que você já ganhou continua. Não dá pra desfazer por aqui.', () => {
      pdmCloseModal('pdmProjectFormModal');
      PdmProjects.deleteProject(id);
      if (openId === id) pdmCloseProject();
      changed(); pdmToast('Excluído.');
    });
  }

  // ---------------------------------------------------------------
  // ITENS DO PROJETO: etapa, simulado, erro, áreas (um modal só)
  // ---------------------------------------------------------------
  let itemDraft = null;
  function openItemModal(title, html, draft) {
    itemDraft = draft;
    el('pdmProjectItemTitle').textContent = title;
    el('pdmProjectItemBody').innerHTML = html + (draft.itemId ? '<button type="button" class="pdm-btn-ghost pdm-ghost-danger" onclick="pdmDeleteProjectItem()">Excluir</button>' : '');
    el('pdmProjectItemModal').classList.add('open');
  }
  const findItem = (pid, list, id) => (id ? PdmProjects.getProject(pid)[list].find((x) => x.id === id) : null);

  function pdmOpenSectionForm(pid, id) {
    const s = findItem(pid, 'sections', id) || {};
    openItemModal(id ? 'Editar etapa' : 'Nova etapa',
      field('Nome', '<input class="pdm-input" id="itTitle" value="' + escapeHtml(s.title) + '" placeholder="Ex.: Semana 1">') +
      '<div class="pdm-field-row">' + field('Começa', '<input class="pdm-input" type="date" id="itStart" value="' + (s.start || '') + '">') + field('Termina', '<input class="pdm-input" type="date" id="itEnd" value="' + (s.end || '') + '">') + '</div>',
      { pid, list: 'sections', itemId: id, read: () => (val('itTitle') ? { title: val('itTitle'), start: val('itStart') || null, end: val('itEnd') || null } : 'Dê um nome pra etapa.') });
  }
  function pdmOpenMockForm(pid, id) {
    const p = PdmProjects.getProject(pid), m = findItem(pid, 'mocks', id) || { scores: {} };
    const pct = (domId, label, v) => field(escapeHtml(label), '<input class="pdm-input" type="number" inputmode="numeric" min="0" max="100" id="' + domId + '" value="' + (v != null ? v : '') + '" placeholder="%">');
    const num = (domId) => { const v = val(domId); return v === '' ? null : Math.max(0, Math.min(100, Math.round(Number(v)))); };
    const domains = p.domains || [], scoreBefore = id ? PdmProjects.mockScore(p, m) : null;
    openItemModal(id ? 'Simulado' : 'Novo simulado',
      field('Nome', '<input class="pdm-input" id="itTitle" value="' + escapeHtml(m.title || 'Simulado ' + (PdmProjects.listMocks(p).length + 1)) + '">') +
      '<div class="pdm-field-row">' + field('Data', '<input class="pdm-input" type="date" id="itDate" value="' + (m.date || '') + '">') + pct('itTarget', 'Meta (%)', m.target) + '</div>' +
      '<div class="pdm-stats-chart-title">Resultado</div>' + (domains.length ? domains.map((d, i) => pct('itScore' + i, d.name + ' (peso ' + d.weight + '%)', (m.scores || {})[d.id])).join('') : pct('itScore', 'Nota (%)', m.score)),
      { pid, list: 'mocks', itemId: id, read: () => {
        const scores = {};
        domains.forEach((d, i) => { const v = num('itScore' + i); if (v != null) scores[d.id] = v; });
        return { title: val('itTitle') || 'Simulado', date: val('itDate') || null, target: num('itTarget'), scores, score: domains.length ? null : num('itScore') };
      }, after: (item) => {
        const score = PdmProjects.mockScore(p, item);
        if (score != null && item.target != null && score >= item.target && scoreBefore !== score) pdmShowCutin('Meta batida!', item.title + ': ' + score + '%', 'oculos');
      } });
  }
  // Linha de base em acertos, que é como o resultado de um bloco de questões vem.
  function pdmOpenBaselineForm(pid) {
    const p = PdmProjects.getProject(pid), base = PdmProjects.getBaseline(p), domains = p.domains || [];
    const num = (name, v, label) => '<input class="pdm-input" type="text" inputmode="numeric" maxlength="4" id="' + name + '" value="' + (v != null ? v : '') + '" aria-label="' + escapeHtml(label) + '" oninput="pdmBaselineChanged()">';
    const pair = (key, name, x) => '<div class="pdm-base-row"><span>' + escapeHtml(name) + '</span>' + num('bsHit' + key, x[0], name + ': acertos') + num('bsAll' + key, x[1], name + ': questões') + '</div>';
    openItemModal('Linha de base',
      '<p class="pdm-field-hint pdm-base-intro">O resultado das primeiras questões, antes de estudar.</p>' +
      field('Data', '<input class="pdm-input" type="date" id="itDate" value="' + (base ? base.date || '' : todayISO()) + '">') +
      '<div class="pdm-base-row head"><span></span><span>Acertos</span><span>Questões</span></div>' + pair('T', 'Total', base ? base.total || [] : [null, 40]) +
      (domains.length ? domains.map((d, i) => pair(i, d.name, (base && base.areas || {})[d.id] || [])).join('') + '<p class="pdm-field-hint">As áreas são opcionais. Com todas preenchidas, a nota usa os pesos da prova, igual aos simulados.</p>' : '') +
      '<p class="pdm-field-hint">Só tem a porcentagem? Ponha ela em acertos e deixe questões em branco.</p><p class="pdm-base-score" id="bsScore" aria-live="polite"></p>',
      { pid, list: 'mocks', itemId: base ? base.id : null, read: readBaseline, after: (item) => pdmToast('Linha de base: ' + PdmProjects.mockScore(PdmProjects.getProject(pid), item) + '%.') });
    pdmBaselineChanged();
  }
  // Devolve o registro pronto ou, se algo não fecha, a frase que explica.
  function readBaseline() {
    const p = PdmProjects.getProject(itemDraft.pid), areas = {};
    let wrong = '';
    const pair = (key, name) => {
      const hit = val('bsHit' + key), all = val('bsAll' + key);
      if (hit === '') return null;
      if (!/^\d+$/.test(hit) || (all !== '' && !/^\d+$/.test(all))) wrong = wrong || name + ': use só números inteiros.';
      else if (all === '' && Number(hit) > 100) wrong = wrong || name + ': falta dizer quantas questões eram.';
      else if (all !== '' && (Number(all) === 0 || Number(hit) > Number(all))) wrong = wrong || name + ': os acertos passam das questões.';
      return [Number(hit), all === '' ? null : Number(all)];
    };
    (p.domains || []).forEach((d, i) => { const x = pair(i, d.name); if (x) areas[d.id] = x; });
    const complete = (p.domains || []).length && p.domains.every((d) => areas[d.id] && areas[d.id][1]);
    const total = complete ? null : pair('T', 'Total'); // com as áreas completas, o total é a soma delas
    if (wrong) return wrong;
    const data = PdmProjects.baselineFrom(p, { date: val('itDate') || null, total, areas });
    return PdmProjects.mockScore(p, data) == null ? 'Preencha os acertos do total' + ((p.domains || []).length ? ' ou de todas as áreas.' : '.') : data;
  }
  function pdmBaselineChanged() {
    const data = readBaseline(), p = PdmProjects.getProject(itemDraft.pid);
    const typing = document.activeElement && /^bs(Hit|All)T$/.test(document.activeElement.id);
    if (typeof data === 'object' && data.total && !typing) { el('bsHitT').value = data.total[0]; el('bsAllT').value = data.total[1] || ''; }
    el('bsScore').textContent = typeof data === 'object' ? 'Nota: ' + PdmProjects.mockScore(p, data) + '%' : '';
  }
  function pdmOpenErrorForm(pid, id) {
    const p = PdmProjects.getProject(pid), e = findItem(pid, 'errors', id) || {};
    const opts = (list, cur) => list.map(([v, l]) => '<option value="' + escapeHtml(v) + '"' + (v === cur ? ' selected' : '') + '>' + escapeHtml(l) + '</option>').join('');
    openItemModal(id ? 'Editar erro' : 'Guardar erro',
      field('Regra que eu não apliquei', '<textarea class="pdm-textarea" id="itRule" placeholder="Ex.: avalio o impacto antes de levar ao comitê">' + escapeHtml(e.rule) + '</textarea>') +
      field('Pista pra revisar (opcional)', '<input class="pdm-input" id="itCue" value="' + escapeHtml(e.cue) + '" placeholder="Ex.: chegou um pedido de mudança. E agora?"><p class="pdm-field-hint">Na revisão aparece a pista, e você tenta lembrar a regra.</p>') +
      ((p.domains || []).length ? field('Área', '<select class="pdm-select" id="itDomain">' + opts(p.domains.map((d) => [d.id, d.name]), e.domain) + '</select>') : '') +
      field('Por que errei', '<select class="pdm-select" id="itCause">' + opts(PdmProjects.ERROR_CAUSES.map((c) => [c, c]), e.cause) + '</select>'),
      { pid, list: 'errors', itemId: id, read: () => (val('itRule') ? { rule: val('itRule'), cue: val('itCue'), domain: val('itDomain') || null, cause: val('itCause') } : 'Escreva a regra com suas palavras.'), create: (data) => PdmProjects.addError(pid, data) });
  }
  function pdmOpenDomainsForm(pid) {
    const p = PdmProjects.getProject(pid);
    openItemModal('Áreas e pesos', field('Uma por linha: nome | peso', '<textarea class="pdm-textarea pdm-textarea-tall" id="itDomains" placeholder="Português | 40&#10;Matemática | 60">' + escapeHtml((p.domains || []).map((d) => d.name + ' | ' + d.weight).join('\n')) + '</textarea><p class="pdm-field-hint">Em branco, cada simulado guarda uma nota só.</p>'),
      { pid, list: 'domains', read: () => ({ text: val('itDomains') }), create: ({ text }) => {
        const names = text.split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((l) => l[0]);
        // Mesmo nome mantém o id, senão as notas já lançadas perderiam a área.
        const old = p.domains || [];
        old.filter((d) => !names.some((n) => n[0] === d.name)).forEach((d) => PdmProjects.removeItem(pid, 'domains', d.id));
        names.forEach(([name, weight]) => {
          const d = old.find((x) => x.name === name), w = Number(weight) || Math.round(100 / names.length);
          if (d) PdmProjects.updateItem(pid, 'domains', d.id, { weight: w }); else PdmProjects.addItem(pid, 'domains', { name, weight: w });
        });
      } });
  }
  function pdmSubmitProjectItem() {
    const d = itemDraft, data = d.read();
    if (typeof data === 'string') { pdmToast(data); return; }
    const item = d.itemId ? PdmProjects.updateItem(d.pid, d.list, d.itemId, data) : d.create ? d.create(data) : PdmProjects.addItem(d.pid, d.list, data);
    if (d.list === 'sections' && !d.itemId) openSections[item.id] = true;
    pdmCloseModal('pdmProjectItemModal');
    changed();
    if (d.after) d.after(item);
  }
  function pdmDeleteProjectItem() {
    const d = itemDraft;
    pdmConfirmGeneric('Excluir', d.list === 'sections' ? 'As tarefas dessa etapa continuam no projeto, sem etapa.' : 'Esse registro sai do plano.', () => {
      PdmProjects.removeItem(d.pid, d.list, d.itemId);
      pdmCloseModal('pdmProjectItemModal');
      changed();
    });
  }
  function pdmReviewError(pid, id, ok) {
    const e = PdmProjects.reviewError(pid, id, ok);
    revealed = null;
    changed();
    pdmToast(!e.reviewAt ? 'Regra dominada!' : 'Volta em ' + plural(daysBetween(todayISO(), e.reviewAt), 'dia', 'dias') + '.');
  }

  // Cartão do plano de estudo pra Home: em que etapa você está agora.
  function pdmStudyNowHtml() {
    return PdmProjects.listProjects('estudo').map((p) => {
      const s = PdmProjects.currentSection(p);
      if (!s) return '';
      const tasks = PdmProjects.listTasks(p.id).filter((t) => t.sectionId === s.id), done = tasks.filter((t) => t.done).length, left = PdmProjects.daysLeft(p);
      return '<div class="pdm-habit pdm-proj-card" style="--habit-color:' + color(p) + '" role="button" tabindex="0" onclick="pdmOpenProject(\'' + p.id + '\')"><div class="pdm-habit-icon">' + habitIconSvg(p.icon) + '</div>' +
        '<div class="pdm-habit-body"><div class="pdm-habit-name">' + escapeHtml(s.title) + '</div><div class="pdm-habit-meta">' + escapeHtml(p.title + ' · ' + done + ' de ' + tasks.length) + '</div>' +
        '<div class="pdm-skill-bar"><div class="pdm-skill-bar-fill" style="width:' + (tasks.length ? (done / tasks.length) * 100 : 0) + '%"></div></div></div>' + daysHtml(left) + '</div>';
    }).join('');
  }

  function pdmNewFromSheet(what) {
    pdmCloseModal('pdmProjectCreateModal');
    pdmCloseModal('pdmQuestCreateModal');
    const day = pdmAgendaDate();
    if (what === 'missao') pdmOpenMissionForm();
    else if (what === 'tarefa') pdmOpenTask(null, day > todayISO() ? { date: day } : null);
    else pdmOpenProjectForm(what);
  }

  Object.assign(window, {
    pdmRenderProjects, pdmEnterProjects, pdmGotoTasks, pdmOpenProject, pdmCloseProject, pdmTaskRowHtml, pdmStudyNowHtml, pdmNewFromSheet,
    pdmQuickAddTask, pdmToggleTask, pdmClearDone, pdmOpenTask, pdmTaskSetDate, pdmTaskSetPriority, pdmTaskCheck, pdmTaskAddCheck,
    pdmSubmitTask, pdmDeleteTask, pdmTaskToCalendar,
    pdmOpenProjectForm, pdmProjectMode, pdmProjectTemplate, pdmProjectPick, pdmProjectAskAI, pdmSubmitProject, pdmPlanPreview,
    pdmArchiveProject, pdmRestoreProject, pdmDeleteProject,
    pdmOpenSectionForm, pdmOpenMockForm, pdmOpenBaselineForm, pdmBaselineChanged, pdmOpenErrorForm, pdmOpenDomainsForm, pdmSubmitProjectItem, pdmDeleteProjectItem, pdmReviewError,
    pdmInboxFilter: (f) => { inboxFilter = f; pdmRenderProjects(); },
    pdmStudyTab: (t) => { studyTab = t; pdmRenderProjects(); },
    pdmKeepSection: (id, isOpen) => { openSections[id] = isOpen; },
    pdmToggleQuiz: () => { quiz = quiz ? null : new Set(); pdmRenderProjects(); },
    pdmFlipRule: (id) => { if (!quiz.delete(id)) quiz.add(id); pdmRenderProjects(); },
    pdmRevealError: (id) => { revealed = id; justRevealed = true; pdmRenderProjects(); justRevealed = false; },
  });
})();
