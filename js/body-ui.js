// UI da Evolução (peso, abdômen e foto), um painel dentro da view Dieta. Só
// apresentação; dado e regra são de js/body-data.js (window.PdmBody).

(function () {
  const el = (id) => document.getElementById(id);
  const numText = (v) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  const signed = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + numText(Math.abs(v));
  const short = (iso) => iso.slice(8) + '/' + iso.slice(5, 7);
  const longDate = (r) => (r.monthOnly
    ? isoToDate(r.date).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
    : isoToDate(r.date).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }));
  const RANGES = [['90', '3 meses'], ['365', '1 ano'], ['tudo', 'Tudo']];
  const LIST_SHORT = 5;

  // As duas medidas dividem tela, gráfico e formulário; muda só isto. Uma por
  // vez no gráfico: kg e cm no mesmo desenho pediriam duas escalas.
  const METRICS = {
    kg: { label: 'Peso', unit: 'kg', none: 'sem peso', now: 'peso atual', add: 'Registrar peso', field: 'pdmBodyKg', empty: 'Nenhum peso registrado ainda.' },
    cm: { label: 'Abdômen', unit: 'cm', none: 'sem medida', now: 'abdômen atual', add: 'Registrar abdômen', field: 'pdmBodyCm', empty: 'Registre sua circunferência abdominal e acompanhe a linha dela aqui.' },
  };

  let metric = 'kg';
  let range = 'tudo';
  let showAll = false;

  // ---------------------------------------------------------------
  // PAINEL
  // ---------------------------------------------------------------
  function rowHtml(r, prev) {
    const M = METRICS[metric], delta = r[metric] && prev ? r[metric] - prev[metric] : null;
    const other = metric === 'kg' ? (r.cm ? 'abdômen ' + numText(r.cm) + ' cm' : '') : r.kg ? 'peso ' + numText(r.kg) + ' kg' : '';
    const meta = [delta == null ? '' : Math.abs(delta) < 0.05 ? 'igual ao anterior' : signed(delta) + ' ' + M.unit, other, r.monthOnly ? 'dia não informado' : ''].filter(Boolean).join(' · ');
    return '<div class="pdm-weight-row" role="button" tabindex="0" onclick="pdmOpenBodyForm(\'' + escapeHtml(r.key) + '\')">' +
      (r.photo ? '<img src="' + escapeHtml(r.photo) + '" alt="Foto de ' + escapeHtml(longDate(r)) + '" loading="lazy">' : '') +
      '<div><span>' + escapeHtml(longDate(r)) + '</span>' + (meta ? '<small>' + meta + '</small>' : '') + '</div><b>' + (r[metric] ? numText(r[metric]) + ' ' + M.unit : M.none) + '</b></div>';
  }
  function pdmRenderBody() {
    const root = el('pdmBodyRoot');
    if (!root || !window.PdmBody || !root.closest('.pdm-view').classList.contains('active')) return;
    const M = METRICS[metric], records = PdmBody.list(), weighed = records.filter((r) => r[metric]);
    // Foto sem medida nenhuma (registro antigo) aparece na lista do peso.
    const all = records.filter((r) => r[metric] || (metric === 'kg' && !r.cm));
    const addBtn = '<button type="button" class="pdm-btn pdm-weight-add" onclick="pdmOpenBodyForm()">' + M.add + '</button><button type="button" class="pdm-btn-ghost pdm-weight-paste" onclick="pdmOpenHistory()">Colar histórico</button>';
    const tabs = buildSegmented(Object.keys(METRICS).map((k) => [k, METRICS[k].label]), metric, 'pdmBodyMetric');
    if (!records.length) {
      root.innerHTML = '<div class="pdm-empty-state">' + pdmArtHtml('empty', 'oculos') + '<div>Registre seu peso ou a circunferência abdominal e acompanhe a linha aqui. A foto é opcional.</div></div>' + addBtn;
      return;
    }
    const latest = weighed[weighed.length - 1], first = weighed[0];
    let left = tabs;
    if (!latest) left += '<p class="pdm-field-hint">' + M.empty + '</p>';
    else {
      left += '<div class="pdm-stat-grid">' + statTile(numText(latest[metric]) + ' ' + M.unit, M.now) + statTile(weighed.length > 1 ? signed(latest[metric] - first[metric]) + ' ' + M.unit : '—', 'desde o 1º registro') + '</div>';
      const cut = range === 'tudo' ? '' : addDaysISO(todayISO(), -Number(range));
      let points = weighed.filter((r) => r.date >= cut);
      if (daysBetween(first.date, latest.date) > 90) left += buildSegmented(RANGES, range, 'pdmBodyRange');
      left += points.length ? '<div id="pdmWeightPlot"></div>' : '<p class="pdm-field-hint">Nenhum registro nesse período.</p>';
      if (weighed.length === 1) left += '<p class="pdm-field-hint">Com o próximo registro a linha começa a aparecer.</p>';
      if (points.some((r) => r.monthOnly)) left += '<p class="pdm-field-hint">Ponto vazado: registro antigo, que só guardava o mês. Toque nele na lista pra informar o dia.</p>';
      root._points = points;
    }
    const desc = all.slice().reverse(), shown = showAll ? desc : desc.slice(0, LIST_SHORT);
    const right = shown.map((r) => rowHtml(r, r[metric] ? weighed[weighed.indexOf(r) - 1] : null)).join('') +
      (desc.length > shown.length ? '<button type="button" class="pdm-btn-ghost" onclick="pdmBodyShowAll()">Ver todos os ' + desc.length + '</button>' : '');
    root.innerHTML = '<div>' + left + addBtn + '</div><div>' + right + '</div>';
    drawChart();
  }
  function drawChart() {
    const box = el('pdmWeightPlot');
    if (!box) return;
    pdmLineChart(box, el('pdmBodyRoot')._points.map((r) => ({ date: r.date, value: r[metric], hollow: r.monthOnly, title: longDate(r) })), { unit: METRICS[metric].unit, name: METRICS[metric].label, minSpan: 2 });
  }

  // ---------------------------------------------------------------
  // FORMULÁRIO
  // ---------------------------------------------------------------
  let draft = null; // { key, photo } — photo undefined = não mexeu
  function pdmOpenBodyForm(key) {
    const r = key ? PdmBody.get(key) : null;
    draft = { key: r ? r.key : null, photo: undefined };
    el('pdmBodyTitle').textContent = r ? 'Editar registro' : 'Registrar medidas';
    Object.keys(METRICS).forEach((k) => { el(METRICS[k].field).value = r && r[k] ? String(r[k]).replace('.', ',') : ''; });
    el('pdmBodyDate').max = todayISO();
    el('pdmBodyDate').value = r ? r.date : todayISO();
    el('pdmBodyDateHint').textContent = r && r.monthOnly ? 'Este registro só guardava o mês. Confira o dia antes de salvar.' : '';
    el('pdmBodyDelete').style.display = r ? '' : 'none';
    drawPhoto(r && r.photo);
    el('pdmBodyModal').classList.add('open');
    if (!r) el(METRICS[metric].field).focus();
  }
  function drawPhoto(src) {
    const img = el('pdmBodyPhoto');
    img.style.display = src ? '' : 'none';
    if (src) img.src = src; else img.removeAttribute('src');
    el('pdmBodyPhotoBtn').textContent = src ? 'Trocar foto' : 'Adicionar foto';
    el('pdmBodyPhotoDrop').style.display = src ? '' : 'none';
  }
  async function pdmBodyPickPhoto(event) {
    const file = event.target.files[0], mine = draft;
    event.target.value = '';
    if (!file) return;
    try {
      const src = await window.pdmResizeImage(file, 500);
      if (draft !== mine) return; // o formulário já é outro
      draft.photo = src; drawPhoto(src);
    } catch (e) { pdmToast('Não foi possível abrir essa imagem.'); }
  }
  function pdmBodyDropPhoto() { draft.photo = null; drawPhoto(null); }

  function pdmSubmitBody() {
    const read = (id) => { const raw = el(id).value.trim(); return raw ? Number(raw.replace(',', '.')) : null; };
    const kg = read('pdmBodyKg'), cm = read('pdmBodyCm'), date = el('pdmBodyDate').value;
    const stop = (text, id) => { pdmToast(text); el(id).focus(); };
    if (kg == null && cm == null) { stop('Preencha o peso ou a circunferência abdominal.', METRICS[metric].field); return; }
    if (kg != null && !PdmBody.isValidKg(kg)) { stop('Confira o peso: ele vai em quilos, como 78,4.', 'pdmBodyKg'); return; }
    if (cm != null && !PdmBody.isValidCm(cm)) { stop('Confira o abdômen: ele vai em centímetros, como 92,5.', 'pdmBodyCm'); return; }
    if (!date || date > todayISO()) { pdmToast('Escolha uma data até hoje.'); return; }
    const same = date !== draft.key ? PdmBody.get(date) : null;
    // Medida que o dia ainda não tinha só se soma a ele; pergunta se for trocar.
    const swaps = same ? [['kg', kg], ['cm', cm]].filter(([k, v]) => v != null && same[k] && same[k] !== v) : [];
    const say = (i) => swaps.map(([k, v]) => numText(i ? v : same[k]) + ' ' + k).join(' e ');
    if (swaps.length) pdmConfirmGeneric('Já existe um registro', 'Em ' + longDate(same) + ' você anotou ' + say(0) + '. Trocar por ' + say(1) + '?', () => commit(date, kg, cm));
    else commit(date, kg, cm);
  }
  async function commit(date, kg, cm) {
    let out;
    try { out = await PdmBody.save({ fromKey: draft.key, date, kg, cm, photo: draft.photo }); }
    catch (e) { pdmToast('Não deu pra salvar: o aparelho está sem espaço.'); return; }
    pdmCloseModal('pdmBodyModal');
    if (kg == null) metric = 'cm'; else if (cm == null) metric = 'kg'; // mostra o que acabou de entrar
    window.pdmRenderAll();
    pdmToast(out.photoFailed ? 'Medidas salvas, mas a foto não coube no aparelho.' : kg == null ? 'Abdômen registrado.' : cm == null ? 'Peso registrado.' : 'Peso e abdômen registrados.');
  }
  function pdmDeleteBody() {
    const r = PdmBody.get(draft.key);
    pdmConfirmGeneric('Excluir registro', 'Some ' + [r.kg && 'o peso', r.cm && 'a medida do abdômen', r.photo && 'a foto'].filter(Boolean).join(' e ') + ' de ' + longDate(r) + '.', async () => {
      await PdmBody.remove(r.key);
      pdmCloseModal('pdmBodyModal');
      window.pdmRenderAll();
      pdmToast('Registro excluído.');
    });
  }

  // ---------------------------------------------------------------
  // COLAR HISTÓRICO (peso e calorias de outro app)
  // ---------------------------------------------------------------
  // Uma linha por dia: "30/12/2026 78,4 kg" ou "30/12/2026 1.890 kcal". Só
  // preenche data vazia, e a prévia diz o que entra antes de gravar.
  function parseHistory(text) {
    const out = { kg: [], kcal: [], bad: [] }, seen = {};
    text.split('\n').map((l) => l.trim()).filter(Boolean).forEach((line) => {
      const d = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(line), n = /(\d[\d.,]*)\s*(kg|kcal)\b/i.exec(d ? line.replace(d[0], ' ') : '');
      const day = d && new Date(d[3], d[2] - 1, d[1]), date = day && day.getDate() === Number(d[1]) && day.getMonth() === d[2] - 1 ? dateToISO(day) : null;
      const unit = n && n[2].toLowerCase();
      const value = !n ? NaN : unit === 'kg' ? Number(n[1].replace(',', '.')) : Number(n[1].replace(/[.,](?=\d{3}(?!\d))/g, '').replace(',', '.'));
      if (!date || date > todayISO() || !(unit === 'kg' ? PdmBody.isValidKg(value) : value > 0 && value <= 20000)) { out.bad.push(line); return; }
      if (seen[unit + date]) return;
      seen[unit + date] = true;
      out[unit].push(unit === 'kg' ? { date, kg: value } : { date, kcal: value });
    });
    out.newKg = out.kg.filter((r) => !PdmBody.hasWeight(r.date));
    out.newKcal = out.kcal.filter((r) => !PdmDiet.listEntriesForDate(r.date).length);
    out.kept = out.kg.length + out.kcal.length - out.newKg.length - out.newKcal.length;
    return out;
  }
  const count = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  function pdmOpenHistory() {
    el('pdmHistoryText').value = '';
    pdmHistoryPreview();
    el('pdmHistoryModal').classList.add('open');
  }
  function pdmHistoryPreview() {
    const h = parseHistory(el('pdmHistoryText').value), total = h.newKg.length + h.newKcal.length;
    const lines = [];
    if (h.newKg.length) lines.push('<b>Entram ' + count(h.newKg.length, 'peso', 'pesos') + '</b>: ' + h.newKg.map((r) => short(r.date)).join(', ') + '.');
    if (h.newKcal.length) lines.push('<b>Entram ' + count(h.newKcal.length, 'dia de calorias', 'dias de calorias') + '</b>: ' + h.newKcal.map((r) => short(r.date)).join(', ') + '.');
    if (h.kept) lines.push(count(h.kept, 'linha é de um dia que já tem registro e fica', 'linhas são de dias que já têm registro e ficam') + ' de fora.');
    if (h.bad.length) lines.push('Não entendi: ' + escapeHtml(h.bad.slice(0, 3).join(' | ')) + (h.bad.length > 3 ? ' e mais ' + (h.bad.length - 3) : '') + '.');
    el('pdmHistoryPreview').innerHTML = lines.map((l) => '<p class="pdm-diet-budget">' + l + '</p>').join('');
    el('pdmHistorySave').disabled = !total;
    el('pdmHistorySave').textContent = total ? 'Adicionar ' + total : 'Adicionar';
  }
  async function pdmSubmitHistory() {
    const h = parseHistory(el('pdmHistoryText').value);
    el('pdmHistorySave').disabled = true; // toque duplo
    let kg;
    try { kg = await PdmBody.addMissing(h.newKg); }
    catch (e) { pdmToast('Não deu pra salvar: o aparelho está sem espaço.'); el('pdmHistorySave').disabled = false; return; }
    const kcal = PdmDiet.addMissingDays(h.newKcal);
    pdmCloseModal('pdmHistoryModal');
    window.pdmRenderAll();
    pdmToast('Histórico adicionado: ' + [kg && count(kg, 'peso', 'pesos'), kcal && count(kcal, 'dia de calorias', 'dias de calorias')].filter(Boolean).join(' e ') + '.');
  }

  Object.assign(window, {
    pdmOpenHistory, pdmHistoryPreview, pdmSubmitHistory,
    pdmRenderBody, pdmOpenBodyForm, pdmBodyPickPhoto, pdmBodyDropPhoto, pdmSubmitBody, pdmDeleteBody,
    pdmBodyMetric: (v) => { metric = v; showAll = false; pdmRenderBody(); },
    pdmBodyRange: (v) => { range = v; pdmRenderBody(); },
    pdmBodyShowAll: () => { showAll = true; pdmRenderBody(); },
  });
})();
