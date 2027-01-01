// Gráfico de linha "valor por data", usado pelo peso (js/body-ui.js) e pelos
// indicadores de saúde (js/health-ui.js). SVG próprio, sem biblioteca.
//
//   pdmLineChart(box, pontos, opções)
//   pontos: [{ date, value, hollow?, alert?, title?, note? }] em ordem de data
//   opções: { unit, name, minSpan, band: { lo, hi } }  (lo ou hi podem faltar)
//
// O eixo é de tempo de verdade: duas medidas na mesma semana ficam juntas, e um
// mês sem registro aparece como espaço.

(function () {
  const fmt = (v) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  const short = (iso) => iso.slice(8) + '/' + iso.slice(5, 7);
  const monthYear = (iso) => isoToDate(iso).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('. de ', '/').replace(' de ', '/').replace('.', '');
  const longDate = (iso) => isoToDate(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
  const title = (p) => p.title || longDate(p.date);

  // 1, 2, 5, 10... na escala do dado.
  function niceStep(span) {
    const pow = Math.pow(10, Math.floor(Math.log10(span / 4)));
    return [1, 2, 5, 10].map((m) => m * pow).find((s) => span / s <= 4.0001);
  }

  function svgHtml(points, width, opts) {
    const H = 220, T = 26, B = 30, R = 20, h = H - T - B;
    const band = opts.band || {}, limits = [band.lo, band.hi].filter((v) => v != null);
    const vals = points.map((p) => p.value).concat(limits), t = (p) => isoToDate(p.date).getTime();
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const min = opts.minSpan || Math.abs(hi) * 0.06 || 1; // variação mínima não vira montanha
    if (hi - lo < min) { const mid = (hi + lo) / 2; lo = mid - min / 2; hi = mid + min / 2; }
    const step = niceStep(hi - lo), round = (v) => Number(v.toPrecision(10));
    const positive = vals.every((v) => v >= 0);
    lo = Math.floor(round(lo / step)) * step; hi = Math.ceil(round(hi / step)) * step;
    if (positive && lo < 0) lo = 0;
    const ticksY = [];
    for (let i = 0; i <= Math.round((hi - lo) / step); i++) ticksY.push(round(lo + i * step));
    const L = Math.max(40, Math.max(...ticksY.map((v) => fmt(v).length)) * 7 + 14), w = width - L - R;
    const t0 = t(points[0]), t1 = t(points[points.length - 1]);
    const x = (p) => L + (t1 === t0 ? w / 2 : ((t(p) - t0) / (t1 - t0)) * w);
    const y = (v) => T + (1 - (v - lo) / (hi - lo)) * h;
    const plot = points.map((p) => ({ p, x: x(p), y: y(p.value) }));

    let svg = '';
    if (limits.length) {
      const top = band.hi != null ? y(band.hi) : T, bottom = band.lo != null ? y(band.lo) : T + h;
      svg += '<rect class="band" x="' + L + '" width="' + w + '" y="' + top + '" height="' + Math.max(1, bottom - top) + '"/>';
      limits.forEach((v) => { svg += '<line class="limit" x1="' + L + '" x2="' + (width - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/>'; });
    }
    ticksY.forEach((v) => { svg += '<line class="grid" x1="' + L + '" x2="' + (width - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + fmt(v) + '</text>'; });
    const label = (t1 - t0) / 86400000 > 300 ? monthYear : short;
    // Uma data só entra se não encostar na anterior; a última sempre entra.
    const last = plot[plot.length - 1], ticks = [];
    plot.forEach((q) => { if ((!ticks.length || q.x - ticks[ticks.length - 1].x >= 64) && last.x - q.x >= 64) ticks.push(q); });
    ticks.concat(last).forEach((q) => { svg += '<text x="' + q.x + '" y="' + (H - 8) + '" text-anchor="' + (plot.length === 1 || t1 === t0 ? 'middle' : q === last ? 'end' : q === plot[0] ? 'start' : 'middle') + '"' + (q === last && t1 !== t0 ? ' dx="8"' : '') + '>' + label(q.p.date) + '</text>'; });
    svg += '<line class="cross" y1="' + T + '" y2="' + (T + h) + '" x1="0" x2="0"/>';
    svg += '<polyline points="' + plot.map((q) => q.x.toFixed(1) + ',' + q.y.toFixed(1)).join(' ') + '"/>';
    plot.forEach((q) => {
      if (q !== last && plot.length > 40 && !q.p.alert) return;
      const r = q === last ? 6 : 4;
      // Fora da faixa muda a FORMA (losango), não só a cor.
      svg += q.p.alert
        ? '<path class="alert" d="M' + q.x + ' ' + (q.y - r - 3) + 'l' + (r + 3) + ' ' + (r + 3) + 'l-' + (r + 3) + ' ' + (r + 3) + 'l-' + (r + 3) + '-' + (r + 3) + 'z"/>'
        : '<circle cx="' + q.x + '" cy="' + q.y + '" r="' + r + '"' + (q.p.hollow ? ' class="approx"' : '') + '/>';
    });
    svg += '<circle class="focus" r="7" cx="0" cy="0"/>';
    return { plot, html: '<svg width="' + width + '" height="' + H + '" viewBox="0 0 ' + width + ' ' + H + '" aria-hidden="true">' + svg + '</svg>' };
  }

  function draw(box) {
    const { points, opts } = box._chart, width = box.clientWidth;
    if (!width) return;
    const { plot, html } = svgHtml(points, width, opts), unit = opts.unit ? ' ' + opts.unit : '';
    const first = points[0], end = points[points.length - 1];
    box.innerHTML = '<div class="pdm-line-chart" tabindex="0" role="img" aria-label="' + escapeHtml((opts.name || 'Valor') + ' por data: de ' + fmt(first.value) + unit + ' em ' + title(first) + ' a ' + fmt(end.value) + unit + ' em ' + title(end) + '. Os valores estão na lista de registros.') + '">' + html + '<div class="pdm-line-tip" aria-live="polite"></div></div>';
    wire(box.firstChild, plot, unit);
  }

  function wire(chart, plot, unit) {
    const tip = chart.querySelector('.pdm-line-tip'), cross = chart.querySelector('.cross'), dot = chart.querySelector('.focus');
    let at = null;
    function focusPoint(i) {
      const q = plot[i];
      chart.classList.toggle('probing', !!q);
      if (!q) return;
      at = i;
      cross.setAttribute('x1', q.x); cross.setAttribute('x2', q.x);
      dot.setAttribute('cx', q.x); dot.setAttribute('cy', q.y);
      tip.innerHTML = '<b>' + escapeHtml((q.p.text || fmt(q.p.value)) + unit) + '</b>' + escapeHtml(title(q.p)) + (q.p.note ? '<br>' + escapeHtml(q.p.note) : '');
      const half = tip.offsetWidth / 2, max = chart.clientWidth;
      tip.style.left = Math.max(0, Math.min(max - half * 2, q.x - half)) + 'px';
      tip.style.top = (q.y > 84 ? q.y - tip.offsetHeight - 14 : q.y + 16) + 'px'; // nunca em cima do ponto
    }
    const probe = (e) => {
      const x = e.clientX - chart.getBoundingClientRect().left;
      focusPoint(plot.reduce((best, q, i) => (Math.abs(q.x - x) < Math.abs(plot[best].x - x) ? i : best), 0));
    };
    chart.addEventListener('pointermove', probe);
    chart.addEventListener('pointerdown', probe);
    chart.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') focusPoint(-1); }); // no toque o valor fica
    chart.addEventListener('blur', () => focusPoint(-1));
    chart.addEventListener('keydown', (e) => {
      const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!dir) return;
      e.preventDefault();
      focusPoint(at == null ? plot.length - 1 : Math.max(0, Math.min(plot.length - 1, at + dir)));
    });
  }

  function pdmLineChart(box, points, opts) {
    if (!box || !points.length) return;
    box.classList.add('pdm-line-plot');
    box._chart = { points, opts: opts || {} };
    draw(box);
  }
  // Desenhado em pixels, pro texto não encolher. Só a largura importa: no
  // celular a altura muda a cada vez que a barra do navegador some.
  window.addEventListener('resize', () => document.querySelectorAll('.pdm-line-plot').forEach((box) => {
    const svg = box.querySelector('svg');
    if (svg && box.clientWidth && box.clientWidth !== Number(svg.getAttribute('width'))) draw(box);
  }));

  window.pdmLineChart = pdmLineChart;
})();
