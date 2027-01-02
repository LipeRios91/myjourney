// Sincronização em nuvem (Firebase Auth + Firestore do próprio usuário).
//
// REGRA DE OURO: o que a pessoa registrou neste aparelho nunca é descartado
// em silêncio. Tudo aqui decorre disso.
//
// Como funciona:
// - Toda escrita vai primeiro pro localStorage. A nuvem vem depois, em
//   segundo plano, e só conta como salva quando o SERVIDOR confirma.
// - `mestre-sync-state` guarda, por chave, a `base`: qual versão da nuvem
//   (`rev`) este aparelho viu por último e o hash dela. Comparar o dado atual
//   com a base responde "tenho algo que ainda não subiu?" mesmo depois de
//   fechar o app no meio, ficar dias sem internet ou restaurar um backup.
//   Não existe uma marca separada de "pendente" pra sair de sincronia.
// - Subir (flush) é uma transação: só grava se a nuvem ainda estiver na `rev`
//   que conhecemos. Se outro aparelho escreveu antes, NÃO sobrescreve.
// - Juntar as duas versões (js/merge.js) acontece num lugar só: no boot,
//   antes de qualquer módulo ler os dados. Se a nuvem mudou com o app aberto,
//   ele recarrega em vez de trocar o dado por baixo dos módulos, que têm
//   cópia em memória e regravariam a versão velha.
// - Falha de leitura NUNCA é tratada como "nuvem vazia". Sem resposta do
//   servidor, o app abre com o que há no aparelho e tenta depois.
//
// Histórico de por que é assim: duas perdas de dados reais. Ver "Proteção de
// dados" no CLAUDE.md antes de mudar qualquer coisa aqui.
(function () {
  const CONFIG_KEY = 'mestre-sync-config';
  const FIRST_DONE_KEY = 'mestre-sync-first-done';
  const CONFIG_FIELDS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];
  const SDK_VERSION = '10.13.0';

  // Toda chave que já passa por window.storage.get/set (progresso de verdade).
  // Preferências de dispositivo (tema, client id do Google Agenda, e a config
  // de sync abaixo) ficam de fora de propósito — não fazem sentido em nuvem.
  // Progresso de verdade: é isto que `dataWeight()` pesa e o que decide
  // push/pull/conflito (ver "Proteção de dados" no CLAUDE.md).
  const PROGRESS_KEYS = [
    'mestre-habits',
    'mestre-missions',
    'mestre-projects',
    'mestre-tasks',
    'mestre-workouts',
    'mestre-workout-sessions',
    'mestre-goals',
    'mestre-goal-categories',
    'mestre-gamification',
    'mestre-skills',
    'mestre-profile-photo',
    'mestre-monthly-photos',
    'mestre-weights',
    'mestre-waist',
    'mestre-diet-entries',
    'mestre-diet-goals',
    'mestre-health-exams',
    'mestre-health-meds',
    'mestre-health-doses',
    'mestre-onboarding',
  ];

  // Credenciais que o usuário cola uma vez e espera reencontrar em todo
  // aparelho — chave da IA (Gemini) e Client ID do Google Agenda. Elas
  // VIAJAM pela nuvem, mas **pesam sempre zero**:
  //
  // - Viajam porque, guardadas só no aparelho, tinham que ser recoladas em
  //   cada aparelho e de novo a cada limpeza do navegador. Elas vão pro
  //   Firestore PRIVADO do usuário, protegido pela regra
  //   `request.auth.uid == userId` — não pro repositório, que é público.
  // - Pesam zero porque não são progresso. Se pesassem, colar uma chave num
  //   aparelho recém-aberto faria ele parecer "cheio" e o app abriria um
  //   conflito (ou pior, uma sobrescrita) por causa de uma credencial. Ver
  //   weightOf() abaixo, que força isso mesmo sem PdmBackup carregado.
  //
  // Não entram aqui: `mestre-sync-config` (é a chave pra ALCANÇAR a nuvem;
  // guardá-la lá seria circular), `mestre-theme` e `mestre-last-export`
  // (preferência genuína de cada aparelho).
  const CREDENTIAL_KEYS = [
    'mestre-gemini-api-key',
    'mestre-gcal-client-id',
  ];

  const SYNCED_KEYS = PROGRESS_KEYS.concat(CREDENTIAL_KEYS);

  const STATE_KEY = 'mestre-sync-state'; // só deste aparelho, nunca sobe
  const WIPE_DOC = '__wipe';
  // Limite do Firestore é 1 MiB por documento, em bytes. 300 mil caracteres
  // cabem com folga mesmo se todos fossem acentuados.
  const CHUNK_CHARS = 300000;
  const BOOT_TIMEOUT_MS = 8000;
  const NET_TIMEOUT_MS = 20000;
  const RETRY_MS = [4000, 15000, 60000, 300000];
  const RECHECK_AFTER_HIDDEN_MS = 5 * 60 * 1000;
  const POINTS_RECENT = 10, POINTS_DAYS = 30; // guarda os 10 últimos e mais um por dia de uso

  let app = null;
  let db = null;
  let currentUser = null;
  let sdkLoadPromise = null;
  let cloudUnread = false;    // logado, mas não deu pra ler a nuvem neste boot
  let sessionChecked = false; // o Firebase já respondeu se há sessão
  let pendingConflict = null;
  let remoteChanged = false;  // a nuvem andou; nada sobe até recarregar
  let destructiveUntil = 0;
  let lastBlocked = null;
  let lastError = null;
  let flushing = null, flushAgain = false, flushTimer = null, retryTimer = null, retryStep = 0;

  function weightOf(key, value) {
    // Credencial nunca é progresso, senão colar uma chave num aparelho vazio
    // faria ele parecer cheio.
    if (CREDENTIAL_KEYS.indexOf(key) !== -1) return 0;
    return window.PdmBackup.dataWeight(key, value);
  }
  function localWeight() { return window.PdmBackup.weightOfLocal(); }

  // ---------------------------------------------------------------
  // ESTADO DA SINCRONIZAÇÃO (deste aparelho)
  // ---------------------------------------------------------------
  // keys[k] = { rev, h: hash, b: base pra junção, w: peso, ps: [envios sem
  // confirmação], force: a pessoa pediu pra esvaziar }
  function loadState() {
    try { return Object.assign({ keys: {} }, JSON.parse(localStorage.getItem(STATE_KEY) || '{}')); }
    catch (e) { return { keys: {} }; }
  }
  let state = loadState();
  function saveState() {
    try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch (e) { /* sem espaço: o pior caso é reenviar */ }
  }
  function versionOf(key, rev, value) {
    return { rev, h: PdmMerge.hash(value), b: PdmMerge.makeBase(key, value), w: weightOf(key, value) };
  }
  // Perguntado a cada tela desenhada: só recalcula o hash do que mudou.
  const hashMemo = {};
  function localHash(key) {
    const v = localStorage.getItem(key);
    if (v === null) return null;
    if (!hashMemo[key] || hashMemo[key].v !== v) hashMemo[key] = { v, h: PdmMerge.hash(v) };
    return hashMemo[key].h;
  }
  function isDirty(key) {
    const h = localHash(key);
    if (h === null) return false;
    const s = state.keys[key];
    return !s || !s.rev || s.h !== h;
  }
  function dirtyKeys() { return SYNCED_KEYS.filter(isDirty); }
  function newRev() { return uid('r'); }

  function emit() { window.dispatchEvent(new CustomEvent('pdm-sync')); }

  // Fonte única do que a tela afirma sobre a nuvem. "Salvo" só quando o
  // servidor confirmou tudo que está neste aparelho.
  function getStatus() {
    const linked = !!state.uid && !state.out;
    const pending = linked ? dirtyKeys().filter((k) => weightOf(k, localStorage.getItem(k)) > 0 || state.keys[k]).length : 0;
    return {
      configured: !!getConfig(), linked, email: getUserEmail(),
      needsLogin: linked && sessionChecked && !currentUser,
      pending, pendingSince: pending ? state.pendingSince || null : null,
      lastOkAt: state.lastOkAt || null, error: lastError, conflict: !!pendingConflict, blocked: lastBlocked,
    };
  }

  function isCompleteConfig(cfg) {
    return !!cfg && CONFIG_FIELDS.every((f) => String(cfg[f] || '').trim());
  }

  // Config embutida no app (js/sync-defaults.js) — existe pra que limpar os
  // dados do navegador NÃO deixe o app sem saber onde está a nuvem. Ver o
  // comentário longo naquele arquivo.
  function getDefaultConfig() {
    const d = window.PdmSyncDefaults;
    return isCompleteConfig(d) ? d : null;
  }
  function hasDefaultConfig() { return !!getDefaultConfig(); }

  // O que o usuário salvou neste aparelho tem prioridade sobre a embutida
  // (permite apontar pro projeto Firebase dele), mas a embutida é o que
  // garante que sempre exista um caminho de volta pros dados.
  function getConfig() {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (raw) {
        const cfg = JSON.parse(raw);
        if (isCompleteConfig(cfg)) return cfg;
      }
    } catch (e) { /* cai pro padrão */ }
    return getDefaultConfig();
  }
  // Só o que foi digitado neste aparelho — usado pela tela de config, que
  // não deve mostrar a embutida como se o usuário a tivesse preenchido.
  function getStoredConfig() {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (!raw) return null;
      const cfg = JSON.parse(raw);
      return isCompleteConfig(cfg) ? cfg : null;
    } catch (e) { return null; }
  }

  function setConfig(cfg) {
    const clean = {};
    CONFIG_FIELDS.forEach((f) => { clean[f] = String((cfg && cfg[f]) || '').trim(); });
    localStorage.setItem(CONFIG_KEY, JSON.stringify(clean));
  }

  function clearConfig() {
    localStorage.removeItem(CONFIG_KEY);
  }

  function isConfigured() { return !!getConfig(); }
  function isSignedIn() { return !!currentUser || (!!state.uid && !state.out && !sessionChecked); }
  function getUserEmail() { return currentUser ? currentUser.email : (state.out ? null : state.email || null); }
  function isFirstDoneOnDevice() { return localStorage.getItem(FIRST_DONE_KEY) === '1'; }
  function markFirstDone() { try { localStorage.setItem(FIRST_DONE_KEY, '1'); } catch (e) { /* ignora */ } }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => { s.remove(); reject(new Error('sync-sdk-load-failed')); };
      document.head.appendChild(s);
    });
  }
  function loadFirebaseSdk() {
    if (window.firebase && window.firebase.firestore) return Promise.resolve();
    if (sdkLoadPromise) return sdkLoadPromise;
    const base = 'https://www.gstatic.com/firebasejs/' + SDK_VERSION + '/';
    sdkLoadPromise = loadScript(base + 'firebase-app-compat.js')
      .then(() => loadScript(base + 'firebase-auth-compat.js'))
      .then(() => loadScript(base + 'firebase-firestore-compat.js'));
    // Falhou por falta de rede: a próxima tentativa precisa baixar de novo.
    sdkLoadPromise.catch(() => { sdkLoadPromise = null; });
    return sdkLoadPromise;
  }
  function ensureApp() {
    if (app) return app;
    const cfg = getConfig();
    if (!cfg) throw new Error('sync-not-configured');
    app = firebase.initializeApp(cfg);
    db = firebase.firestore();
    return app;
  }
  // O SDK do Firestore não desiste sozinho sem rede: a promessa fica pendente
  // pra sempre. Nada aqui espera por ela sem prazo.
  function withTimeout(promise, ms) {
    return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('tempo-esgotado')), ms))]);
  }

  // ---------------------------------------------------------------
  // LEITURA E ESCRITA DE DOCUMENTOS
  // ---------------------------------------------------------------
  // users/{uid}/data/{chave} = { rev, value } ou, passando do limite,
  // { rev, chunks: n } com os pedaços em data/{chave}~{i}.
  function userCol(name) { return db.collection('users').doc(currentUser.uid).collection(name); }
  function dataRef(id) { return userCol('data').doc(id); }
  function splitChunks(text) {
    const out = [];
    for (let i = 0; i < text.length;) {
      let end = Math.min(i + CHUNK_CHARS, text.length);
      const code = text.charCodeAt(end - 1);
      if (end < text.length && code >= 0xD800 && code <= 0xDBFF) end--; // não parte um emoji ao meio
      out.push(text.slice(i, end)); i = end;
    }
    return out;
  }
  // Documentos de versões antigas do app não têm rev: o próprio conteúdo serve.
  function revOf(snap) {
    if (!snap.exists) return null;
    const d = snap.data();
    return d.rev || 'antiga:' + PdmMerge.hash(String(d.value));
  }
  async function readDoc(key) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const snap = await dataRef(key).get({ source: 'server' });
      if (!snap.exists) return null;
      const d = snap.data();
      if (typeof d.value === 'string') return { rev: revOf(snap), value: d.value };
      if (!d.chunks) return null;
      // Mesma versão e aparelho sem mudança: o conteúdo é o que já está aqui.
      // Evita baixar todas as fotos de novo a cada abertura.
      const known = state.keys[key];
      if (known && known.rev === d.rev && known.h === localHash(key)) return { rev: d.rev, value: localStorage.getItem(key) };
      const parts = await Promise.all(Array.from({ length: d.chunks }, (_, i) => dataRef(key + '~' + i).get({ source: 'server' })));
      // Outro aparelho pode ter regravado entre as leituras: só vale se todos
      // os pedaços são da mesma versão.
      if (parts.every((p) => p.exists && p.data().rev === d.rev)) return { rev: d.rev, value: parts.map((p) => p.data().value).join('') };
    }
    throw new Error('leitura-inconsistente');
  }
  // Tudo ou erro. Leitura parcial não pode virar decisão.
  async function readCloud() {
    const [docs, wipe] = await Promise.all([Promise.all(SYNCED_KEYS.map(readDoc)), dataRef(WIPE_DOC).get({ source: 'server' })]);
    const map = {};
    SYNCED_KEYS.forEach((k, i) => { if (docs[i]) map[k] = docs[i]; });
    return { map, wipe: wipe.exists ? wipe.data().rev : null };
  }
  function valuesOf(map) {
    const out = {};
    Object.keys(map).forEach((k) => { out[k] = map[k].value; });
    return out;
  }

  // ---------------------------------------------------------------
  // BOOT: decidir e juntar. Função síncrona de propósito: nada pode
  // acontecer entre ler o aparelho e gravar o resultado.
  // ---------------------------------------------------------------
  function commitLocal(changes) {
    const before = {};
    try {
      Object.keys(changes).forEach((k) => {
        before[k] = localStorage.getItem(k);
        if (changes[k] === null) localStorage.removeItem(k); else localStorage.setItem(k, changes[k]);
      });
      return true;
    } catch (e) { // sem espaço no meio do caminho: volta tudo como estava
      Object.keys(before).forEach((k) => { try { if (before[k] === null) localStorage.removeItem(k); else localStorage.setItem(k, before[k]); } catch (e2) { /* ignora */ } });
      lastError = 'sem-espaco';
      return false;
    }
  }
  function adoptCloud(cloud) {
    const changes = {}, keys = {};
    SYNCED_KEYS.forEach((k) => {
      if (!cloud.map[k]) return;
      changes[k] = cloud.map[k].value;
      keys[k] = versionOf(k, cloud.map[k].rev, cloud.map[k].value);
    });
    if (!commitLocal(changes)) return false;
    Object.assign(state.keys, keys);
    return true;
  }

  // Calcula a junção sem gravar. `ignoreBase` faz união pura.
  function planMerge(cloud, ignoreBase) {
    const changes = {}, keys = {}, undo = [];
    let merged = false;
    // Missões, tarefas e treinos antes da gamificação (nesta ordem em
    // PROGRESS_KEYS): o XP depende das duplicatas descartadas.
    const order = SYNCED_KEYS.slice().sort((a, b) => (a === 'mestre-missions' ? -1 : b === 'mestre-missions' ? 1 : 0));
    order.forEach((k) => {
      const c = cloud.map[k], local = localStorage.getItem(k);
      let s = ignoreBase ? null : state.keys[k];
      if (!c) { keys[k] = null; return; } // não existe lá: o que houver aqui sobe no próximo envio
      // Envio que chegou ao servidor mas cuja confirmação se perdeu: é nosso.
      const mine = s && (s.ps || []).find((p) => p.rev === c.rev);
      if (mine) s = mine;
      if (s && s.rev === c.rev) { keys[k] = Object.assign({}, s, { ps: [], force: state.keys[k].force }); return; }
      keys[k] = versionOf(k, c.rev, c.value);
      const dirty = local !== null && (!s || s.h !== PdmMerge.hash(local));
      if (!dirty) { if (local !== c.value) changes[k] = c.value; return; }
      const value = PdmMerge.merge(k, s && s.b, local, c.value, undo);
      merged = true;
      if (value !== local) changes[k] = value;
    });
    return { changes, keys, merged };
  }
  function applyPlan(plan) {
    if (!commitLocal(plan.changes)) return false;
    Object.keys(plan.keys).forEach((k) => { if (plan.keys[k]) state.keys[k] = plan.keys[k]; else delete state.keys[k]; });
    return true;
  }

  function reconcile(cloud) {
    if (state.uid && state.uid !== currentUser.uid) state = { keys: {} }; // outra conta: nada aqui vale como base
    const known = Object.keys(state.keys).length > 0;
    let wiped = false;
    state.uid = currentUser.uid; state.email = currentUser.email; delete state.out;

    // "Começar do zero" feito em outro aparelho: o que sumiu da nuvem sumiu
    // de propósito. Sem isto, este aparelho mandaria tudo de volta.
    if (cloud.wipe && state.wipe !== cloud.wipe) {
      if (known) {
        wiped = true;
        const gone = {};
        PROGRESS_KEYS.forEach((k) => { if (!cloud.map[k]) gone[k] = null; });
        commitLocal(gone);
        PROGRESS_KEYS.forEach((k) => { if (!cloud.map[k]) delete state.keys[k]; else if (state.keys[k]) state.keys[k].h = PdmMerge.hash(localStorage.getItem(k) || ''); });
      }
      state.wipe = cloud.wipe;
    }

    const values = valuesOf(cloud.map);
    const cloudW = PdmBackup.weightOfMap(values), localW = localWeight();
    const done = (r) => { markFirstDone(); saveState(); return r; };

    if (cloudW === 0) { // confirmado pelo servidor, não presumido
      if (localW > 0) {
        // Lista vazia na nuvem não é exclusão a obedecer: sem a marca de
        // "Começar do zero", o lado cheio repõe o vazio.
        PROGRESS_KEYS.forEach((k) => { if (cloud.map[k]) state.keys[k] = { rev: cloud.map[k].rev, h: '', w: 0 }; else delete state.keys[k]; });
        PROGRESS_KEYS.forEach((k) => { delete cloud.map[k]; });
        const plan = planMerge(cloud);
        PROGRESS_KEYS.forEach((k) => { delete plan.keys[k]; });
        applyPlan(plan);
      } else applyPlan(planMerge(cloud));
      return done(localW > 0 ? { action: 'push', restoredCloud: true } : { action: 'none' });
    }
    if (localW === 0) return adoptCloud(cloud) ? done({ action: 'pull', restored: true, changed: true }) : { action: 'error' };

    if (!known && !isFirstDoneOnDevice()) return askConflict(cloud, 'aparelho-novo');
    const plan = planMerge(cloud);
    const after = {};
    PROGRESS_KEYS.forEach((k) => { after[k] = plan.changes[k] !== undefined ? plan.changes[k] : localStorage.getItem(k); });
    // Freio: se o resultado encolheria este aparelho pela metade, algo está
    // errado do outro lado. Quem decide é a pessoa.
    if (!wiped && localW >= 10 && PdmBackup.weightOfMap(after) < localW * 0.5) return askConflict(cloud, 'nuvem-menor');
    if (!applyPlan(plan)) return { action: 'error' };
    return done({ action: plan.merged ? 'merge' : (Object.keys(plan.changes).length ? 'pull' : 'none'), changed: Object.keys(plan.changes).length > 0, merged: plan.merged });
  }

  function askConflict(cloud, reason) {
    const values = valuesOf(cloud.map);
    pendingConflict = {
      cloud, reason, cloudWeight: PdmBackup.weightOfMap(values), localWeight: localWeight(),
      cloudDescribe: PdmBackup.describeMap(values), localDescribe: PdmBackup.describeLocal(),
    };
    return Object.assign({ action: 'conflict' }, pendingConflict);
  }
  function getPendingConflict() { return pendingConflict; }

  // 'merge' junta tudo, 'cloud' e 'local' escolhem um lado. O lado preterido
  // vira ponto de restauração antes, então nenhuma escolha é irreversível.
  async function resolveConflict(choice) {
    if (!pendingConflict) return { ok: false, error: 'sem-conflito' };
    const { cloud } = pendingConflict;
    try {
      await withTimeout(savePoint('antes de resolver o conflito (nuvem)', valuesOf(cloud.map)), NET_TIMEOUT_MS);
      await withTimeout(savePoint('antes de resolver o conflito (aparelho)'), NET_TIMEOUT_MS);
    } catch (e) { return { ok: false, error: 'sem-conexao' }; }
    let changed = true;
    if (choice === 'cloud') {
      if (!adoptCloud(cloud)) return { ok: false, error: 'sem-espaco' };
    } else if (choice === 'local') {
      SYNCED_KEYS.forEach((k) => { if (cloud.map[k]) state.keys[k] = { rev: cloud.map[k].rev, h: '', w: 0, force: true }; });
      changed = false;
    } else if (!applyPlan(planMerge(cloud, true))) return { ok: false, error: 'sem-espaco' };
    pendingConflict = null;
    markFirstDone(); saveState(); scheduleFlush(0); emit();
    return { ok: true, changed };
  }

  // ---------------------------------------------------------------
  // ENVIO
  // ---------------------------------------------------------------
  // Chamado por window.storage.set() depois de toda escrita local.
  function pushKey(key) {
    if (SYNCED_KEYS.indexOf(key) === -1 || !state.uid) return;
    if (destructiveAllowed()) { state.keys[key] = Object.assign({}, state.keys[key], { force: true }); saveState(); }
    if (!state.pendingSince) { state.pendingSince = new Date().toISOString(); saveState(); }
    scheduleFlush(350);
  }
  function allowDestructive(ms) { destructiveUntil = Date.now() + (ms || 10000); }
  function endDestructive() { destructiveUntil = 0; }
  function destructiveAllowed() { return Date.now() < destructiveUntil; }
  function getLastBlocked() { return lastBlocked; }
  // O envio que esvaziaria a nuvem fica parado até a pessoa dizer qual lado
  // está certo. Sem esta saída ele ficaria "faltando subir" pra sempre.
  function resolveBlocked(choice) {
    if (!lastBlocked) return;
    const key = lastBlocked.key;
    lastBlocked = null;
    if (choice === 'restore') { // some daqui, e o próximo boot traz da nuvem
      delete state.keys[key]; saveState();
      localStorage.removeItem(key);
      window.location.reload();
      return;
    }
    state.keys[key] = Object.assign({}, state.keys[key], { force: true }); saveState();
    scheduleFlush(0); emit();
  }

  function scheduleFlush(ms) { clearTimeout(flushTimer); flushTimer = setTimeout(flush, ms); }

  function flush() {
    if (flushing) { flushAgain = true; return flushing; }
    flushing = doFlush().finally(() => { flushing = null; emit(); if (flushAgain) { flushAgain = false; scheduleFlush(0); } });
    return flushing;
  }
  async function doFlush() {
    if (!getConfig() || pendingConflict || remoteChanged || !state.uid || state.out) return;
    clearTimeout(retryTimer);
    try {
      if (navigator.onLine === false) throw new Error('offline');
      if (!currentUser) await withTimeout(startSession(), NET_TIMEOUT_MS);
      if (!currentUser) return; // sessão expirou: a tela pede login
      if (state.uid !== currentUser.uid) return;
      if (cloudUnread) { await recheckCloud(); if (remoteChanged || pendingConflict) return; }
      for (const key of dirtyKeys()) {
        // Foto grande em rede ruim precisa de mais prazo (conta 20 KB/s).
        await withTimeout(sendKey(key), NET_TIMEOUT_MS + (localStorage.getItem(key) || '').length / 20);
      }
      retryStep = 0; lastError = null;
      if (!dirtyKeys().filter((k) => !(lastBlocked && lastBlocked.key === k)).length) {
        state.lastOkAt = new Date().toISOString(); delete state.pendingSince; saveState();
        try { await withTimeout(dailyPoint(), NET_TIMEOUT_MS); } catch (e) { /* tenta de novo no próximo envio */ }
      }
    } catch (e) {
      if (e && e.message === 'nuvem-mudou') { remoteChanged = true; requestReload(); return; }
      lastError = (e && (e.code || e.message)) || 'erro';
      retryTimer = setTimeout(flush, RETRY_MS[Math.min(retryStep++, RETRY_MS.length - 1)]);
    }
  }

  async function sendKey(key) {
    const value = localStorage.getItem(key);
    const s = state.keys[key] || {};
    const w = weightOf(key, value);
    if (!s.force && s.w > 0) {
      // O app passou a achar que não há nada, sem ninguém ter pedido: é
      // assim que uma nuvem boa vira vazia. Não sobe.
      if (w === 0 && s.w > 3) {
        lastBlocked = { key, at: new Date().toISOString(), cloudWeight: s.w };
        return;
      }
    }
    // Vai sair alguma coisa da nuvem: guarda antes como estava. É o que
    // salva quem apaga sem querer no mesmo dia, depois do ponto automático.
    if (w < s.w && POINT_KEYS.indexOf(key) !== -1) {
      const wait = s.w >= 10 && w < s.w * 0.5 ? 60 * 1000 : 60 * 60 * 1000;
      if (Date.now() - (state.lastCut || 0) > wait) {
        await savePoint('antes de apagar itens', await cloudValues(POINT_KEYS));
        state.lastCut = Date.now(); saveState();
      }
    }
    const next = versionOf(key, newRev(), value);
    // Registrado ANTES de enviar: se a confirmação se perder, no próximo boot
    // reconhecemos a versão como nossa em vez de juntá-la de novo.
    state.keys[key] = Object.assign({}, s, { ps: (s.ps || []).concat([{ rev: next.rev, h: next.h, b: next.b, w: next.w }]).slice(-3) });
    saveState();
    const mine = [s.rev || null].concat((s.ps || []).map((p) => p.rev));
    const parts = value.length > CHUNK_CHARS ? splitChunks(value) : null;

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(dataRef(key));
      if (mine.indexOf(revOf(snap)) === -1) throw new Error('nuvem-mudou');
      const oldChunks = (snap.exists && snap.data().chunks) || 0;
      const updatedAt = firebase.firestore.FieldValue.serverTimestamp();
      tx.set(dataRef(key), parts ? { rev: next.rev, chunks: parts.length, updatedAt } : { rev: next.rev, value, updatedAt });
      (parts || []).forEach((p, i) => tx.set(dataRef(key + '~' + i), { rev: next.rev, value: p }));
      for (let i = parts ? parts.length : 0; i < oldChunks; i++) tx.delete(dataRef(key + '~' + i));
    });
    // Uma confirmação que chega depois do prazo não pode desfazer o registro
    // de um envio mais novo que já deu certo.
    if (!((state.keys[key] || {}).ps || []).some((p) => p.rev === next.rev)) return;
    state.keys[key] = next;
    saveState();
  }

  // ---------------------------------------------------------------
  // PONTOS DE RESTAURAÇÃO: um por dia de uso, na nuvem
  // ---------------------------------------------------------------
  // Protegem do que a sincronização não protege: apagar algo sem querer, ou
  // um defeito do próprio app, se espalha fielmente pra todos os aparelhos.
  // Sem fotos, que são grandes e quase nunca mudam.
  const POINT_KEYS = PROGRESS_KEYS.filter((k) => k !== 'mestre-profile-photo' && k !== 'mestre-monthly-photos');

  async function cloudValues(keys) {
    const out = {};
    for (const k of keys) { const d = await readDoc(k); if (d) out[k] = d.value; }
    return out;
  }
  async function savePoint(reason, values) {
    const data = {};
    POINT_KEYS.forEach((k) => { const v = values ? values[k] : localStorage.getItem(k); if (v != null) data[k] = v; });
    const weight = PdmBackup.weightOfMap(data);
    if (!weight) return null;
    const at = new Date().toISOString(), id = at.replace(/[:.]/g, '-') + '_' + Math.random().toString(36).slice(2, 6);
    const parts = splitChunks(JSON.stringify(data));
    const batch = db.batch();
    parts.forEach((p, i) => batch.set(userCol('point_parts').doc(id + '~' + i), { value: p }));
    batch.set(userCol('points').doc(id), { at, reason, weight, describe: PdmBackup.describeMap(data), chunks: parts.length });
    await batch.commit();
    return id;
  }
  async function listPoints() {
    const snap = await withTimeout(userCol('points').get({ source: 'server' }), NET_TIMEOUT_MS);
    return snap.docs.map((d) => Object.assign({ id: d.id }, d.data())).sort((a, b) => (a.at < b.at ? 1 : -1));
  }
  async function dailyPoint() {
    if (state.lastPoint === todayISO()) return;
    if (!(await savePoint('automático'))) return;
    state.lastPoint = todayISO(); saveState();
    const days = {};
    const old = (await listPoints()).filter((p, i) => {
      const day = p.at.slice(0, 10), first = !days[day];
      days[day] = true;
      return i >= POINTS_RECENT && !(first && Object.keys(days).length <= POINTS_DAYS);
    });
    for (const p of old) {
      const batch = db.batch();
      for (let i = 0; i < p.chunks; i++) batch.delete(userCol('point_parts').doc(p.id + '~' + i));
      batch.delete(userCol('points').doc(p.id));
      await batch.commit();
    }
  }
  // Devolve no formato do backup em arquivo: quem aplica é PdmBackup.
  async function readPoint(point) {
    const parts = await withTimeout(Promise.all(Array.from({ length: point.chunks }, (_, i) => userCol('point_parts').doc(point.id + '~' + i).get({ source: 'server' }))), NET_TIMEOUT_MS);
    if (!parts.every((p) => p.exists)) throw new Error('ponto-incompleto');
    return JSON.parse(parts.map((p) => p.data().value).join(''));
  }
  // Troca deliberada de tudo (restaurar backup/ponto). O estado atual vira
  // ponto antes; depois, o que mudou sobe como qualquer edição.
  async function beforeReplace() {
    if (!currentUser) return false;
    try { await withTimeout(savePoint('antes de restaurar'), NET_TIMEOUT_MS); } catch (e) { return false; }
    state.lastCut = Date.now(); saveState();
    return true;
  }
  function expectReplace() {
    PROGRESS_KEYS.forEach((k) => { if (state.keys[k]) state.keys[k].force = true; });
    saveState();
  }

  // ---------------------------------------------------------------
  // MUDANÇAS VINDAS DE FORA (outro aparelho ou outra aba)
  // ---------------------------------------------------------------
  const RELOADS_KEY = 'pdm-sync-reloads';
  function busy() {
    const el = document.activeElement;
    return !!document.querySelector('.pdm-modal-bg.open, .pdm-onb-overlay.open') || !!(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  }
  let reloadPending = false;
  function requestReload(message) {
    if (reloadPending) return;
    // Trava contra laço: se recarregar não resolve, para e avisa na tela.
    let recent = [];
    try { recent = JSON.parse(sessionStorage.getItem(RELOADS_KEY) || '[]').filter((t) => Date.now() - t < 120000); } catch (e) { /* ignora */ }
    if (recent.length >= 3) { lastError = 'muitas-atualizacoes'; emit(); return; }
    reloadPending = true;
    const attempt = () => {
      if (busy()) { setTimeout(attempt, 1500); return; } // não interrompe quem está preenchendo algo
      try { sessionStorage.setItem(RELOADS_KEY, JSON.stringify(recent.concat([Date.now()]))); } catch (e) { /* ignora */ }
      if (window.PdmCore) window.PdmCore.toast(message || 'Atualizando com o que mudou em outro lugar...');
      setTimeout(() => window.location.reload(), 700);
    };
    attempt();
  }
  async function recheckCloud() {
    const cloud = await withTimeout(readCloud(), NET_TIMEOUT_MS);
    cloudUnread = false;
    const moved = SYNCED_KEYS.some((k) => {
      const s = state.keys[k], c = cloud.map[k];
      if (!c) return false;
      return !s || (s.rev !== c.rev && !(s.ps || []).some((p) => p.rev === c.rev));
    }) || (cloud.wipe && cloud.wipe !== state.wipe);
    if (moved) { remoteChanged = true; requestReload(); }
  }

  let hiddenAt = 0, otherTabWrote = false;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); if (dirtyKeys().length) flush(); return; }
    if (otherTabWrote) { requestReload(); return; }
    if (!currentUser || !hiddenAt) { if (state.uid && !state.out) scheduleFlush(0); return; }
    if (Date.now() - hiddenAt > RECHECK_AFTER_HIDDEN_MS) recheckCloud().then(() => scheduleFlush(0)).catch(() => scheduleFlush(0));
    else scheduleFlush(0);
  });
  window.addEventListener('online', () => { retryStep = 0; if (state.uid && !state.out) scheduleFlush(300); });
  window.addEventListener('offline', emit);
  // App instalado e aba do navegador dividem o mesmo armazenamento, mas cada
  // um tem a própria cópia em memória.
  window.addEventListener('storage', (e) => {
    if (e.key === STATE_KEY) { state = loadState(); return; }
    if (PROGRESS_KEYS.indexOf(e.key) === -1 || e.newValue === null) return;
    otherTabWrote = true;
    if (document.visibilityState === 'visible') requestReload();
  });

  // ---------------------------------------------------------------
  // SESSÃO
  // ---------------------------------------------------------------
  // "Aparelho vazio e a nuvem não foi lida": pode haver progresso lá, então a
  // tela certa é a de recuperação, não o onboarding. Ver o boot em index.html.
  function shouldOfferRecovery() {
    return !!getConfig() && localWeight() === 0 && (!currentUser || cloudUnread);
  }
  function waitForAuthState() {
    return new Promise((resolve) => {
      const unsub = firebase.auth().onAuthStateChanged((user) => { unsub(); resolve(user); });
    });
  }
  async function startSession() {
    await loadFirebaseSdk();
    ensureApp();
    // Completa um login que saiu por redirecionamento (ver connect()).
    try { await firebase.auth().getRedirectResult(); } catch (e) { /* ignora */ }
    currentUser = await waitForAuthState();
    sessionChecked = true;
    return currentUser;
  }

  // Chamado no boot, antes de qualquer módulo ler os dados. Nunca passa de
  // BOOT_TIMEOUT_MS: sem resposta a tempo, o app abre com o que há no aparelho.
  async function init() {
    if (!getConfig()) return { configured: false };
    const offline = () => { cloudUnread = !!state.uid && !state.out; if (cloudUnread) scheduleFlush(3000); return { configured: true, signedIn: isSignedIn(), offline: true }; };
    if (navigator.onLine === false) return offline();
    let gaveUp = false, cameFromReload = false;
    try { cameFromReload = JSON.parse(sessionStorage.getItem(RELOADS_KEY) || '[]').some((t) => Date.now() - t < 10000); } catch (e) { /* ignora */ }
    const work = (async () => {
      if (!(await startSession())) return { configured: true, signedIn: false };
      const cloud = await readCloud();
      // Tarde demais: os módulos já leram os dados. Juntar agora trocaria o
      // dado por baixo deles; o envio vai notar a diferença e recarregar.
      if (gaveUp) return null;
      const sync = reconcile(cloud);
      if (sync.action !== 'conflict') scheduleFlush(200);
      return { configured: true, signedIn: true, sync };
    })();
    try {
      // Recarregou justamente pra buscar novidade: vale esperar mais.
      return await withTimeout(work, cameFromReload ? NET_TIMEOUT_MS : BOOT_TIMEOUT_MS);
    } catch (e) {
      gaveUp = true;
      lastError = (e && (e.code || e.message)) || 'erro';
      work.catch(() => { /* já tratado */ });
      return offline();
    }
  }

  // O popup é o caminho PRINCIPAL em todo ambiente, inclusive no PWA
  // instalado — e isso é deliberado. Ele devolve a credencial por
  // `postMessage` entre as duas janelas, então não depende de cookie/storage
  // de terceiro; o redirecionamento depende (a credencial fica guardada no
  // domínio do handler e tem que ser lida na volta), e é exatamente isso que
  // os navegadores vêm bloqueando. Por isso o redirecionamento é só a saída
  // de emergência, nunca o padrão.
  //
  // `isStandalone()` não escolhe o caminho: ele só muda a LEITURA de um
  // popup que morreu sem resposta. No app instalado o popup às vezes abre
  // numa janela do navegador que o app não consegue acompanhar, e o SDK
  // reporta isso como "fechado pelo usuário" mesmo sem ninguém ter fechado —
  // aí vale tentar o redirecionamento. No navegador comum, esse mesmo erro
  // quer dizer o que diz, e insistir seria passar por cima da pessoa.
  function isStandalone() {
    try {
      if (window.navigator && window.navigator.standalone === true) return true;
      return !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    } catch (e) { return false; }
  }

  // Erros em que o popup não tinha como funcionar nesse ambiente — aí vale
  // insistir por redirecionamento, em qualquer navegador.
  const POPUP_FALLBACK_CODES = [
    'auth/popup-blocked',
    'auth/operation-not-supported-in-this-environment',
    'auth/web-storage-unsupported',
  ];

  // Só no app instalado (ver isStandalone acima): aqui esses códigos
  // normalmente significam "a janela do popup se perdeu", não "a pessoa
  // desistiu".
  const STANDALONE_FALLBACK_CODES = [
    'auth/popup-closed-by-user',
    'auth/cancelled-popup-request',
  ];

  function shouldFallbackToRedirect(code) {
    if (POPUP_FALLBACK_CODES.indexOf(code) !== -1) return true;
    return isStandalone() && STANDALONE_FALLBACK_CODES.indexOf(code) !== -1;
  }

  // Fluxo explícito de "Entrar com Google", em Configurações, na Home ou na
  // tela de recuperação. `changed` avisa que o dado do aparelho mudou e a
  // tela PRECISA recarregar (os módulos ainda têm a versão antiga em memória).
  async function connect() {
    await loadFirebaseSdk();
    ensureApp();
    if (!currentUser && PdmNative.active) {
      const d = window.PdmSyncDefaults || {};
      const idToken = await PdmNative.login(getConfig().projectId === d.projectId ? d.googleClientId : '');
      currentUser = (await firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(idToken))).user;
    }
    if (!currentUser) {
      const provider = new firebase.auth.GoogleAuthProvider();
      try {
        currentUser = (await firebase.auth().signInWithPopup(provider)).user;
      } catch (e) {
        if (shouldFallbackToRedirect(e && e.code)) {
          await firebase.auth().signInWithRedirect(provider);
          return { redirecting: true };
        }
        throw e;
      }
    }
    sessionChecked = true;
    const cloud = await withTimeout(readCloud(), NET_TIMEOUT_MS);
    cloudUnread = false;
    const sync = reconcile(cloud);
    if (sync.action !== 'conflict') scheduleFlush(0);
    emit();
    return { user: currentUser, sync };
  }

  // Apaga o progresso na nuvem ("Começar do zero"). Vem ANTES de limpar o
  // aparelho: sobrando cheia, a nuvem devolveria tudo no próximo boot. Deixa
  // uma marca pros outros aparelhos saberem que foi de propósito, e um ponto
  // de restauração pra quem se arrepender. Credenciais ficam.
  async function wipeCloud() {
    if (!currentUser || !db) return { ok: false, error: 'sem-conexao' };
    try {
      await withTimeout((async () => {
        await savePoint('antes de começar do zero');
        const metas = await Promise.all(PROGRESS_KEYS.map((k) => dataRef(k).get({ source: 'server' })));
        const batch = db.batch(), rev = newRev();
        PROGRESS_KEYS.forEach((k, i) => {
          batch.delete(dataRef(k));
          const n = (metas[i].exists && metas[i].data().chunks) || 0;
          for (let c = 0; c < n; c++) batch.delete(dataRef(k + '~' + c));
        });
        batch.set(dataRef(WIPE_DOC), { rev, at: new Date().toISOString() });
        await batch.commit();
        PROGRESS_KEYS.forEach((k) => { delete state.keys[k]; });
        state.wipe = rev; delete state.lastPoint; saveState();
      })(), NET_TIMEOUT_MS);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  async function disconnect() {
    if (window.firebase && firebase.auth && app) {
      try { await firebase.auth().signOut(); } catch (e) { /* ignora */ }
    }
    PdmNative.logout();
    currentUser = null;
    state.out = true; saveState(); emit(); // a base fica: entrar de novo continua de onde parou
  }

  window.PdmSync = {
    SYNCED_KEYS,
    isConfigured, setConfig, getConfig, clearConfig,
    getStoredConfig, hasDefaultConfig, shouldOfferRecovery,
    isSignedIn, getUserEmail, isFirstDoneOnDevice, getStatus,
    init, connect, disconnect, pushKey, flush, requestReload,
    wipeCloud, allowDestructive, endDestructive, beforeReplace, expectReplace,
    listPoints, readPoint,
    getPendingConflict, resolveConflict, getLastBlocked, resolveBlocked,
  };
})();
