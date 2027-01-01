// Camada de dados de Dieta — registro diário de refeições (calorias e
// macronutrientes). Domínio independente de Hábitos/Missões/Objetivos e da
// Gamificação (mesmo tratamento de Evolução: acompanhamento pessoal que não
// concede XP) — só lê window.storage e as funções utilitárias globais.
//
// Cada entrada é um "snapshot": grava os valores nutricionais já calculados
// pra porção registrada (kcal/proteína/carbo/gordura totais daquela porção),
// não uma referência a um alimento "vivo" — editar a busca depois não altera
// o que já foi registrado, mesmo princípio de missão/hábito (ver CLAUDE.md).

(function () {
  let ENTRIES = [];
  let GOALS = { kcal: null, protein: null, carbs: null, fat: null };

  const MEAL_TYPES = [
    { key: 'cafe', name: 'Café da manhã' },
    { key: 'almoco', name: 'Almoço' },
    { key: 'lanche', name: 'Lanche' },
    { key: 'jantar', name: 'Jantar' },
    { key: 'outro', name: 'Outro' },
    // Só faz sentido no lançamento por macros: ninguém "comeu um arroz no dia
    // inteiro". A UI esconde esta opção nos outros modos.
    { key: 'dia', name: 'Dia inteiro', macrosOnly: true },
  ];

  // ---------------------------------------------------------------
  // PERSISTÊNCIA
  // ---------------------------------------------------------------
  async function loadEntries() {
    try { const r = await window.storage.get('mestre-diet-entries'); ENTRIES = r ? JSON.parse(r.value) : []; }
    catch (e) { ENTRIES = []; }
  }
  async function saveEntries() {
    try { await window.storage.set('mestre-diet-entries', JSON.stringify(ENTRIES)); }
    catch (e) { if (window.PdmCore) window.PdmCore.toast('Erro ao salvar registro de dieta.'); }
  }
  async function loadGoals() {
    try {
      const r = await window.storage.get('mestre-diet-goals');
      GOALS = r ? Object.assign({ kcal: null, protein: null, carbs: null, fat: null }, JSON.parse(r.value)) : { kcal: null, protein: null, carbs: null, fat: null };
    } catch (e) { GOALS = { kcal: null, protein: null, carbs: null, fat: null }; }
  }
  async function saveGoals() {
    try { await window.storage.set('mestre-diet-goals', JSON.stringify(GOALS)); }
    catch (e) { if (window.PdmCore) window.PdmCore.toast('Erro ao salvar metas de dieta.'); }
  }

  async function init() {
    await loadEntries();
    await loadGoals();
  }

  // ---------------------------------------------------------------
  // TIPOS DE REFEIÇÃO
  // ---------------------------------------------------------------
  function listMealTypes() { return MEAL_TYPES.slice(); }
  function getMealTypeName(key) { const m = MEAL_TYPES.find((x) => x.key === key); return m ? m.name : 'Outro'; }

  // ---------------------------------------------------------------
  // CRUD — ENTRADAS
  // ---------------------------------------------------------------
  function listEntriesForDate(date) {
    return ENTRIES
      .filter((e) => e.date === date)
      .slice()
      .sort((a, b) => a.createdAt < b.createdAt ? -1 : 1);
  }
  function getEntry(id) { return ENTRIES.find((e) => e.id === id) || null; }

  function round1(n) { return Math.round((Number(n) || 0) * 10) / 10; }

  // Fatores de Atwater: 4 kcal/g de proteína e carboidrato, 9 de gordura.
  function kcalFromMacros(protein, carbs, fat) {
    return Math.round((Number(protein) || 0) * 4 + (Number(carbs) || 0) * 4 + (Number(fat) || 0) * 9);
  }

  function addEntry(data) {
    const entry = {
      id: uid('diet'),
      date: data.date || todayISO(),
      mealType: data.mealType || 'outro',
      name: (data.name || '').trim() || 'Alimento',
      grams: Math.round(Number(data.grams) || 0),
      kcal: round1(data.kcal),
      protein: round1(data.protein),
      carbs: round1(data.carbs),
      fat: round1(data.fat),
      source: data.source || 'manual', // 'macros' | 'search' | 'photo' ('manual' em registros antigos)
      createdAt: new Date().toISOString(),
    };
    ENTRIES.push(entry);
    saveEntries();
    return entry;
  }

  // Histórico colado: um "Total do dia" em cada data sem nenhum registro. O id
  // sai da data, então colar o mesmo texto em dois aparelhos não duplica.
  function addMissingDays(rows) {
    const added = rows.filter((r) => !listEntriesForDate(r.date).length);
    added.forEach((r) => ENTRIES.push({
      id: 'diet_hist_' + r.date, date: r.date, mealType: 'dia', name: 'Total do dia', grams: 0,
      kcal: round1(r.kcal), protein: 0, carbs: 0, fat: 0, source: 'history', createdAt: new Date().toISOString(),
    }));
    if (added.length) saveEntries();
    return added.length;
  }

  function updateEntry(id, data) {
    const e = ENTRIES.find((x) => x.id === id);
    if (!e) return null;
    ['date', 'mealType', 'name', 'grams', 'kcal', 'protein', 'carbs', 'fat'].forEach((k) => {
      if (data[k] !== undefined) e[k] = ['kcal', 'protein', 'carbs', 'fat'].includes(k) ? round1(data[k]) : data[k];
    });
    if (typeof e.name === 'string') e.name = e.name.trim();
    if (data.grams !== undefined) e.grams = Math.round(Number(data.grams) || 0);
    e.updatedAt = new Date().toISOString(); // editado em dois aparelhos: vale o mais novo
    saveEntries();
    return e;
  }

  function deleteEntry(id) {
    const idx = ENTRIES.findIndex((e) => e.id === id);
    if (idx === -1) return false;
    ENTRIES.splice(idx, 1);
    saveEntries();
    return true;
  }

  // ---------------------------------------------------------------
  // TOTAIS DO DIA
  // ---------------------------------------------------------------
  function computeDayTotals(date) {
    const entries = listEntriesForDate(date);
    return entries.reduce((acc, e) => {
      acc.kcal += e.kcal || 0;
      acc.protein += e.protein || 0;
      acc.carbs += e.carbs || 0;
      acc.fat += e.fat || 0;
      return acc;
    }, { kcal: 0, protein: 0, carbs: 0, fat: 0 });
  }

  // ---------------------------------------------------------------
  // METAS DIÁRIAS (opcionais — null = sem meta definida pro nutriente)
  // ---------------------------------------------------------------
  // Os 7 dias que terminam em `endISO` e a média deles. Dia sem registro não é
  // dia de zero caloria: fica fora da conta (`avg` null se nenhum tiver).
  function weekKcal(endISO) {
    const days = [];
    for (let i = 6; i >= 0; i--) { const date = addDaysISO(endISO, -i); days.push({ date, kcal: computeDayTotals(date).kcal }); }
    const logged = days.filter((d) => d.kcal > 0);
    return { days, logged, avg: logged.length ? logged.reduce((n, d) => n + d.kcal, 0) / logged.length : null };
  }

  function getGoals() { return Object.assign({}, GOALS); }
  function setGoals(data) {
    ['kcal', 'protein', 'carbs', 'fat'].forEach((k) => {
      const v = Number(data[k]);
      GOALS[k] = data[k] === null || data[k] === '' || isNaN(v) ? null : v;
    });
    saveGoals();
    return getGoals();
  }

  window.PdmDiet = {
    init,
    listMealTypes, getMealTypeName,
    kcalFromMacros,
    listEntriesForDate, getEntry, addEntry, addMissingDays, updateEntry, deleteEntry,
    computeDayTotals, weekKcal, getGoals, setGoals,
  };
})();
