// Treinos: fichas, sessões com séries e evolução por exercício.
// Camada de dados (window.PdmWorkouts); a tela é js/workouts-ui.js.
//
//   mestre-workouts          fichas ("Treino A"): o que pretendo fazer
//   mestre-workout-sessions  sessões: o que foi feito, série por série
//
// Cardio não tem séries: é UMA duração (guardada como uma série só, pra tudo
// o que lê sessão continuar valendo). Sessões antigas podem ter várias e a
// distância; elas são somadas na leitura.
//
// A sessão é um retrato: copia os exercícios da ficha ao começar, então
// mudar a ficha depois não reescreve o que já foi treinado (mesmo princípio
// da missão gerada por hábito). A sessão aberta também fica salva a cada
// série, então fechar o app no meio do treino não perde nada.
//
// O histórico de um exercício é casado pelo NOME (sem acento nem caixa), e
// não por id: "Supino reto" da ficha A e da ficha B são o mesmo exercício.

(function () {
  // Tipo do exercício: o que se anota em cada série.
  const TYPES = {
    carga: { name: 'Carga e repetições', fields: ['kg', 'reps'] },
    corpo: { name: 'Só repetições', fields: ['reps'] },
    tempo: { name: 'Tempo', fields: ['sec'] },
    cardio: { name: 'Cardio', fields: ['min'] },
  };
  const CATALOG = {
    Peito: ['Supino reto', 'Supino inclinado', 'Supino com halteres', 'Supino inclinado com halteres', 'Crucifixo', 'Crossover', 'Voador', 'Flexão de braço:corpo'],
    Costas: ['Puxada na frente', 'Remada curvada', 'Remada baixa', 'Remada unilateral', 'Barra fixa:corpo', 'Pulldown', 'Levantamento terra'],
    Ombros: ['Desenvolvimento com halteres', 'Desenvolvimento na máquina', 'Elevação lateral', 'Elevação frontal', 'Crucifixo inverso', 'Encolhimento'],
    Bíceps: ['Rosca direta', 'Rosca alternada', 'Rosca martelo', 'Rosca scott'],
    Tríceps: ['Tríceps na polia', 'Tríceps corda', 'Tríceps testa', 'Tríceps francês', 'Mergulho:corpo'],
    Pernas: ['Agachamento livre', 'Agachamento no Smith', 'Leg press', 'Cadeira extensora', 'Mesa flexora', 'Stiff', 'Afundo', 'Cadeira adutora', 'Cadeira abdutora', 'Panturrilha em pé', 'Panturrilha sentado'],
    Glúteos: ['Elevação pélvica', 'Glúteo no cabo', 'Agachamento sumô'],
    Abdômen: ['Abdominal:corpo', 'Abdominal infra:corpo', 'Abdominal na polia', 'Prancha:tempo', 'Prancha lateral:tempo'],
    Cardio: ['Caminhada:cardio', 'Corrida:cardio', 'Esteira:cardio', 'Bicicleta:cardio', 'Bicicleta ergométrica:cardio', 'Spinning:cardio', 'Elíptico:cardio', 'Escada:cardio', 'Remo:cardio', 'Natação:cardio', 'Pular corda:cardio', 'Futebol:cardio', 'Dança:cardio', 'HIIT:cardio'],
  };
  // Esforço de cada cardio em METs (múltiplos do gasto em repouso), em ritmo
  // moderado, arredondados do Compendium of Physical Activities.
  const METS = {
    'Caminhada': 3.8, 'Corrida': 9, 'Esteira': 6, 'Bicicleta': 7.5, 'Bicicleta ergométrica': 6.8, 'Spinning': 8.5, 'Elíptico': 5,
    'Escada': 8.8, 'Remo': 7, 'Natação': 6, 'Pular corda': 11, 'Futebol': 7, 'Dança': 5.5, 'HIIT': 8,
  };
  const DEFAULT_MET = 6; // cardio inventado pela pessoa
  const DEFAULT_KG = 70; // sem nenhum peso registrado; a tela avisa
  const EXERCISES = [];
  Object.keys(CATALOG).forEach((group) => CATALOG[group].forEach((s) => { const [name, type] = s.split(':'); EXERCISES.push({ name, group, type: type || 'carga' }); }));

  // [nome, séries, repetições]
  const PRESETS = [
    { key: 'abc', name: 'ABC', hint: '3 fichas: empurrar, puxar e pernas. Bom pra 3 a 6 dias por semana.', workouts: [
      ['Treino A: peito, ombro e tríceps', [['Supino reto', 4, 10], ['Supino inclinado com halteres', 3, 10], ['Crossover', 3, 12], ['Desenvolvimento com halteres', 3, 10], ['Elevação lateral', 3, 15], ['Tríceps corda', 3, 12]]],
      ['Treino B: costas e bíceps', [['Puxada na frente', 4, 10], ['Remada curvada', 3, 10], ['Remada baixa', 3, 12], ['Crucifixo inverso', 3, 15], ['Rosca direta', 3, 10], ['Rosca martelo', 3, 12]]],
      ['Treino C: pernas e abdômen', [['Agachamento livre', 4, 10], ['Leg press', 3, 12], ['Cadeira extensora', 3, 12], ['Mesa flexora', 3, 12], ['Panturrilha em pé', 4, 15], ['Prancha', 3, 40]]],
    ] },
    { key: 'full', name: 'Corpo todo', hint: '2 fichas que se alternam. Bom pra 2 ou 3 dias por semana.', workouts: [
      ['Corpo todo 1', [['Agachamento livre', 3, 10], ['Supino reto', 3, 10], ['Remada curvada', 3, 10], ['Desenvolvimento com halteres', 3, 12], ['Prancha', 3, 30]]],
      ['Corpo todo 2', [['Leg press', 3, 12], ['Puxada na frente', 3, 10], ['Supino inclinado com halteres', 3, 10], ['Stiff', 3, 10], ['Abdominal', 3, 15]]],
    ] },
    { key: 'casa', name: 'Em casa', hint: '1 ficha sem aparelho nenhum.', workouts: [
      ['Treino em casa', [['Flexão de braço', 4, 10], ['Agachamento sem peso', 4, 15], ['Afundo sem peso', 3, 12], ['Abdominal', 3, 15], ['Prancha', 3, 30]]],
    ] },
  ];
  const HOME_ONLY = { 'Agachamento sem peso': 'Pernas', 'Afundo sem peso': 'Pernas' };
  Object.keys(HOME_ONLY).forEach((name) => EXERCISES.push({ name, group: HOME_ONLY[name], type: 'corpo' }));

  let WORKOUTS = [];
  let SESSIONS = [];

  async function read(key) {
    try { const r = await window.storage.get(key); const v = r ? JSON.parse(r.value) : []; return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }
  async function write(key, value) {
    try { await window.storage.set(key, JSON.stringify(value)); }
    catch (e) { if (window.PdmCore) window.PdmCore.toast('Erro ao salvar o treino.'); }
  }
  const saveWorkouts = () => write('mestre-workouts', WORKOUTS);
  const saveSessions = () => write('mestre-workout-sessions', SESSIONS);
  const now = () => new Date().toISOString();
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const num = (v) => { const n = Number(String(v).replace(',', '.')); return v === '' || v == null || !isFinite(n) || n < 0 ? null : n; };

  async function init() {
    WORKOUTS = await read('mestre-workouts');
    SESSIONS = await read('mestre-workout-sessions');
  }

  // ---------------------------------------------------------------
  // EXERCÍCIOS
  // ---------------------------------------------------------------
  function findExercise(name) { const n = norm(name); return EXERCISES.find((e) => norm(e.name) === n) || null; }
  // Catálogo + os que a pessoa inventou (vivem nas fichas e sessões dela).
  function searchExercises(query) {
    const words = norm(query).split(/\s+/).filter(Boolean), seen = {}, out = [];
    const add = (e) => { const k = norm(e.name); if (!seen[k]) { seen[k] = true; out.push(e); } };
    EXERCISES.forEach(add);
    WORKOUTS.concat(SESSIONS).forEach((w) => (w.exercises || []).forEach((e) => add({ name: e.name, type: e.type, group: 'Meus' })));
    return out.filter((e) => { const n = norm(e.name + ' ' + e.group); return words.every((w) => n.indexOf(w) !== -1); });
  }
  function makeExercise(name, type, sets, target) {
    const known = findExercise(name), t = type || (known ? known.type : 'carga');
    return { id: uid('ex'), name: name.trim(), type: t, sets: t === 'cardio' ? 1 : sets || 3, target: target || null };
  }

  // ---------------------------------------------------------------
  // FICHAS
  // ---------------------------------------------------------------
  function listWorkouts() { return WORKOUTS.filter((w) => !w.archivedAt); }
  function getWorkout(id) { return WORKOUTS.find((w) => w.id === id) || null; }
  function saveWorkout(data) {
    let w = data.id ? getWorkout(data.id) : null;
    if (!w) { w = { id: uid('wk'), createdAt: now(), archivedAt: null }; WORKOUTS.push(w); }
    Object.assign(w, { name: data.name.trim(), exercises: data.exercises, rest: data.rest != null ? data.rest : 90, updatedAt: now() });
    saveWorkouts();
    return w;
  }
  function addPreset(key) {
    PRESETS.find((p) => p.key === key).workouts.forEach(([name, list]) => saveWorkout({ name, exercises: list.map(([n, sets, target]) => makeExercise(n, null, sets, target)) }));
  }
  function setArchived(id, archived) { const w = getWorkout(id); if (w) { w.archivedAt = archived ? now() : null; w.updatedAt = now(); saveWorkouts(); } }

  // ---------------------------------------------------------------
  // SESSÕES
  // ---------------------------------------------------------------
  function getSession(id) { return SESSIONS.find((s) => s.id === id) || null; }
  function getActive() { return SESSIONS.find((s) => !s.finishedAt) || null; }
  const byDate = (a, b) => b.date.localeCompare(a.date) || (b.startedAt || '').localeCompare(a.startedAt || '');
  function listSessions() { return SESSIONS.filter((s) => s.finishedAt).sort(byDate); }

  function doneSets(e) {
    const done = (e.sets || []).filter((s) => s.done);
    if (e.type !== 'cardio' || done.length < 2) return done;
    const sum = (f) => done.reduce((n, s) => n + (s[f] || 0), 0);
    return [{ done: true, min: sum('min'), km: sum('km') || null }];
  }
  // A última vez que este exercício foi feito, pra servir de ponto de partida.
  function lastTime(name, type, exceptId) {
    const n = norm(name);
    for (const s of listSessions()) {
      if (s.id === exceptId) continue;
      const e = s.exercises.find((x) => norm(x.name) === n && x.type === type && doneSets(x).length);
      if (e) return { date: s.date, sets: doneSets(e) };
    }
    return null;
  }
  // Séries em branco já preenchidas com o que foi feito da última vez.
  function blankSets(name, type, count, target) {
    const last = lastTime(name, type);
    return Array.from({ length: count }, (_, i) => {
      const prev = last && (last.sets[i] || last.sets[last.sets.length - 1]), set = { done: false };
      TYPES[type].fields.forEach((f) => { set[f] = prev && prev[f] != null ? prev[f] : (f !== 'kg' && target ? target : null); });
      return set;
    });
  }
  function toSessionExercise(e) { return { id: uid('sx'), name: e.name, type: e.type, target: e.target || null, sets: blankSets(e.name, e.type, e.type === 'cardio' ? 1 : e.sets, e.target) }; }

  function startSession(workoutId, date) {
    const active = getActive();
    if (active) return active;
    const w = workoutId ? getWorkout(workoutId) : null;
    const s = {
      id: uid('ws'), workoutId: w ? w.id : null, name: w ? w.name : 'Treino livre', rest: w ? w.rest : 90,
      date: date || todayISO(), startedAt: now(), finishedAt: null, durationMin: null, notes: '',
      exercises: w ? w.exercises.map(toSessionExercise) : [], xpAwarded: null, xpCategory: null, updatedAt: now(),
    };
    SESSIONS.push(s);
    saveSessions();
    return s;
  }
  // Toda edição da sessão passa por aqui: mexe, carimba e salva.
  function editSession(id, fn) {
    const s = getSession(id);
    if (!s) return null;
    fn(s);
    s.updatedAt = now();
    saveSessions();
    return s;
  }
  const inExercise = (id, exId, fn) => editSession(id, (s) => { const e = s.exercises.find((x) => x.id === exId); if (e) fn(e, s); });
  function addExercise(id, name, type) { const e = makeExercise(name, type, 3, null); return editSession(id, (s) => { s.exercises.push(toSessionExercise(e)); }); }
  function removeExercise(id, exId) { return editSession(id, (s) => { s.exercises = s.exercises.filter((e) => e.id !== exId); }); }
  function addSet(id, exId) {
    return inExercise(id, exId, (e) => {
      const last = e.sets[e.sets.length - 1];
      e.sets.push(last ? Object.assign({}, last, { done: false }) : blankSets(e.name, e.type, 1, e.target)[0]);
    });
  }
  function removeSet(id, exId) { return inExercise(id, exId, (e) => { e.sets.pop(); }); }
  function setValue(id, exId, i, fieldName, value) { return inExercise(id, exId, (e) => { if (e.sets[i]) e.sets[i][fieldName] = num(value); }); }
  function setDone(id, exId, i, done) { return inExercise(id, exId, (e) => { if (e.sets[i]) e.sets[i].done = done; }); }

  // Termina e devolve { result (gamificação), records }, ou null se nenhuma
  // série foi feita: treino vazio não conta como treino.
  function finishSession(id, durationMin) {
    const s = getSession(id);
    if (!s || s.finishedAt || !s.exercises.some((e) => doneSets(e).length)) return null;
    const records = sessionRecords(s);
    // Só fica o que foi feito: série não marcada não é história.
    s.exercises.forEach((e) => { e.sets = doneSets(e); });
    s.exercises = s.exercises.filter((e) => e.sets.length);
    s.finishedAt = now();
    s.durationMin = durationMin;
    s.xpCategory = 'saude';
    const result = window.PdmGamification ? PdmGamification.recordWorkoutCompleted({ category: s.xpCategory, label: s.name, durationMin }) : null;
    s.xpAwarded = result ? result.xpGained : null;
    s.updatedAt = now();
    saveSessions();
    return { result, records };
  }
  // Só o cardio, sem abrir um treino: já nasce terminado.
  function logCardio(name, min, date) {
    const e = toSessionExercise(makeExercise(name, 'cardio'));
    e.sets = [{ done: true, min }];
    const s = { id: uid('ws'), workoutId: null, name: e.name, rest: 0, date, startedAt: now(), finishedAt: null, durationMin: null, notes: '', exercises: [e], xpAwarded: null, xpCategory: null, updatedAt: now() };
    SESSIONS.push(s);
    return finishSession(s.id, Math.round(min));
  }
  function deleteSession(id) {
    const s = getSession(id);
    if (!s) return null;
    SESSIONS = SESSIONS.filter((x) => x.id !== id);
    if (s.xpAwarded) PdmGamification.revertMissionCompletion({ xpAwarded: s.xpAwarded, category: s.xpCategory });
    saveSessions();
    return s;
  }

  // ---------------------------------------------------------------
  // GASTO DO CARDIO
  // ---------------------------------------------------------------
  // Calculado na leitura, nunca salvo: corrigir o peso ou a duração corrige o
  // gasto. Desconta 1 MET porque o que o corpo queima parado já faz parte da
  // meta diária; contar de novo inflaria o saldo.
  function cardioKcal(name, min, kg) {
    const n = norm(name), known = Object.keys(METS).find((k) => norm(k) === n);
    return Math.round(((known ? METS[known] : DEFAULT_MET) - 1) * (kg || DEFAULT_KG) * (min || 0) / 60);
  }
  const cardioOf = (s, kg) => s.exercises.filter((e) => e.type === 'cardio' && doneSets(e).length).map((e) => { const min = doneSets(e)[0].min || 0; return { sessionId: s.id, name: e.name, min, kcal: cardioKcal(e.name, min, kg) }; });
  // Os cardios terminados de um dia. Quem chama informa o peso (PdmBody).
  function cardioOn(date, kg) { return listSessions().filter((s) => s.date === date).reduce((out, s) => out.concat(cardioOf(s, kg)), []); }

  // ---------------------------------------------------------------
  // EVOLUÇÃO
  // ---------------------------------------------------------------
  // Força estimada pra uma repetição (Epley). Deixa comparar 60 kg x 10 com
  // 70 kg x 5. Acima de 12 repetições a estimativa perde o sentido.
  function oneRepMax(set) { return set.kg && set.reps ? set.kg * (1 + Math.min(set.reps, 12) / 30) : 0; }
  const METRIC = {
    carga: { label: 'Força estimada', unit: 'kg', of: oneRepMax },
    corpo: { label: 'Mais repetições', unit: 'reps', of: (s) => s.reps || 0 },
    tempo: { label: 'Maior tempo', unit: 's', of: (s) => s.sec || 0 },
    cardio: { label: 'Mais tempo', unit: 'min', of: (s) => s.min || 0 },
  };
  function bestSet(e) {
    const of = METRIC[e.type].of;
    return doneSets(e).reduce((best, s) => (!best || of(s) > of(best) ? s : best), null);
  }
  function describeSet(type, s) {
    const n = (v) => String(Math.round(v * 100) / 100).replace('.', ',');
    if (type === 'carga') return (s.kg ? n(s.kg) + ' kg × ' : '') + (s.reps || 0);
    if (type === 'corpo') return (s.reps || 0) + ' reps';
    if (type === 'tempo') return (s.sec || 0) + ' s';
    return [s.min ? n(s.min) + ' min' : '', s.km ? n(s.km) + ' km' : ''].filter(Boolean).join(' · ') || '—';
  }
  function volume(session) {
    return session.exercises.reduce((sum, e) => sum + (e.type === 'carga' ? doneSets(e).reduce((v, s) => v + (s.kg || 0) * (s.reps || 0), 0) : 0), 0);
  }
  // Histórico de um exercício, do mais antigo ao mais novo.
  // Só do tipo mais recente: segundos e minutos não cabem no mesmo gráfico.
  function exerciseHistory(name, type) {
    const n = norm(name), out = [];
    listSessions().reverse().forEach((s) => s.exercises.forEach((e) => {
      if (norm(e.name) !== n || !doneSets(e).length) return;
      const best = bestSet(e);
      out.push({ sessionId: s.id, date: s.date, type: e.type, best, value: METRIC[e.type].of(best), sets: doneSets(e) });
    }));
    const t = type || (out.length ? out[out.length - 1].type : null);
    return out.filter((h) => h.type === t);
  }
  function listTrained() {
    const seen = new Map();
    listSessions().forEach((s) => s.exercises.forEach((e) => {
      const k = norm(e.name), cur = seen.get(k);
      if (cur) cur.count += 1; else seen.set(k, { name: e.name, type: e.type, count: 1, last: s.date });
    }));
    return Array.from(seen.values());
  }
  function previousBest(name, type, exceptId) {
    return exerciseHistory(name, type).filter((h) => h.sessionId !== exceptId).reduce((max, h) => Math.max(max, h.value), 0);
  }
  // Recorde exige ter uma marca anterior: a primeira vez não bate nada.
  function isRecord(session, e, set) {
    const prev = previousBest(e.name, e.type, session.id);
    return !!(prev && set.done && METRIC[e.type].of(set) > prev + 0.001);
  }
  function sessionRecords(session) {
    return session.exercises.map((e) => { const s = bestSet(e); return s && isRecord(session, e, s) ? { name: e.name, text: describeSet(e.type, s) } : null; }).filter(Boolean);
  }
  // Semanas de segunda a domingo, da mais antiga à atual.
  function weeklySummary(weeks) {
    const today = todayISO(), monday = addDaysISO(today, -((weekdayOf(today) + 6) % 7));
    const all = listSessions();
    return Array.from({ length: weeks }, (_, i) => {
      const start = addDaysISO(monday, -7 * (weeks - 1 - i)), end = addDaysISO(start, 6);
      const list = all.filter((s) => s.date >= start && s.date <= end);
      return { start, count: list.length, volume: Math.round(list.reduce((v, s) => v + volume(s), 0)), minutes: list.reduce((m, s) => m + (s.durationMin || 0), 0) };
    });
  }
  // A ficha que está há mais tempo sem ser feita é a próxima da fila.
  function nextWorkout() {
    const last = {};
    listSessions().forEach((s) => { if (s.workoutId && !last[s.workoutId]) last[s.workoutId] = s.startedAt; });
    return listWorkouts().slice().sort((a, b) => (last[a.id] || '').localeCompare(last[b.id] || ''))[0] || null;
  }
  function lastDone(workoutId) { const s = listSessions().find((x) => x.workoutId === workoutId); return s ? s.date : null; }

  window.PdmWorkouts = {
    init, TYPES, PRESETS, METRIC, searchExercises, findExercise, makeExercise,
    listWorkouts, getWorkout, saveWorkout, addPreset, setArchived, nextWorkout, lastDone,
    getSession, getActive, listSessions, startSession, editSession, addExercise, removeExercise, addSet, removeSet, setValue, setDone,
    finishSession, deleteSession, logCardio, cardioKcal, cardioOf, cardioOn, DEFAULT_KG, lastTime, describeSet, volume, exerciseHistory, listTrained, isRecord, sessionRecords, weeklySummary,
  };
})();
