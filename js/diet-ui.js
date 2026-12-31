// UI da Dieta: resumo diário (calorias/macros), lista de refeições, modal
// de registro (Buscar / Câmera / Macros) e modal de metas. Depende de
// window.PdmDiet (dados), window.PdmFoodSearch (busca por nome) e
// window.PdmDietAI (reconhecimento por foto via Gemini), além dos helpers
// globais (pdmToast, pdmCloseModal, pdmConfirmGeneric, field, buildSegmented,
// escapeHtml, clampPct).

(function () {
  let dietDate = null;
  let dietAdd = null;

  // ---------------------------------------------------------------
  // VIEW PRINCIPAL
  // ---------------------------------------------------------------
  function pdmRenderDiet() {
    if (!window.PdmDiet) return;
    if (!dietDate) dietDate = todayISO();
    const dateEl = document.getElementById('pdmDietDate');
    if (!dateEl) return;
    const isToday = dietDate === todayISO();
    dateEl.className = 'pdm-agenda-date' + (isToday ? ' is-today' : '');
    const fullDate = isoToDate(dietDate).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    dateEl.innerHTML = escapeHtml(formatDateLabel(dietDate)) + '<span>' + escapeHtml(fullDate) + (isToday ? '' : ' · toque para voltar a hoje') + '</span>';

    const totals = PdmDiet.computeDayTotals(dietDate);
    const goals = PdmDiet.getGoals();
    document.getElementById('pdmDietSummary').innerHTML = renderDietSummary(totals, goals);

    const entries = PdmDiet.listEntriesForDate(dietDate);
    const listEl = document.getElementById('pdmDietMealList');
    if (!entries.length) {
      listEl.innerHTML = '<div class="pdm-empty-state">' + pdmArtHtml('empty', 'comer') + '<div>Nenhum alimento registrado nesse dia. Toque no + pra adicionar.</div></div>';
    } else {
      listEl.innerHTML = PdmDiet.listMealTypes().map((mt) => {
        const mtEntries = entries.filter((e) => e.mealType === mt.key);
        if (!mtEntries.length) return '';
        return '<div class="pdm-eyebrow" style="margin-top:18px;">' + escapeHtml(mt.name) + '</div>' + mtEntries.map(dietEntryRowHtml).join('');
      }).join('');
    }
  }

  function pdmDietShift(delta) { dietDate = addDaysISO(dietDate || todayISO(), delta); pdmRenderDiet(); }
  function pdmDietGoToday() { dietDate = todayISO(); pdmRenderDiet(); }

  const grams = (v) => (Math.round(v * 10) / 10).toLocaleString('pt-BR');
  function macroBarHtml(label, value, goal) {
    const pct = goal ? clampPct((value / goal) * 100) : 0;
    const goalText = goal ? ' / ' + Math.round(goal) + ' g' : '';
    return '<div class="pdm-diet-macro">' +
        '<div class="pdm-diet-macro-row"><span>' + label + '</span><b>' + grams(value) + (goal ? '' : ' g') + goalText + '</b></div>' +
        '<div class="pdm-skill-bar"><div class="pdm-skill-bar-fill" style="width:' + pct + '%"></div></div>' +
      '</div>';
  }

  function renderDietSummary(totals, goals) {
    const kcalPct = goals.kcal ? clampPct((totals.kcal / goals.kcal) * 100) : 0;
    const left = goals.kcal ? Math.round(goals.kcal - totals.kcal) : null;
    const hint = left == null ? '' : left > 0 ? 'faltam ' + left.toLocaleString('pt-BR') : left === 0 ? 'meta batida' : 'passou ' + (-left).toLocaleString('pt-BR');
    return '<div class="pdm-diet-kcal-row">' +
        '<div class="pdm-diet-kcal-value"><b>' + Math.round(totals.kcal).toLocaleString('pt-BR') + '</b><span>kcal' + (hint ? '<em class="pdm-tag">' + hint + '</em>' : '') + '</span></div>' +
        '<button class="pdm-head-btn" onclick="pdmOpenDietGoalsModal()">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.65 1.65 0 004.6 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 4.6a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>' +
          'Metas' +
        '</button>' +
      '</div>' +
      (goals.kcal ? '<div class="pdm-xpbar"><div class="pdm-xpbar-fill" style="width:' + kcalPct + '%"></div></div>' : '') +
      '<div class="pdm-diet-macros-grid">' +
        macroBarHtml('Proteína', totals.protein, goals.protein) +
        macroBarHtml('Carboidratos', totals.carbs, goals.carbs) +
        macroBarHtml('Gordura', totals.fat, goals.fat) +
      '</div>' +
      '<button class="pdm-head-btn" style="margin-top:16px;" onclick="pdmOpenDietAddModal(\'macros\')">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg>Lançar macros' +
      '</button>';
  }

  // `PdmDiet.addEntry` sempre grava os 4 nutrientes, então no fluxo normal
  // eles existem. A guarda é pra dado que entra no localStorage SEM passar
  // por lá: um backup `.json` editado à mão e restaurado, por exemplo
  // (`validateBackup` confere o formato do arquivo, não campo por campo de
  // cada registro). Sem ela, um único registro torto lançava e derrubava o
  // `renderAll()` INTEIRO — o app parava de renderizar em todo boot por
  // causa de uma linha de dieta.
  function dietNum(v) { const n = Number(v); return isFinite(n) ? n : 0; }

  function dietEntryRowHtml(e) {
    return '<div class="pdm-diet-entry">' +
        '<div class="pdm-diet-entry-body">' +
          '<div class="pdm-diet-entry-name">' + escapeHtml(e.name) + '</div>' +
          '<div class="pdm-diet-entry-meta">' + (e.grams ? e.grams + 'g · ' : '') + 'P ' + grams(dietNum(e.protein)) + ' · C ' + grams(dietNum(e.carbs)) + ' · G ' + grams(dietNum(e.fat)) + '</div>' +
        '</div>' +
        '<div class="pdm-diet-entry-kcal">' + Math.round(dietNum(e.kcal)) + ' kcal</div>' +
        '<button class="pdm-diet-entry-del" onclick="pdmDietConfirmDelete(\'' + e.id + '\')" aria-label="Excluir registro">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0l-1 14a2 2 0 01-2 2H7a2 2 0 01-2-2L4 6"/></svg>' +
        '</button>' +
      '</div>';
  }

  function pdmDietConfirmDelete(id) {
    pdmConfirmGeneric('Excluir registro', 'Remove esse alimento do seu registro do dia.', () => {
      PdmDiet.deleteEntry(id);
      window.pdmRenderAll();
      pdmToast('Registro removido.');
    });
  }

  // ---------------------------------------------------------------
  // METAS DIÁRIAS
  // ---------------------------------------------------------------
  function pdmOpenDietGoalsModal() {
    const g = PdmDiet.getGoals();
    document.getElementById('dietGoalKcal').value = g.kcal != null ? g.kcal : '';
    document.getElementById('dietGoalProtein').value = g.protein != null ? g.protein : '';
    document.getElementById('dietGoalCarbs').value = g.carbs != null ? g.carbs : '';
    document.getElementById('dietGoalFat').value = g.fat != null ? g.fat : '';
    document.getElementById('pdmDietGoalsModal').classList.add('open');
  }
  function pdmSubmitDietGoals() {
    PdmDiet.setGoals({
      kcal: document.getElementById('dietGoalKcal').value,
      protein: document.getElementById('dietGoalProtein').value,
      carbs: document.getElementById('dietGoalCarbs').value,
      fat: document.getElementById('dietGoalFat').value,
    });
    pdmCloseModal('pdmDietGoalsModal');
    window.pdmRenderAll();
    pdmToast('Metas atualizadas.');
  }

  // ---------------------------------------------------------------
  // MODAL DE REGISTRO — Buscar / Câmera / Macros
  // ---------------------------------------------------------------
  function freshDietAddState() {
    return {
      date: dietDate || todayISO(),
      mealType: 'outro',
      mode: 'search',
      query: '', results: [], searching: false, searched: false, searchError: false,
      picked: null, pickedSource: null, grams: 100, kcalTyped: false,
      cameraPreview: null, cameraLoading: false, cameraError: false, cameraErrorDetail: '',
      aiTextLoading: false, aiTextError: false, aiTextErrorDetail: '',
    };
  }

  function pdmOpenDietAddModal(mode) {
    dietAdd = freshDietAddState();
    if (mode) dietAdd.mode = mode;
    renderDietAddBody();
    document.getElementById('pdmDietAddModal').classList.add('open');
  }

  function computePortionTotals(picked, grams) {
    const factor = (Number(grams) || 0) / 100;
    return {
      kcal: Math.round(picked.kcal100 * factor * 10) / 10,
      protein: Math.round(picked.protein100 * factor * 10) / 10,
      carbs: Math.round(picked.carbs100 * factor * 10) / 10,
      fat: Math.round(picked.fat100 * factor * 10) / 10,
    };
  }
  // Cada total vem como campo editável, não só texto — busca e IA são
  // estimativas (por 100g de uma base genérica), então se o usuário tiver o
  // valor exato à mão (rótulo, por exemplo) pode corrigir direto aqui antes
  // de salvar, sem precisar recomeçar no modo Macros.
  function editableTotalTile(id, value, unit, label) {
    return '<div class="pdm-diet-totaltile">' +
        '<label>' + label + '</label>' +
        '<div class="pdm-diet-totaltile-row"><input type="number" step="any" id="' + id + '" value="' + value + '"><span>' + unit + '</span></div>' +
      '</div>';
  }
  function portionEditableFields(t) {
    return editableTotalTile('pdmDietTotalKcal', Math.round(t.kcal), 'kcal', 'Calorias') +
      editableTotalTile('pdmDietTotalProtein', t.protein.toFixed(1), 'g', 'Proteína') +
      editableTotalTile('pdmDietTotalCarbs', t.carbs.toFixed(1), 'g', 'Carboidratos') +
      editableTotalTile('pdmDietTotalFat', t.fat.toFixed(1), 'g', 'Gordura');
  }

  function renderPortionStep() {
    const p = dietAdd.picked;
    const totals = computePortionTotals(p, dietAdd.grams);
    return '<button type="button" class="pdm-modal-back" onclick="pdmDietBackToPick()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg>Voltar</button>' +
      field('Alimento', '<div class="pdm-diet-picked-name">' + escapeHtml(p.name) + (p.brand ? ' <span>' + escapeHtml(p.brand) + '</span>' : '') + '</div>') +
      field('Porção (gramas)', '<input class="pdm-input" type="number" min="1" id="pdmDietGramsInput" value="' + dietAdd.grams + '" oninput="pdmDietRecalcPortion()">') +
      '<p style="font-size:12px;color:var(--dim);margin:10px 0 6px;">Estimativa: ajuste os valores se souber o número exato (ex: rótulo).</p>' +
      '<div class="pdm-stat-grid" id="pdmDietPortionTotals">' + portionEditableFields(totals) + '</div>';
  }
  function pdmDietRecalcPortion() {
    const input = document.getElementById('pdmDietGramsInput');
    if (!input || !dietAdd || !dietAdd.picked) return;
    dietAdd.grams = Number(input.value) || 0;
    const totals = computePortionTotals(dietAdd.picked, dietAdd.grams);
    const totalsEl = document.getElementById('pdmDietPortionTotals');
    if (totalsEl) totalsEl.innerHTML = portionEditableFields(totals);
  }
  function pdmDietBackToPick() { dietAdd.picked = null; renderDietAddBody(); }
  function pdmDietConfirmPortion() {
    const kcal = Number(document.getElementById('pdmDietTotalKcal').value) || 0;
    const protein = Number(document.getElementById('pdmDietTotalProtein').value) || 0;
    const carbs = Number(document.getElementById('pdmDietTotalCarbs').value) || 0;
    const fat = Number(document.getElementById('pdmDietTotalFat').value) || 0;
    PdmDiet.addEntry({
      date: dietAdd.date, mealType: dietAdd.mealType, name: dietAdd.picked.name, grams: dietAdd.grams,
      kcal, protein, carbs, fat,
      source: dietAdd.pickedSource || 'search',
    });
    pdmCloseModal('pdmDietAddModal');
    window.pdmRenderAll();
    pdmToast('Alimento registrado.');
  }

  function renderSearchStep() {
    let html = field('Buscar alimento',
      '<div style="display:flex;gap:8px;">' +
        '<input class="pdm-input" id="pdmDietSearchInput" placeholder="Ex: arroz branco cozido" value="' + escapeHtml(dietAdd.query) + '" onkeydown="if(event.key===\'Enter\'){event.preventDefault();pdmDietSearchSubmit();}">' +
        '<button type="button" id="pdmDietSearchSubmitBtn" class="pdm-btn-ghost" style="margin-top:0;white-space:nowrap;" onclick="pdmDietSearchSubmit()">Buscar</button>' +
      '</div>');
    if (dietAdd.searching) {
      html += '<p style="font-size:12.5px;color:var(--dim);">Buscando...</p>';
    } else if (dietAdd.searchError) {
      html += '<p style="font-size:12.5px;color:var(--rose-pale);">Não deu pra buscar agora. Tente de novo ou use o modo Macros.</p>';
    } else if (dietAdd.results.length) {
      html += '<div class="pdm-diet-results">' + dietAdd.results.map((r, i) =>
        '<div class="pdm-diet-result" role="button" tabindex="0" onclick="pdmDietPickResult(' + i + ')">' +
          '<div class="pdm-diet-result-name">' + escapeHtml(r.name) + (r.brand ? ' <span>' + escapeHtml(r.brand) + '</span>' : '') + '</div>' +
          '<div class="pdm-diet-result-meta">' + Math.round(r.kcal100) + ' kcal/100g · P ' + r.protein100 + 'g · C ' + r.carbs100 + 'g · G ' + r.fat100 + 'g</div>' +
        '</div>'
      ).join('') + '</div>';
    } else if (dietAdd.searched) {
      html += '<p style="font-size:12.5px;color:var(--dim);">Nenhum resultado na base nem no Open Food Facts.</p>';
    }
    if (dietAdd.searched && !dietAdd.searching) html += renderAiFallback();
    return html;
  }
  // Quando a base local + Open Food Facts não bastam, deixa perguntar pra
  // própria IA (Gemini) estimar os valores só a partir do nome digitado —
  // mesma chave/config do reconhecimento por foto.
  function renderAiFallback() {
    let html = '<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--line-soft);">';
    if (dietAdd.aiTextLoading) {
      html += '<p style="font-size:12.5px;color:var(--dim);">Perguntando à IA...</p>';
    } else {
      html += '<p style="font-size:12.5px;color:var(--dim);margin-bottom:8px;">' +
        (dietAdd.results.length ? 'Não achou o que queria?' : 'Não achou nada? Peça uma estimativa pra IA.') + '</p>';
      if (dietAdd.aiTextError) html += '<p style="font-size:12.5px;color:var(--rose-pale);">Não consegui estimar esse alimento. Tente outro nome ou use o modo Macros.</p>' +
        (dietAdd.aiTextErrorDetail ? '<p style="font-size:12px;color:var(--dim);font-family:\'Space Mono\',monospace;word-break:break-all;">' + escapeHtml(dietAdd.aiTextErrorDetail) + '</p>' : '');
      html += '<button type="button" class="pdm-btn-ghost" onclick="pdmDietAskAI()">Perguntar à IA</button>';
      if (window.PdmDietAI && PdmDietAI.isConfigured()) {
        html += '<button type="button" class="pdm-btn-ghost" style="margin-left:8px;" onclick="pdmOpenGeminiConfigModal()">Trocar chave da IA</button>';
      }
    }
    html += '</div>';
    return html;
  }
  async function pdmDietSearchSubmit() {
    const input = document.getElementById('pdmDietSearchInput');
    const q = input ? input.value.trim() : '';
    if (!q) { pdmToast('Digite o nome de um alimento.'); return; }
    dietAdd.query = q; dietAdd.searching = true; dietAdd.searchError = false; dietAdd.searched = false;
    dietAdd.aiTextError = false;
    renderDietAddBody();
    try {
      dietAdd.results = await PdmFoodSearch.searchByName(q);
      dietAdd.searched = true;
    } catch (e) {
      dietAdd.results = []; dietAdd.searchError = true;
    }
    dietAdd.searching = false;
    renderDietAddBody();
  }
  function pdmDietPickResult(i) {
    const r = dietAdd.results[i];
    if (!r) return;
    dietAdd.picked = r;
    dietAdd.pickedSource = 'search';
    dietAdd.grams = 100;
    renderDietAddBody();
  }
  async function pdmDietAskAI() {
    if (!dietAdd || !dietAdd.query) { pdmToast('Digite o nome de um alimento primeiro.'); return; }
    if (!window.PdmDietAI || !PdmDietAI.isConfigured()) { pdmOpenGeminiConfigModal(); return; }
    dietAdd.aiTextLoading = true;
    dietAdd.aiTextError = false;
    renderDietAddBody();
    try {
      const result = await PdmDietAI.estimateFromName(dietAdd.query);
      dietAdd.picked = result;
      dietAdd.pickedSource = 'ai_text';
      dietAdd.grams = result.estimatedGrams || 100;
    } catch (e) {
      dietAdd.aiTextError = true;
      dietAdd.aiTextErrorDetail = String((e && e.message) || e);
    }
    dietAdd.aiTextLoading = false;
    renderDietAddBody();
  }

  function renderCameraStep() {
    if (!window.PdmDietAI || !PdmDietAI.isConfigured()) {
      return '<p style="font-size:12.5px;color:var(--dim);margin-bottom:12px;">Reconhecimento por foto usa uma IA (Gemini). Você ainda não configurou sua chave.</p>' +
        '<button type="button" class="pdm-btn-ghost" onclick="pdmOpenGeminiConfigModal()">Configurar IA de fotos</button>';
    }
    let html = '<input type="file" accept="image/*" capture="environment" class="pdm-file-input" id="pdmDietCameraInput" onchange="pdmDietCameraCapture(event)">';
    if (dietAdd.cameraPreview) html += '<img src="' + dietAdd.cameraPreview + '" style="width:100%;max-height:220px;object-fit:cover;margin-bottom:12px;background:var(--void);">';
    if (dietAdd.cameraLoading) html += '<p style="font-size:12.5px;color:var(--dim);">Analisando a foto...</p>';
    else if (dietAdd.cameraError) html += '<p style="font-size:12.5px;color:var(--rose-pale);">Não consegui analisar essa foto. Tente outra ou use o modo Macros.</p>' +
      (dietAdd.cameraErrorDetail ? '<p style="font-size:12px;color:var(--dim);font-family:\'Space Mono\',monospace;word-break:break-all;">' + escapeHtml(dietAdd.cameraErrorDetail) + '</p>' : '');
    html += '<button type="button" class="pdm-btn-ghost" onclick="document.getElementById(\'pdmDietCameraInput\').click()">' + (dietAdd.cameraPreview ? 'Tirar outra foto' : 'Tirar foto') + '</button>' +
      '<button type="button" class="pdm-btn-ghost" style="margin-left:8px;" onclick="pdmOpenGeminiConfigModal()">Trocar chave da IA</button>';
    return html;
  }
  function pdmDietCameraCapture(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      dietAdd.cameraPreview = reader.result;
      dietAdd.cameraLoading = true;
      dietAdd.cameraError = false;
      renderDietAddBody();
      try {
        const result = await PdmDietAI.recognizeFood(reader.result);
        dietAdd.picked = result;
        dietAdd.pickedSource = 'photo';
        dietAdd.grams = result.estimatedGrams || 100;
      } catch (e) {
        dietAdd.cameraError = true;
        dietAdd.cameraErrorDetail = String((e && e.message) || e);
      }
      dietAdd.cameraLoading = false;
      renderDietAddBody();
    };
    reader.readAsDataURL(file);
  }

  // Lançamento "macro": o total de uma refeição ou do dia inteiro, sem
  // detalhar comida por comida. Também é o caminho pra digitar um rótulo.
  // As calorias saem dos macros até o usuário escrever um valor próprio.
  function macroInput(id, label, handler) {
    return field(label, '<input class="pdm-input" type="number" inputmode="decimal" min="0" step="any" id="' + id + '" placeholder="' + (id === 'pdmDietMacroKcal' ? '0' : 'g') + '" oninput="' + handler + '()">');
  }
  function renderMacrosStep() {
    return '<p class="pdm-field-hint" style="margin:12px 0 14px;">Lance o total de uma vez, sem detalhar cada comida.</p>' +
      '<div class="pdm-field-row pdm-diet-macros-row">' +
        macroInput('pdmDietMacroProtein', 'Proteína', 'pdmDietMacrosChanged') +
        macroInput('pdmDietMacroCarbs', 'Carbo', 'pdmDietMacrosChanged') +
        macroInput('pdmDietMacroFat', 'Gordura', 'pdmDietMacrosChanged') +
      '</div>' +
      macroInput('pdmDietMacroKcal', 'Calorias (kcal)', 'pdmDietMacroKcalTyped') +
      '<p class="pdm-field-hint" id="pdmDietMacroPreview" style="margin:-8px 0 16px;"></p>' +
      '<div class="pdm-field-row">' +
        field('Nome (opcional)', '<input class="pdm-input" id="pdmDietMacroName" placeholder="Ex: Marmita">') +
        field('Gramas (opcional)', '<input class="pdm-input" type="number" inputmode="numeric" min="0" id="pdmDietMacroGrams" placeholder="0">') +
      '</div>';
  }
  function readMacros() {
    const n = (id) => Math.max(0, Number(document.getElementById(id).value) || 0);
    return { protein: n('pdmDietMacroProtein'), carbs: n('pdmDietMacroCarbs'), fat: n('pdmDietMacroFat'), kcal: n('pdmDietMacroKcal') };
  }
  function renderMacroPreview() {
    const el = document.getElementById('pdmDietMacroPreview');
    if (!el) return;
    const m = readMacros();
    const goal = PdmDiet.getGoals().kcal;
    const total = Math.round(PdmDiet.computeDayTotals(dietAdd.date).kcal + m.kcal);
    el.textContent = (dietAdd.kcalTyped ? 'Valor digitado por você.' : 'Calculado pelos macros; digite por cima se souber o valor.') +
      (m.kcal ? ' O dia fica em ' + total.toLocaleString('pt-BR') + (goal ? ' de ' + Math.round(goal).toLocaleString('pt-BR') : '') + ' kcal.' : '');
  }
  function pdmDietMacrosChanged() {
    if (!dietAdd.kcalTyped) {
      const m = readMacros();
      document.getElementById('pdmDietMacroKcal').value = PdmDiet.kcalFromMacros(m.protein, m.carbs, m.fat) || '';
    }
    renderMacroPreview();
  }
  function pdmDietMacroKcalTyped() {
    // Apagar o campo devolve o cálculo automático.
    dietAdd.kcalTyped = document.getElementById('pdmDietMacroKcal').value !== '';
    renderMacroPreview();
  }
  function pdmDietSubmitMacros() {
    const m = readMacros();
    if (!m.kcal && !m.protein && !m.carbs && !m.fat) { pdmToast('Preencha pelo menos um valor.'); return; }
    const typedName = document.getElementById('pdmDietMacroName').value.trim();
    const name = typedName || (dietAdd.mealType === 'dia' ? 'Total do dia' : 'Total: ' + PdmDiet.getMealTypeName(dietAdd.mealType));
    PdmDiet.addEntry(Object.assign({
      date: dietAdd.date, mealType: dietAdd.mealType, name,
      grams: document.getElementById('pdmDietMacroGrams').value, source: 'macros',
    }, m));
    pdmCloseModal('pdmDietAddModal');
    window.pdmRenderAll();
    pdmToast('Macros lançados.');
  }

  function pdmDietSetMode(mode) {
    dietAdd.mode = mode; dietAdd.picked = null;
    if (mode !== 'macros' && dietAdd.mealType === 'dia') dietAdd.mealType = 'outro'; // "Dia inteiro" só existe em Macros
    renderDietAddBody();
  }
  function pdmDietSetMealType(key) { dietAdd.mealType = key; renderDietAddBody(); }

  // Campos que o usuário pode estar preenchendo quando o corpo do modal é
  // re-renderizado. Isso importa porque o seletor de refeição redesenha o
  // corpo INTEIRO: sem preservar, tocar em "Café da manhã" depois de digitar
  // apagava o texto da busca, e o usuário lia isso como "a busca não acha
  // esse alimento nessa refeição" (bug real relatado). Vale pros três modos
  // e pros totais editáveis da porção — perder uma correção de rótulo por
  // trocar a refeição é o mesmo problema.
  const DIET_ADD_LIVE_FIELDS = [
    'pdmDietSearchInput',
    'pdmDietMacroName', 'pdmDietMacroGrams', 'pdmDietMacroKcal',
    'pdmDietMacroProtein', 'pdmDietMacroCarbs', 'pdmDietMacroFat',
    'pdmDietGramsInput',
    'pdmDietTotalKcal', 'pdmDietTotalProtein', 'pdmDietTotalCarbs', 'pdmDietTotalFat',
  ];

  function renderDietAddBody() {
    const el = document.getElementById('pdmDietAddBody');
    if (!el || !dietAdd) return;
    // Captura antes de trocar o HTML; restaura depois. Os ids são distintos
    // por modo/passo, então trocar de modo não arrasta valor de um pro outro
    // — só volta o que ainda existe na tela nova.
    const live = captureFormValues(DIET_ADD_LIVE_FIELDS);
    let html = field('Refeição', buildSegmented(PdmDiet.listMealTypes().filter((m) => !m.macrosOnly || dietAdd.mode === 'macros').map((m) => [m.key, m.name]), dietAdd.mealType, 'pdmDietSetMealType'));
    if (dietAdd.picked) {
      html += renderPortionStep();
    } else {
      html += buildSegmented([['search', 'Buscar'], ['camera', 'Câmera'], ['macros', 'Macros']], dietAdd.mode, 'pdmDietSetMode');
      if (dietAdd.mode === 'search') html += renderSearchStep();
      else if (dietAdd.mode === 'camera') html += renderCameraStep();
      else html += renderMacrosStep();
    }
    el.innerHTML = html;
    restoreFormValues(DIET_ADD_LIVE_FIELDS, live);
    renderMacroPreview();
    renderDietAddFooter();
  }
  function renderDietAddFooter() {
    const el = document.getElementById('pdmDietAddFooter');
    if (!el || !dietAdd) return;
    if (dietAdd.picked) {
      el.innerHTML = '<button class="pdm-btn-ghost" onclick="pdmCloseModal(\'pdmDietAddModal\')">Cancelar</button><button class="pdm-btn" onclick="pdmDietConfirmPortion()">Adicionar</button>';
    } else if (dietAdd.mode === 'macros') {
      el.innerHTML = '<button class="pdm-btn-ghost" onclick="pdmCloseModal(\'pdmDietAddModal\')">Cancelar</button><button class="pdm-btn" onclick="pdmDietSubmitMacros()">Adicionar</button>';
    } else {
      el.innerHTML = '<button class="pdm-btn-ghost" onclick="pdmCloseModal(\'pdmDietAddModal\')">Cancelar</button>';
    }
  }

  // ---------------------------------------------------------------
  // CONFIG DA IA (Gemini) — reconhecimento por foto + estimativa por nome
  // ---------------------------------------------------------------
  // Painel na view Configurações — gerenciar a chave em si (configurar,
  // trocar, remover), sempre acessível independente de já estar configurada.
  function pdmRenderGeminiConfigStatus() {
    const el = document.getElementById('pdmGeminiConfigStatus');
    if (!el || !window.PdmDietAI) return;
    if (!PdmDietAI.isConfigured()) {
      el.innerHTML = '<button class="pdm-head-btn" onclick="pdmOpenGeminiConfigModal()">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2v6M12 16v6M4.9 4.9l4.2 4.2M14.9 14.9l4.2 4.2M2 12h6M16 12h6M4.9 19.1l4.2-4.2M14.9 9.1l4.2-4.2"/></svg>' +
          'Configurar IA' +
        '</button>';
      return;
    }
    el.innerHTML =
      '<span class="pdm-mission-badge" style="border-color:var(--gold);color:var(--gold-pale);">Configurada</span>' +
      '<button class="pdm-btn-ghost" style="margin-top:0;" onclick="pdmOpenGeminiConfigModal()">Trocar chave</button>' +
      '<button class="pdm-btn-ghost" style="margin-top:0;" onclick="pdmGeminiDisconnect()">Remover chave</button>';
  }
  function pdmOpenGeminiConfigModal() {
    document.getElementById('geminiApiKeyInput').value = window.PdmDietAI ? PdmDietAI.getApiKey() : '';
    document.getElementById('pdmGeminiConfigModal').classList.add('open');
  }
  function pdmSubmitGeminiConfig() {
    const key = document.getElementById('geminiApiKeyInput').value.trim();
    if (!key) { pdmToast('Cole sua chave da API do Gemini.'); return; }
    PdmDietAI.setApiKey(key);
    pdmCloseModal('pdmGeminiConfigModal');
    pdmToast('IA configurada.');
    pdmRenderGeminiConfigStatus();
    const addModal = document.getElementById('pdmDietAddModal');
    if (addModal && addModal.classList.contains('open') && dietAdd) {
      // Retoma o fluxo que pediu a config: câmera volta pro modo câmera já
      // pronto pra tirar foto; busca por texto já dispara a estimativa da
      // consulta que o usuário tinha acabado de digitar.
      if (dietAdd.mode === 'search' && dietAdd.query) pdmDietAskAI();
      else renderDietAddBody();
    }
  }
  function pdmGeminiDisconnect() {
    PdmDietAI.clearApiKey();
    const input = document.getElementById('geminiApiKeyInput');
    if (input) input.value = '';
    pdmRenderGeminiConfigStatus();
    pdmToast('Chave da IA removida (em todos os seus aparelhos).');
  }

  Object.assign(window, {
    pdmRenderDiet, pdmDietShift, pdmDietGoToday, pdmDietConfirmDelete,
    pdmOpenDietGoalsModal, pdmSubmitDietGoals,
    pdmOpenDietAddModal, pdmDietSetMode, pdmDietSetMealType,
    pdmDietSearchSubmit, pdmDietPickResult, pdmDietAskAI, pdmDietCameraCapture,
    pdmDietRecalcPortion, pdmDietBackToPick, pdmDietConfirmPortion, pdmDietSubmitMacros, pdmDietMacrosChanged, pdmDietMacroKcalTyped,
    pdmRenderGeminiConfigStatus, pdmOpenGeminiConfigModal, pdmSubmitGeminiConfig, pdmGeminiDisconnect,
  });
})();
