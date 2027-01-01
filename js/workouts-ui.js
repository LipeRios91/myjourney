// UI de Treinos: fichas, treino em andamento e evolução. Só apresentação;
// regra e dado são de js/workouts-data.js (window.PdmWorkouts).
//
// O treino em andamento é uma página dentro da view (registrada na navegação,
// pra o Voltar sair dela sem sair do app). Cada série é salva na hora: dá pra
// fechar o app no meio e continuar depois.

(function () {
  const svg = (d, w) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 2) + '">' + d + '</svg>';
  const ICON = {
    back: svg('<path d="M15 18l-6-6 6-6"/>', 2.6), plus: svg('<path d="M12 5v14M5 12h14"/>', 3), minus: svg('<path d="M5 12h14"/>', 3),
    up: svg('<path d="M6 15l6-6 6 6"/>', 2.6), down: svg('<path d="M6 9l6 6 6-6"/>', 2.6), edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
  };
  const FIELD_LABEL = { kg: 'kg', reps: 'reps', sec: 'seg', min: 'min', km: 'km' };
  const RESTS = [[0, 'Sem'], [60, '1:00'], [90, '1:30'], [120, '2:00'], [180, '3:00']];
  const el = (id) => document.getElementById(id);
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const br = (v) => (v == null ? '' : String(v).replace('.', ','));
  const big = (n) => Math.round(n).toLocaleString('pt-BR');
  const clock = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  // Séries iguais seguidas viram uma só: "4x 60 kg × 10", não quatro vezes o mesmo texto.
  const setsText = (type, sets) => sets.map((x) => PdmWorkouts.describeSet(type, x)).reduce((out, text) => {
    const prev = out[out.length - 1];
    if (prev && prev.text === text) prev.n += 1; else out.push({ text, n: 1 });
    return out;
  }, []).map((g) => (g.n > 1 ? g.n + 'x ' : '') + g.text).join(', ');
  const weightOn = (date) => (window.PdmBody ? PdmBody.weightOn(date) : null);
  const burned = (s) => PdmWorkouts.cardioOf(s, weightOn(s.date)).reduce((n, c) => n + c.kcal, 0);
  // Cardio não tem série: com ele no meio, o que se conta são etapas.
  const parts = (s, n) => (s.exercises.some((e) => e.type === 'cardio') ? plural(n, 'etapa', 'etapas') : plural(n, 'série', 'séries'));
  const DAYS = (n) => (n === 0 ? 'hoje' : n === 1 ? 'ontem' : 'há ' + n + ' dias');

  let page = null;      // null | 'sessao' | 'exercicio'
  let exerciseName = null;
  let allHistory = false;

  // ---------------------------------------------------------------
  // PÁGINA PRINCIPAL
  // ---------------------------------------------------------------
  function weekBars(weeks) {
    const max = Math.max(1, ...weeks.map((w) => w.count));
    return '<div class="pdm-stats-bars" role="img" aria-label="Treinos por semana, nas últimas ' + weeks.length + ' semanas">' + weeks.map((w, i) =>
      '<div class="pdm-stats-bar-col' + (i === weeks.length - 1 ? ' best' : '') + '"><b class="pdm-bar-val">' + (w.count || '') + '</b><div class="pdm-stats-bar" style="--h:' + w.count / max + '"></div><span class="pdm-stats-bar-label">' + (i === weeks.length - 1 ? 'Agora' : isoToDate(w.start).getDate() + '/' + (isoToDate(w.start).getMonth() + 1)) + '</span></div>').join('') + '</div>';
  }

  // A próxima da fila é a ação do dia: vira a lâmina, com o botão do tamanho dela.
  function workoutCardHtml(w, isNext) {
    const last = PdmWorkouts.lastDone(w.id);
    const meta = plural(w.exercises.length, 'exercício', 'exercícios') + (last ? ' · ' + DAYS(daysBetween(last, todayISO())) : ' · ainda não feito');
    return '<div class="pdm-workout' + (isNext ? ' next' : '') + '"><div class="pdm-workout-body" role="button" tabindex="0" onclick="pdmOpenWorkoutForm(\'' + w.id + '\')">' +
      (isNext ? '<em class="pdm-tag">Próximo treino</em>' : '') + '<div class="pdm-habit-name">' + escapeHtml(w.name) + '</div><div class="pdm-workout-info"><div class="pdm-habit-meta">' + meta + '</div>' +
      '<div class="pdm-workout-list">' + escapeHtml(w.exercises.map((e) => e.name).join(', ')) + '</div>' + (isNext ? pdmArtHtml('lift', 'treino') : '') + '</div></div>' +
      '<button type="button" class="pdm-btn pdm-workout-go" onclick="pdmStartWorkout(\'' + w.id + '\')">Treinar</button></div>';
  }

  function sessionRowHtml(s) {
    const vol = PdmWorkouts.volume(s), sets = s.exercises.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0);
    const meta = [formatDateLabel(s.date), s.durationMin ? s.durationMin + ' min' : '', parts(s, sets), vol ? big(vol) + ' kg' : '', burned(s) ? big(burned(s)) + ' kcal' : ''].filter(Boolean).join(' · ');
    return '<div class="pdm-stats-list-row pdm-stats-skill-row" role="button" tabindex="0" onclick="pdmOpenSessionDetail(\'' + s.id + '\')"><div class="pdm-stats-list-row-head"><span>' + escapeHtml(s.name) + '</span></div><div class="pdm-stats-list-row-meta">' + escapeHtml(meta) + '</div></div>';
  }

  function mainHtml() {
    const W = PdmWorkouts, workouts = W.listWorkouts(), sessions = W.listSessions(), active = W.getActive(), next = W.nextWorkout();
    const weeks = W.weeklySummary(8), week = weeks[weeks.length - 1];
    const cardioBtn = '<div class="pdm-btn-pair"><button type="button" class="pdm-btn-ghost" onclick="pdmOpenCardio()">Lançar só cardio</button></div>';
    let html = '';
    if (active) { // olhando o relógio: ele está esperando
      const done = active.exercises.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0), total = active.exercises.reduce((n, e) => n + e.sets.length, 0);
      html += '<div class="pdm-panel pdm-active-workout">' + pdmArtHtml('wait', 'relogio') + '<div class="pdm-eyebrow">Treino aberto</div><h2>' + escapeHtml(active.name) + '</h2><p class="pdm-proj-desc">' + done + ' de ' + parts(active, total) + ', começou ' + escapeHtml(formatDateLabel(active.date).toLowerCase()) + '.</p><button type="button" class="pdm-btn" onclick="pdmOpenSession()">Continuar</button></div>';
    }
    if (!workouts.length) {
      html += '<div class="pdm-panel"><div class="pdm-eyebrow">Comece por aqui</div><div class="pdm-empty-state">' + pdmArtHtml('empty', 'treino') + '<div>Escolha um modelo e ajuste depois, ou monte a sua ficha do zero.</div></div>' +
        '<div class="pdm-choice-list">' + W.PRESETS.map((p) => '<button type="button" class="pdm-choice" onclick="pdmAddWorkoutPreset(\'' + p.key + '\')"><b>' + escapeHtml(p.name) + '</b><span>' + escapeHtml(p.hint) + '</span></button>').join('') + '</div>' +
        '<div class="pdm-btn-pair"><button type="button" class="pdm-btn-ghost" onclick="pdmOpenWorkoutForm()">Montar a minha</button><button type="button" class="pdm-btn-ghost" onclick="pdmStartWorkout()">Treino livre</button></div>' + cardioBtn + '</div>';
    } else {
      html += '<div class="pdm-panel"><div class="pdm-eyebrow">Fichas</div>' + workouts.slice().sort((a, b) => (b === next) - (a === next)).map((w) => workoutCardHtml(w, w === next && !active)).join('') +
        '<div class="pdm-btn-pair"><button type="button" class="pdm-btn-ghost" onclick="pdmOpenWorkoutForm()">Nova ficha</button><button type="button" class="pdm-btn-ghost" onclick="pdmStartWorkout()">Treino livre</button></div>' + cardioBtn + '</div>';
    }
    if (sessions.length) {
      html += '<div class="pdm-panel"><div class="pdm-eyebrow">Esta semana</div><div class="pdm-stat-grid pdm-workout-stats">' + statTile(week.count, week.count === 1 ? 'treino' : 'treinos') + statTile(week.minutes, 'minutos') + statTile(big(week.volume), 'kg erguidos') + '</div>' + weekBars(weeks) + '</div>';
    }
    const trained = W.listTrained();
    if (trained.length) {
      html += '<div class="pdm-panel"><div class="pdm-eyebrow">Evolução</div>' + trained.map((t) => {
        const h = W.exerciseHistory(t.name), first = h[0], best = h.reduce((a, b) => (b.value > a.value ? b : a));
        const gain = first.value && h.length > 1 ? Math.round(((best.value - first.value) / first.value) * 100) : 0;
        return '<div class="pdm-stats-list-row pdm-stats-skill-row" role="button" tabindex="0" onclick="pdmOpenExercise(\'' + escapeHtml(t.name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")) + '\')"><div class="pdm-stats-list-row-head"><span>' + escapeHtml(t.name) + '</span><b>' + escapeHtml(W.describeSet(best.type, best.best)) + '</b></div><div class="pdm-stats-list-row-meta">' + plural(t.count, 'treino', 'treinos') + (gain > 0 ? ' <em class="pdm-tag">+' + gain + '% desde o começo</em>' : '') + '</div></div>';
      }).join('') + '</div>';
      const shown = allHistory ? sessions : sessions.slice(0, 5);
      html += '<div class="pdm-panel"><div class="pdm-eyebrow">Histórico</div>' + shown.map(sessionRowHtml).join('') + (sessions.length > shown.length ? '<button type="button" class="pdm-btn-ghost" onclick="pdmShowAllSessions()">Ver todos os ' + sessions.length + '</button>' : '') + '</div>';
    }
    return html;
  }

  // ---------------------------------------------------------------
  // TREINO EM ANDAMENTO
  // ---------------------------------------------------------------
  function cardioText(s, e, set) { return '≈ ' + big(PdmWorkouts.cardioKcal(e.name, set.min, weightOn(s.date))) + ' kcal'; }
  function setRowHtml(s, e, set, i, isNow) {
    const cardio = e.type === 'cardio', what = cardio ? '' : ' série ' + (i + 1) + ' de';
    const args = '\'' + e.id + '\',' + i;
    const record = PdmWorkouts.isRecord(s, e, set);
    return '<div class="pdm-set' + (set.done ? ' done' : '') + (record ? ' record' : '') + (isNow ? ' now' : '') + '" data-row="' + e.id + '-' + i + '">' + (record ? '<em class="pdm-tag">Recorde</em>' : '') + (cardio ? '' : '<b class="pdm-set-n">' + (i + 1) + '</b>') +
      PdmWorkouts.TYPES[e.type].fields.map((f) => '<label class="pdm-set-field"><input class="pdm-input" inputmode="decimal" autocomplete="off" value="' + br(set[f]) + '" placeholder="0" aria-label="' + escapeHtml(e.name) + (cardio ? '' : ', série ' + (i + 1)) + ', ' + FIELD_LABEL[f] + '" onfocus="this.select()" oninput="pdmSetValue(' + args + ',\'' + f + '\',this.value)"><span>' + FIELD_LABEL[f] + '</span></label>').join('') +
      (cardio ? '<span class="pdm-set-kcal" id="kcal-' + e.id + '-' + i + '">' + cardioText(s, e, set) + '</span>' : '') +
      '<button type="button" class="pdm-mission-check" aria-pressed="' + set.done + '" aria-label="' + (set.done ? 'Desmarcar' : 'Concluir') + what + ' ' + escapeHtml(e.name) + '" onclick="pdmToggleSet(' + args + ')">✓</button></div>';
  }
  function sessionHtml(s) {
    const total = s.exercises.reduce((n, e) => n + e.sets.length, 0), done = s.exercises.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0);
    // A série da vez: a primeira ainda por fazer.
    const nowEx = s.exercises.find((e) => e.sets.some((x) => !x.done));
    let html = '<button type="button" class="pdm-modal-back page" onclick="pdmLeaveTrainingPage()">' + ICON.back + 'Treinos</button>' +
      '<div class="pdm-panel pdm-session-head">' + pdmArtHtml('lift', 'treino') + '<div class="pdm-session-top"><h2>' + escapeHtml(s.name) + '</h2><div class="pdm-session-score"><b>' + done + '</b>/' + total + '<small>' + parts(s, total).split(' ')[1] + '</small></div></div><div class="pdm-xpbar"><div class="pdm-xpbar-fill" style="width:' + (total ? (done / total) * 100 : 0) + '%"></div></div></div>';
    html += s.exercises.map((e) => {
      const last = PdmWorkouts.lastTime(e.name, e.type, s.id), all = e.sets.length && e.sets.every((x) => x.done), nowSet = e === nowEx ? e.sets.findIndex((x) => !x.done) : -1;
      return '<div class="pdm-panel pdm-ex' + (all ? ' all-done' : '') + '"><div class="pdm-ex-head"><h3>' + (all ? '<em class="pdm-tag">Feito</em>' : '') + escapeHtml(e.name) + '</h3><button type="button" class="pdm-task-edit" aria-label="Tirar ' + escapeHtml(e.name) + ' deste treino" onclick="pdmRemoveSessionExercise(\'' + e.id + '\')">×</button></div>' +
        '<p class="pdm-ex-last">' + (last ? 'Última vez: ' + escapeHtml(setsText(e.type, last.sets)) : (e.type === 'cardio' ? 'Só a duração. As calorias entram no saldo do dia, na Dieta.' : 'Primeira vez. Comece leve e anote.')) + '</p>' +
        e.sets.map((set, i) => setRowHtml(s, e, set, i, i === nowSet)).join('') +
        (e.type === 'cardio' ? '' : '<div class="pdm-btn-pair"><button type="button" class="pdm-head-btn" onclick="pdmAddSet(\'' + e.id + '\')">' + ICON.plus + 'Série</button>' + (e.sets.length > 1 ? '<button type="button" class="pdm-head-btn" onclick="pdmRemoveSet(\'' + e.id + '\')">' + ICON.minus + 'Tirar a última</button>' : '') + '</div>') + '</div>';
    }).join('');
    html += '<button type="button" class="pdm-btn-ghost" onclick="pdmOpenExercisePicker(\'sessao\')">Adicionar exercício</button>' +
      field('Anotações', '<textarea class="pdm-textarea" id="pdmSessionNotes" placeholder="Como foi? Dor, sono, energia..." oninput="pdmSessionNotes(this.value)">' + escapeHtml(s.notes) + '</textarea>') +
      '<button type="button" class="pdm-btn pdm-btn-wide" onclick="pdmFinishWorkout()">Terminar treino</button><button type="button" class="pdm-btn-ghost pdm-ghost-danger" onclick="pdmDiscardWorkout()">Descartar</button>';
    return html;
  }

  // ---------------------------------------------------------------
  // EVOLUÇÃO DE UM EXERCÍCIO
  // ---------------------------------------------------------------
  function exerciseHtml(name) {
    const h = PdmWorkouts.exerciseHistory(name);
    const last = h[h.length - 1], best = h.reduce((a, b) => (b.value > a.value ? b : a)), metric = PdmWorkouts.METRIC[last.type];
    const recent = h.slice(-10), max = Math.max(...recent.map((x) => x.value), 1);
    const show = (v) => br(Math.round(v * 10) / 10);
    return '<button type="button" class="pdm-modal-back page" onclick="pdmLeaveTrainingPage()">' + ICON.back + 'Treinos</button>' +
      '<div class="pdm-panel pdm-session-head"><h2>' + escapeHtml(name) + '</h2><div class="pdm-stat-grid">' + statTile(escapeHtml(PdmWorkouts.describeSet(best.type, best.best)), last.type === 'cardio' ? 'melhor duração' : 'melhor série') + statTile(show(best.value) + ' ' + metric.unit, metric.label.toLowerCase()) + '</div></div>' +
      '<div class="pdm-panel"><div class="pdm-eyebrow">' + metric.label + '</div>' + (recent.length > 1 ?
        '<div class="pdm-stats-bars pdm-ex-bars" role="img" aria-label="' + metric.label + ' nos últimos ' + recent.length + ' treinos">' + recent.map((x) => '<div class="pdm-stats-bar-col' + (x === best ? ' best' : '') + '"><b class="pdm-bar-val">' + Math.round(x.value) + '</b><div class="pdm-stats-bar" style="--h:' + x.value / max + '"></div><span class="pdm-stats-bar-label">' + isoToDate(x.date).getDate() + '/' + (isoToDate(x.date).getMonth() + 1) + '</span></div>').join('') + '</div>'
        : '<p class="pdm-field-hint">Treine mais uma vez pra comparar.</p>') +
        (last.type === 'carga' ? '<p class="pdm-field-hint">Quanto você conseguiria erguer uma vez só, calculado pela melhor série do dia. Serve pra comparar 60 kg × 10 com 70 kg × 5.</p>' : '') + '</div>' +
      '<div class="pdm-panel"><div class="pdm-eyebrow">Todas as vezes</div>' + h.slice().reverse().map((x) => '<div class="pdm-stats-list-row"><div class="pdm-stats-list-row-head"><span>' + escapeHtml(formatDateLabel(x.date)) + '</span></div><div class="pdm-stats-list-row-meta">' + escapeHtml(setsText(x.type, x.sets)) + '</div></div>').join('') + '</div>';
  }

  function pdmRenderWorkouts() {
    const root = el('pdmWorkoutsRoot');
    if (!root || !window.PdmWorkouts || !root.closest('.pdm-view').classList.contains('active')) return;
    const active = PdmWorkouts.getActive();
    if ((page === 'sessao' && !active) || (page === 'exercicio' && !PdmWorkouts.exerciseHistory(exerciseName).length)) { page = null; pdmNavSetSubpage(null); }
    el('pdmBodyTabsTreino').style.display = page ? 'none' : '';
    root.innerHTML = page === 'sessao' ? sessionHtml(active) : page === 'exercicio' ? exerciseHtml(exerciseName) : mainHtml();
  }
  function openPage(name) {
    pdmGoto('treinos');
    page = name;
    pdmNavSetSubpage(() => { page = null; pdmRenderWorkouts(); window.scrollTo(0, 0); });
    pdmRenderWorkouts();
  }
  function pdmLeaveTrainingPage() { page = null; pdmNavSetSubpage(null); pdmRenderWorkouts(); window.scrollTo(0, 0); }
  function pdmEnterWorkouts() { page = null; allHistory = false; pdmRenderWorkouts(); }
  function pdmOpenSession() { openPage('sessao'); }
  function pdmOpenExercise(name) { pdmCloseModal('pdmSessionModal'); exerciseName = name; openPage('exercicio'); }

  function pdmStartWorkout(id) {
    const active = PdmWorkouts.getActive();
    if (active && active.workoutId !== (id || null)) pdmToast('Termine ou descarte o treino aberto antes de começar outro.');
    PdmWorkouts.startSession(id);
    pdmOpenSession();
    if (!active && !id) pdmOpenExercisePicker('sessao');
  }

  // ---------------------------------------------------------------
  // SÉRIES E DESCANSO
  // ---------------------------------------------------------------
  const sid = () => { const s = PdmWorkouts.getActive(); return s ? s.id : null; };
  function pdmToggleSet(exId, i) {
    const s = PdmWorkouts.getActive(), e = s.exercises.find((x) => x.id === exId), set = e.sets[i], done = !set.done;
    const main = PdmWorkouts.TYPES[e.type].fields.filter((f) => f !== 'kg' && f !== 'km')[0];
    if (done && !set[main]) { pdmToast('Anote ' + { reps: 'as repetições', sec: 'os segundos', min: 'os minutos' }[main] + ' primeiro.'); return; }
    const wasRecord = e.sets.some((x) => PdmWorkouts.isRecord(s, e, x));
    PdmWorkouts.setDone(s.id, exId, i, done);
    pdmRenderWorkouts();
    if (!done) return;
    pdmPlayDone(exId + '-' + i);
    // Um aviso por exercício: a segunda série recorde seguida já não é novidade.
    if (!wasRecord && PdmWorkouts.isRecord(s, e, set)) pdmShowCutin('Novo recorde!', e.name + ': ' + PdmWorkouts.describeSet(e.type, set), 'oculos');
    if (s.rest && e.type !== 'cardio' && s.exercises.some((x) => x.sets.some((y) => !y.done))) startRest(s.rest); else stopRest();
  }

  // Conta pelo relógio, não por contagem de segundos: com a tela apagada o
  // navegador atrasa os timers, e ao voltar o número continua certo.
  let rest = null;
  function startRest(seconds) { stopRest(); rest = { until: Date.now() + seconds * 1000, total: seconds, id: setInterval(tickRest, 250) }; tickRest(); }
  function showRest(on) { el('pdmRest').classList.toggle('open', on); document.querySelector('.pdm-root').classList.toggle('resting', on); }
  function stopRest() { if (rest) clearInterval(rest.id); rest = null; showRest(false); }
  function tickRest() {
    const left = Math.ceil((rest.until - Date.now()) / 1000);
    if (left <= 0) {
      const late = left < -5; // passou com o app em segundo plano: não vibra atrasado
      stopRest();
      if (!late) { if (navigator.vibrate) navigator.vibrate([180, 90, 180]); pdmToast('Descanso acabou. Próxima série!'); }
      return;
    }
    showRest(true);
    el('pdmRestClock').textContent = clock(left);
    el('pdmRest').classList.toggle('ending', left <= 5);
    el('pdmRestFill').style.width = (left / rest.total) * 100 + '%';
  }
  function pdmRestAdd(sec) { if (rest) { rest.until += sec * 1000; rest.total = Math.max(rest.total, Math.ceil((rest.until - Date.now()) / 1000)); tickRest(); } }

  function pdmFinishWorkout() {
    const s = PdmWorkouts.getActive(), done = s.exercises.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0), total = s.exercises.reduce((n, e) => n + e.sets.length, 0);
    if (!done) { pdmToast('Marque o que você fez antes de terminar.'); return; }
    const finish = () => {
      stopRest();
      // Duração sugerida pelo relógio; treino esquecido aberto não vira "14 horas".
      const mins = Math.round((Date.now() - new Date(s.startedAt).getTime()) / 60000);
      const out = PdmWorkouts.finishSession(s.id, mins >= 1 && mins <= 240 ? mins : null);
      pdmLeaveTrainingPage();
      window.pdmRenderAll();
      pdmShowCutin('Treino feito!', out.records.length ? plural(out.records.length, 'recorde batido', 'recordes batidos') : s.name, 'vitoria');
      if (out.result && window.pdmShowGamificationFeedback) window.pdmShowGamificationFeedback(out.result, {});
    };
    if (done < total) pdmConfirmGeneric('Terminar treino', 'Ainda sem marcar: ' + parts(s, total - done) + '. Só o que está marcado vai pro histórico.', finish); else finish();
  }
  function pdmDiscardWorkout() {
    pdmConfirmGeneric('Descartar treino', 'As séries marcadas neste treino somem.', () => { stopRest(); PdmWorkouts.deleteSession(sid()); pdmLeaveTrainingPage(); pdmToast('Treino descartado.'); });
  }
  function pdmRemoveSessionExercise(exId) {
    const s = PdmWorkouts.getActive(), e = s.exercises.find((x) => x.id === exId);
    const remove = () => { PdmWorkouts.removeExercise(s.id, exId); pdmRenderWorkouts(); };
    if (e.sets.some((x) => x.done)) pdmConfirmGeneric('Tirar exercício', 'As séries já marcadas de ' + e.name + ' somem deste treino.', remove); else remove();
  }

  // ---------------------------------------------------------------
  // DETALHE DE UM TREINO JÁ FEITO
  // ---------------------------------------------------------------
  function pdmOpenSessionDetail(id) {
    const s = PdmWorkouts.getSession(id), vol = PdmWorkouts.volume(s);
    el('pdmSessionTitle').textContent = s.name;
    el('pdmSessionBody').innerHTML = '<p class="pdm-proj-desc">' + escapeHtml([formatDateFull(s.date), s.durationMin ? s.durationMin + ' min' : '', vol ? big(vol) + ' kg erguidos' : '', burned(s) ? big(burned(s)) + ' kcal de cardio' : ''].filter(Boolean).join(' · ')) + '</p>' +
      s.exercises.map((e) => '<div class="pdm-stats-list-row"><div class="pdm-stats-list-row-head"><span>' + escapeHtml(e.name) + '</span></div><div class="pdm-stats-list-row-meta">' + escapeHtml(setsText(e.type, e.sets)) + '</div></div>').join('') +
      (s.notes ? '<p class="pdm-proj-desc">' + escapeHtml(s.notes) + '</p>' : '') +
      '<button type="button" class="pdm-btn-ghost pdm-ghost-danger" onclick="pdmDeleteWorkoutSession(\'' + id + '\')">Excluir treino</button>';
    el('pdmSessionModal').classList.add('open');
  }
  function pdmDeleteWorkoutSession(id) {
    pdmConfirmGeneric('Excluir treino', 'Sai do histórico e da evolução, e o XP dele é devolvido.', () => { PdmWorkouts.deleteSession(id); pdmCloseModal('pdmSessionModal'); window.pdmRenderAll(); pdmToast('Treino excluído.'); });
  }

  // ---------------------------------------------------------------
  // FICHA
  // ---------------------------------------------------------------
  let draft = null;
  function pdmOpenWorkoutForm(id) {
    const w = id ? PdmWorkouts.getWorkout(id) : null;
    draft = { id: id || null, name: w ? w.name : '', rest: w ? w.rest : 90, exercises: w ? w.exercises.map((e) => Object.assign({}, e)) : [] };
    el('pdmWorkoutFormTitle').textContent = w ? 'Editar ficha' : 'Nova ficha';
    drawWorkoutForm();
    el('pdmWorkoutFormModal').classList.add('open');
  }
  function drawWorkoutForm() {
    if (el('wkName')) draft.name = el('wkNameKeep') ? el('wkName').value : draft.name;
    let html = '<input type="hidden" id="wkNameKeep">' + field('Nome', '<input class="pdm-input" id="wkName" value="' + escapeHtml(draft.name) + '" placeholder="Ex.: Treino A">');
    html += field('Exercícios', draft.exercises.map((e, i) => {
      const unit = e.type === 'tempo' ? 'seg' : e.type === 'cardio' ? 'min' : 'reps';
      const step = (key, label, value) => '<div class="pdm-step"><button type="button" aria-label="Menos ' + label + ' em ' + escapeHtml(e.name) + '" onclick="pdmWorkoutStep(' + i + ',\'' + key + '\',-1)">' + ICON.minus + '</button><span><b>' + (value || 'livre') + '</b>' + label + '</span><button type="button" aria-label="Mais ' + label + ' em ' + escapeHtml(e.name) + '" onclick="pdmWorkoutStep(' + i + ',\'' + key + '\',1)">' + ICON.plus + '</button></div>';
      return '<div class="pdm-wk-row"><div class="pdm-wk-row-head"><span>' + escapeHtml(e.name) + '</span>' +
        (i ? '<button type="button" class="pdm-task-edit" aria-label="Subir ' + escapeHtml(e.name) + '" onclick="pdmWorkoutMove(' + i + ')">' + ICON.up + '</button>' : '') +
        '<button type="button" class="pdm-task-edit" aria-label="Tirar ' + escapeHtml(e.name) + '" onclick="pdmWorkoutDrop(' + i + ')">×</button></div><div class="pdm-wk-row-steps">' + (e.type === 'cardio' ? '' : step('sets', e.sets === 1 ? 'série' : 'séries', e.sets)) + step('target', unit, e.target) + '</div></div>';
    }).join('') + '<button type="button" class="pdm-btn-ghost" onclick="pdmOpenExercisePicker(\'ficha\')">Adicionar exercício</button>');
    html += field('Descanso entre séries', '<div class="pdm-segmented">' + RESTS.map(([v, l]) => '<button type="button" class="' + (v === draft.rest ? 'active' : '') + '" onclick="pdmWorkoutRest(' + v + ')">' + l + '</button>').join('') + '</div>');
    if (draft.id) html += '<button type="button" class="pdm-btn-ghost pdm-ghost-danger" onclick="pdmArchiveWorkout()">Excluir ficha</button>';
    el('pdmWorkoutFormBody').innerHTML = html;
  }
  function pdmWorkoutStep(i, key, dir) {
    const e = draft.exercises[i];
    if (key === 'sets') e.sets = Math.max(1, Math.min(12, e.sets + dir));
    else { const step = e.type === 'tempo' || e.type === 'cardio' ? 5 : 1; e.target = Math.max(0, (e.target || 0) + dir * step) || null; }
    drawWorkoutForm();
  }
  function pdmWorkoutMove(i) { const [e] = draft.exercises.splice(i, 1); draft.exercises.splice(i - 1, 0, e); drawWorkoutForm(); }
  function pdmWorkoutDrop(i) { draft.exercises.splice(i, 1); drawWorkoutForm(); }
  function pdmWorkoutRest(v) { draft.rest = v; drawWorkoutForm(); }
  function pdmSubmitWorkout() {
    draft.name = el('wkName').value.trim();
    if (!draft.name) { pdmToast('Dê um nome pra ficha.'); el('wkName').focus(); return; }
    if (!draft.exercises.length) { pdmToast('Adicione ao menos um exercício.'); return; }
    PdmWorkouts.saveWorkout(draft);
    pdmCloseModal('pdmWorkoutFormModal');
    pdmRenderWorkouts();
    pdmToast('Ficha salva.');
  }
  function pdmArchiveWorkout() {
    const id = draft.id;
    pdmCloseModal('pdmWorkoutFormModal');
    PdmWorkouts.setArchived(id, true);
    pdmRenderWorkouts();
    pdmToast('Ficha excluída. Os treinos feitos continuam.', 'Desfazer', () => { PdmWorkouts.setArchived(id, false); pdmRenderWorkouts(); });
  }
  function pdmAddWorkoutPreset(key) { PdmWorkouts.addPreset(key); pdmRenderWorkouts(); pdmToast('Fichas prontas. Toque numa pra ajustar.'); }

  // ---------------------------------------------------------------
  // ESCOLHER EXERCÍCIO
  // ---------------------------------------------------------------
  let picker = null;
  function pdmOpenExercisePicker(target) {
    picker = { target, type: 'carga' };
    el('pdmExerciseBody').innerHTML = field('Buscar ou criar', '<input class="pdm-input" id="exQuery" autocomplete="off" placeholder="Ex.: supino, pernas, corrida" oninput="pdmExerciseSearch()">') + '<div id="exResults"></div>';
    el('pdmExerciseModal').classList.add('open');
    pdmExerciseSearch();
  }
  function pdmExerciseSearch() {
    const q = el('exQuery').value.trim(), found = PdmWorkouts.searchExercises(q);
    let html = '', group = '';
    found.forEach((e) => {
      if (e.group !== group) { group = e.group; html += '<div class="pdm-stats-chart-title">' + escapeHtml(group) + '</div>'; }
      html += '<button type="button" class="pdm-ex-option" data-name="' + escapeHtml(e.name) + '" data-type="' + e.type + '" onclick="pdmPickExercise(this.dataset.name, this.dataset.type)">' + escapeHtml(e.name) + '</button>';
    });
    if (q && !PdmWorkouts.findExercise(q)) {
      const T = PdmWorkouts.TYPES;
      html += '<div class="pdm-stats-chart-title">Criar "' + escapeHtml(q) + '"</div>' + buildSegmented(Object.keys(T).map((k) => [k, T[k].name]), picker.type, 'pdmExerciseType') + '<button type="button" class="pdm-btn" onclick="pdmPickExercise(document.getElementById(\'exQuery\').value)">Criar exercício</button>';
    }
    el('exResults').innerHTML = html;
  }
  function pdmPickExercise(name, type) {
    if (picker.target === 'sessao') { PdmWorkouts.addExercise(sid(), name, type || picker.type); pdmRenderWorkouts(); }
    else { draft.exercises.push(PdmWorkouts.makeExercise(name, type || picker.type, 3, { carga: 10, corpo: 10, tempo: 30, cardio: 20 }[type || picker.type])); drawWorkoutForm(); }
    pdmCloseModal('pdmExerciseModal');
  }

  // ---------------------------------------------------------------
  // SÓ CARDIO: exercício e duração, sem abrir um treino
  // ---------------------------------------------------------------
  let cardioDate = null;
  function pdmOpenCardio(date) {
    const today = todayISO();
    cardioDate = date && date < today ? date : today;
    const last = PdmWorkouts.listSessions().reduce((found, s) => found || s.exercises.find((e) => e.type === 'cardio'), null);
    const names = PdmWorkouts.searchExercises('').filter((e) => e.type === 'cardio').map((e) => e.name);
    el('pdmCardioBody').innerHTML = (cardioDate === today ? '' : '<p class="pdm-proj-desc">Em ' + escapeHtml(formatDateLabel(cardioDate)) + '.</p>') +
      field('Exercício', '<select class="pdm-select" id="cdName" onchange="pdmCardioPreview()">' + names.map((n) => '<option' + (last && last.name === n ? ' selected' : '') + '>' + escapeHtml(n) + '</option>').join('') + '</select>') +
      field('Duração (minutos)', '<input class="pdm-input" id="cdMin" inputmode="decimal" autocomplete="off" placeholder="Ex: 30" oninput="pdmCardioPreview()">') +
      '<div class="pdm-cardio-kcal" id="cdKcal" aria-live="polite"></div>';
    pdmCardioPreview();
    el('pdmCardioModal').classList.add('open');
    el('cdMin').focus();
  }
  const cardioMin = () => Number(el('cdMin').value.replace(',', '.')) || 0;
  function pdmCardioPreview() {
    const kg = weightOn(cardioDate);
    el('cdKcal').innerHTML = '<b>' + big(PdmWorkouts.cardioKcal(el('cdName').value, cardioMin(), kg)) + '</b> kcal a mais no saldo do dia<small>' +
      (kg ? 'Estimativa em ritmo moderado, com o seu peso de ' + br(kg) + ' kg.' : 'Estimativa com ' + PdmWorkouts.DEFAULT_KG + ' kg. Registre seu peso na Dieta pra conta ficar sua.') + '</small>';
  }
  function pdmSubmitCardio() {
    const min = cardioMin();
    if (min <= 0 || min > 600) { pdmToast(min > 600 ? 'Confira a duração: ela vai em minutos.' : 'Informe a duração em minutos.'); el('cdMin').focus(); return; }
    const name = el('cdName').value, kcal = PdmWorkouts.cardioKcal(name, min, weightOn(cardioDate));
    const out = PdmWorkouts.logCardio(name, min, cardioDate);
    pdmCloseModal('pdmCardioModal');
    window.pdmRenderAll();
    pdmToast(name + ': +' + big(kcal) + ' kcal no saldo.');
    if (out.result && window.pdmShowGamificationFeedback) window.pdmShowGamificationFeedback(out.result, {});
  }
  function pdmSetValue(exId, i, f, v) {
    const s = PdmWorkouts.setValue(sid(), exId, i, f, v), e = s.exercises.find((x) => x.id === exId), out = el('kcal-' + exId + '-' + i);
    if (out) out.textContent = cardioText(s, e, e.sets[i]);
  }

  Object.assign(window, {
    pdmOpenCardio, pdmCardioPreview, pdmSubmitCardio, pdmSetValue,
    pdmRenderWorkouts, pdmEnterWorkouts, pdmLeaveTrainingPage, pdmOpenSession, pdmOpenExercise, pdmStartWorkout, pdmToggleSet, pdmFinishWorkout, pdmDiscardWorkout,
    pdmRemoveSessionExercise, pdmOpenSessionDetail, pdmDeleteWorkoutSession, pdmOpenWorkoutForm, pdmWorkoutStep, pdmWorkoutMove, pdmWorkoutDrop, pdmWorkoutRest,
    pdmSubmitWorkout, pdmArchiveWorkout, pdmAddWorkoutPreset, pdmOpenExercisePicker, pdmExerciseSearch, pdmPickExercise, pdmRestAdd,
    pdmStopRest: stopRest,
    pdmAddSet: (exId) => { PdmWorkouts.addSet(sid(), exId); pdmRenderWorkouts(); },
    pdmRemoveSet: (exId) => { PdmWorkouts.removeSet(sid(), exId); pdmRenderWorkouts(); },
    pdmSessionNotes: (v) => PdmWorkouts.editSession(sid(), (s) => { s.notes = v; }),
    pdmExerciseType: (t) => { picker.type = t; pdmExerciseSearch(); },
    pdmShowAllSessions: () => { allHistory = true; pdmRenderWorkouts(); },
  });
})();
