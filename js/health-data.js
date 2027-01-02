// Saúde: exames, indicadores e medicamentos (window.PdmHealth). Só dado e
// regra; a tela é js/health-ui.js e a leitura do laudo é js/health-ai.js.
//
//   mestre-health-exams  [{ id, date, lab, notes, results: [{ id, name, value, unit, ref, lo, hi }] }]
//   mestre-health-meds   [{ id, name, category, dose, amount, notes, remind, alarm, start, end, endedAt, schedules, gcal }]
//   mestre-health-doses  [{ id: 'med|AAAA-MM-DD|HH:MM', s: 't'|'n'|'z', until?, updatedAt }]
//
// - `value` e `ref` guardam o texto do laudo, sem converter. `lo`/`hi` são os
//   limites em número, só pra comparar; sem eles o app não opina.
// - Indicador não é gravado: é a soma dos resultados de mesmo nome e unidade.
// - Dose só é gravada quando a pessoa responde (tomei, não tomei, adiei). O que
//   ficou sem resposta é deduzido da agenda do remédio. O id é montado com o
//   horário, então dois aparelhos nunca duplicam a mesma dose.
// - Independente do resto do app, sem XP (como a Dieta).

(function () {
  const CATEGORIES = [['medicamento', 'Medicamento'], ['vitamina', 'Vitamina'], ['suplemento', 'Suplemento'], ['outro', 'Outro']];
  let EXAMS = [], MEDS = [], DOSES = [];
  let doseById = new Map();

  const nowISO = () => new Date().toISOString();
  const localDate = (iso) => dateToISO(new Date(iso));
  const localTime = (iso) => new Date(iso).toTimeString().slice(0, 5);
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9%#]+/g, ' ').trim();

  async function read(key) {
    try { const r = await window.storage.get(key); const v = r ? JSON.parse(r.value) : []; return Array.isArray(v) ? v.filter((x) => x && x.id) : []; }
    catch (e) { return []; }
  }
  async function init() {
    EXAMS = await read('mestre-health-exams');
    MEDS = (await read('mestre-health-meds')).filter((m) => Array.isArray(m.schedules) && m.schedules.length);
    DOSES = await read('mestre-health-doses');
    indexDoses();
  }
  function indexDoses() { doseById = new Map(DOSES.map((d) => [d.id, d])); }

  // Grava primeiro e só então troca o que está na memória: sem espaço no
  // aparelho, a tela continua mostrando o que de fato está salvo.
  function write(key, next) {
    try { window.storage.set(key, JSON.stringify(next)); return true; }
    catch (e) { if (window.PdmCore) window.PdmCore.toast('Não deu pra salvar: o aparelho está sem espaço.'); return false; }
  }
  const setExams = (next) => write('mestre-health-exams', next) && (EXAMS = next, true);
  const setMeds = (next) => write('mestre-health-meds', next) && (MEDS = next, true);
  const setDoses = (next) => write('mestre-health-doses', next) && (DOSES = next, indexDoses(), true);
  // Exclusão pedida pela pessoa: sem isto a proteção da nuvem segura o envio.
  function onPurpose(fn) {
    if (window.PdmSync) window.PdmSync.allowDestructive();
    try { return fn(); } finally { if (window.PdmSync) window.PdmSync.endDestructive(); }
  }

  // ---------------------------------------------------------------
  // NÚMEROS E REFERÊNCIAS
  // ---------------------------------------------------------------
  // "5.700" é cinco mil e setecentos; "5,7" e "0.57" são decimais.
  function toNumber(text) {
    let s = String(text).replace(/\s/g, '');
    const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
    if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (comma >= 0) s = (s.match(/,/g) || []).length > 1 ? s.replace(/,/g, '') : s.replace(',', '.');
    else if (/^[+-]?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const n = Number(s);
    return s !== '' && isFinite(n) ? n : null;
  }
  // { n, op } quando o resultado é uma medida ("92", "< 0,01"); senão null
  // ("Não reagente", "1/80", "3 a 5 por campo").
  function parseValue(text) {
    const m = /^\s*(<=?|>=?|≤|≥|inferior a|menor que|superior a|maior que)?\s*([+-]?\d[\d.,]*)([^\d]*)$/i.exec(String(text == null ? '' : text));
    const n = m ? toNumber(m[2].replace(/[.,]$/, '')) : null;
    if (n == null || /^\s*[/:-]/.test(m[3])) return null;
    const op = !m[1] ? '' : /^(<|≤|inf|men)/i.test(m[1]) ? '<' : '>';
    return { n, op };
  }
  // Medida de um resultado. Laudo com ponto decimal escreve "2.345" pra dois e
  // pouco: se lido como milhar ele passa longe da referência, é decimal.
  function measure(r) {
    const v = parseValue(r.value), top = Math.max(r.lo || 0, r.hi || 0);
    return v && top && top < 100 && v.n >= 1000 && /^\D*\d{1,3}\.\d{3}\D*$/.test(r.value) ? { n: v.n / 1000, op: v.op } : v;
  }
  // Limites de uma referência simples. Mais de uma faixa (por sexo, idade ou
  // risco) devolve vazio: escolher qual vale é da pessoa, não do app.
  function parseRef(text) {
    const s = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/10\s*[\^*x]\s*\d+/g, ' ').replace(/\/?\s*1,73\s*m\S*/g, ' ').replace(/\b(mm|cm|m|dm)\s?[23³²]/g, ' ');
    const NUM = '(\\d[\\d.,]*)', found = s.match(/\d[\d.,]*/g) || [], none = { lo: null, hi: null };
    const num = (v) => toNumber(v.replace(/[.,]$/, ''));
    if (found.length === 2) {
      const m = new RegExp(NUM + '[^\\d]{0,14}?\\s*(?:a|ate|e|-|–|—)\\s*' + NUM).exec(s);
      const lo = m && num(m[1]), hi = m && num(m[2]);
      return m && lo != null && hi != null && lo < hi ? { lo, hi } : none;
    }
    if (found.length !== 1) return none;
    const n = num(found[0]), before = s.slice(0, s.indexOf(found[0]));
    if (/(ate|inferior(es)?( ou igual)? a|menor(es)?( ou igual)?( a| que| do que)?|abaixo de|maximo( de)?|<\s*=?|≤)\s*:?\s*$/.test(before)) return { lo: null, hi: n };
    if (/(superior(es)?( ou igual)? a|maior(es)?( ou igual)?( a| que| do que)?|acima de|a partir de|minimo( de)?|>\s*=?|≥)\s*:?\s*$/.test(before)) return { lo: n, hi: null };
    return none;
  }
  const NEGATIVE = ['negativo', 'negativa', 'nao reagente', 'nao reativo', 'ausente', 'ausentes', 'ausencia', 'nao detectado', 'nao detectavel'];
  const POSITIVE = ['positivo', 'positiva', 'reagente', 'reativo', 'presente', 'presentes', 'presenca', 'detectado', 'detectavel'];
  // 'acima' | 'abaixo' | 'diferente' | 'dentro' | null (não dá pra comparar).
  // É comparação com a referência do próprio laudo, nunca interpretação.
  function flagOf(r) {
    const v = measure(r), lo = r.lo == null ? null : r.lo, hi = r.hi == null ? null : r.hi;
    if (v && (lo != null || hi != null)) {
      if (v.op === '<') return lo != null && v.n <= lo ? 'abaixo' : hi != null && v.n <= hi && lo == null ? 'dentro' : null;
      if (v.op === '>') return hi != null && v.n >= hi ? 'acima' : lo != null && v.n >= lo && hi == null ? 'dentro' : null;
      return hi != null && v.n > hi ? 'acima' : lo != null && v.n < lo ? 'abaixo' : 'dentro';
    }
    if (v) return null;
    const a = norm(r.value), b = norm(r.ref);
    if (NEGATIVE.includes(b)) return NEGATIVE.includes(a) ? 'dentro' : POSITIVE.includes(a) ? 'diferente' : null;
    if (POSITIVE.includes(b)) return POSITIVE.includes(a) ? 'dentro' : NEGATIVE.includes(a) ? 'diferente' : null;
    return null;
  }
  const isOut = (flag) => flag === 'acima' || flag === 'abaixo' || flag === 'diferente';

  // ---------------------------------------------------------------
  // EXAMES
  // ---------------------------------------------------------------
  const listExams = () => EXAMS.slice().sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
  const getExam = (id) => EXAMS.find((e) => e.id === id) || null;
  const cleanResult = (r) => ({
    id: r.id || uid('hr'), name: String(r.name || '').trim(), value: String(r.value == null ? '' : r.value).trim(),
    unit: String(r.unit || '').trim(), ref: String(r.ref || '').trim(), lo: r.lo == null ? null : r.lo, hi: r.hi == null ? null : r.hi,
  });
  // Devolve o exame salvo, ou null se não coube no aparelho.
  function saveExam(data) {
    const old = data.id ? getExam(data.id) : null, at = nowISO();
    const exam = {
      id: old ? old.id : uid('exam'), date: data.date, lab: String(data.lab || '').trim(), notes: String(data.notes || '').trim(),
      results: data.results.map(cleanResult), createdAt: old ? old.createdAt : at, updatedAt: at,
    };
    return setExams(EXAMS.filter((e) => e.id !== exam.id).concat(exam)) ? exam : null;
  }
  const sameExam = (date, lab, exceptId) => EXAMS.find((e) => e.date === date && norm(e.lab) === norm(lab) && e.id !== exceptId) || null;
  const removeExam = (id) => onPurpose(() => setExams(EXAMS.filter((e) => e.id !== id)));

  // ---------------------------------------------------------------
  // INDICADORES
  // ---------------------------------------------------------------
  // Nomes que os laboratórios usam pro mesmo exame. Só entram sinônimos sem
  // dúvida; o resto a pessoa junta renomeando o indicador.
  const ALIASES = [
    ['glicose', 'glicemia', 'glicemia de jejum', 'glicemia jejum', 'glicose de jejum', 'glicose jejum', 'glicose em jejum'],
    ['hemoglobina glicada', 'hba1c', 'hemoglobina glicada hba1c', 'hemoglobina glicosilada', 'hemoglobina a1c', 'hemoglobina glicada a1c'],
    ['colesterol total', 'colesterol'], ['hdl', 'hdl colesterol', 'colesterol hdl'], ['ldl', 'ldl colesterol', 'colesterol ldl'], ['vldl', 'vldl colesterol', 'colesterol vldl'],
    ['nao hdl', 'colesterol nao hdl', 'nao hdl colesterol'], ['triglicerideos', 'triglicerides'],
    ['tgo', 'ast', 'tgo ast', 'ast tgo', 'transaminase oxalacetica', 'transaminase oxalacetica tgo', 'aspartato aminotransferase'],
    ['tgp', 'alt', 'tgp alt', 'alt tgp', 'transaminase piruvica', 'transaminase piruvica tgp', 'alanina aminotransferase'],
    ['gama gt', 'ggt', 'gama glutamil transferase', 'gamaglutamil transferase', 'gama glutamiltransferase'],
    ['vitamina d', '25 hidroxivitamina d', '25 hidroxi vitamina d', 'vitamina d 25 hidroxi', '25 oh vitamina d', 'vitamina d 25 oh'],
    ['vitamina b12', 'b12', 'cianocobalamina'], ['tsh', 'hormonio tireoestimulante', 'tsh hormonio tireoestimulante', 'tsh ultrassensivel', 'tsh ultra sensivel'],
    ['t4 livre', 'tiroxina livre', 't4 livre tiroxina livre'], ['hemacias', 'eritrocitos'], ['psa total', 'antigeno prostatico especifico total'],
  ];
  const CANON = {};
  ALIASES.forEach((group) => group.forEach((n) => { CANON[n] = group[0]; }));
  const canon = (name) => { const n = norm(name); return CANON[n] || n; };
  // Unidades diferentes nunca se misturam: 92 mg/dL e 5,1 mmol/L não cabem na
  // mesma linha. Aqui só somem diferenças de escrita.
  const unitKey = (u) => String(u || '').toLowerCase().replace(/\s/g, '').replace(/[µμ]/g, 'u').replace(/³/g, '3').replace(/²/g, '2').replace(/^mcg/, 'ug');
  const indicatorKey = (r) => canon(r.name) + '|' + unitKey(r.unit);

  // [{ key, name, unit, points: [{ date, lab, examId, r, n, op, flag }] }], do
  // mais antigo ao mais novo em cada um.
  function listIndicators() {
    const map = new Map();
    listExams().reverse().forEach((e) => e.results.forEach((r) => {
      const key = indicatorKey(r), v = measure(r);
      if (!map.has(key)) map.set(key, { key, points: [] });
      const it = map.get(key);
      it.name = r.name; it.unit = r.unit; // vale o jeito mais recente de escrever
      it.points.push({ date: e.date, lab: e.lab, examId: e.id, r, n: v && v.n, op: v ? v.op : '', flag: flagOf(r) });
    }));
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
  const getIndicator = (key) => listIndicators().find((i) => i.key === key) || null;
  // Renomear vale pra todos os resultados do indicador. Com o nome de outro que
  // já existe (e a mesma unidade), os dois viram um. Devolve a chave nova.
  function renameIndicator(key, name) {
    const at = nowISO(); let unit = '';
    const next = EXAMS.map((e) => {
      if (!e.results.some((r) => indicatorKey(r) === key)) return e;
      return Object.assign({}, e, { updatedAt: at, results: e.results.map((r) => { if (indicatorKey(r) !== key) return r; unit = r.unit; return Object.assign({}, r, { name }); }) });
    });
    return setExams(next) ? indicatorKey({ name, unit }) : null;
  }

  // ---------------------------------------------------------------
  // MEDICAMENTOS, VITAMINAS E SUPLEMENTOS
  // ---------------------------------------------------------------
  // `schedules` é o histórico da agenda: [{ from, type, days, every, times }].
  // Mudar o horário hoje não reescreve a adesão do mês passado.
  const getMed = (id) => MEDS.find((m) => m.id === id) || null;
  const currentSchedule = (m) => m.schedules[m.schedules.length - 1];
  const isCurrent = (m) => !m.endedAt && (!m.end || m.end >= todayISO());
  const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR');
  const listMeds = () => MEDS.filter(isCurrent).sort(byName);
  const lastDay = (m) => (m.endedAt && (!m.end || localDate(m.endedAt) < m.end) ? localDate(m.endedAt) : m.end || null);
  const listPastMeds = () => MEDS.filter((m) => !isCurrent(m)).sort((a, b) => (lastDay(b) || '').localeCompare(lastDay(a) || ''));

  const sameSchedule = (a, b) => a.type === b.type && a.every === b.every && String(a.days) === String(b.days) && String(a.times) === String(b.times);
  function cleanSchedule(s) {
    const out = { type: s.type, times: s.type === 'sos' ? [] : Array.from(new Set(s.times)).sort() };
    if (s.type === 'weekly') out.days = s.days.slice().sort();
    if (s.type === 'interval') out.every = s.every;
    return out;
  }
  // Devolve { med, fromTomorrow } ou null se não coube. `fromTomorrow`: já havia
  // dose marcada hoje no horário antigo, então o novo começa amanhã.
  function saveMed(data) {
    const old = data.id ? getMed(data.id) : null, at = nowISO(), today = todayISO(), next = cleanSchedule(data.schedule);
    let schedules, fromTomorrow = false;
    if (!old) schedules = [Object.assign({ from: data.start }, next)];
    else if (sameSchedule(currentSchedule(old), next)) schedules = old.schedules;
    else {
      const answered = (when) => DOSES.some((d) => d.id.indexOf(old.id + '|') === 0 && when(d.id.split('|')[1]));
      if (!answered(() => true) && (old.start >= today || localDate(old.createdAt) === today)) schedules = [Object.assign({ from: data.start }, next)];
      else {
        fromTomorrow = answered((date) => date === today);
        const from = fromTomorrow ? addDaysISO(today, 1) : today;
        schedules = old.schedules.filter((s, i) => i === 0 || s.from < from).concat(Object.assign({ from }, next));
      }
    }
    const med = Object.assign({}, old, {
      id: old ? old.id : uid('med'), name: data.name.trim(), category: data.category, dose: (data.dose || '').trim(), amount: (data.amount || '').trim(), notes: (data.notes || '').trim(),
      remind: !!data.remind, alarm: !!(data.remind && data.alarm), start: data.start, end: data.end || null, endedAt: old ? old.endedAt || null : null, schedules,
      createdAt: old ? old.createdAt : at, updatedAt: at,
    });
    return setMeds(MEDS.filter((m) => m.id !== med.id).concat(med)) ? { med, fromTomorrow } : null;
  }
  const patchMed = (id, patch) => setMeds(MEDS.map((m) => (m.id === id ? Object.assign({}, m, patch, { updatedAt: nowISO() }) : m)));
  const endMed = (id) => patchMed(id, { endedAt: nowISO() });
  const reopenMed = (id) => patchMed(id, { endedAt: null });
  function removeMed(id) {
    return onPurpose(() => setMeds(MEDS.filter((m) => m.id !== id)) && setDoses(DOSES.filter((d) => d.id.indexOf(id + '|') !== 0)));
  }

  // ---------------------------------------------------------------
  // DOSES
  // ---------------------------------------------------------------
  function occurs(m, date) {
    const last = lastDay(m);
    if (date < m.start || (last && date > last)) return null;
    let i = 0;
    m.schedules.forEach((s, k) => { if (k && s.from <= date) i = k; });
    const s = m.schedules[i];
    if (s.type === 'sos') return null;
    if (s.type === 'weekly' && !(s.days || []).includes(weekdayOf(date))) return null;
    if (s.type === 'interval' && daysBetween(i ? s.from : m.start, date) % (s.every || 1) !== 0) return null;
    return s;
  }
  // Uma dose do dia: status 'tomada' | 'pulada' | 'adiada' | 'pendente' |
  // 'sem_registro'. `untracked`: era pra antes do cadastro (ou depois de
  // encerrar), então aparece se a pessoa quiser marcar, mas não conta contra ela.
  function doseOf(m, date, time) {
    const id = m.id + '|' + date + '|' + time, rec = doseById.get(id), today = todayISO(), hm = new Date().toTimeString().slice(0, 5);
    const status = !rec ? (date < today ? 'sem_registro' : 'pendente') : rec.s === 't' ? 'tomada' : rec.s === 'n' ? 'pulada' : rec.until > nowISO() ? 'adiada' : date < today ? 'sem_registro' : 'pendente';
    const born = localDate(m.createdAt), untracked = !rec && date === born && time < localTime(m.createdAt);
    return { id, med: m, date, time, status, answeredAt: rec ? rec.updatedAt : null, until: status === 'adiada' ? rec.until : null, untracked, late: status === 'pendente' && !untracked && date === today && time < hm };
  }
  function dosesOn(date) {
    const out = [], seen = {};
    MEDS.forEach((m) => {
      if (date < localDate(m.createdAt)) return; // antes de cadastrar não há o que cobrar
      const s = occurs(m, date), cut = m.endedAt && localDate(m.endedAt) === date ? localTime(m.endedAt) : null;
      (s ? s.times : []).forEach((time) => { if (!cut || time <= cut) { const d = doseOf(m, date, time); seen[d.id] = true; out.push(d); } });
    });
    // Respostas fora da agenda atual: horário antigo, uso avulso, dose marcada
    // pouco antes de encerrar.
    DOSES.forEach((d) => {
      const [medId, day, time] = d.id.split('|'), m = day === date && !seen[d.id] ? getMed(medId) : null;
      if (m) out.push(doseOf(m, day, time));
    });
    return out.sort((a, b) => a.time.localeCompare(b.time) || a.med.name.localeCompare(b.med.name, 'pt-BR'));
  }
  function getDose(id) { const [medId, date, time] = id.split('|'), m = getMed(medId); return m && time ? doseOf(m, date, time) : null; }
  // answer: 't' tomei, 'n' não tomei, 'z' adiar (com `until`), null desfaz.
  function answerDose(id, answer, until) {
    const rest = DOSES.filter((d) => d.id !== id);
    if (!answer) return onPurpose(() => setDoses(rest));
    const rec = { id, s: answer, updatedAt: nowISO() };
    if (answer === 'z') rec.until = until;
    return setDoses(rest.concat(rec));
  }
  // "Quando precisar": o horário é o de agora.
  function logUse(medId) {
    const id = medId + '|' + todayISO() + '|' + new Date().toTimeString().slice(0, 5);
    return answerDose(id, 't') ? id : null;
  }

  // Dias pra trás em que algo devia ter sido tomado. Dose de hoje ainda sem
  // resposta não conta contra; `pct` é null sem nada pra medir.
  function adherence(days, medId) {
    const today = todayISO(), out = { taken: 0, skipped: 0, missed: 0 };
    for (let i = 0; i < days; i++) {
      dosesOn(addDaysISO(today, -i)).forEach((d) => {
        if ((medId && d.med.id !== medId) || isSos(d.med) || d.untracked) return;
        if (d.status === 'tomada') out.taken++; else if (d.status === 'pulada') out.skipped++; else if (d.status === 'sem_registro') out.missed++;
      });
    }
    out.total = out.taken + out.skipped + out.missed;
    out.pct = out.total ? Math.round((out.taken / out.total) * 100) : null;
    return out;
  }
  const isSos = (m) => currentSchedule(m).type === 'sos';
  // Doses de um remédio, da mais nova pra mais antiga.
  function doseHistory(medId, days) {
    const out = [];
    for (let i = 0; i < days; i++) out.push(...dosesOn(addDaysISO(todayISO(), -i)).filter((d) => d.med.id === medId && d.status !== 'pendente').reverse());
    return out;
  }
  // Tratamentos com data marcada que acabam nos próximos dias.
  const endingSoon = (days) => listMeds().filter((m) => m.end && m.start <= todayISO() && m.end <= addDaysISO(todayISO(), days)).sort((a, b) => a.end.localeCompare(b.end));

  // ---------------------------------------------------------------
  // LEMBRETES E AGENDA
  // ---------------------------------------------------------------
  const withAmount = (m) => m.name + (m.dose ? ' ' + m.dose : '') + (m.amount ? ' (' + m.amount + ')' : '');
  // [{ tag, text, at, dose? }] do que ainda vai tocar hoje e amanhã.
  function upcomingReminders(days = 2) {
    const today = todayISO(), out = [], at = (date, time) => { const d = isoToDate(date), p = time.split(':'); d.setHours(Number(p[0]), Number(p[1]), 0, 0); return d; };
    for (let i = 0; i < days; i++) dosesOn(addDaysISO(today, i)).forEach((d) => {
      if (!d.med.remind || !['pendente', 'adiada'].includes(d.status)) return;
      out.push({ tag: d.id, dose: d.id, alarm: !!d.med.alarm, text: 'Hora de tomar: ' + withAmount(d.med), detail: 'Marcado pra ' + d.time + '.', at: d.until ? new Date(d.until) : at(d.date, d.time) });
    });
    listMeds().filter((m) => m.remind && m.end).forEach((m) => {
      const time = currentSchedule(m).times[0] || '09:00';
      out.push({ tag: m.id + '|fim-1', text: m.name + ': o tratamento termina amanhã.', detail: 'Fim do tratamento.', at: at(addDaysISO(m.end, -1), time) });
      out.push({ tag: m.id + '|fim', text: m.name + ': hoje é o último dia do tratamento.', detail: 'Fim do tratamento.', at: at(m.end, time) });
    });
    return out;
  }
  // Um evento que se repete por horário. null se não há mais nenhum dia.
  function calendarEvents(m) {
    const s = currentSchedule(m), DAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    let date = m.start > todayISO() ? m.start : todayISO();
    for (let i = 0; !occurs(m, date); i++) { if (i > 400 || (m.end && date > m.end)) return []; date = addDaysISO(date, 1); }
    let rule = s.type === 'weekly' ? 'FREQ=WEEKLY;BYDAY=' + s.days.map((d) => DAY[d]).join(',') : 'FREQ=DAILY' + (s.type === 'interval' ? ';INTERVAL=' + s.every : '');
    if (m.end) { const end = isoToDate(m.end); end.setHours(23, 59, 59); rule += ';UNTIL=' + end.toISOString().replace(/[-:]|\.\d+/g, ''); }
    return s.times.map((time) => ({ name: 'Tomar ' + withAmount(m), notes: m.notes, date, time, rrule: 'RRULE:' + rule }));
  }

  window.PdmHealth = {
    init, CATEGORIES, parseValue, parseRef, flagOf, isOut,
    listExams, getExam, saveExam, sameExam, removeExam,
    listIndicators, getIndicator, renameIndicator, indicatorKey,
    listMeds, listPastMeds, getMed, saveMed, patchMed, endMed, reopenMed, removeMed, currentSchedule, isCurrent, isSos, lastDay,
    dosesOn, getDose, answerDose, logUse, adherence, doseHistory, endingSoon, upcomingReminders, calendarEvents,
  };
})();
