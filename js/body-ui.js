// UI da Evolução (peso e foto), um painel dentro da view Dieta. Só
// apresentação; dado e regra são de js/body-data.js (window.PdmBody).

(function () {
  const el = (id) => document.getElementById(id);
  const kgText = (v) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  const signed = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + kgText(Math.abs(v));
  const short = (iso) => iso.slice(8) + '/' + iso.slice(5, 7);
  const monthYear = (iso) => isoToDate(iso).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('. de ', '/').replace(' de ', '/').replace('.', '');
  const longDate = (r) => (r.monthOnly
    ? isoToDate(r.date).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
    : isoToDate(r.date).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }));
  const RANGES = [['90', '3 meses'], ['365', '1 ano'], ['tudo', 'Tudo']];
  const LIST_SHORT = 5;

  let range = 'tudo';
  let showAll = false;

  // ---------------------------------------------------------------
  // GRÁFICO: peso por data de registro
  // ---------------------------------------------------------------
  // O eixo é de tempo de verdade: duas pesagens na mesma semana ficam juntas,
  // e um mês sem registro aparece como espaço.
  const PAD = { l: 40, r: 20, t: 26, b: 30 };
  let plot = null; // pontos desenhados, pro toque achar o mais próximo

  function niceStep(span) { return [0.5, 1, 2, 5, 10, 20, 50].find((s) => span / s <= 4) || 100; }
  function chartHtml(points, width) {
    const H = 220, w = width - PAD.l - PAD.r, h = H - PAD.t - PAD.b;
    const kgs = points.map((p) => p.kg), t = (p) => isoToDate(p.date).getTime();
    let lo = Math.min(...kgs), hi = Math.max(...kgs);
    if (hi - lo < 2) { const mid = (hi + lo) / 2; lo = mid - 1; hi = mid + 1; } // 200 g não viram montanha
    const step = niceStep(hi - lo);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    const t0 = t(points[0]), t1 = t(points[points.length - 1]);
    const x = (p) => PAD.l + (t1 === t0 ? w / 2 : ((t(p) - t0) / (t1 - t0)) * w);
    const y = (v) => PAD.t + (1 - (v - lo) / (hi - lo)) * h;
    plot = points.map((p) => ({ p, x: x(p), y: y(p.kg) }));

    let svg = '';
    for (let v = lo; v <= hi + 0.001; v += step) {
      svg += '<line class="grid" x1="' + PAD.l + '" x2="' + (width - PAD.r) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (PAD.l - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + kgText(v) + '</text>';
    }
    const long = (t1 - t0) / 86400000 > 300, label = long ? monthYear : short;
    // Uma data só entra se não encostar na anterior; a última sempre entra.
    const last = plot[plot.length - 1], ticks = [];
    plot.forEach((q) => { if ((!ticks.length || q.x - ticks[ticks.length - 1].x >= 64) && last.x - q.x >= 64) ticks.push(q); });
    ticks.concat(last).forEach((q) => { svg += '<text x="' + q.x + '" y="' + (H - 8) + '" text-anchor="' + (plot.length === 1 ? 'middle' : q === last ? 'end' : q === plot[0] ? 'start' : 'middle') + '"' + (q === last ? ' dx="8"' : '') + '>' + label(q.p.date) + '</text>'; });
    svg += '<line class="cross" id="pdmWeightCross" y1="' + PAD.t + '" y2="' + (PAD.t + h) + '" x1="0" x2="0"/>';
    svg += '<polyline points="' + plot.map((q) => q.x.toFixed(1) + ',' + q.y.toFixed(1)).join(' ') + '"/>';
    if (plot.length <= 40) plot.slice(0, -1).forEach((q) => { svg += '<circle cx="' + q.x + '" cy="' + q.y + '" r="4"' + (q.p.monthOnly ? ' class="approx"' : '') + '/>'; });
    svg += '<circle cx="' + last.x + '" cy="' + last.y + '" r="6"' + (last.p.monthOnly ? ' class="approx"' : '') + '/><circle class="focus" id="pdmWeightFocus" r="7" cx="0" cy="0"/>';
    const first = points[0], end = points[points.length - 1];
    return '<div class="pdm-weight-chart" id="pdmWeightChart" tabindex="0" role="img" aria-label="Peso por data: de ' + kgText(first.kg) + ' kg em ' + longDate(first) + ' a ' + kgText(end.kg) + ' kg em ' + longDate(end) + '. Os valores estão na lista de registros.">' +
      '<svg width="' + width + '" height="' + H + '" viewBox="0 0 ' + width + ' ' + H + '" aria-hidden="true">' + svg + '</svg><div class="pdm-weight-tip" id="pdmWeightTip" aria-live="polite"></div></div>';
  }
  function focusPoint(i) {
    const tip = el('pdmWeightTip');
    if (!tip) return;
    const q = plot[i], on = !!q;
    el('pdmWeightChart').classList.toggle('probing', on);
    if (!on) return;
    plot.at = i;
    el('pdmWeightCross').setAttribute('x1', q.x); el('pdmWeightCross').setAttribute('x2', q.x);
    el('pdmWeightFocus').setAttribute('cx', q.x); el('pdmWeightFocus').setAttribute('cy', q.y);
    tip.innerHTML = '<b>' + kgText(q.p.kg) + ' kg</b>' + escapeHtml(longDate(q.p));
    const half = tip.offsetWidth / 2, max = el('pdmWeightChart').clientWidth;
    tip.style.left = Math.max(0, Math.min(max - half * 2, q.x - half)) + 'px';
    tip.style.top = (q.y > 84 ? q.y - tip.offsetHeight - 14 : q.y + 16) + 'px'; // nunca em cima do ponto
  }
  function wireChart() {
    const box = el('pdmWeightChart');
    if (!box) return;
    const probe = (e) => {
      const x = e.clientX - box.getBoundingClientRect().left;
      focusPoint(plot.reduce((best, q, i) => (Math.abs(q.x - x) < Math.abs(plot[best].x - x) ? i : best), 0));
    };
    box.addEventListener('pointermove', probe);
    box.addEventListener('pointerdown', probe);
    box.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') focusPoint(-1); }); // no toque o valor fica
    box.addEventListener('blur', () => focusPoint(-1));
    box.addEventListener('keydown', (e) => {
      const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!dir) return;
      e.preventDefault();
      focusPoint(plot.at == null ? plot.length - 1 : Math.max(0, Math.min(plot.length - 1, plot.at + dir)));
    });
  }

  // ---------------------------------------------------------------
  // PAINEL
  // ---------------------------------------------------------------
  function rowHtml(r, prev) {
    const delta = r.kg && prev ? r.kg - prev.kg : null;
    const meta = [delta == null ? '' : Math.abs(delta) < 0.05 ? 'igual ao anterior' : signed(delta) + ' kg', r.monthOnly ? 'dia não informado' : ''].filter(Boolean).join(' · ');
    return '<div class="pdm-weight-row" role="button" tabindex="0" onclick="pdmOpenBodyForm(\'' + escapeHtml(r.key) + '\')">' +
      (r.photo ? '<img src="' + escapeHtml(r.photo) + '" alt="Foto de ' + escapeHtml(longDate(r)) + '" loading="lazy">' : '') +
      '<div><span>' + escapeHtml(longDate(r)) + '</span>' + (meta ? '<small>' + meta + '</small>' : '') + '</div><b>' + (r.kg ? kgText(r.kg) + ' kg' : 'sem peso') + '</b></div>';
  }
  function pdmRenderBody() {
    const root = el('pdmBodyRoot');
    if (!root || !window.PdmBody || !root.closest('.pdm-view').classList.contains('active')) return;
    const all = PdmBody.list(), weighed = all.filter((r) => r.kg);
    const addBtn = '<button type="button" class="pdm-btn pdm-weight-add" onclick="pdmOpenBodyForm()">Registrar peso</button><button type="button" class="pdm-btn-ghost pdm-weight-paste" onclick="pdmOpenHistory()">Colar histórico</button>';
    if (!all.length) {
      root.innerHTML = '<div class="pdm-empty-state">' + pdmArtHtml('empty', 'oculos') + '<div>Registre seu peso e acompanhe a linha dele aqui. A foto é opcional.</div></div>' + addBtn;
      return;
    }
    const latest = weighed[weighed.length - 1], first = weighed[0];
    let left = '';
    if (latest) {
      left += '<div class="pdm-stat-grid">' + statTile(kgText(latest.kg) + ' kg', 'peso atual') + statTile(weighed.length > 1 ? signed(latest.kg - first.kg) + ' kg' : '—', 'desde o 1º registro') + '</div>';
      const cut = range === 'tudo' ? '' : addDaysISO(todayISO(), -Number(range));
      let points = weighed.filter((r) => r.date >= cut);
      if (daysBetween(first.date, latest.date) > 90) left += buildSegmented(RANGES, range, 'pdmBodyRange');
      left += points.length ? '<div id="pdmWeightPlot"></div>' : '<p class="pdm-field-hint">Nenhum peso registrado nesse período.</p>';
      if (weighed.length === 1) left += '<p class="pdm-field-hint">Com o próximo registro a linha começa a aparecer.</p>';
      if (points.some((r) => r.monthOnly)) left += '<p class="pdm-field-hint">Ponto vazado: registro antigo, que só guardava o mês. Toque nele na lista pra informar o dia.</p>';
      root._points = points;
    }
    const desc = all.slice().reverse(), shown = showAll ? desc : desc.slice(0, LIST_SHORT);
    const right = shown.map((r) => rowHtml(r, r.kg ? weighed[weighed.indexOf(r) - 1] : null)).join('') +
      (desc.length > shown.length ? '<button type="button" class="pdm-btn-ghost" onclick="pdmBodyShowAll()">Ver todos os ' + desc.length + '</button>' : '');
    root.innerHTML = '<div>' + left + addBtn + '</div><div>' + right + '</div>';
    drawChart();
  }
  function drawChart() {
    const box = el('pdmWeightPlot');
    if (!box || !box.clientWidth) return;
    box.innerHTML = chartHtml(el('pdmBodyRoot')._points, box.clientWidth);
    wireChart();
  }
  // Desenhado em pixels, pro texto não encolher. Só a largura importa: no
  // celular a altura muda a cada vez que a barra do navegador some.
  window.addEventListener('resize', () => {
    const box = el('pdmWeightPlot'), svg = box && box.querySelector('svg');
    if (svg && box.clientWidth !== Number(svg.getAttribute('width'))) drawChart();
  });

  // ---------------------------------------------------------------
  // FORMULÁRIO
  // ---------------------------------------------------------------
  let draft = null; // { key, photo } — photo undefined = não mexeu
  function pdmOpenBodyForm(key) {
    const r = key ? PdmBody.get(key) : null;
    draft = { key: r ? r.key : null, photo: undefined };
    el('pdmBodyTitle').textContent = r ? 'Editar registro' : 'Registrar peso';
    el('pdmBodyKg').value = r && r.kg ? String(r.kg).replace('.', ',') : '';
    el('pdmBodyDate').max = todayISO();
    el('pdmBodyDate').value = r ? r.date : todayISO();
    el('pdmBodyDateHint').textContent = r && r.monthOnly ? 'Este registro só guardava o mês. Confira o dia antes de salvar.' : '';
    el('pdmBodyDelete').style.display = r ? '' : 'none';
    drawPhoto(r && r.photo);
    el('pdmBodyModal').classList.add('open');
    if (!r) el('pdmBodyKg').focus();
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
    const raw = el('pdmBodyKg').value.trim(), kg = Number(raw.replace(',', '.')), date = el('pdmBodyDate').value;
    if (!raw || !PdmBody.isValidKg(kg)) { pdmToast(raw ? 'Confira o peso: ele vai em quilos, como 78,4.' : 'O peso é obrigatório.'); el('pdmBodyKg').focus(); return; }
    if (!date || date > todayISO()) { pdmToast('Escolha uma data até hoje.'); return; }
    const same = date !== draft.key ? PdmBody.get(date) : null;
    if (same && same.kg) {
      pdmConfirmGeneric('Já existe um registro', 'Em ' + longDate(same) + ' você anotou ' + kgText(same.kg) + ' kg. Trocar por ' + kgText(kg) + ' kg?', () => commit(date, kg));
    } else commit(date, kg);
  }
  async function commit(date, kg) {
    let out;
    try { out = await PdmBody.save({ fromKey: draft.key, date, kg, photo: draft.photo }); }
    catch (e) { pdmToast('Não deu pra salvar: o aparelho está sem espaço.'); return; }
    pdmCloseModal('pdmBodyModal');
    window.pdmRenderAll();
    pdmToast(out.photoFailed ? 'Peso salvo, mas a foto não coube no aparelho.' : 'Peso registrado.');
  }
  function pdmDeleteBody() {
    const r = PdmBody.get(draft.key);
    pdmConfirmGeneric('Excluir registro', 'Some o peso' + (r.photo ? ' e a foto' : '') + ' de ' + longDate(r) + '.', async () => {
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
    pdmBodyRange: (v) => { range = v; pdmRenderBody(); },
    pdmBodyShowAll: () => { showAll = true; pdmRenderBody(); },
  });
})();
