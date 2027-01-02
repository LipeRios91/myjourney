// UI de proteção de dados — painel "Seus dados" em Configurações e o modal
// de conflito de sincronização.
//
// Consome window.PdmBackup (arquivo de backup, peso do dado, armazenamento
// persistente) e window.PdmSync (conflito pendente, reenvio pra nuvem).
// Nenhuma regra própria aqui: este arquivo só pergunta, mostra e confirma.

(function () {
  // ---------------------------------------------------------------
  // PAINEL "SEUS DADOS" (view config)
  // ---------------------------------------------------------------
  function pdmRenderBackupStatus() {
    const el = document.getElementById('pdmBackupStatus');
    if (!el || !window.PdmBackup) return;

    const weight = PdmBackup.weightOfLocal();
    const parts = PdmBackup.describeLocal();
    const days = PdmBackup.daysSinceLastExport();

    // O indicador principal é a NUVEM (salva sozinha), não o arquivo: o
    // backup manual é rede extra, não tarefa. O texto vem de um lugar só.
    const badge = weight === 0 && !PdmSync.getStatus().linked
      ? '<span class="pdm-mission-badge" style="border-color:var(--line);color:var(--dim);">Nada salvo neste aparelho</span>'
      : window.pdmCloudBadgeHtml();
    const backupLine = days === null
      ? 'Nenhum backup em arquivo ainda.'
      : (days === 0 ? 'Último backup em arquivo: hoje.' : 'Último backup em arquivo: há ' + days + (days === 1 ? ' dia' : ' dias') + '.');

    el.innerHTML =
      badge +
      '<button class="pdm-head-btn" onclick="pdmExportBackup()">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>' +
        'Baixar backup' +
      '</button>' +
      '<button class="pdm-head-btn" onclick="pdmOpenImportBackup()">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 21h14"/></svg>' +
        'Restaurar backup' +
      '</button>' +
      (PdmSync.getStatus().linked
        ? '<button class="pdm-head-btn" onclick="pdmOpenPoints()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 12a9 9 0 103-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>Voltar no tempo</button>'
        : '') +
      // Mora aqui, e não no Perfil, porque esta é a ação que também apaga a
      // cópia na NUVEM — e nuvem/backup são o domínio deste painel. O Perfil
      // segue com "Zerar todo o progresso", que preserva dieta e fotos.
      '<button class="pdm-head-btn" style="border-color:var(--rose);color:var(--rose-pale);" onclick="pdmOpenFreshStart()">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>' +
        'Começar do zero' +
      '</button>' +
      '<div class="pdm-backup-detail">' +
        (weight > 0
          ? 'Neste aparelho agora: ' + escapeHtml(parts.join(' · ') || weight + ' itens') + '. '
          : 'Nenhum dado neste aparelho ainda. ') +
        escapeHtml(backupLine) +
      '</div>';

    renderStorageLine();
  }

  async function renderStorageLine() {
    const el = document.getElementById('pdmStorageStatus');
    if (!el || !window.PdmBackup) return;
    const st = await PdmBackup.getStorageStatus();
    const usage = st.usageMb != null ? st.usageMb + ' MB usados' : null;
    if (!st.supported) {
      el.innerHTML = '<div class="pdm-backup-detail">Este navegador não informa se o armazenamento é permanente. Mantenha backups em dia.</div>';
      return;
    }
    el.innerHTML = '<div class="pdm-backup-detail">' +
      (st.persisted
        ? '✓ Armazenamento marcado como permanente — o navegador não vai descartar seus dados sozinho.'
        : '⚠ Armazenamento não é permanente: o navegador pode descartar os dados se faltar espaço ou se o app ficar muito tempo sem ser aberto. Instalar o app na tela inicial costuma resolver.') +
      (usage ? ' (' + usage + ')' : '') +
      '</div>';
  }

  // ---------------------------------------------------------------
  // EXPORTAR
  // ---------------------------------------------------------------
  async function pdmExportBackup() {
    if (!window.PdmBackup) return;
    const weight = PdmBackup.weightOfLocal();
    if (weight === 0) {
      pdmToast('Não há dados pra exportar ainda.');
      return;
    }
    try {
      if (!(await PdmBackup.exportToFile())) return; // desistiu na tela de salvar
      pdmToast('Backup baixado. Guarde num lugar seguro.');
      pdmRenderBackupStatus();
    } catch (e) {
      pdmToast('Não deu pra gerar o backup agora.');
    }
  }

  // ---------------------------------------------------------------
  // IMPORTAR — nunca aplica direto: valida, mostra o que tem dentro e o que
  // vai ser substituído, e só então o usuário confirma.
  // ---------------------------------------------------------------
  function pdmOpenImportBackup() {
    const input = document.getElementById('pdmBackupFileInput');
    if (input) { input.value = ''; input.click(); }
  }

  async function pdmHandleBackupFile(evt) {
    const file = evt.target.files && evt.target.files[0];
    if (!file || !window.PdmBackup) return;
    let obj;
    try {
      obj = await PdmBackup.readBackupFile(file);
    } catch (e) {
      pdmToast(String((e && e.message) || 'Arquivo inválido.'));
      return;
    }
    const check = PdmBackup.validateBackup(obj);
    if (!check.ok) { pdmToast(check.error); return; }

    const currentWeight = PdmBackup.weightOfLocal();
    const when = check.exportedAt
      ? isoToDate(String(check.exportedAt).slice(0, 10)).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })
      : 'data desconhecida';
    const inside = check.describe.length ? check.describe.join(' · ') : (check.weight + ' itens');

    let text = 'Backup de ' + when + ', contendo: ' + inside + '.';
    if (currentWeight > 0) {
      text += '\n\nIsso SUBSTITUI o que está neste aparelho agora (' +
        (PdmBackup.describeLocal().join(' · ') || currentWeight + ' itens') + ').';
      if (check.weight < currentWeight) {
        text += ' Atenção: o backup tem MENOS dados do que você tem agora.';
      }
    }
    if (window.PdmSync && PdmSync.isSignedIn()) {
      text += '\n\nDepois de restaurar, esses dados também vão pra nuvem. O estado de agora fica guardado em "Voltar no tempo".';
    }

    pdmConfirmGeneric('Restaurar backup', text, () => applyImport(obj));
  }

  async function applyImport(obj) {
    // O estado de agora vira um ponto de restauração antes de ser trocado.
    if (window.PdmSync && PdmSync.getStatus().linked && !(await PdmSync.beforeReplace())) {
      pdmToast('Sem conexão pra guardar o estado atual antes. Tente com internet.');
      return;
    }
    const res = PdmBackup.applyBackup(obj);
    if (!res.ok) { pdmToast(res.error || 'Não deu pra restaurar.'); return; }

    if (window.PdmSync) PdmSync.expectReplace(); // o que mudou sobe no próximo boot, mesmo sendo menor
    pdmToast('Backup restaurado. Recarregando...');
    // Recarrega em vez de re-renderizar: todos os módulos de dados já
    // rodaram init() com o estado antigo em memória, então a única forma
    // honesta de aplicar o novo estado é reiniciar o app.
    setTimeout(() => window.location.reload(), 900);
  }

  // ---------------------------------------------------------------
  // CONFLITO DE SINCRONIZAÇÃO — os dois lados têm dado e o app não decide
  // sozinho (foi adivinhar que causou a perda real; ver js/sync.js).
  // ---------------------------------------------------------------
  function pdmOpenSyncConflictModal() {
    if (!window.PdmSync) return;
    const c = PdmSync.getPendingConflict();
    if (!c) return;
    const body = document.getElementById('pdmSyncConflictBody');
    if (!body) return;

    // A orientação vem ANTES das opções de propósito: é ela que faz o
    // usuário escolher certo, então não pode ficar abaixo dos botões (onde
    // o scroll do modal a esconderia).
    const hint = c.reason === 'nuvem-menor'
      ? '<p class="pdm-conflict-hint">A nuvem tem bem menos dados que este aparelho. Isso costuma acontecer quando outro aparelho foi aberto depois de perder os dados dele . Na dúvida, <b>junte os dois</b>: nada se perde.</p>'
      : '<p class="pdm-conflict-hint">Este aparelho ainda não tinha sincronizado com essa conta. <b>Juntar os dois</b> não perde nada; escolha um lado só se o outro for lixo ou teste.</p>';

    body.innerHTML =
      '<p>Há dados diferentes aqui e na nuvem. Seja qual for a escolha, os dois lados de agora ficam guardados em "Voltar no tempo".</p>' +
      hint +
      '<button class="pdm-btn" style="display:block;width:100%;margin-top:14px;" onclick="pdmResolveSyncConflict(\'merge\')">Juntar os dois</button>' +
      '<div class="pdm-conflict-grid">' +
        '<div class="pdm-conflict-side">' +
          '<div class="pdm-conflict-title">Neste aparelho</div>' +
          '<b>' + c.localWeight + '</b><span>itens</span>' +
          '<div class="pdm-backup-detail">' + escapeHtml(c.localDescribe.join(' · ') || 'sem detalhe') + '</div>' +
          '<button class="pdm-btn-ghost" onclick="pdmResolveSyncConflict(\'local\')">Só este aparelho</button>' +
        '</div>' +
        '<div class="pdm-conflict-side">' +
          '<div class="pdm-conflict-title">Na nuvem</div>' +
          '<b>' + c.cloudWeight + '</b><span>itens</span>' +
          '<div class="pdm-backup-detail">' + escapeHtml(c.cloudDescribe.join(' · ') || 'sem detalhe') + '</div>' +
          '<button class="pdm-btn-ghost" onclick="pdmResolveSyncConflict(\'cloud\')">Só o da nuvem</button>' +
        '</div>' +
      '</div>' +
      '<p class="pdm-backup-detail">Na dúvida, baixe um backup deste aparelho antes de escolher (Configurações → Seus dados).</p>';

    pdmOpenModal('pdmSyncConflictModal');
  }

  // ---------------------------------------------------------------
  // RECUPERAÇÃO — estado "aparelho sem dado nenhum, mas o app sabe onde
  // está a nuvem". É exatamente o que sobra depois de limpar os dados do
  // navegador. Tem prioridade sobre o Onboarding: sem isso, o usuário seria
  // levado a criar um objetivo novo enquanto o progresso real dele espera
  // na nuvem.
  // ---------------------------------------------------------------
  function pdmOpenRecoveryScreen() {
    pdmOpenModal('pdmRecoveryModal');
  }

  function pdmRecoverFromCloud() {
    if (!window.PdmSync) return;
    const btn = document.getElementById('pdmRecoveryBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Entrando...'; }
    PdmSync.connect().then((res) => {
      // PWA instalado: saiu por redirecionamento. A página vai embora; na
      // volta o boot completa o login e já restaura (PdmSync.init()).
      if (res && res.redirecting) {
        if (btn) btn.textContent = 'Abrindo o Google...';
        return;
      }
      const action = res && res.sync ? res.sync.action : null;
      if (action === 'conflict') {
        pdmCloseModal('pdmRecoveryModal');
        pdmOpenSyncConflictModal();
        return;
      }
      if (res.sync && res.sync.changed) {
        pdmCloseModal('pdmRecoveryModal');
        pdmToast('Dados restaurados. Recarregando...');
        // Os módulos já rodaram init() com o estado vazio em memória —
        // recarregar é a única forma honesta de aplicar o que veio da nuvem.
        setTimeout(() => window.location.reload(), 900);
        return;
      }
      // Entrou, mas não havia nada na nuvem pra essa conta.
      pdmCloseModal('pdmRecoveryModal');
      if (window.pdmRenderSyncStatus) window.pdmRenderSyncStatus();
      pdmToast('Conta conectada, mas não há dados salvos nela.');
      if (window.PdmOnboarding && !window.PdmOnboarding.isResolved() && window.pdmStartOnboarding) {
        window.pdmStartOnboarding();
      }
    }).catch((e) => {
      if (btn) { btn.disabled = false; btn.textContent = 'Entrar com Google'; }
      pdmToast(window.pdmSyncLoginErrorMessage
        ? window.pdmSyncLoginErrorMessage(e)
        : 'Não deu pra entrar agora. Tente de novo.');
    });
  }

  // "Começar do zero" na tela de recuperação: não é destrutivo (não há o que
  // destruir — o aparelho está vazio), só segue pro onboarding normal.
  function pdmSkipRecovery() {
    pdmCloseModal('pdmRecoveryModal');
    if (window.PdmOnboarding && !window.PdmOnboarding.isResolved() && window.pdmStartOnboarding) {
      window.pdmStartOnboarding();
    }
  }

  // Sair sem escolher é seguro: nada foi sobrescrito e a sincronização fica
  // pausada (PdmSync.ready continua false) até a próxima abertura do app, em
  // vez de deixar uma escrita qualquer decidir por você.
  function pdmPostponeSyncConflict() {
    pdmCloseModal('pdmSyncConflictModal');
    pdmToast('Sincronização pausada até você escolher.');
  }

  function pdmResolveSyncConflict(choice) {
    if (!window.PdmSync) return;
    pdmToast('Guardando os dois lados antes...');
    PdmSync.resolveConflict(choice).then((res) => {
      if (!res.ok) { pdmToast('Sem conexão pra resolver agora. Nada mudou.'); return; }
      pdmCloseModal('pdmSyncConflictModal');
      if (!res.changed) { pdmToast('Pronto. Enviando este aparelho pra nuvem.'); return; }
      pdmToast('Pronto. Recarregando...');
      setTimeout(() => window.location.reload(), 900);
    });
  }

  // ---------------------------------------------------------------
  // VOLTAR NO TEMPO: pontos de restauração na nuvem
  // ---------------------------------------------------------------
  let points = [];
  function pdmOpenPoints() {
    const body = document.getElementById('pdmPointsBody');
    body.innerHTML = '<p class="pdm-field-hint">Buscando na nuvem...</p>';
    pdmOpenModal('pdmPointsModal');
    PdmSync.listPoints().then((list) => {
      points = list;
      body.innerHTML = list.length ? list.map((p, i) => {
        const d = new Date(p.at);
        const when = d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' }) + ', ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        return '<div class="pdm-stats-list-row"><div class="pdm-stats-list-row-head"><span>' + escapeHtml(when) + '</span>' +
          '<button class="pdm-head-btn" onclick="pdmRestorePoint(' + i + ')">Voltar</button></div>' +
          '<div class="pdm-stats-list-row-meta">' + escapeHtml((p.describe || []).join(' · ')) + (p.reason && p.reason !== 'automático' ? '<br>' + escapeHtml(p.reason) : '') + '</div></div>';
      }).join('') : '<p class="pdm-field-hint">Ainda não há pontos. O primeiro é criado assim que seus dados chegam na nuvem.</p>';
    }).catch(() => { body.innerHTML = '<p class="pdm-field-hint">Não deu pra buscar agora. Confira a internet e tente de novo.</p>'; });
  }
  function pdmRestorePoint(i) {
    const p = points[i];
    if (!p) return;
    pdmConfirmGeneric('Voltar pra este ponto?', 'O app volta a ter: ' + (p.describe || []).join(' · ') + '.\n\nO estado de agora vira um ponto também, então dá pra desfazer.', async () => {
      pdmToast('Restaurando...');
      try {
        const data = await PdmSync.readPoint(p);
        await applyImport(PdmBackup.wrapData(data, p.at));
      } catch (e) { pdmToast('Não deu pra restaurar agora. Nada mudou.'); }
    });
  }

  // ---------------------------------------------------------------
  // COMEÇAR DO ZERO — apagar tudo (aparelho + nuvem) e recomeçar
  // ---------------------------------------------------------------
  // Diferente de "Zerar todo o progresso" (view perfil), que apaga XP/
  // hábitos/missões/objetivos e PRESERVA dieta e fotos de propósito. Aqui é
  // tudo: dieta, fotos, onboarding e a cópia na nuvem. São duas ações
  // distintas porque resolvem necessidades distintas — o texto de cada uma
  // diz exatamente o que faz, pra ninguém escolher no escuro.
  const FRESH_START_WORD = 'APAGAR';

  function pdmOpenFreshStart() {
    const list = document.getElementById('pdmFreshStartList');
    if (list && window.PdmBackup) {
      const parts = PdmBackup.describeLocal();
      const cloudOn = !!(window.PdmSync && PdmSync.isSignedIn());
      list.innerHTML =
        (parts.length
          ? 'Vai embora deste aparelho: ' + escapeHtml(parts.join(' · ')) + '.'
          : 'Não há nada salvo neste aparelho.') +
        '<br>' +
        (cloudOn
          ? 'A cópia na sua conta Google também é apagada.'
          : 'Você não está conectado à nuvem agora, então só este aparelho é limpo — se houver cópia na sua conta, ela permanece e pode voltar quando você entrar.');
    }
    const input = document.getElementById('pdmFreshStartInput');
    if (input) input.value = '';
    pdmFreshStartCheck();
    pdmOpenModal('pdmFreshStartModal');
  }

  function pdmFreshStartCheck() {
    const input = document.getElementById('pdmFreshStartInput');
    const btn = document.getElementById('pdmFreshStartBtn');
    if (!input || !btn) return;
    btn.disabled = input.value.trim().toUpperCase() !== FRESH_START_WORD;
  }

  async function pdmFreshStartConfirm() {
    const input = document.getElementById('pdmFreshStartInput');
    if (!input || input.value.trim().toUpperCase() !== FRESH_START_WORD) return;
    const btn = document.getElementById('pdmFreshStartBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Apagando...'; }

    // A ORDEM IMPORTA: nuvem primeiro. Se limpasse o aparelho antes e a
    // nuvem falhasse, o boot seguinte veria "local vazio + nuvem cheia" e
    // baixaria tudo de volta — a pessoa pediria pra apagar e nada seria
    // apagado. Falhando a nuvem, aborta e não toca em nada.
    if (window.PdmSync && PdmSync.isSignedIn()) {
      PdmSync.allowDestructive();
      let res;
      try { res = await PdmSync.wipeCloud(); }
      catch (e) { res = { ok: false }; }
      finally { PdmSync.endDestructive(); }
      if (!res || !res.ok) {
        if (btn) { btn.disabled = false; btn.textContent = 'Apagar tudo'; }
        pdmToast('Não deu pra apagar a cópia na nuvem — nada foi apagado. Tente de novo.');
        return;
      }
    }

    PdmBackup.wipeLocal();
    // Sem esse marcador, o boot seguinte abriria a tela de recuperação
    // oferecendo restaurar exatamente o que acabou de ser apagado.
    PdmBackup.markFreshStart();
    pdmCloseModal('pdmFreshStartModal');
    pdmToast('Tudo apagado. Recomeçando...');
    // Recarrega pelo mesmo motivo de restaurar backup: os módulos já rodaram
    // init() com o estado antigo em memória. Na volta, sem
    // `mestre-onboarding`, o Onboarding Inicial assume e guia o recomeço.
    setTimeout(() => window.location.reload(), 900);
  }

  Object.assign(window, {
    pdmRenderBackupStatus, pdmExportBackup, pdmOpenImportBackup, pdmHandleBackupFile,
    pdmOpenSyncConflictModal, pdmResolveSyncConflict, pdmPostponeSyncConflict,
    pdmOpenRecoveryScreen, pdmRecoverFromCloud, pdmSkipRecovery,
    pdmOpenPoints, pdmRestorePoint,
    pdmOpenFreshStart, pdmFreshStartCheck, pdmFreshStartConfirm,
  });
})();
