// UI de Saúde (view `saude`, irmã de Dieta e Treinos em Corpo): visão geral,
// exames, indicadores, remédios e lembretes. Só apresentação; dado e regra são
// de js/health-data.js (window.PdmHealth).
//
// Nada aqui diagnostica nem recomenda: as marcas "acima/abaixo" são a
// comparação do resultado com a referência impressa no próprio laudo.

(function () {
  const el = (id) => document.getElementById(id);
  const val = (id) => (el(id) ? el(id).value.trim() : '');
  const esc = escapeHtml;
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const fmt = (v) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  const longDate = (iso) => isoToDate(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
  const svg = (d, w) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 2) + '">' + d + '</svg>';
  const ICON = {
    back: svg('<path d="M15 18l-6-6 6-6"/>', 2.6), edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>'), prev: svg('<path d="M15 18l-6-6 6-6"/>', 2.2), next: svg('<path d="M9 18l6-6-6-6"/>', 2.2),
    exam: svg('<path d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h5"/>'), chart: svg('<path d="M3 17l5-6 4 3 8-9"/><path d="M3 21h18"/>'), pill: svg('<path d="M4.5 13.5l9-9a4.2 4.2 0 016 6l-9 9a4.2 4.2 0 01-6-6zM9 9l6 6"/>'), calendar: svg('<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>'),
  };
  const NOTE = '<p class="pdm-field-hint">O app só compara o resultado com a referência impressa no laudo. Isso não é diagnóstico: quem interpreta é um profissional de saúde.</p>';
  const TABS = [['geral', 'Geral'], ['exames', 'Exames'], ['indicadores', 'Indicadores'], ['remedios', 'Remédios'], ['lembretes', 'Lembretes']];
  const FLAGS = { acima: '▲ Acima', abaixo: '▼ Abaixo', diferente: '◆ Diferente' };
  const catName = (m) => (PdmHealth.CATEGORIES.find((c) => c[0] === m.category) || PdmHealth.CATEGORIES[3])[1];

  let tab = 'geral';
  let page = null;        // { kind: 'exame' | 'indicador' | 'remedio', id }
  let day = null;         // dia aberto em Lembretes
  let onlyOut = false;    // filtro de Indicadores
  let compare = null;     // [índice, índice] na página do indicador
  let doseDays = 14;      // histórico na página do remédio

  function flagHtml(flag) {
    return FLAGS[flag] ? '<em class="pdm-tag late">' + FLAGS[flag] + '</em>' : flag === 'dentro' ? '<span class="pdm-health-ok">✓ Na referência</span>' : '';
  }
  const btn = (label, fn, cls) => '<button type="button" class="' + (cls || 'pdm-btn-ghost') + '" onclick="' + fn + '">' + label + '</button>';
  const panel = (title, body, action) => '<div class="pdm-panel">' + (action ? '<div class="pdm-section-head"><div class="pdm-eyebrow">' + title + '</div>' + action + '</div>' : '<div class="pdm-eyebrow">' + title + '</div>') + body + '</div>';
  const empty = (pose, text, actions) => '<div class="pdm-panel"><div class="pdm-empty-state">' + pdmArtHtml('empty', pose) + '<div>' + text + '</div></div><div class="pdm-health-actions">' + actions + '</div></div>';
  // Linha clicável. `big` é o valor à direita; texto longo diminui pra caber.
  function rowHtml(attrs, title, metaHtml, big, unit) {
    return '<div class="pdm-weight-row pdm-health-row" role="button" tabindex="0" ' + attrs + '><div><span>' + esc(title) + '</span>' + (metaHtml ? '<small>' + metaHtml + '</small>' : '') + '</div>' +
      (big ? '<b' + (String(big).length > 7 ? ' class="long"' : '') + '>' + esc(big) + (unit ? ' <i>' + esc(unit) + '</i>' : '') + '</b>' : '') + '</div>';
  }

  // ---------------------------------------------------------------
  // DOSES
  // ---------------------------------------------------------------
  const DOSE_STATUS = { tomada: 'Tomei', pulada: 'Não tomei', sem_registro: 'Sem registro' };
  function doseRowHtml(d, opts) {
    const m = d.med, meta = [], label = m.name + ' das ' + d.time;
    if (d.late) meta.push('<em class="pdm-tag late">Atrasada</em>');
    if (d.status === 'adiada') meta.push('<em class="pdm-tag">Adiada pras ' + new Date(d.until).toTimeString().slice(0, 5) + '</em>');
    if (d.status === 'pulada' || (d.status === 'sem_registro' && !d.untracked)) meta.push('<em class="pdm-tag late">' + DOSE_STATUS[d.status] + '</em>');
    const how = [m.amount, m.dose].filter(Boolean).join(' · ');
    if (how) meta.push('<span>' + esc(how) + '</span>');
    if (d.untracked) meta.push('<span>antes do cadastro</span>');
    const done = d.status === 'tomada';
    return '<div class="pdm-task pdm-dose' + (done ? ' done' : '') + '" data-row="' + esc(d.id) + '" role="button" tabindex="0" onclick="pdmOpenDose(\'' + esc(d.id) + '\')">' +
      '<b class="pdm-dose-time">' + d.time + '</b><div class="pdm-task-body"><div class="pdm-task-title"><span>' + esc(m.name) + '</span></div>' + (meta.length ? '<div class="pdm-task-meta">' + meta.join('') + '</div>' : '') + '</div>' +
      (opts && opts.noCheck ? '' : '<button type="button" class="pdm-mission-check" aria-pressed="' + done + '" aria-label="' + esc((done ? 'Desfazer ' : 'Tomei ') + label) + '" onclick="event.stopPropagation(); pdmToggleDose(\'' + esc(d.id) + '\')">✓</button>') + '</div>';
  }
  let settle = null;
  function changed() {
    clearTimeout(settle);
    window.pdmRenderAll();
    if (window.PdmReminders) PdmReminders.scheduleTodayReminders();
  }
  function isFuture(id) {
    if (id.split('|')[1] <= todayISO()) return false;
    pdmToast('Essa dose é de outro dia. Marque quando chegar a hora.');
    return true;
  }
  function pdmToggleDose(id) {
    const d = PdmHealth.getDose(id);
    if (!d || isFuture(id)) return;
    const undo = d.status === 'tomada';
    if (!PdmHealth.answerDose(id, undo ? null : 't')) return;
    if (undo || matchMedia('(prefers-reduced-motion: reduce)').matches) { changed(); return; }
    // Já está salvo; só o redesenho espera o risco terminar.
    document.querySelectorAll('.pdm-view.active [data-row="' + id + '"]').forEach((row) => { row.classList.add('done'); row.querySelector('.pdm-mission-check').setAttribute('aria-pressed', 'true'); });
    pdmPlayDone(id);
    clearTimeout(settle);
    settle = setTimeout(changed, 430);
  }
  function pdmOpenDose(id) {
    const d = PdmHealth.getDose(id);
    if (!d || isFuture(id)) return;
    const today = d.date === todayISO(), choice = (label, sub, act) => '<button type="button" class="pdm-choice" onclick="pdmAnswerDose(\'' + esc(id) + '\', \'' + act + '\')"><b>' + label + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</button>';
    el('pdmDoseTitle').textContent = d.med.name;
    el('pdmDoseBody').innerHTML = '<p class="pdm-field-hint pdm-dose-when">' + esc(formatDateLabel(d.date) + ', ' + d.time + ([d.med.amount, d.med.dose].filter(Boolean).length ? ' · ' + [d.med.amount, d.med.dose].filter(Boolean).join(' · ') : '')) +
      (DOSE_STATUS[d.status] && d.answeredAt ? '<br>Marcado como "' + DOSE_STATUS[d.status] + '" em ' + new Date(d.answeredAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '') + '</p>' +
      '<div class="pdm-choice-list">' + choice('Tomei', '', 't') + (today && d.status !== 'tomada' ? '<div class="pdm-btn-pair">' + [[15, '15 min'], [30, '30 min'], [60, '1 hora']].map(([min, l]) => btn('Adiar ' + l, 'pdmAnswerDose(\'' + esc(id) + '\', ' + min + ')')).join('') + '</div>' : '') +
      choice('Não tomei', 'Fica no histórico como dose não realizada.', 'n') + (d.answeredAt ? choice('Limpar', 'Volta a ficar sem resposta.', '') : '') + '</div>' +
      btn('Ver ' + esc(d.med.name), 'pdmCloseModal(\'pdmDoseModal\'); pdmOpenMed(\'' + esc(d.med.id) + '\')');
    el('pdmDoseModal').classList.add('open');
  }
  function snooze(id, min) { return PdmHealth.answerDose(id, 'z', new Date(Date.now() + min * 60000).toISOString()); }
  function pdmAnswerDose(id, act) {
    const ok = typeof act === 'number' ? snooze(id, act) : PdmHealth.answerDose(id, act || null);
    if (!ok) return;
    pdmCloseModal('pdmDoseModal');
    changed();
    if (typeof act === 'number') pdmToast('Adiado por ' + (act === 60 ? '1 hora' : act + ' minutos') + '.');
  }
  // Botões da notificação: chegam do service worker (app aberto) ou pelo
  // endereço (#dose=...&act=...), quando a notificação sobrou e o app fechou.
  function fromNotification(id, act) {
    const d = PdmHealth.getDose(id);
    if (!d) return;
    if (act === 'taken') { if (PdmHealth.answerDose(id, 't')) { changed(); pdmToast(d.med.name + ': marcado como tomado.'); } return; }
    if (act === 'snooze') { if (snooze(id, 15)) { changed(); pdmToast('Adiado por 15 minutos.'); } return; }
    tab = 'lembretes'; day = d.date;
    pdmGoto('saude');
    pdmOpenDose(id);
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'dose') fromNotification(e.data.id, e.data.act); });
  function pdmHealthBoot() {
    const m = /^#dose=([^&]+)&act=(\w+)$/.exec(location.hash);
    if (!m) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    fromNotification(decodeURIComponent(m[1]), m[2]);
  }
  // Voltou pro app: o que era "mais tarde" pode já ter passado da hora.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !window.PdmHealth || document.querySelector('.pdm-modal-bg.open')) return;
    if (document.querySelector('.pdm-view.active [data-row*="|"]')) { pdmRenderHealth(); if (window.pdmRenderHome) pdmRenderHome(); }
  });

  // Home: só o que ainda falta tomar hoje. Vazio, o painel nem aparece.
  function pdmHomeDosesHtml() {
    return PdmHealth.dosesOn(todayISO()).filter((d) => (d.status === 'pendente' && !d.untracked) || d.status === 'adiada').map((d) => doseRowHtml(d)).join('');
  }

  // ---------------------------------------------------------------
  // VISÃO GERAL
  // ---------------------------------------------------------------
  const ADD_EXAM = () => btn('Ler laudo com IA', 'pdmOpenExamImport()', 'pdm-btn') + btn('Digitar resultados', 'pdmOpenExamForm()');
  const ADD_MED = (cls) => btn('Adicionar remédio ou vitamina', 'pdmOpenMedForm()', cls || 'pdm-btn');
  const pctText = (a) => (a.pct == null ? '—' : a.pct + '%');

  function overviewHtml() {
    const meds = PdmHealth.listMeds(), exams = PdmHealth.listExams();
    if (!meds.length && !exams.length && !PdmHealth.listPastMeds().length) {
      return empty('oculos', 'Guarde aqui os resultados dos seus exames e acompanhe remédios, vitaminas e suplementos.', ADD_EXAM() + ADD_MED('pdm-btn-ghost'));
    }
    let html = '';
    const doses = PdmHealth.dosesOn(todayISO()), left = doses.filter((d) => d.status === 'pendente' || d.status === 'adiada').length;
    if (meds.length) html += panel(left || !doses.length ? 'Hoje' : 'Hoje, tudo certo', doses.length ? doses.map((d) => doseRowHtml(d)).join('') : '<p class="pdm-field-hint">Nada com horário marcado pra hoje.</p>');
    const ending = PdmHealth.endingSoon(3);
    if (ending.length) html += panel('Terminando', ending.map((m) => rowHtml('onclick="pdmOpenMed(\'' + esc(m.id) + '\')"', m.name, 'Último dia: ' + esc(formatDateLabel(m.end)), '')).join(''));
    const week = PdmHealth.adherence(7), indicators = PdmHealth.listIndicators();
    html += panel('Resumo', '<div class="pdm-stat-grid">' + statTile(meds.length, 'em uso') + statTile(pctText(week), 'doses tomadas em 7 dias') + statTile(exams.length ? isoToDate(exams[0].date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—', 'último exame') + statTile(indicators.length, 'indicadores') + '</div>');
    const out = indicators.filter((i) => PdmHealth.isOut(i.points[i.points.length - 1].flag));
    if (out.length) html += panel('Fora da referência', '<p class="pdm-field-hint pdm-health-lead">No resultado mais recente de cada indicador.</p>' + out.slice(0, 6).map(indicatorRowHtml).join('') + (out.length > 6 ? btn('Ver os ' + out.length, 'pdmHealthOut(true)') : '') + NOTE);
    if (!exams.length) html += panel('Exames', '<p class="pdm-field-hint pdm-health-lead">Nenhum exame guardado ainda.</p><div class="pdm-health-actions">' + ADD_EXAM() + '</div>');
    if (!meds.length) html += panel('Remédios e vitaminas', '<p class="pdm-field-hint pdm-health-lead">Nada em uso agora.</p>' + ADD_MED());
    return html;
  }

  // ---------------------------------------------------------------
  // EXAMES
  // ---------------------------------------------------------------
  function examsHtml() {
    const exams = PdmHealth.listExams();
    const waiting = examDraft && !examDraft.id && (examDraft.results.length || examDraft.step === 'lendo')
      ? '<div class="pdm-panel pdm-health-waiting"><div class="pdm-eyebrow">' + (examDraft.step === 'lendo' ? 'Lendo o laudo' : 'Falta conferir') + '</div><p>' + (examDraft.step === 'lendo' ? 'Pode demorar um minuto.' : plural(examDraft.results.length, 'resultado ainda não foi salvo.', 'resultados ainda não foram salvos.')) + '</p><div class="pdm-btn-pair">' + btn('Descartar', 'pdmDropExamDraft()') + btn('Continuar', 'pdmResumeExam()', 'pdm-btn') + '</div></div>' : '';
    if (!exams.length) return waiting || empty('oculos', 'Mande o PDF ou a foto do laudo. A IA copia os resultados e você confere antes de salvar.', ADD_EXAM());
    return waiting + '<div class="pdm-panel"><div class="pdm-eyebrow">Novo exame</div><div class="pdm-health-actions">' + ADD_EXAM() + '</div></div>' +
      panel('Histórico', exams.map((e) => {
        const out = e.results.filter((r) => PdmHealth.isOut(PdmHealth.flagOf(r))).length;
        return rowHtml('onclick="pdmOpenExam(\'' + esc(e.id) + '\')"', longDate(e.date), esc([e.lab, plural(e.results.length, 'resultado', 'resultados')].filter(Boolean).join(' · ')) + (out ? '<br><em class="pdm-tag late">' + out + ' fora da referência</em>' : ''), '');
      }).join(''));
  }
  // O resultado anterior do mesmo indicador, em outro exame.
  function previousOf(r, exam, indicators) {
    const it = indicators.find((i) => i.key === PdmHealth.indicatorKey(r));
    const at = it ? it.points.findIndex((p) => p.examId === exam.id && p.r.id === r.id) : -1;
    for (let i = at - 1; i >= 0; i--) if (it.points[i].examId !== exam.id) return { now: it.points[at], before: it.points[i] };
    return null;
  }
  function diffText(a, b, unit) {
    if (a.n == null || b.n == null || a.op || b.op) return '';
    const d = b.n - a.n;
    return Math.abs(d) < 1e-9 ? 'igual' : (d > 0 ? '+' : '−') + fmt(Math.abs(Number(d.toPrecision(6)))) + (unit ? ' ' + unit : '') + (a.n ? ' (' + (d > 0 ? '+' : '−') + Math.abs((d / a.n) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%)' : '');
  }
  const hero = (icon, title, lines, editFn) => '<button type="button" class="pdm-modal-back page" onclick="pdmCloseHealthPage()">' + ICON.back + 'Voltar</button>' +
    '<div class="pdm-panel pdm-proj-hero pdm-health-hero"><div class="pdm-proj-hero-head"><div class="pdm-habit-icon">' + icon + '</div><h2>' + esc(title) + '</h2>' + (editFn ? '<button type="button" class="pdm-head-btn" onclick="' + editFn + '">' + ICON.edit + 'Editar</button>' : '') + '</div>' + lines + '</div>';

  function examHtml(e) {
    const indicators = PdmHealth.listIndicators(), out = e.results.filter((r) => PdmHealth.isOut(PdmHealth.flagOf(r))).length;
    return hero(ICON.exam, longDate(e.date), (e.lab ? '<p class="pdm-health-line">' + esc(e.lab) + '</p>' : '') + (e.notes ? '<p class="pdm-health-line">' + esc(e.notes) + '</p>' : '') +
        '<div class="pdm-stat-grid">' + statTile(e.results.length, e.results.length === 1 ? 'resultado' : 'resultados') + statTile(out, 'fora da referência') + '</div>' + NOTE + btn('Excluir exame', 'pdmDeleteExam(\'' + esc(e.id) + '\')', 'pdm-btn-ghost pdm-ghost-danger'), 'pdmOpenExamForm(\'' + esc(e.id) + '\')') +
      panel('Resultados', e.results.map((r) => {
        const p = previousOf(r, e, indicators), diff = p ? diffText(p.before, p.now, '') : '';
        return rowHtml('data-key="' + esc(PdmHealth.indicatorKey(r)) + '" onclick="pdmOpenIndicator(this.dataset.key)"', r.name,
          [flagHtml(PdmHealth.flagOf(r)), r.ref ? 'Ref.: ' + esc(r.ref) : 'Sem referência no laudo', p ? 'Antes: ' + esc(p.before.r.value) + ' em ' + esc(longDate(p.before.date)) + (diff ? ' · ' + esc(diff) : '') : ''].filter(Boolean).join('<br>'), r.value, r.unit);
      }).join(''));
  }

  // ---------------------------------------------------------------
  // INDICADORES
  // ---------------------------------------------------------------
  function indicatorRowHtml(it) {
    const last = it.points[it.points.length - 1];
    return rowHtml('data-key="' + esc(it.key) + '" data-name="' + esc(it.name) + '" onclick="pdmOpenIndicator(this.dataset.key)"', it.name,
      flagHtml(last.flag) + (last.flag ? '<br>' : '') + esc(longDate(last.date)) + ' · ' + plural(it.points.length, 'resultado', 'resultados'), last.r.value, it.unit);
  }
  function indicatorsHtml() {
    const all = PdmHealth.listIndicators();
    if (!all.length) return empty('estudo', 'Os indicadores aparecem aqui sozinhos, a partir dos exames que você salvar.', ADD_EXAM());
    const out = all.filter((i) => PdmHealth.isOut(i.points[i.points.length - 1].flag)), list = onlyOut ? out : all;
    return '<div class="pdm-panel"><div class="pdm-eyebrow">Indicadores</div><input class="pdm-input" id="pdmIndicatorSearch" type="search" placeholder="Procurar: glicose, TSH..." aria-label="Procurar indicador" oninput="pdmFilterIndicators()">' +
      '<div class="pdm-health-filter">' + buildSegmented([['todos', 'Todos ' + all.length], ['fora', 'Fora da referência ' + out.length]], onlyOut ? 'fora' : 'todos', 'pdmHealthFilter') + '</div>' + NOTE + '</div>' +
      '<div class="pdm-panel" id="pdmIndicatorList">' + (list.length ? list.map(indicatorRowHtml).join('') : '<p class="pdm-field-hint">Nenhum resultado recente fora da referência.</p>') + '<p class="pdm-field-hint" id="pdmIndicatorNone" hidden>Nenhum indicador com esse nome.</p></div>';
  }
  const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function pdmFilterIndicators() {
    const q = plain(val('pdmIndicatorSearch')); let shown = 0;
    document.querySelectorAll('#pdmIndicatorList [data-name]').forEach((row) => { const on = plain(row.dataset.name).indexOf(q) !== -1; row.hidden = !on; if (on) shown++; });
    el('pdmIndicatorNone').hidden = !!shown || !q;
  }
  function compareHtml(pts) {
    const [a, b] = compare.map((i) => pts[i]), opt = (sel) => pts.map((p, i) => '<option value="' + i + '"' + (i === sel ? ' selected' : '') + '>' + isoToDate(p.date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) + '</option>').join('');
    const col = (p, k, label) => '<div><label for="pdmCmp' + k + '">' + label + '</label><select class="pdm-select" id="pdmCmp' + k + '" onchange="pdmCompareAt(' + k + ', this.value)">' + opt(compare[k]) + '</select><b' + (p.r.value.length > 7 ? ' class="long"' : '') + '>' + esc(p.r.value) + '</b>' + (flagHtml(p.flag) || '') + '<small>' + (p.r.ref ? 'Ref.: ' + esc(p.r.ref) : 'Sem referência') + '</small></div>';
    const d = diffText(a, b, a.r.unit);
    return '<div class="pdm-compare">' + col(a, 0, 'De') + col(b, 1, 'Para') + '</div><p class="pdm-diet-budget" aria-live="polite">' + (d === 'igual' ? 'O valor é o mesmo.' : d ? 'Diferença: <b>' + esc(d) + '</b>' : 'Não dá pra calcular a diferença entre esses dois resultados.') + '</p>';
  }
  function indicatorHtml(it) {
    const pts = it.points, last = pts[pts.length - 1], nums = pts.filter((p) => p.n != null);
    const refs = new Set(pts.filter((p) => p.r.lo != null || p.r.hi != null).map((p) => p.r.lo + '|' + p.r.hi));
    let html = hero(ICON.chart, it.name, '<div class="pdm-health-big"><b' + (last.r.value.length > 7 ? ' class="long"' : '') + '>' + esc(last.r.value) + '</b><span>' + esc(it.unit) + '</span></div>' +
      '<p class="pdm-health-line">' + flagHtml(last.flag) + '</p><p class="pdm-health-line">' + esc(longDate(last.date) + (last.lab ? ' · ' + last.lab : '')) + '</p>' + (last.r.ref ? '<p class="pdm-health-line">Referência do laudo: ' + esc(last.r.ref) + '</p>' : '') + NOTE, 'pdmOpenIndicatorRename()');
    html += panel('Evolução', nums.length ? '<div id="pdmIndicatorPlot"></div>' + (nums.length === 1 ? '<p class="pdm-field-hint">Com o próximo exame a linha começa a aparecer.</p>' : '') +
      (refs.size ? '<p class="pdm-field-hint">Faixa pintada: referência do último laudo' + (refs.size > 1 ? ', que mudou entre os exames. Cada ponto é comparado com a do próprio laudo.' : '.') + (nums.some((p) => PdmHealth.isOut(p.flag)) ? ' Losango: fora da referência.' : '') + '</p>' : '')
      : '<p class="pdm-field-hint">Este resultado não é um número, então não tem gráfico. O histórico está na lista.</p>');
    if (pts.length > 1) {
      if (!compare || compare.some((i) => i >= pts.length)) compare = [pts.length - 2, pts.length - 1];
      html += panel('Comparar datas', compareHtml(pts));
    }
    return html + panel('Resultados', pts.slice().reverse().map((p) => rowHtml('onclick="pdmOpenExam(\'' + esc(p.examId) + '\')"', longDate(p.date), [flagHtml(p.flag), esc(p.lab), p.r.ref ? 'Ref.: ' + esc(p.r.ref) : ''].filter(Boolean).join('<br>'), p.r.value, p.r.unit)).join(''));
  }
  function drawIndicatorChart(it) {
    const nums = it.points.filter((p) => p.n != null), withRef = nums.filter((p) => p.r.lo != null || p.r.hi != null).pop();
    if (!nums.length) return;
    pdmLineChart(el('pdmIndicatorPlot'), nums.map((p) => ({ date: p.date, value: p.n, text: p.r.value, hollow: !!p.op, alert: PdmHealth.isOut(p.flag), note: p.lab })), { unit: it.unit, name: it.name, band: withRef ? { lo: withRef.r.lo, hi: withRef.r.hi } : null });
  }

  // ---------------------------------------------------------------
  // REMÉDIOS, VITAMINAS E SUPLEMENTOS
  // ---------------------------------------------------------------
  function scheduleText(m) {
    const s = PdmHealth.currentSchedule(m);
    if (s.type === 'sos') return 'Quando precisar';
    const when = s.type === 'weekly' ? s.days.map((d) => WEEKDAY_LABELS[d].slice(0, 3)).join(', ') : s.type === 'interval' ? 'A cada ' + s.every + ' dias' : 'Todo dia';
    return when + ' às ' + s.times.join(', ').replace(/, ([^,]*)$/, ' e $1');
  }
  function periodText(m) {
    const last = PdmHealth.lastDay(m);
    return m.start > todayISO() ? 'Começa em ' + longDate(m.start) : 'Desde ' + longDate(m.start) + (last ? (PdmHealth.isCurrent(m) ? ', até ' : ' a ') + longDate(last) : '');
  }
  const medRowHtml = (m) => rowHtml('onclick="pdmOpenMed(\'' + esc(m.id) + '\')"', m.name + (m.dose ? ' ' + m.dose : ''), esc(catName(m)) + ' · ' + esc(PdmHealth.isCurrent(m) ? scheduleText(m) : periodText(m)) + (PdmHealth.isCurrent(m) && (m.end || m.start > todayISO()) ? '<br>' + esc(periodText(m)) : ''), '');
  function medsHtml() {
    const now = PdmHealth.listMeds(), past = PdmHealth.listPastMeds();
    if (!now.length && !past.length) return empty('relogio', 'Cadastre o que você toma e em que horário. O app lembra, e você confirma cada dose.', ADD_MED());
    return panel('Em uso', (now.length ? now.map(medRowHtml).join('') : '<p class="pdm-field-hint pdm-health-lead">Nada em uso agora.</p>') + ADD_MED('pdm-btn pdm-weight-add')) + (past.length ? panel('Já usados', past.map(medRowHtml).join('')) : '');
  }
  function medHtml(m) {
    const current = PdmHealth.isCurrent(m), sos = PdmHealth.isSos(m), id = esc(m.id), month = PdmHealth.adherence(30, m.id), days = Math.min(400, Math.max(1, daysBetween(dateToISO(new Date(m.createdAt)), todayISO()) + 1));
    const all = PdmHealth.adherence(days, m.id), history = PdmHealth.doseHistory(m.id, doseDays);
    const line = (k, v) => (v ? '<p class="pdm-health-line"><small>' + k + '</small>' + esc(v) + '</p>' : '');
    let html = hero(ICON.pill, m.name, line('Categoria', catName(m)) + line('Dosagem', m.dose) + line('Quantidade', m.amount) + line('Frequência', scheduleText(m)) + line('Período', periodText(m)) + line('Observações', m.notes) +
      '<div class="pdm-health-actions">' + (current && sos ? btn('Registrar uso agora', 'pdmLogUse(\'' + id + '\')', 'pdm-btn') : '') +
      (current ? btn('Encerrar uso', 'pdmEndMed(\'' + id + '\')') : btn('Usar de novo', 'pdmOpenMedForm(\'' + id + '\', true)', 'pdm-btn')) + btn('Excluir', 'pdmDeleteMed(\'' + id + '\')', 'pdm-btn-ghost pdm-ghost-danger') + '</div>', 'pdmOpenMedForm(\'' + id + '\')');
    if (!sos) {
      html += panel('Adesão', '<div class="pdm-stat-grid">' + statTile(pctText(month), 'em 30 dias') + statTile(pctText(all), 'desde o cadastro') + statTile(all.taken, all.taken === 1 ? 'dose tomada' : 'doses tomadas') + statTile(all.skipped + all.missed, 'não tomadas ou sem registro') + '</div>');
    }
    if (current && !sos) html += panel('Google Agenda', calendarHtml(m));
    return html + panel('Histórico', (history.length ? history.map((d, i) => (i && history[i - 1].date === d.date ? '' : '<div class="pdm-dose-day">' + esc(formatDateLabel(d.date)) + '</div>') + doseRowHtml(d)).join('') : '<p class="pdm-field-hint">Nenhuma dose registrada nesse período.</p>') +
      (days > doseDays ? btn('Ver mais dias', 'pdmMoreDoses()') : ''));
  }
  function calendarHtml(m) {
    const id = esc(m.id), on = window.PdmGCal && PdmGCal.isConfigured();
    if (PdmNative.active) return '<p class="pdm-field-hint pdm-health-lead">O app já avisa neste celular. Pra ver os horários também na sua agenda, crie o evento: ele abre pronto, é só salvar.</p><div class="pdm-health-actions">' + calendarButtons(m) + '</div>';
    if (on) return '<p class="pdm-field-hint pdm-health-lead">' + (m.gcal && m.gcal.length ? 'Já está na sua agenda, que avisa mesmo com o app fechado.' : 'A agenda avisa mesmo com o app fechado. O nome do remédio vai aparecer nela.') + '</p>' + btn(ICON.calendar + (m.gcal && m.gcal.length ? 'Enviar de novo' : 'Pôr na agenda'), 'pdmMedToCalendar(\'' + id + '\')', 'pdm-head-btn');
    return '<p class="pdm-field-hint pdm-health-lead">Pra ser avisado com o app fechado, crie o lembrete na sua agenda. Abre o evento pronto, é só salvar. O aviso usa o tempo padrão da agenda, que você pode mudar lá.</p><div class="pdm-health-actions">' +
      calendarButtons(m) + '</div>';
  }
  const calendarButtons = (m) => PdmHealth.calendarEvents(m).map((ev, i) => btn(ICON.calendar + 'Pôr ' + ev.time + ' na agenda', 'pdmMedToCalendar(\'' + esc(m.id) + '\', ' + i + ')', 'pdm-head-btn')).join('');
  function calendarLink(ev) {
    const start = isoToDate(ev.date), p = ev.time.split(':'), stamp = (d) => dateToISO(d).replace(/-/g, '') + 'T' + d.toTimeString().slice(0, 8).replace(/:/g, '');
    start.setHours(Number(p[0]), Number(p[1]), 0, 0);
    return 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: ev.name, dates: stamp(start) + '/' + stamp(new Date(start.getTime() + 15 * 60000)), details: ev.notes || '', recur: ev.rrule, ctz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  }
  async function pdmMedToCalendar(id, index) {
    const m = PdmHealth.getMed(id);
    if (index != null) { window.open(calendarLink(PdmHealth.calendarEvents(m)[index]), '_blank', 'noopener'); return; }
    pdmToast('Enviando pro Google Agenda...');
    await syncCalendar(m, 'Na sua agenda do Google.');
  }
  // Troca os eventos antigos pelos horários atuais (nenhum, se foi encerrado).
  // Os novos entram antes de os antigos saírem: uma falha no meio sobra aviso,
  // nunca falta.
  async function syncCalendar(m, okText) {
    const old = m.gcal || [], created = [];
    try {
      if (PdmHealth.isCurrent(m)) for (const ev of PdmHealth.calendarEvents(m)) created.push(await PdmGCal.pushRecurring(ev));
      PdmHealth.patchMed(m.id, { gcal: created.concat(old) });
      for (const ev of old) await PdmGCal.deleteEvent(ev);
      if (PdmHealth.getMed(m.id)) PdmHealth.patchMed(m.id, { gcal: created });
      pdmToast(okText);
    } catch (e) {
      if (PdmHealth.getMed(m.id)) PdmHealth.patchMed(m.id, { gcal: created.concat(old) });
      pdmToast('Não deu pra atualizar o Google Agenda agora. No app está tudo salvo.');
    }
    pdmRenderHealth();
  }
  const inCalendar = (m) => !!(m && m.gcal && m.gcal.length && window.PdmGCal && PdmGCal.isConfigured());

  function pdmLogUse(id) { if (PdmHealth.logUse(id)) { changed(); pdmToast('Uso registrado.'); } }
  function pdmEndMed(id) {
    const m = PdmHealth.getMed(id);
    pdmConfirmGeneric('Encerrar uso', m.name + ' vai pra "Já usados" e para de gerar lembretes. O histórico continua guardado.', () => {
      if (!PdmHealth.endMed(id)) return;
      changed();
      pdmToast('Uso encerrado.', 'Desfazer', () => { PdmHealth.reopenMed(id); changed(); if (inCalendar(m)) syncCalendar(PdmHealth.getMed(id), 'De volta na agenda do Google.'); });
      if (inCalendar(m)) syncCalendar(PdmHealth.getMed(id), 'Uso encerrado e tirado da agenda do Google.');
    });
  }
  function pdmDeleteMed(id) {
    const m = PdmHealth.getMed(id), n = PdmHealth.adherence(400, id).total;
    pdmConfirmGeneric('Excluir ' + m.name, 'Some o cadastro e todo o histórico de doses' + (n ? ' (' + n + ')' : '') + '. Se você só parou de usar, prefira "Encerrar uso", que guarda o histórico.', async () => {
      if (!PdmHealth.removeMed(id)) return;
      leavePage();
      changed();
      pdmToast('Excluído.');
      if (inCalendar(m)) { try { for (const ev of m.gcal) await PdmGCal.deleteEvent(ev); } catch (e) { pdmToast('Excluído aqui, mas o aviso ficou no Google Agenda. Apague por lá.'); } }
    });
  }

  // ---------------------------------------------------------------
  // LEMBRETES
  // ---------------------------------------------------------------
  function noticeHtml() {
    if (PdmNative.active) return PdmNative.notificationsOn() ? '<p class="pdm-diet-budget"><b>Avisos ligados neste celular.</b> Eles tocam mesmo com o app fechado.</p><p class="pdm-field-hint">Abra o app pelo menos a cada duas semanas: é nele que os próximos horários são calculados.</p>'
      : '<p class="pdm-diet-budget">Ligue os avisos pra ser lembrado na hora, mesmo com o app fechado.</p>' + btn('Ligar avisos', 'pdmEnableNotices()', 'pdm-btn');
    const state = 'Notification' in window ? Notification.permission : 'unsupported';
    const text = state === 'granted' ? '<b>Avisos ligados neste aparelho.</b> Eles tocam enquanto o app estiver aberto.'
      : state === 'default' ? 'Ligue os avisos pra ser lembrado na hora, enquanto o app estiver aberto.'
      : state === 'denied' ? '<b>Os avisos estão bloqueados.</b> Libere as notificações deste app nas configurações do navegador ou do celular.'
      : 'Este navegador não mostra notificações.';
    return '<p class="pdm-diet-budget">' + text + '</p>' + (state === 'default' ? btn('Ligar avisos', 'pdmEnableNotices()', 'pdm-btn') : '') +
      '<p class="pdm-field-hint">Com o app fechado ele não consegue avisar. Pra isso, abra o remédio e ponha os horários no Google Agenda.</p>';
  }
  function remindersHtml() {
    const meds = PdmHealth.listMeds();
    if (!meds.length && !PdmHealth.listPastMeds().length) return empty('relogio', 'Os lembretes nascem dos horários que você cadastra em cada remédio ou vitamina.', ADD_MED());
    const today = todayISO(), d = day || today, doses = PdmHealth.dosesOn(d);
    const nav = '<div class="pdm-agenda-nav"><button type="button" class="pdm-agenda-nav-btn" onclick="pdmHealthDay(-1)" aria-label="Dia anterior">' + ICON.prev + '</button><button type="button" class="pdm-agenda-date' + (d === today ? ' is-today' : '') + '" onclick="pdmHealthDay(0)">' + esc(formatDateLabel(d)) + '<span>' + isoToDate(d).toLocaleDateString('pt-BR') + '</span></button><button type="button" class="pdm-agenda-nav-btn" onclick="pdmHealthDay(1)" aria-label="Próximo dia">' + ICON.next + '</button></div>';
    const a7 = PdmHealth.adherence(7), a30 = PdmHealth.adherence(30), off = meds.filter((m) => !m.remind && !PdmHealth.isSos(m));
    return '<div class="pdm-panel">' + nav + (doses.length ? doses.map((x) => doseRowHtml(x, { noCheck: d > today })).join('') : '<p class="pdm-field-hint">Nada com horário marcado nesse dia.</p>') + '</div>' +
      panel('Avisos', noticeHtml() + (off.length ? '<p class="pdm-field-hint">Sem aviso: ' + esc(off.map((m) => m.name).join(', ')) + '.</p>' : '')) +
      panel('Adesão', '<div class="pdm-stat-grid">' + statTile(pctText(a7), 'em 7 dias') + statTile(pctText(a30), 'em 30 dias') + statTile(a30.skipped, 'marcadas como não tomei') + statTile(a30.missed, 'sem registro') + '</div><p class="pdm-field-hint">Esqueceu de marcar? Volte ao dia e toque na dose.</p>');
  }
  async function pdmEnableNotices() { await PdmReminders.askPermission(); PdmReminders.scheduleTodayReminders(); pdmRenderHealth(); }

  // ---------------------------------------------------------------
  // TELA
  // ---------------------------------------------------------------
  const MAIN = { geral: overviewHtml, exames: examsHtml, indicadores: indicatorsHtml, remedios: medsHtml, lembretes: remindersHtml };
  function pdmRenderHealth() {
    const root = el('pdmHealthRoot');
    if (!root || !window.PdmHealth || !root.closest('.pdm-view').classList.contains('active')) return;
    let item = null;
    if (page) {
      item = page.kind === 'exame' ? PdmHealth.getExam(page.id) : page.kind === 'remedio' ? PdmHealth.getMed(page.id) : PdmHealth.getIndicator(page.id);
      if (!item) leavePage();
    }
    el('pdmBodyTabsSaude').style.display = el('pdmHealthTabs').style.display = page ? 'none' : '';
    if (page) root.innerHTML = page.kind === 'exame' ? examHtml(item) : page.kind === 'remedio' ? medHtml(item) : indicatorHtml(item);
    else {
      const search = val('pdmIndicatorSearch');
      el('pdmHealthTabs').innerHTML = buildSegmented(TABS, tab, 'pdmHealthTab');
      root.innerHTML = MAIN[tab]();
      if (search && el('pdmIndicatorSearch')) { el('pdmIndicatorSearch').value = search; pdmFilterIndicators(); }
    }
    if (page && page.kind === 'indicador') drawIndicatorChart(item);
  }
  function leavePage() { page = null; pdmNavSetSubpage(null); }
  // Volta pra página anterior (exame → indicador → exame), como o botão do celular.
  let trail = [];
  function openPage(kind, id) {
    if (!el('pdmHealthRoot').closest('.pdm-view').classList.contains('active')) pdmGoto('saude');
    if (page) trail.push(page); else trail = [];
    showPage({ kind, id });
  }
  function showPage(next) {
    page = next; compare = null; doseDays = 14;
    pdmNavSetSubpage(pdmCloseHealthPage);
    pdmRenderHealth();
  }
  function pdmCloseHealthPage() {
    const back = trail.pop();
    if (back) { showPage(back); return; }
    leavePage();
    pdmRenderHealth();
    window.scrollTo(0, 0);
  }
  function pdmEnterHealth() { page = null; trail = []; day = null; pdmRenderHealth(); }

  // ---------------------------------------------------------------
  // FORMULÁRIO DE EXAME: arquivo → leitura → conferência
  // ---------------------------------------------------------------
  // Nada é gravado até a pessoa tocar em salvar. Fechar no meio guarda o
  // rascunho na memória (a aba Exames oferece continuar).
  let examDraft = null; // { id, step, date, lab, notes, results, files, error, open }
  const MODAL = 'pdmExamModal';
  function pdmOpenExamImport() { if (keepDraft()) return; examDraft = { step: 'arquivo', date: '', lab: '', notes: '', results: [], files: [] }; openExamModal(); }
  function pdmOpenExamForm(id) {
    if (!id && keepDraft()) return;
    const e = id ? PdmHealth.getExam(id) : null;
    examDraft = { id: id || null, step: 'conferir', manual: true, date: e ? e.date : todayISO(), lab: e ? e.lab : '', notes: e ? e.notes : '', results: e ? e.results.map((r) => Object.assign({}, r)) : [{ name: '', value: '', unit: '', ref: '', lo: null, hi: null }], open: e ? -1 : 0 };
    openExamModal();
  }
  // Há uma leitura esperando conferência: abrir outra por cima a perderia.
  function keepDraft() {
    if (!examDraft || examDraft.id || (examDraft.step !== 'lendo' && !examDraft.results.some((r) => r.name))) return false;
    pdmResumeExam();
    pdmToast('Termine ou descarte esta leitura antes de começar outra.');
    return true;
  }
  function openExamModal() { drawExam(); el(MODAL).classList.add('open'); el('pdmExamBody').scrollTop = 0; }
  const pdmResumeExam = () => openExamModal();
  function pdmDropExamDraft() { examDraft = null; pdmCloseModal(MODAL); pdmRenderHealth(); }
  function pdmCancelExam() {
    if (examDraft && (examDraft.id || (examDraft.step !== 'lendo' && !examDraft.results.some((r) => r.name)))) examDraft = null;
    pdmCloseModal(MODAL);
    pdmRenderHealth();
  }

  const EXAM_ERRORS = [
    [/no-results/, 'Não achei resultados de exame nesse arquivo. Confira se é o laudo certo e se a foto está nítida.'],
    [/file-too-big/, 'O arquivo é grande demais (máximo de 14 MB). Tente um PDF menor ou menos fotos.'],
    [/file-type/, 'Use um PDF ou uma foto.'], [/file-unreadable/, 'Não consegui abrir esse arquivo. Tente uma foto ou outro PDF.'],
    [/gemini-api-429/, 'A IA atingiu o limite gratuito por agora. Tente daqui a pouco ou digite os resultados.'],
    [/gemini-api-400/, 'A IA não conseguiu abrir o arquivo ou recusou a sua chave. Se o PDF tem senha, mande uma foto ou um print dele.'],
    [/gemini-api-40[13]/, 'A IA recusou a sua chave. Confira em "Trocar chave da IA".'],
    [/gemini-api-5/, 'A IA está sobrecarregada agora. Tente de novo em instantes.'],
  ];
  function examError(detail) {
    const known = EXAM_ERRORS.find(([re]) => re.test(detail));
    if (known) return known[1];
    return !navigator.onLine || /Failed to fetch|NetworkError/i.test(detail) ? 'Sem internet pra falar com a IA. Dá pra digitar os resultados.' : 'A IA não conseguiu ler agora. Tente de novo ou digite os resultados.';
  }
  function fileStepHtml() {
    const d = examDraft, keyBtn = PdmDietAI.isConfigured() ? '' : '<p class="pdm-diet-budget">Falta configurar a chave da IA, a mesma da Dieta.</p>';
    return '<input type="file" class="pdm-file-input" id="pdmExamFile" accept="application/pdf,image/*" multiple onchange="pdmPickExamFile(event)">' +
      '<button type="button" class="pdm-choice" onclick="document.getElementById(\'pdmExamFile\').click()"><b>' + (d.files.length ? 'Trocar arquivo' : 'Escolher PDF ou foto') + '</b><span>' + (d.files.length ? esc(d.files.map((f) => f.name).join(', ')) : 'Laudo em várias páginas de papel? Dá pra escolher mais de uma foto.') + '</span></button>' +
      (d.error ? '<p class="pdm-diet-write-error" role="alert">' + esc(examError(d.error)) + '</p>' + (/gemini-api-40/.test(d.error) ? btn('Trocar chave da IA', 'pdmOpenGeminiConfigModal()') : '') : '') + keyBtn +
      '<div class="pdm-health-privacy"><b>Antes de enviar</b><p>O arquivo vai pro Google (Gemini), que lê e devolve os resultados. Com chave gratuita, os termos dizem que o Google pode usar o conteúdo pra melhorar os produtos dele, com revisão por pessoas, e pedem pra não mandar informação sensível.</p><p>Se preferir, cubra nome e CPF na foto, ou digite os resultados sem usar a IA.</p></div>' +
      '<p class="pdm-field-hint">O app não guarda o arquivo: depois da leitura ficam só os resultados que você conferir.</p>' + btn('Digitar sem IA', 'pdmExamManual()');
  }
  const limitText = (v) => (v == null ? '' : String(v).replace('.', ','));
  function resultRowHtml(r, i) {
    const open = examDraft.open === i, f = (k, label, attrs) => '<div class="pdm-field"><label for="er' + k + i + '">' + label + '</label><input class="pdm-input" id="er' + k + i + '" value="' + esc(k === 'lo' || k === 'hi' ? limitText(r[k]) : r[k]) + '" oninput="pdmExamInput(' + i + ', \'' + k + '\', this.value)" ' + (attrs || '') + '></div>';
    const bad = !r.name.trim() || !String(r.value).trim();
    const noLimits = r.ref && /\d/.test(r.ref) && r.lo == null && r.hi == null;
    if (!open) {
      return rowHtml('onclick="pdmExamOpenRow(' + i + ')"', r.name || 'Sem nome', [bad ? '<em class="pdm-tag late">Falta preencher</em>' : flagHtml(PdmHealth.flagOf(r)), r.ref ? 'Ref.: ' + esc(r.ref) : 'Sem referência', noLimits ? 'Mais de uma faixa: toque pra informar a sua' : ''].filter(Boolean).join('<br>'), r.value || '?', r.unit);
    }
    return '<div class="pdm-exam-edit">' + f('name', 'Exame', 'list="pdmExamNames" autocomplete="off" onchange="pdmExamSuggest(' + i + ')"') + '<div class="pdm-field-row">' + f('value', 'Resultado') + f('unit', 'Unidade') + '</div>' + f('ref', 'Referência, como no laudo') +
      '<div class="pdm-field-row">' + f('lo', 'Mínimo', 'inputmode="decimal"') + f('hi', 'Máximo', 'inputmode="decimal"') + '</div><p class="pdm-field-hint">' + (noLimits ? 'A referência tem mais de uma faixa. Preencha o mínimo e o máximo que valem pra você, ou deixe vazio pra não comparar.' : 'Mínimo e máximo servem pra marcar o que está fora. Pode ficar só um, ou nenhum.') + '</p>' +
      '<div class="pdm-btn-pair">' + btn('Remover', 'pdmExamRemoveRow(' + i + ')', 'pdm-btn-ghost pdm-ghost-danger') + btn('Pronto', 'pdmExamOpenRow(-1)') + '</div></div>';
  }
  function reviewStepHtml() {
    const d = examDraft;
    return (d.manual ? '' : '<p class="pdm-diet-budget"><b>Confira com o laudo.</b> A IA pode errar número, vírgula ou unidade. Toque numa linha pra corrigir.</p>') +
      '<div class="pdm-field-row">' + field('Data da coleta', '<input class="pdm-input" type="date" id="erDate" max="' + todayISO() + '" value="' + esc(d.date) + '" onchange="pdmExamMeta()">' + (d.date ? '' : '<p class="pdm-field-hint">Não achei no laudo. Preencha.</p>')) + field('Laboratório', '<input class="pdm-input" id="erLab" value="' + esc(d.lab) + '" oninput="pdmExamMeta()">') + '</div>' +
      '<datalist id="pdmExamNames">' + PdmHealth.listIndicators().map((i) => '<option value="' + esc(i.name) + '">').join('') + '</datalist>' +
      '<div class="pdm-eyebrow">' + plural(d.results.length, 'resultado', 'resultados') + '</div>' + d.results.map(resultRowHtml).join('') + btn('Adicionar resultado', 'pdmExamAddRow()') +
      '<div class="pdm-exam-notes">' + field('Observações', '<textarea class="pdm-textarea" id="erNotes" oninput="pdmExamMeta()" placeholder="Opcional">' + esc(d.notes) + '</textarea>') + '</div>';
  }
  function drawExam() {
    const d = examDraft, ok = el('pdmExamOk');
    el('pdmExamTitle').textContent = d.id ? 'Editar exame' : d.step === 'conferir' ? (d.manual ? 'Novo exame' : 'Conferir resultados') : 'Ler laudo com IA';
    el('pdmExamBody').innerHTML = d.step === 'lendo' ? '<div class="pdm-empty-state" role="status">' + pdmArtHtml('empty', 'estudo') + '<div>Lendo o laudo. Pode levar até um minuto.</div></div>' : d.step === 'arquivo' ? fileStepHtml() : reviewStepHtml();
    el('pdmExamClose').textContent = d.id || d.step === 'arquivo' ? 'Cancelar' : 'Fechar';
    ok.style.display = d.step === 'lendo' ? 'none' : '';
    ok.disabled = d.step === 'arquivo' && PdmDietAI.isConfigured() && !d.files.length;
    ok.textContent = d.step === 'arquivo' ? (PdmDietAI.isConfigured() ? 'Enviar e ler' : 'Configurar IA') : d.id || d.manual ? 'Salvar' : 'Conferi, salvar';
  }
  function redrawExam() { const top = el('pdmExamBody').scrollTop; drawExam(); el('pdmExamBody').scrollTop = top; }
  // A chave da IA acabou de ser salva por cima desta tela (js/diet-ui.js).
  function pdmExamKeyChanged() { if (examDraft && examDraft.step === 'arquivo' && el(MODAL).classList.contains('open')) { examDraft.error = null; drawExam(); } }
  function pdmPickExamFile(event) { const files = Array.from(event.target.files || []); if (!files.length) return; examDraft.files = files; examDraft.error = null; drawExam(); }
  function pdmExamManual() { examDraft = null; pdmOpenExamForm(); }
  function pdmExamMeta() { examDraft.date = val('erDate'); examDraft.lab = val('erLab'); examDraft.notes = val('erNotes'); }
  function pdmExamInput(i, k, v) {
    const r = examDraft.results[i];
    if (k === 'lo' || k === 'hi') { const n = PdmHealth.parseValue(v); r[k] = n ? n.n : null; return; }
    r[k] = v;
    if (k === 'ref') { Object.assign(r, PdmHealth.parseRef(v)); el('erlo' + i).value = limitText(r.lo); el('erhi' + i).value = limitText(r.hi); }
  }
  // Digitou um exame que já existe: a unidade de sempre entra sozinha.
  function pdmExamSuggest(i) {
    const r = examDraft.results[i], known = PdmHealth.listIndicators().find((x) => plain(x.name) === plain(r.name.trim()));
    if (known && !r.unit) { r.unit = known.unit; el('erunit' + i).value = known.unit; }
  }
  function pdmExamOpenRow(i) { examDraft.open = i; redrawExam(); if (i >= 0) el('er' + (examDraft.results[i].name ? 'value' : 'name') + i).focus({ preventScroll: true }); }
  function pdmExamAddRow() { examDraft.results.push({ name: '', value: '', unit: '', ref: '', lo: null, hi: null }); pdmExamOpenRow(examDraft.results.length - 1); el('ername' + examDraft.open).closest('.pdm-exam-edit').scrollIntoView({ block: 'center' }); }
  function pdmExamRemoveRow(i) { examDraft.results.splice(i, 1); examDraft.open = -1; redrawExam(); }

  async function readDraft() {
    const mine = examDraft;
    mine.step = 'lendo'; mine.error = null; drawExam();
    try {
      const out = await PdmHealthAI.readExam(mine.files);
      Object.assign(mine, out, { step: 'conferir', open: -1, files: [] }); // o arquivo some daqui
    } catch (e) { mine.step = 'arquivo'; mine.error = String((e && e.message) || e); }
    if (examDraft !== mine) return; // descartado enquanto lia
    if (el(MODAL).classList.contains('open')) { drawExam(); el('pdmExamBody').scrollTop = 0; return; }
    pdmRenderHealth();
    if (mine.step === 'conferir') pdmToast('Laudo lido. Falta você conferir.', 'Conferir', pdmResumeExam);
    else pdmToast('Não deu pra ler o laudo.', 'Ver', pdmResumeExam);
  }
  function pdmSubmitExam() {
    const d = examDraft;
    if (d.step === 'arquivo') { if (!PdmDietAI.isConfigured()) pdmOpenGeminiConfigModal(); else readDraft(); return; }
    pdmExamMeta();
    d.results = d.results.filter((r) => r.name.trim() || String(r.value).trim());
    if (!d.date || d.date > todayISO()) { redrawExam(); pdmToast('Informe a data da coleta, até hoje.'); el('erDate').focus(); return; }
    if (!d.results.length) { redrawExam(); pdmToast('Adicione pelo menos um resultado.'); return; }
    const bad = d.results.findIndex((r) => !r.name.trim() || !String(r.value).trim());
    if (bad !== -1) { pdmExamOpenRow(bad); pdmToast('Falta o nome ou o resultado deste exame.'); return; }
    const same = PdmHealth.sameExam(d.date, d.lab, d.id);
    if (same) { pdmConfirmGeneric('Esse exame já existe?', 'Você já tem um exame de ' + longDate(d.date) + (d.lab ? ' (' + d.lab + ')' : '') + ', com ' + plural(same.results.length, 'resultado', 'resultados') + '. Salvar este também?', commitExam); return; }
    commitExam();
  }
  function commitExam() {
    const isNew = !examDraft.id, saved = PdmHealth.saveExam(examDraft);
    if (!saved) return;
    examDraft = null;
    pdmCloseModal(MODAL);
    if (isNew) { page = null; tab = 'exames'; openPage('exame', saved.id); }
    window.pdmRenderAll();
    pdmToast('Exame salvo.');
  }
  function pdmDeleteExam(id) {
    const e = PdmHealth.getExam(id);
    pdmConfirmGeneric('Excluir exame', (e.results.length === 1 ? 'Some 1 resultado' : 'Somem ' + e.results.length + ' resultados') + ' de ' + longDate(e.date) + ', inclusive dos gráficos.', () => {
      if (!PdmHealth.removeExam(id)) return;
      trail = trail.filter((p) => p.id !== id);
      pdmCloseHealthPage();
      window.pdmRenderAll();
      pdmToast('Exame excluído.');
    });
  }

  // Nome do indicador
  function pdmOpenIndicatorRename() {
    const it = PdmHealth.getIndicator(page.id), unit = it.key.split('|').pop();
    el('pdmIndicatorName').value = it.name;
    el('pdmIndicatorNames').innerHTML = PdmHealth.listIndicators().filter((x) => x.key !== it.key && x.key.split('|').pop() === unit).map((x) => '<option value="' + esc(x.name) + '">').join('');
    el('pdmIndicatorModal').classList.add('open');
  }
  function pdmSubmitIndicatorRename() {
    const it = PdmHealth.getIndicator(page.id), name = val('pdmIndicatorName');
    if (!name) { pdmToast('Escreva um nome.'); return; }
    const key = PdmHealth.indicatorKey({ name, unit: it.unit }), other = key !== it.key ? PdmHealth.getIndicator(key) : null;
    const go = () => {
      const next = PdmHealth.renameIndicator(it.key, name);
      if (!next) return;
      pdmCloseModal('pdmIndicatorModal');
      trail.forEach((p) => { if (p.id === it.key) p.id = next; });
      page.id = next; compare = null;
      window.pdmRenderAll();
      pdmToast(other ? 'Indicadores juntos.' : 'Nome alterado.');
    };
    if (other) pdmConfirmGeneric('Juntar indicadores', 'Já existe "' + other.name + '" com a mesma unidade. O histórico de "' + it.name + '" passa a fazer parte dele, e isso não se separa depois.', go);
    else go();
  }

  // ---------------------------------------------------------------
  // FORMULÁRIO DE REMÉDIO
  // ---------------------------------------------------------------
  const FREQS = [['daily', 'Todo dia'], ['weekly', 'Dias da semana'], ['interval', 'A cada X dias'], ['sos', 'Quando precisar']];
  let medDraft = null;
  // again: começa um período novo com os mesmos dados, sem mexer no antigo.
  function pdmOpenMedForm(id, again) {
    const m = id ? PdmHealth.getMed(id) : null, s = m ? PdmHealth.currentSchedule(m) : null;
    medDraft = {
      id: m && !again ? m.id : null, name: m ? m.name : '', category: m ? m.category : 'medicamento', dose: m ? m.dose : '', amount: m ? m.amount : '', notes: m ? m.notes : '', remind: m ? m.remind : true, alarm: !!(m && m.alarm),
      start: m && !again ? m.start : todayISO(), end: m && !again ? m.end || '' : '', type: s ? s.type : 'daily', days: s && s.days ? s.days.slice() : [1, 2, 3, 4, 5], every: s && s.every ? s.every : 2, times: s && s.times.length ? s.times.slice() : ['08:00'],
    };
    el('pdmMedTitle').textContent = medDraft.id ? 'Editar' : 'Remédio ou vitamina';
    drawMed();
    el('pdmMedBody').scrollTop = 0;
    el('pdmMedModal').classList.add('open');
  }
  function readMed() {
    const d = medDraft;
    Object.assign(d, { name: val('mdName'), dose: val('mdDose'), amount: val('mdAmount'), notes: val('mdNotes'), start: val('mdStart'), end: val('mdEnd') });
    if (el('mdEvery')) d.every = Math.max(1, Math.min(365, parseInt(val('mdEvery'), 10) || 0));
    if (el('mdTime0')) d.times = d.times.map((t, i) => val('mdTime' + i));
    if (el('mdRemind')) { d.remind = el('mdRemind').checked; d.alarm = el('mdAlarm').checked; }
  }
  function drawMed() {
    const d = medDraft, sos = d.type === 'sos';
    let html = field('Nome', '<input class="pdm-input" id="mdName" value="' + esc(d.name) + '" placeholder="Ex: Vitamina D" autocomplete="off">') + field('Categoria', buildSegmented(PdmHealth.CATEGORIES, d.category, 'pdmMedCategory')) +
      '<div class="pdm-field-row">' + field('Dosagem', '<input class="pdm-input" id="mdDose" value="' + esc(d.dose) + '" placeholder="Ex: 500 mg">') + field('Quantidade por vez', '<input class="pdm-input" id="mdAmount" value="' + esc(d.amount) + '" placeholder="Ex: 1 cápsula">') + '</div>' +
      field('Frequência', buildSegmented(FREQS, d.type, 'pdmMedType'));
    if (d.type === 'weekly') html += field('Quais dias', '<div class="pdm-weekday-picker">' + WEEKDAY_SHORT.map((l, i) => '<button type="button" class="pdm-weekday-btn' + (d.days.includes(i) ? ' active' : '') + '" aria-pressed="' + d.days.includes(i) + '" aria-label="' + WEEKDAY_LABELS[i] + '" onclick="pdmMedDay(' + i + ')">' + l + '</button>').join('') + '</div>');
    if (d.type === 'interval') html += field('De quantos em quantos dias', '<input class="pdm-input" id="mdEvery" type="number" inputmode="numeric" min="1" max="365" value="' + d.every + '"><p class="pdm-field-hint">2 = dia sim, dia não. Conta a partir do início.</p>');
    if (!sos) {
      html += field('Horários', '<div class="pdm-med-times">' + d.times.map((t, i) => '<div><input class="pdm-input" type="time" id="mdTime' + i + '" value="' + esc(t) + '" aria-label="Horário ' + (i + 1) + '">' + (d.times.length > 1 ? '<button type="button" class="pdm-task-edit" aria-label="Remover horário ' + (i + 1) + '" onclick="pdmMedTime(' + i + ')">×</button>' : '') + '</div>').join('') + '</div>' +
        '<div class="pdm-health-chips">' + btn('+ Horário', 'pdmMedTime(-1)') + [12, 8, 6].map((h) => btn('De ' + h + ' em ' + h + 'h', 'pdmMedEveryHours(' + h + ')')).join('') + '</div>');
    }
    html += '<div class="pdm-field-row">' + field('Início', '<input class="pdm-input" type="date" id="mdStart" value="' + esc(d.start) + '">') + field('Término', '<input class="pdm-input" type="date" id="mdEnd" value="' + esc(d.end) + '">') + '</div>' +
      '<div class="pdm-health-chips">' + [7, 10, 30].map((n) => btn(n + ' dias', 'pdmMedDuration(' + n + ')')).join('') + btn('Uso contínuo', 'pdmMedDuration(0)') + '</div>';
    if (!sos) html += '<label class="pdm-checkbox-row"><input type="checkbox" id="mdRemind"' + (d.remind ? ' checked' : '') + '><span>Avisar nos horários e no fim do tratamento</span></label><p class="pdm-field-hint pdm-health-lead">' + (PdmNative.active ? 'O celular avisa mesmo com o app fechado.' : 'O app avisa enquanto está aberto. Pra ser avisado com ele fechado, depois de salvar ponha os horários no Google Agenda.') + '</p>' + PdmReminders.alarmHtml('mdAlarm', d.alarm);
    html += field('Observações', '<textarea class="pdm-textarea" id="mdNotes" placeholder="Ex: tomar com comida, receita de quem">' + esc(d.notes) + '</textarea>');
    el('pdmMedBody').innerHTML = html;
  }
  const medChange = (fn) => (v) => { readMed(); fn(v); const top = el('pdmMedBody').scrollTop; drawMed(); el('pdmMedBody').scrollTop = top; };
  const pdmMedCategory = medChange((v) => { medDraft.category = v; });
  const pdmMedType = medChange((v) => { medDraft.type = v; });
  const pdmMedDay = medChange((i) => { medDraft.days = medDraft.days.includes(i) ? medDraft.days.filter((x) => x !== i) : medDraft.days.concat(i); });
  const pdmMedTime = medChange((i) => { if (i === -1) medDraft.times.push(''); else medDraft.times.splice(i, 1); });
  const pdmMedEveryHours = medChange((h) => {
    const [hh, mm] = (medDraft.times[0] || '08:00').split(':').map(Number);
    medDraft.times = Array.from({ length: 24 / h }, (_, i) => String((hh + i * h) % 24).padStart(2, '0') + ':' + String(mm).padStart(2, '0')).sort();
  });
  const pdmMedDuration = medChange((n) => { if (!medDraft.start) medDraft.start = todayISO(); medDraft.end = n ? addDaysISO(medDraft.start, n - 1) : ''; });

  function pdmSubmitMed() {
    readMed();
    const d = medDraft, stop = (text, id) => { pdmToast(text); if (el(id)) el(id).focus(); };
    if (!d.name) return stop('Escreva o nome.', 'mdName');
    if (d.type === 'weekly' && !d.days.length) return stop('Escolha pelo menos um dia da semana.');
    if (d.type !== 'sos' && d.times.every((t) => !t)) return stop('Escolha pelo menos um horário.', 'mdTime0');
    if (!d.start) return stop('Escolha a data de início.', 'mdStart');
    if (d.end && d.end < d.start) return stop('O término não pode ser antes do início.', 'mdEnd');
    const before = d.id ? PdmHealth.getMed(d.id) : null;
    const out = PdmHealth.saveMed(Object.assign({}, d, { schedule: { type: d.type, days: d.days, every: d.every, times: d.times.filter(Boolean) } }));
    if (!out) return undefined;
    pdmCloseModal('pdmMedModal');
    if (!d.id) { tab = 'remedios'; page = null; trail = []; }
    changed();
    pdmToast(out.fromTomorrow ? 'Salvo. O horário novo vale a partir de amanhã.' : 'Salvo.');
    if (inCalendar(before)) {
      const sig = (m) => JSON.stringify(PdmHealth.isCurrent(m) ? PdmHealth.calendarEvents(m) : []);
      if (sig(before) !== sig(out.med)) syncCalendar(out.med, 'Salvo, e a agenda do Google foi atualizada.');
    }
    return undefined;
  }

  Object.assign(window, {
    pdmRenderHealth, pdmEnterHealth, pdmCloseHealthPage, pdmHealthBoot, pdmHomeDosesHtml, pdmEnableNotices,
    pdmHealthTab: (t) => { tab = t; page = null; if (t === 'indicadores') onlyOut = false; pdmRenderHealth(); },
    pdmHealthFilter: (v) => { onlyOut = v === 'fora'; pdmRenderHealth(); }, pdmHealthOut: () => { tab = 'indicadores'; onlyOut = true; pdmRenderHealth(); window.scrollTo(0, 0); }, pdmFilterIndicators,
    pdmHealthDay: (n) => { day = n ? addDaysISO(day || todayISO(), n) : todayISO(); pdmRenderHealth(); },
    pdmToggleDose, pdmOpenDose, pdmAnswerDose, pdmLogUse, pdmMoreDoses: () => { doseDays += 30; pdmRenderHealth(); },
    pdmOpenExam: (id) => openPage('exame', id), pdmOpenIndicator: (key) => openPage('indicador', key), pdmOpenMed: (id) => openPage('remedio', id),
    pdmCompareAt: (k, v) => { compare[k] = Number(v); pdmRenderHealth(); },
    pdmExamKeyChanged, pdmOpenExamImport, pdmOpenExamForm, pdmResumeExam, pdmDropExamDraft, pdmCancelExam, pdmPickExamFile, pdmExamManual, pdmExamMeta, pdmExamInput, pdmExamSuggest, pdmExamOpenRow, pdmExamAddRow, pdmExamRemoveRow, pdmSubmitExam, pdmDeleteExam,
    pdmOpenIndicatorRename, pdmSubmitIndicatorRename,
    pdmOpenMedForm, pdmMedCategory, pdmMedType, pdmMedDay, pdmMedTime, pdmMedEveryHours, pdmMedDuration, pdmSubmitMed, pdmEndMed, pdmDeleteMed, pdmMedToCalendar,
  });
})();
