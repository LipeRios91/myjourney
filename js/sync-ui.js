// UI da sincronização em nuvem: painel/status na view Perfil + modal de
// configuração do projeto Firebase. Depende de window.PdmSync (dados/API) e
// de pdmToast/pdmCloseModal/pdmConfirmGeneric/pdmRenderAll.

(function () {
  // Um "não deu pra conectar" genérico esconde justamente os dois erros que
  // o usuário consegue resolver sozinho — e que travam TUDO, porque toda a
  // proteção de dados depende de conseguir entrar. Então eles são ditos pelo
  // nome. Exportado porque a tela de recuperação (js/backup-ui.js) mostra a
  // mesma mensagem no mesmo login.
  function pdmSyncLoginErrorMessage(e) {
    const code = (e && e.code) || '';
    const native = {
      'native/registro': 'Falta registrar o app do celular no Firebase (nome do pacote e SHA-1). Depois disso, tente de novo.',
      'native/registro-ou-cancelado': 'O login não terminou. Se você não cancelou, confira o registro do app no Firebase (nome do pacote e SHA-1).',
      'native/config': 'Este projeto do Firebase não tem o login do app configurado.',
      'native/sem-conta': 'Não achei uma conta Google neste celular. Adicione nas configurações do Android e tente de novo.',
      'native/cancelado': 'Login cancelado.',
      'native/rede': 'Sem conexão pra entrar agora. Tente de novo.',
    };
    if (native[code]) return native[code];
    if (code === 'auth/invalid-credential') return 'O Firebase não aceitou este login. Confira se o app do celular está registrado no mesmo projeto.';
    if (code === 'auth/unauthorized-domain') {
      return 'Este endereço não está autorizado no Firebase. No console: Authentication → Settings → Authorized domains.';
    }
    if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
      return 'O login com Google não está habilitado no Firebase. No console: Authentication → Sign-in method.';
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return 'Login cancelado.';
    }
    if (code === 'auth/network-request-failed' || code === 'unavailable' || ['sync-sdk-load-failed', 'tempo-esgotado'].includes(e && e.message)) {
      return 'Sem conexão pra entrar agora. Tente de novo.';
    }
    if (code === 'permission-denied') {
      return 'O Firebase recusou o acesso. No console: Firestore Database → Rules (as regras do passo 3).';
    }
    return 'Não deu pra conectar a sincronização agora.';
  }

  function pdmRenderSyncStatus() {
    const el = document.getElementById('pdmSyncStatus');
    if (!el || !window.PdmSync) return;
    if (!PdmSync.isConfigured()) {
      el.innerHTML =
        '<button class="pdm-head-btn" onclick="pdmOpenSyncConfigModal()">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2v6M12 16v6M4.9 4.9l4.2 4.2M14.9 14.9l4.2 4.2M2 12h6M16 12h6M4.9 19.1l4.2-4.2M14.9 9.1l4.2-4.2"/></svg>' +
          'Configurar sincronização' +
        '</button>';
    } else if (!PdmSync.isSignedIn() || PdmSync.getStatus().needsLogin) {
      // Com a config embutida (js/sync-defaults.js) este é o estado normal de
      // um aparelho novo ou recém-limpo: já sabe onde está a nuvem, só falta
      // provar quem é.
      el.innerHTML =
        '<span class="pdm-mission-badge" style="border-color:var(--line);color:var(--dim);">Pronto — falta entrar</span>' +
        '<button class="pdm-head-btn" onclick="pdmSyncConnectFlow()">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/></svg>' +
          'Entrar com Google' +
        '</button>';
    } else {
      el.innerHTML = cloudBadgeHtml() +
        '<button class="pdm-btn-ghost" style="margin-top:0;" onclick="pdmSyncDisconnect()">Desconectar</button>' +
        '<div class="pdm-backup-detail">' + escapeHtml(cloudDetail()) + '</div>';
    }
  }

  // ---------------------------------------------------------------
  // O QUE A TELA PODE AFIRMAR SOBRE A NUVEM
  // ---------------------------------------------------------------
  // Regra: "salvo" só quando o servidor confirmou. A versão antiga mostrava
  // "salvando automaticamente" mesmo com todos os envios falhando.
  function cloudBadgeHtml() {
    const s = PdmSync.getStatus();
    const badge = (text, tone) => '<span class="pdm-mission-badge" style="border-color:var(--' + tone + ');color:var(--' + (tone === 'line' ? 'dim' : tone === 'gold' ? 'gold-pale' : 'rose-pale') + ');">' + text + '</span>';
    if (!s.linked) return badge('Só neste aparelho, sem cópia na nuvem', 'rose');
    if (s.needsLogin) return badge('Entre de novo: a sessão do Google expirou', 'rose');
    if (s.conflict || s.blocked) return badge('Pausado: falta você escolher', 'rose');
    if (s.pending) return badge('Salvo no aparelho, falta subir', 'line');
    return badge('✓ Tudo salvo na nuvem', 'gold');
  }
  function whenLabel(iso) {
    const d = new Date(iso);
    return formatDateLabel(dateToISO(d)).toLowerCase() + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  function cloudDetail() {
    const s = PdmSync.getStatus();
    const parts = [];
    if (s.email) parts.push('Conta ' + s.email + '.');
    parts.push(s.lastOkAt ? 'O servidor confirmou pela última vez ' + whenLabel(s.lastOkAt) + '.' : 'O servidor ainda não confirmou nenhum envio.');
    if (s.pending) parts.push('O que falta sobe sozinho quando houver internet.');
    if (s.pending && s.error && navigator.onLine !== false) parts.push('Última tentativa: ' + s.error + '.');
    return parts.join(' ');
  }

  // Na Home, só quando há algo a fazer. Esperar internet não é.
  const PENDING_ALERT_MS = 24 * 60 * 60 * 1000;
  function pdmRenderCloudAlert() {
    const el = document.getElementById('pdmCloudAlert');
    if (!el || !window.PdmSync) return;
    const s = PdmSync.getStatus();
    let text = '', action = '';
    if (PdmBackup.weightOfLocal() === 0 && !s.blocked) { el.innerHTML = ''; return; }
    if (s.blocked) {
      const what = PdmBackup.countLabel(s.blocked.key, s.blocked.cloudWeight);
      text = 'Este aparelho ficou sem ' + what + ' que a nuvem ainda tem. Não apaguei nada lá até você confirmar.';
      action = '<div class="pdm-modal-row"><button class="pdm-btn" onclick="PdmSync.resolveBlocked(\'restore\')">Trazer de volta</button><button class="pdm-btn-ghost" onclick="PdmSync.resolveBlocked(\'delete\')">Apagar mesmo</button></div>';
    } else if (s.conflict) { text = 'Há dados diferentes aqui e na nuvem. Nada sobe até você escolher.'; action = '<button class="pdm-btn" onclick="pdmOpenSyncConflictModal()">Escolher agora</button>'; }
    else if (!s.linked || s.needsLogin) {
      text = s.linked ? 'Sua sessão do Google expirou. O que você fizer fica só neste aparelho até entrar de novo.' : 'Seu progresso existe só neste aparelho. Perder o celular ou ' + (PdmNative.active ? 'desinstalar o app' : 'limpar o navegador') + ' apaga tudo.';
      action = '<button class="pdm-btn" onclick="pdmSyncConnectFlow()">Entrar com Google</button>';
    } else if (s.pendingSince && Date.now() - new Date(s.pendingSince) > PENDING_ALERT_MS) {
      text = 'Há mais de um dia seus dados não chegam na nuvem. Eles estão salvos neste aparelho.';
      action = '<button class="pdm-btn" onclick="pdmGoto(\'config\')">Ver o que houve</button>';
    }
    el.innerHTML = text ? '<div class="pdm-panel pdm-cloud-alert"><div class="pdm-eyebrow">Proteja seu progresso</div><p>' + text + '</p>' + action + '</div>' : '';
  }
  function renderCloudInfo() {
    pdmRenderSyncStatus(); pdmRenderCloudAlert();
    if (window.pdmRenderBackupStatus) window.pdmRenderBackupStatus();
  }
  window.addEventListener('pdm-sync', renderCloudInfo);

  function pdmOpenSyncConfigModal() {
    // getStoredConfig (não getConfig): a config embutida no app não deve
    // aparecer aqui como se o usuário a tivesse digitado.
    const cfg = PdmSync.getStoredConfig() || {};
    ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'].forEach((f) => {
      const input = document.getElementById('syncCfg_' + f);
      if (input) input.value = cfg[f] || '';
    });
    document.getElementById('pdmSyncConfigModal').classList.add('open');
  }

  function pdmSubmitSyncConfig() {
    const fields = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];
    const cfg = {};
    let missing = false;
    fields.forEach((f) => {
      const v = (document.getElementById('syncCfg_' + f).value || '').trim();
      if (!v) missing = true;
      cfg[f] = v;
    });
    if (missing) { pdmToast('Preencha todos os campos da configuração do Firebase.'); return; }
    PdmSync.setConfig(cfg);
    pdmCloseModal('pdmSyncConfigModal');
    pdmSyncConnectFlow();
  }

  function pdmSyncConnectFlow() {
    if (!window.PdmSync) return;
    if (!PdmSync.isConfigured()) { pdmOpenSyncConfigModal(); return; }
    const doConnect = () => {
      pdmToast('Conectando...');
      PdmSync.connect().then((res) => {
        // PWA instalado: o login saiu por redirecionamento e esta página vai
        // embora agora — o resto acontece na volta, no boot.
        if (res && res.redirecting) { pdmToast('Abrindo o login do Google...'); return; }
        const sync = res.sync || {};
        if (sync.action === 'conflict') { window.pdmOpenSyncConflictModal(); return; }
        if (sync.changed) {
          // Os módulos ainda têm a versão antiga em memória e regravariam por
          // cima do que acabou de chegar. Recarregar é a única saída segura.
          pdmToast('Dados da nuvem recebidos. Recarregando...');
          setTimeout(() => window.location.reload(), 900);
          return;
        }
        renderCloudInfo();
        pdmToast('Conectado. Enviando seus dados pra nuvem...');
      }).catch((e) => {
        pdmToast(pdmSyncLoginErrorMessage(e));
      });
    };
    pdmConfirmGeneric(
      'Conectar sincronização',
      'Seu progresso passa a ter uma cópia na sua conta Google. Se já houver dados dos dois lados (aqui e na nuvem), o app pergunta o que fazer antes de mexer em qualquer coisa.',
      doConnect
    );
  }

  function pdmSyncDisconnect() {
    PdmSync.disconnect().then(() => {
      pdmRenderSyncStatus();
      pdmToast('Desconectado da sincronização.');
    });
  }

  Object.assign(window, {
    pdmRenderSyncStatus, pdmRenderCloudAlert, pdmCloudBadgeHtml: cloudBadgeHtml, pdmOpenSyncConfigModal, pdmSubmitSyncConfig,
    pdmSyncConnectFlow, pdmSyncDisconnect, pdmSyncLoginErrorMessage,
  });
})();
