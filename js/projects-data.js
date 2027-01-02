// Projetos: tarefas com lembrete, listas, projetos e planos de estudo.
// Camada de dados (window.PdmProjects); a tela é js/projects-ui.js.
//
// Duas chaves, de propósito separadas:
//   mestre-projects  os "espaços": { kind: 'projeto' | 'estudo' | 'lista' }
//   mestre-tasks     as tarefas, numa lista só, cada uma apontando pro espaço
// Tarefas soltas numa lista própria (em vez de dentro do projeto) é o que
// permite dois aparelhos mexerem em tarefas diferentes do mesmo projeto e a
// sincronização juntar tudo, item por item (js/merge.js).
//
// Tarefa não é Missão. Missão nasce de um hábito, vale só no seu dia e custa
// XP se passar. Tarefa pode nem ter data e, atrasada, só fica marcada como
// atrasada. Por isso as duas não se convertem uma na outra.

(function () {
  const KINDS = {
    projeto: { name: 'Projeto', plural: 'Projetos', icon: 'briefcase' },
    estudo: { name: 'Plano de estudo', plural: 'Planos de estudo', icon: 'book' },
    lista: { name: 'Lista', plural: 'Listas', icon: 'checklist' },
  };
  // Por que a questão foi errada. A causa mais frequente diz o que mudar.
  const ERROR_CAUSES = ['Não sabia o conceito', 'Não sabia o próximo passo', 'Li rápido demais', 'Fiquei entre duas', 'Tradução'];
  // Revisão espaçada do caderno de erros: dias até a próxima volta.
  const REVIEW_STEPS = [2, 7, 21, 45];

  let PROJECTS = [];
  let TASKS = [];

  async function read(key) {
    try {
      const r = await window.storage.get(key);
      const v = r ? JSON.parse(r.value) : [];
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }
  async function write(key, value) {
    try { await window.storage.set(key, JSON.stringify(value)); }
    catch (e) { if (window.PdmCore) window.PdmCore.toast('Erro ao salvar. Tente de novo.'); }
  }
  const saveProjects = () => write('mestre-projects', PROJECTS);
  const saveTasks = () => write('mestre-tasks', TASKS);
  const now = () => new Date().toISOString();
  // Apagar muita coisa de uma vez parece defeito pra proteção da nuvem
  // (js/sync.js), que seguraria o envio e perguntaria na Home. Aqui foi a
  // pessoa que pediu, então avisa que é de propósito.
  function onPurpose(save) {
    if (window.PdmSync) window.PdmSync.allowDestructive();
    save();
    if (window.PdmSync) window.PdmSync.endDestructive();
  }

  async function init() {
    PROJECTS = await read('mestre-projects');
    TASKS = await read('mestre-tasks');
  }

  // ---------------------------------------------------------------
  // PROJETOS
  // ---------------------------------------------------------------
  function listProjects(kind) {
    return PROJECTS.filter((p) => !p.archivedAt && (!kind || p.kind === kind));
  }
  function listArchived() { return PROJECTS.filter((p) => p.archivedAt); }
  function getProject(id) { return PROJECTS.find((p) => p.id === id) || null; }

  function createProject(data) {
    const kind = KINDS[data.kind] ? data.kind : 'projeto';
    const p = {
      id: uid('proj'), kind,
      title: (data.title || '').trim() || KINDS[kind].name,
      description: (data.description || '').trim(),
      icon: data.icon || KINDS[kind].icon, color: data.color || 'gold',
      goalId: data.goalId || null,
      skill: data.skill || null, // habilidade que recebe o XP das tarefas
      targetDate: data.targetDate || null,
      sections: [], archivedAt: null, createdAt: now(), updatedAt: now(),
    };
    if (kind === 'estudo') Object.assign(p, { domains: [], mocks: [], errors: [], routine: [] });
    PROJECTS.push(p);
    saveProjects();
    return p;
  }

  // Cria o projeto já com etapas e tarefas, de um modelo ou de um texto colado.
  function createFromPlan(data, plan) {
    const p = createProject(data);
    p.sections = (plan.sections || []).map((s) => ({ id: uid('sec'), title: s.title, start: s.start || null, end: s.end || null, updatedAt: now() }));
    if (p.kind === 'estudo') {
      ['domains', 'mocks', 'routine'].forEach((k) => { p[k] = (plan[k] || []).map((x) => Object.assign({ id: uid(k.slice(0, 3)), updatedAt: now() }, x)); });
    }
    let order = 0;
    (plan.sections || []).forEach((s, i) => (s.tasks || []).forEach((t) => {
      TASKS.push(newTask(Object.assign({ projectId: p.id, sectionId: p.sections[i].id }, t), order++));
    }));
    saveProjects(); saveTasks();
    return p;
  }

  function touch(p) { p.updatedAt = now(); saveProjects(); return p; }
  function updateProject(id, patch) {
    const p = getProject(id);
    if (!p) return null;
    ['title', 'description', 'icon', 'color', 'goalId', 'skill', 'targetDate'].forEach((k) => { if (patch[k] !== undefined) p[k] = patch[k]; });
    return touch(p);
  }
  function setMain(id) { markMain(PROJECTS, id); saveProjects(); }
  // Arquivar preserva tudo e tira da vista (inclusive as tarefas de hoje).
  function archiveProject(id) { const p = getProject(id); if (p) { p.archivedAt = now(); touch(p); } }
  function restoreProject(id) { const p = getProject(id); if (p) { p.archivedAt = null; touch(p); } }
  function deleteProject(id) {
    PROJECTS = PROJECTS.filter((p) => p.id !== id);
    TASKS = TASKS.filter((t) => t.projectId !== id);
    onPurpose(() => { saveProjects(); saveTasks(); });
  }

  // Sub-listas do projeto: etapas, simulados, caderno de erros...
  function addItem(projectId, list, data) {
    const p = getProject(projectId);
    if (!p) return null;
    const item = Object.assign({ id: uid(list.slice(0, 3)) }, data, { updatedAt: now() });
    p[list] = (p[list] || []).concat([item]);
    touch(p);
    return item;
  }
  function updateItem(projectId, list, itemId, patch) {
    const p = getProject(projectId);
    const item = p && (p[list] || []).find((x) => x.id === itemId);
    if (!item) return null;
    Object.assign(item, patch, { updatedAt: now() });
    touch(p);
    return item;
  }
  function removeItem(projectId, list, itemId) {
    const p = getProject(projectId);
    if (!p) return;
    p[list] = (p[list] || []).filter((x) => x.id !== itemId);
    // Etapa removida não leva as tarefas junto: elas ficam no projeto.
    if (list === 'sections') {
      TASKS.forEach((t) => { if (t.sectionId === itemId) { t.sectionId = null; t.updatedAt = now(); } });
      saveTasks();
    }
    touch(p);
  }

  // ---------------------------------------------------------------
  // TAREFAS
  // ---------------------------------------------------------------
  function newTask(data, order) {
    return {
      id: uid('task'), projectId: data.projectId || null, sectionId: data.sectionId || null,
      title: (data.title || '').trim(), notes: (data.notes || '').trim(),
      date: data.date || null, time: data.date && data.time ? data.time : null,
      remind: data.remind != null ? data.remind : null, // minutos antes; null = sem lembrete
      alarm: !!(data.remind != null && data.alarm),
      priority: data.priority || 'normal',
      checklist: data.checklist || [],
      done: !!data.done, completedAt: data.done ? now() : null, xpAwarded: null, xpCategory: null,
      gcalEventId: null, order: order != null ? order : Date.now(), createdAt: now(), updatedAt: now(),
    };
  }
  function createTask(data) {
    if (!(data.title || '').trim()) return null;
    const t = newTask(data);
    TASKS.push(t);
    saveTasks();
    return t;
  }
  function getTask(id) { return TASKS.find((t) => t.id === id) || null; }
  function updateTask(id, patch) {
    const t = getTask(id);
    if (!t) return null;
    ['title', 'notes', 'date', 'time', 'remind', 'alarm', 'priority', 'checklist', 'projectId', 'sectionId', 'gcalEventId'].forEach((k) => { if (patch[k] !== undefined) t[k] = patch[k]; });
    if (!t.date) t.time = null;
    if (!t.time) t.remind = null; // lembrete precisa de uma hora pra tocar
    if (t.remind == null) t.alarm = false;
    t.updatedAt = now();
    saveTasks();
    return t;
  }
  function deleteTask(id) {
    const t = getTask(id);
    TASKS = TASKS.filter((x) => x.id !== id);
    saveTasks();
    return t;
  }
  // Desfazer exclusão: devolve exatamente o que saiu.
  function putTask(t) {
    if (!t || getTask(t.id)) return;
    t.updatedAt = now();
    TASKS.push(t);
    saveTasks();
  }

  // Item de lista não dá XP: riscar "leite" não é evolução.
  function givesXp(t) {
    const p = t.projectId ? getProject(t.projectId) : null;
    return !p || p.kind !== 'lista';
  }
  // Devolve o resultado da gamificação pra UI mostrar, ou null.
  function toggleTask(id) {
    const t = getTask(id);
    if (!t) return null;
    let result = null;
    t.done = !t.done;
    t.completedAt = t.done ? now() : null;
    if (t.done && givesXp(t) && window.PdmGamification) {
      const p = t.projectId ? getProject(t.projectId) : null;
      t.xpCategory = p && p.skill ? p.skill : null;
      result = PdmGamification.recordTaskCompleted({ category: t.xpCategory, label: t.title });
      t.xpAwarded = result.xpGained;
    } else if (!t.done && t.xpAwarded) {
      PdmGamification.revertMissionCompletion({ xpAwarded: t.xpAwarded, category: t.xpCategory });
      t.xpAwarded = null; t.xpCategory = null;
    }
    t.updatedAt = now();
    saveTasks();
    return result;
  }
  function clearDone(projectId) {
    const gone = TASKS.filter((t) => t.projectId === projectId && t.done);
    TASKS = TASKS.filter((t) => gone.indexOf(t) === -1);
    onPurpose(saveTasks);
    return gone;
  }

  // ---------------------------------------------------------------
  // CONSULTAS
  // ---------------------------------------------------------------
  const PRIORITY = { alta: 0, normal: 1, baixa: 2 };
  function byWhen(a, b) {
    return (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '99').localeCompare(b.time || '99') ||
      (PRIORITY[a.priority] - PRIORITY[b.priority]) || a.order - b.order;
  }
  const byOrder = (a, b) => a.order - b.order;
  function visible(t) {
    if (!t.projectId) return true;
    const p = getProject(t.projectId);
    return !!p && !p.archivedAt;
  }
  function isLate(t) {
    if (t.done || !t.date) return false;
    const today = todayISO();
    return t.date < today || (t.date === today && !!t.time && t.time < new Date().toTimeString().slice(0, 5));
  }
  function listTasks(projectId) { return TASKS.filter((t) => t.projectId === (projectId || null)).sort(byOrder); }
  function listTasksForDate(iso) { return TASKS.filter((t) => visible(t) && t.date === iso).sort(byWhen); }
  // O que mostrar num dia da agenda: em aberto primeiro e, hoje, o que ficou pra trás.
  function listForDay(iso) {
    const day = listTasksForDate(iso);
    return (iso === todayISO() ? listOpenUntil(iso) : day.filter((t) => !t.done)).concat(day.filter((t) => t.done));
  }
  // Em aberto nos projetos e planos: o que tem data e, no plano de estudo, só a
  // etapa de agora (um plano inteiro de uma vez seriam dezenas de linhas).
  function listFromProjects() {
    return TASKS.filter((t) => {
      const p = !t.done && t.projectId ? getProject(t.projectId) : null;
      if (!p || p.archivedAt || p.kind === 'lista') return false;
      const now = t.date || p.kind !== 'estudo' ? null : currentSection(p);
      return t.date || p.kind !== 'estudo' || (now ? now.id === t.sectionId : !t.sectionId);
    }).sort((a, b) => (!a.date - !b.date) || (a.date ? byWhen(a, b) : byOrder(a, b)));
  }
  // 'hoje' inclui o que ficou pra trás; tarefa sem data de lista fica na lista.
  function listInbox(filter) {
    const today = todayISO();
    const all = TASKS.filter(visible);
    if (filter === 'feitas') return all.filter((t) => t.done && givesXp(t)).sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || '')).slice(0, 40);
    const open = all.filter((t) => !t.done);
    if (filter === 'proximas') return open.filter((t) => t.date && t.date > today).sort(byWhen);
    if (filter === 'sem-data') return open.filter((t) => !t.date && !t.projectId).sort(byOrder);
    return listOpenUntil(today);
  }
  // O que está aberto num dia, com o que ficou pra trás.
  function listOpenUntil(iso) { return TASKS.filter((t) => visible(t) && !t.done && t.date && t.date <= iso).sort(byWhen); }

  function progress(projectId) {
    const list = TASKS.filter((t) => t.projectId === projectId);
    const done = list.filter((t) => t.done).length;
    return { total: list.length, done, pct: list.length ? Math.round((done / list.length) * 100) : 0 };
  }
  function daysLeft(p) { return p.targetDate ? daysBetween(todayISO(), p.targetDate) : null; }
  // A etapa em que o plano está hoje: a que contém a data ou, entre duas, a última que já começou.
  function currentSection(p) {
    const today = todayISO();
    const dated = (p.sections || []).filter((s) => s.start && s.start <= today);
    const s = dated[dated.length - 1];
    return s && (!p.targetDate || p.targetDate >= today) ? s : null;
  }

  // ---------------------------------------------------------------
  // SIMULADOS E CADERNO DE ERROS (plano de estudo)
  // ---------------------------------------------------------------
  // Nota ponderada pelos pesos dos domínios. Devolve null enquanto faltar
  // algum: média de nota incompleta seria um número inventado.
  function mockScore(p, m) {
    const domains = p.domains || [];
    if (!domains.length) return m.score != null ? m.score : null;
    const scores = m.scores || {};
    if (domains.some((d) => scores[d.id] == null)) return m.id === BASELINE && m.score != null ? m.score : null;
    const weight = domains.reduce((sum, d) => sum + (Number(d.weight) || 0), 0) || 1;
    return Math.round(domains.reduce((sum, d) => sum + scores[d.id] * (Number(d.weight) || 0), 0) / weight);
  }
  // Linha de base: o que a pessoa acerta antes de estudar. Mora na lista de
  // simulados com id fixo, então entra de graça na nuvem, no backup e na junção,
  // e dois aparelhos nunca criam duas. Sem todas as áreas, vale o total.
  const BASELINE = 'baseline';
  const getBaseline = (p) => (p.mocks || []).find((m) => m.id === BASELINE) || null;
  const listMocks = (p) => (p.mocks || []).filter((m) => m.id !== BASELINE);
  // `areas`: { idDaÁrea: [acertos, questões] }; questões null = já é porcentagem.
  function baselineFrom(p, { date, total, areas }) {
    const pct = (x) => Math.round(x[1] ? (x[0] / x[1]) * 100 : x[0]);
    const all = (p.domains || []).map((d) => areas[d.id]), sum = (i) => all.reduce((n, x) => n + x[i], 0);
    const whole = all.length && all.every((x) => x && x[1]) ? [sum(0), sum(1)] : total;
    const scores = {};
    Object.keys(areas).forEach((id) => { scores[id] = pct(areas[id]); });
    return { id: BASELINE, title: 'Linha de base', date, target: null, total: whole || null, areas, scores, score: whole ? pct(whole) : null };
  }
  function addError(projectId, data) {
    return addItem(projectId, 'errors', { rule: data.rule.trim(), cue: (data.cue || '').trim(), domain: data.domain || null, cause: data.cause, at: now(), step: 0, reviewAt: addDaysISO(todayISO(), REVIEW_STEPS[0]) });
  }
  // Lembrou: a próxima volta fica mais longe. Não lembrou: recomeça.
  function reviewError(projectId, errorId, remembered) {
    const p = getProject(projectId);
    const e = p && (p.errors || []).find((x) => x.id === errorId);
    if (!e) return null;
    const step = remembered ? (e.step || 0) + 1 : 0;
    const mastered = step >= REVIEW_STEPS.length;
    return updateItem(projectId, 'errors', errorId, { step, reviewAt: mastered ? null : addDaysISO(todayISO(), REVIEW_STEPS[step]) });
  }
  function errorsToReview(p) { const t = todayISO(); return (p.errors || []).filter((e) => e.reviewAt && e.reviewAt <= t); }
  function countBy(p, key) {
    const n = {};
    (p.errors || []).forEach((e) => { if (e[key]) n[e[key]] = (n[e[key]] || 0) + 1; });
    return Object.entries(n).sort((a, b) => b[1] - a[1]);
  }

  // ---------------------------------------------------------------
  // LEITURA DE TEXTO
  // ---------------------------------------------------------------
  const noAccent = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const DAY_WORDS = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };

  // dd/mm (com ou sem ano). Sem ano, é a próxima vez que essa data chega;
  // `past` aceita a do ano corrente mesmo que já tenha passado.
  function parseDayMonth(text, past) {
    const m = /(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?/.exec(text || '');
    if (!m) return null;
    const today = todayISO();
    let year = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : Number(today.slice(0, 4));
    const make = (y) => { const d = new Date(y, m[2] - 1, m[1]); return d.getMonth() === m[2] - 1 && d.getDate() === Number(m[1]) ? dateToISO(d) : null; };
    let iso = make(year);
    if (iso && !m[3] && !past && iso < today) iso = make(year + 1);
    return iso;
  }

  // "Pagar luz amanhã 9h" -> { title: 'Pagar luz', date, time }. Só reconhece
  // o que tem certeza; o resto continua no título.
  function parseQuickTask(text) {
    const out = { title: text.trim(), date: null, time: null };
    const cut = (re, fn) => {
      const plain = noAccent(out.title); // mesmo comprimento: a posição serve no original
      const m = plain.length === out.title.length ? re.exec(plain) : null;
      if (!m) return;
      const v = fn(m);
      if (v === false) return;
      out.title = (out.title.slice(0, m.index) + ' ' + out.title.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
    };
    cut(/(?:^|\s)(as\s+)?([01]?\d|2[0-3])(?:h([0-5]\d)?|:([0-5]\d))(?=\s|$)/, (m) => {
      if (!m[1] && !m[3] && !m[4] && Number(m[2]) < 6) return false; // "estudar 2h" é duração, não hora
      out.time = m[2].padStart(2, '0') + ':' + (m[3] || m[4] || '00');
    });
    cut(/(?:^|\s)(?:em\s+|dia\s+|ate\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?=\s|$)(?!\s+(?:kg|g|l|ml|litros?|xicaras?|colher\w*|copos?|de)\b)/, (m) => { const d = parseDayMonth(m[1]); if (!d) return false; out.date = d; });
    if (!out.date) cut(/(?:^|\s)(depois de amanha|amanha|hoje)(?=\s|$)/, (m) => { out.date = addDaysISO(todayISO(), { hoje: 0, amanha: 1 }[m[1]] != null ? { hoje: 0, amanha: 1 }[m[1]] : 2); });
    if (!out.date) cut(/(?:^|\s)(?:na\s+|no\s+|toda\s+)?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:-feira)?(?=\s|$)/, (m) => {
      const today = todayISO();
      out.date = addDaysISO(today, ((DAY_WORDS[m[1]] - weekdayOf(today) + 7) % 7) || 7);
    });
    if (out.time && !out.date) { // só a hora: hoje, ou amanhã se já passou
      out.date = out.time > new Date().toTimeString().slice(0, 5) ? todayISO() : addDaysISO(todayISO(), 1);
    }
    if (!out.title) return { title: text.trim(), date: null, time: null };
    return out;
  }

  // Plano colado: "# Título", "## Etapa (dd/mm a dd/mm)", "- tarefa",
  // "- [x] tarefa feita". Linha solta vira tarefa; nada é descartado.
  // Extras opcionais de plano de estudo, um por linha:
  //   @prova 20/06/2027
  //   @dominio Pessoas | 33
  //   @rotina 15 | Revisar o caderno de erros
  //   @simulado Simulado 1 | 15/05/2027 | 55
  function parsePlanText(text) {
    const plan = { title: '', targetDate: null, sections: [], domains: [], routine: [], mocks: [] };
    let current = null;
    const extras = {
      prova: (v) => { plan.targetDate = parseDayMonth(v[0]); },
      dominio: (v) => { plan.domains.push({ name: v[0], weight: Number(v[1]) || 0 }); },
      rotina: (v) => { plan.routine.push({ minutes: Number(v[0]) || 0, label: v[1] || '' }); },
      simulado: (v) => { plan.mocks.push({ title: v[0], date: parseDayMonth(v[1]), target: Number(v[2]) || null, scores: {}, score: null }); },
    };
    const open = (title) => { current = { title, tasks: [] }; plan.sections.push(current); };
    String(text || '').split('\n').forEach((raw) => {
      const line = raw.trim();
      if (!line) return;
      const ex = /^@(\S+)\s+(.*)$/.exec(line);
      const extra = ex && extras[noAccent(ex[1])];
      if (extra) { extra(ex[2].split('|').map((s) => s.trim())); return; }
      const h = /^(#{1,3})\s+(.*)$/.exec(line);
      if (h && h[1].length === 1 && !plan.title && !plan.sections.length) { plan.title = h[2].trim(); return; }
      if (h) {
        const range = /\(([^()]*\d{1,2}\/\d{1,2}[^()]*)\)\s*$/.exec(h[2]);
        open((range ? h[2].slice(0, range.index) : h[2]).trim());
        if (range) {
          const parts = range[1].split(/\s+a\s+|\s*-\s*|\s+até\s+/);
          current.start = parseDayMonth(parts[0], true);
          current.end = parseDayMonth(parts[1], true);
          // Plano que atravessa o ano novo: cada etapa vem depois da anterior.
          const prev = plan.sections[plan.sections.length - 2];
          const nextYear = (iso) => (Number(iso.slice(0, 4)) + 1) + iso.slice(4);
          if (current.start && prev && prev.start && current.start < prev.start) current.start = nextYear(current.start);
          if (current.end && current.start && current.end < current.start) current.end = nextYear(current.end);
        }
        return;
      }
      const item = line.replace(/^(?:[-*•]|\d+[.)])\s+/, '');
      const box = /^\[( |x|X)?\]\s*/.exec(item);
      if (!current) open('Tarefas');
      current.tasks.push({ title: box ? item.slice(box[0].length) : item, done: !!(box && /x/i.test(box[1] || '')) });
    });
    plan.sections = plan.sections.filter((s) => s.title || s.tasks.length);
    // Sem ano escrito, um plano que começou em dezembro e foi colado em
    // janeiro cairia inteiro um ano pra frente.
    const first = plan.sections.find((s) => s.start);
    if (first && daysBetween(todayISO(), first.start) > 200) {
      const back = (iso) => iso && (Number(iso.slice(0, 4)) - 1) + iso.slice(4);
      plan.sections.forEach((s) => { s.start = back(s.start); s.end = back(s.end); });
    }
    return plan;
  }

  window.PdmProjects = {
    init, KINDS, ERROR_CAUSES, REVIEW_STEPS,
    listProjects, listArchived, getProject, createProject, createFromPlan, updateProject, setMain,
    archiveProject, restoreProject, deleteProject, addItem, updateItem, removeItem,
    createTask, getTask, updateTask, deleteTask, putTask, toggleTask, clearDone, givesXp,
    listTasks, listTasksForDate, listForDay, listFromProjects, listInbox, listOpenUntil, isLate, progress, daysLeft, currentSection,
    mockScore, BASELINE, getBaseline, listMocks, baselineFrom, addError, reviewError, errorsToReview, countBy,
    parseQuickTask, parsePlanText, parseDayMonth,
  };
})();
