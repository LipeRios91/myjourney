// Junta duas versões do mesmo dado sem descartar nenhuma. Funções puras: não
// leem nem gravam nada, só recebem textos JSON e devolvem outro.
//
// É uma junção de três pontas. `base` é o retrato da última versão que este
// aparelho e a nuvem tinham em comum; comparando cada lado com ela dá pra
// saber QUEM mexeu em QUÊ, item por item:
//   - só um lado mexeu           -> vale o lado que mexeu
//   - item novo em qualquer lado -> entra
//   - sumiu de um lado e o outro não mexeu -> foi exclusão, sai
//   - sumiu de um lado e o outro mexeu     -> fica (na dúvida, não apaga)
//   - os dois mexeram            -> regra por tipo (ver pickBoth)
// Sem `base` (primeira vez) nada é tratado como exclusão: é união pura.
//
// A base guarda só um hash curto por item, não uma segunda cópia do dado.

(function () {
  // Listas: qual campo identifica o item.
  const LIST_ID = {
    'mestre-habits': 'id', 'mestre-missions': 'id', 'mestre-goals': 'id', 'mestre-diet-entries': 'id',
    'mestre-projects': 'id', 'mestre-tasks': 'id', 'mestre-workouts': 'id', 'mestre-workout-sessions': 'id',
    'mestre-health-exams': 'id', 'mestre-health-meds': 'id', 'mestre-health-doses': 'id',
    'mestre-goal-categories': 'key', 'mestre-skills': 'key',
  };
  // Objetos em que cada campo é independente (uma data, uma meta).
  const MAPS = ['mestre-monthly-photos', 'mestre-weights', 'mestre-waist', 'mestre-diet-goals'];
  const GAM = 'mestre-gamification';
  const GAM_HISTORY_MAX = 200; // mesmo limite de js/gamification-data.js

  // cyrb53: rápido e com colisão desprezível pra este volume.
  function hash(str) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }
  function parse(s) { try { return JSON.parse(s); } catch (e) { return undefined; } }

  // As estatísticas do hábito são recalculadas a cada missão. Se contassem,
  // todo hábito pareceria "editado" nos dois aparelhos o tempo todo.
  function itemHash(key, item) {
    if (key === 'mestre-habits' && item && item.stats) item = Object.assign({}, item, { stats: 0 });
    return hash(JSON.stringify(item) || '');
  }

  // [[id, item]] na ordem original, ou null se o formato não é o esperado
  // (aí a junção cai no caminho simples, que não mexe por dentro).
  function entries(key, data) {
    if (LIST_ID[key]) {
      if (!Array.isArray(data) || data.some((x) => !x || x[LIST_ID[key]] == null)) return null;
      return data.map((x) => [String(x[LIST_ID[key]]), x]);
    }
    if (MAPS.indexOf(key) !== -1) return data && typeof data === 'object' && !Array.isArray(data) ? Object.entries(data) : null;
    return null;
  }

  // O que precisa ser lembrado de uma versão pra servir de base depois.
  function makeBase(key, value) {
    const data = parse(value);
    if (key === GAM && data && typeof data === 'object') {
      const s = data.streak || {};
      return { xp: data.totalXP || 0, skills: data.skills || {}, life: data.lifetime || {}, days: s.totalActiveDays || 0 };
    }
    const list = entries(key, data);
    if (!list) return null;
    const out = {};
    list.forEach(([id, item]) => { out[id] = itemHash(key, item); });
    return out;
  }

  // ---------------------------------------------------------------
  // MISSÕES
  // ---------------------------------------------------------------
  // Um aparelho desatualizado marca como perdida a missão que foi concluída
  // no outro. Trabalho feito vence.
  const RANK = { concluida: 5, cancelada: 4, em_andamento: 3, adiada: 2, nao_iniciada: 1, perdida: 0 };
  function betterMission(l, c) {
    const d = (RANK[l.status] || 0) - (RANK[c.status] || 0);
    if (d) return d > 0 ? l : c;
    return (c.completedAt || '') < (l.completedAt || '') ? c : l; // mesma missão feita nos dois: vale a primeira vez
  }
  // Quanto XP aquela versão da missão já movimentou, pra não contar em dobro.
  function xpEffect(m) {
    if (m.status === 'concluida') return Number(m.xpAwarded) || 0;
    if (m.status === 'perdida') return -(Number(m.xpPenaltyApplied) || 0);
    return 0;
  }

  // ---------------------------------------------------------------
  // PROJETOS, TAREFAS E TREINOS
  // ---------------------------------------------------------------
  const newest = (l, c) => ((c.updatedAt || '') > (l.updatedAt || '') ? [c, l] : [l, c]);
  // Une duas sub-listas por id; no item que existe nas duas, vale o mais novo.
  function unionById(a, b) {
    const out = new Map();
    (a || []).concat(b || []).forEach((x) => {
      if (!x || x.id == null) return;
      const seen = out.get(x.id);
      out.set(x.id, seen ? newest(seen, x)[0] : x);
    });
    return Array.from(out.values());
  }
  // Qual é o principal da Home: vale a escolha mais recente dos dois lados.
  function withMain(out, l, c) {
    const at = (x) => (x.main && x.main.at) || '';
    if (at(l) || at(c)) out.main = at(c) > at(l) ? c.main : l.main;
    return out;
  }
  function mergeProject(l, c) {
    const [a, b] = newest(l, c);
    const out = Object.assign({}, b, a);
    ['sections', 'domains', 'mocks', 'errors', 'routine'].forEach((k) => { if (a[k] || b[k]) out[k] = unionById(a[k], b[k]); });
    return withMain(out, l, c);
  }
  // O XP só pode contar uma vez quando os dois aparelhos concluíram o mesmo item.
  function undoXp(kept, dropped, undo) {
    if (kept.xpAwarded && dropped.xpAwarded) undo.push({ status: 'concluida', xpAwarded: dropped.xpAwarded, category: dropped.xpCategory });
  }
  function mergeTask(l, c, undo) {
    const [a, b] = newest(l, c);
    const kept = a.done || !b.done ? a : b, dropped = kept === a ? b : a; // trabalho feito vence
    undoXp(kept, dropped, undo);
    const checked = {};
    (b.checklist || []).forEach((i) => { if (i.done) checked[i.id] = true; });
    return Object.assign({}, b, a, {
      done: kept.done, completedAt: kept.completedAt || null, xpAwarded: kept.xpAwarded || null, xpCategory: kept.xpCategory || null,
      gcalEventId: a.gcalEventId || b.gcalEventId || null,
      checklist: unionById(a.checklist, b.checklist).map((i) => (checked[i.id] && !i.done ? Object.assign({}, i, { done: true }) : i)),
    });
  }
  function mergeSession(l, c, undo) {
    const [a, b] = newest(l, c);
    const kept = a.finishedAt || !b.finishedAt ? a : b, dropped = kept === a ? b : a;
    undoXp(kept, dropped, undo);
    const count = (e) => (e.sets || []).filter((s) => s.done).length;
    const other = new Map((dropped.exercises || []).map((e) => [e.id, e]));
    const exercises = (kept.exercises || []).map((e) => { const o = other.get(e.id); other.delete(e.id); return o && count(o) > count(e) ? o : e; });
    return Object.assign({}, dropped, kept, { exercises: exercises.concat(Array.from(other.values()).filter(count)) });
  }

  function pickBoth(key, l, c, undo) {
    if (key === 'mestre-projects') return mergeProject(l, c);
    if (key === 'mestre-tasks') return mergeTask(l, c, undo);
    if (key === 'mestre-workout-sessions') return mergeSession(l, c, undo);
    if (key === 'mestre-workouts' || key === 'mestre-weights' || key === 'mestre-waist' || key === 'mestre-diet-entries' || key.indexOf('mestre-health-') === 0) return newest(l, c)[0];
    if (key === 'mestre-missions') {
      const win = betterMission(l, c);
      undo.push(win === l ? c : l);
      return win;
    }
    if (key === 'mestre-goals') {
      const seen = {};
      const history = (c.history || []).concat(l.history || []).filter((h) => {
        const id = h.id || JSON.stringify(h);
        return seen[id] ? false : (seen[id] = true);
      });
      return withMain(Object.assign({}, c, l, { history }), l, c);
    }
    if (key === 'mestre-monthly-photos' && l && c && typeof l === 'object' && typeof c === 'object') {
      return { photo: l.photo || c.photo || null, weight: l.weight != null ? l.weight : (c.weight != null ? c.weight : null) };
    }
    if (key === 'mestre-diet-goals') return l == null ? c : l;
    return l; // o que a pessoa acabou de fazer neste aparelho
  }

  // Dois aparelhos podem gerar, cada um, a missão do mesmo hábito no mesmo dia.
  function dedupeMissions(list, undo) {
    const byDay = {}, out = [];
    list.forEach((m) => {
      const k = m.habitId && m.scheduledDate ? m.habitId + '|' + m.scheduledDate : null;
      if (!k || byDay[k] === undefined) { if (k) byDay[k] = out.length; out.push(m); return; }
      const win = betterMission(out[byDay[k]], m);
      undo.push(win === m ? out[byDay[k]] : m);
      out[byDay[k]] = win;
    });
    return out;
  }

  // ---------------------------------------------------------------
  // GAMIFICAÇÃO: números somam o que cada lado ganhou desde a base
  // ---------------------------------------------------------------
  function uniqueBy(list, id) {
    const seen = {};
    return list.filter((x) => (seen[id(x)] ? false : (seen[id(x)] = true)));
  }
  function mergeStreak(l, c, base) {
    l = l || {}; c = c || {};
    const newer = (l.lastDate || '') >= (c.lastDate || '') ? l : c, older = newer === l ? c : l;
    let count = newer.count || 0;
    if (newer.lastDate && older.lastDate) {
      const gap = daysBetween(older.lastDate, newer.lastDate);
      // As duas sequências se encostam ou se cobrem: é uma só.
      if (gap <= count) count = Math.max(count, (older.count || 0) + gap);
    }
    let days = Math.max(l.totalActiveDays || 0, c.totalActiveDays || 0);
    if (base) {
      days = (c.totalActiveDays || 0) + (l.totalActiveDays || 0) - base.days;
      if (l.lastDate && l.lastDate === c.lastDate && l.totalActiveDays > base.days && c.totalActiveDays > base.days) days -= 1;
    }
    return { count, best: Math.max(count, l.best || 0, c.best || 0), lastDate: newer.lastDate || null, totalActiveDays: Math.max(days, 0) };
  }
  function mergeGamification(base, l, c, undo) {
    const num = (lv, cv, bv) => (base ? Math.max(0, (cv || 0) + (lv || 0) - (bv || 0)) : Math.max(lv || 0, cv || 0));
    const nums = (lo, co, bo) => {
      const out = {};
      Object.keys(Object.assign({}, co, lo)).forEach((k) => { out[k] = num((lo || {})[k], (co || {})[k], (bo || {})[k]); });
      return out;
    };
    const out = Object.assign({}, c, l, {
      totalXP: num(l.totalXP, c.totalXP, base && base.xp),
      skills: nums(l.skills, c.skills, base && base.skills),
      lifetime: nums(l.lifetime, c.lifetime, base && base.life),
      streak: mergeStreak(l.streak, c.streak, base),
      lastDailyPlanBonusDate: [l.lastDailyPlanBonusDate, c.lastDailyPlanBonusDate].filter(Boolean).sort().pop() || null,
      achievements: uniqueBy((c.achievements || []).concat(l.achievements || []).sort((a, b) => ((a.unlockedAt || '') < (b.unlockedAt || '') ? -1 : 1)), (a) => a.key),
      history: uniqueBy((l.history || []).concat(c.history || []), (h) => h.id || JSON.stringify(h))
        .sort((a, b) => ((a.at || '') < (b.at || '') ? 1 : -1)).slice(0, GAM_HISTORY_MAX),
    });
    if (base) {
      undo.forEach((m) => {
        const xp = xpEffect(m);
        out.totalXP = Math.max(0, out.totalXP - xp);
        if (m.category && out.skills[m.category] !== undefined) out.skills[m.category] = Math.max(0, out.skills[m.category] - xp);
      });
    }
    return out;
  }

  // ---------------------------------------------------------------
  // PONTO DE ENTRADA
  // ---------------------------------------------------------------
  // `undo` acumula as versões descartadas de missão, tarefa e treino: junte
  // essas chaves antes de 'mestre-gamification' com o MESMO array, pra o XP
  // fechar.
  function merge(key, base, localStr, cloudStr, undo) {
    undo = undo || [];
    if (localStr === cloudStr || cloudStr == null) return localStr;
    if (localStr == null) return cloudStr;
    const l = parse(localStr), c = parse(cloudStr);
    if (l === undefined) return cloudStr === undefined ? localStr : (c === undefined ? localStr : cloudStr);
    if (c === undefined) return localStr;

    if (key === GAM) return JSON.stringify(mergeGamification(base, l || {}, c || {}, undo));
    if (key === 'mestre-onboarding') return (c && (c.completed || c.skipped) && !(l && (l.completed || l.skipped))) ? cloudStr : localStr;

    const le = entries(key, l), ce = entries(key, c);
    if (!le || !ce) return localStr;
    const lm = new Map(le), cm = new Map(ce), b = base || {};
    const out = new Map();
    const same = (id, item) => b[id] !== undefined && b[id] === itemHash(key, item);
    cm.forEach((ci, id) => {
      if (!lm.has(id)) { if (!same(id, ci)) out.set(id, ci); return; }
      const li = lm.get(id);
      if (itemHash(key, li) === itemHash(key, ci) || same(id, ci)) out.set(id, li);
      else if (same(id, li)) out.set(id, ci);
      else out.set(id, pickBoth(key, li, ci, undo));
    });
    lm.forEach((li, id) => { if (!cm.has(id) && !same(id, li)) out.set(id, li); });

    if (MAPS.indexOf(key) !== -1) return JSON.stringify(Object.fromEntries(out));
    let list = Array.from(out.values());
    if (key === 'mestre-missions') list = dedupeMissions(list, undo);
    return JSON.stringify(list);
  }

  window.PdmMerge = { hash, makeBase, merge };
})();
