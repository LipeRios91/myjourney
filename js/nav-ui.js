// Navegação e "moldura" do app: menu de comandos em tela cheia, barra
// inferior, título da tela e o botão Voltar do Android.
//
// Só apresentação: quem troca de view continua sendo pdmGoto() (script
// legado em index.html), que avisa este módulo por window.pdmNavOnGoto().
// Nada aqui lê ou grava dado do usuário.

(function () {
  const VIEW_TITLES = {
    home: 'Herói', quests: 'Missões', habits: 'Hábitos', goals: 'Objetivos',
    habilidades: 'Habilidades', pass: 'Escalada',
    diet: 'Dieta', treinos: 'Treinos', saude: 'Saúde', projetos: 'Projetos', estatisticas: 'Estatísticas', config: 'Configurações', perfil: 'Perfil',
  };
  // Modais que exigem uma decisão explícita: o Voltar não pode fechá-los,
  // senão o usuário descartaria sem querer a escolha entre duas versões dos
  // próprios dados (ver "Proteção de dados" no CLAUDE.md).
  const STICKY_MODALS = ['pdmSyncConflictModal', 'pdmRecoveryModal'];

  let currentView = null;
  // Página aberta DENTRO da view (um projeto, um treino em andamento): quem
  // abre registra aqui como voltar dela, e o Voltar passa por ela antes da Home.
  let closeSubpage = null;
  let bodyView = 'diet'; // última das telas de Corpo (Dieta, Treinos e Saúde)

  const root = () => document.getElementById('pdmRoot');
  const isMenuOpen = () => root().classList.contains('menu-open');

  // ---------------------------------------------------------------
  // TÍTULO EM LETRAS RECORTADAS
  // ---------------------------------------------------------------
  // O recorte é só decoração: o leitor de tela recebe a palavra inteira pelo
  // aria-label do título, e as letras soltas ficam escondidas dele.
  function cutoutHtml(word) {
    return word.toUpperCase().split('').map((ch, i) =>
      '<span class="pdm-cut pdm-cut-' + ((i * 7 + word.length) % 5) + '" style="--i:' + i + '" aria-hidden="true">' + escapeHtml(ch) + '</span>'
    ).join('');
  }

  function renderTitle(view) {
    const el = document.getElementById('pdmViewTitle');
    if (!el) return;
    const word = VIEW_TITLES[view] || VIEW_TITLES.home;
    el.setAttribute('aria-label', word);
    el.style.setProperty('--letters', word.length);
    el.innerHTML = cutoutHtml(word);
  }

  // ---------------------------------------------------------------
  // ITEM MARCADO
  // ---------------------------------------------------------------
  // Impacto na linha que a pessoa acabou de marcar (tarefa, missão, série). As
  // telas redesenham inteiras a cada toque, então a classe entra depois do
  // desenho, só na linha certa, e sai sozinha.
  function pdmPlayDone(id) {
    PdmNative.haptic('tap');
    document.querySelectorAll('.pdm-view.active [data-row="' + id + '"]').forEach((row) => {
      row.classList.add('just-done');
      setTimeout(() => row.classList.remove('just-done'), 450);
    });
  }

  // ---------------------------------------------------------------
  // MENU DE COMANDOS
  // ---------------------------------------------------------------
  // O personagem troca de pose a cada abertura. A próxima é montada ao fechar,
  // pra imagem já estar pronta quando o menu voltar.
  const MENU_POSES = ['', 'bracos', 'apontar'];
  let menuPose = 0;
  function nextMenuPose() {
    if (wide.matches) return; // no computador a pose segue a tela (syncSidePose)
    menuPose = (menuPose + 1) % MENU_POSES.length;
    document.querySelector('.pdm-nav [data-art]').innerHTML = pdmArtHtml('menu', MENU_POSES[menuPose]);
  }

  // Computador: o menu lateral está sempre aberto e o personagem acompanha a
  // tela atual. Cruzar os 900px (girar, redimensionar) refaz a arte certa.
  const wide = window.matchMedia('(min-width: 900px)');
  const VIEW_POSES = {
    home: null, quests: 'lista', habits: 'relogio', projetos: 'apontar', goals: 'bracos', habilidades: 'treino', pass: 'vitoria',
    diet: 'comer', treinos: 'treino', saude: 'oculos', estatisticas: 'estudo', config: 'descanso', perfil: 'bracos',
  };
  let sidePose; // null: a Home já tem o personagem no pôster
  function syncSidePose() {
    const pose = wide.matches ? VIEW_POSES[currentView] : MENU_POSES[menuPose];
    if (pose === sidePose) return;
    sidePose = wide.matches ? pose : undefined;
    document.querySelector('.pdm-nav [data-art]').innerHTML = pose === null ? '' : pdmArtHtml('menu', pose);
  }
  wide.addEventListener('change', () => { sidePose = undefined; setMenu(false); syncSidePose(); });

  function setMenu(open) {
    if (!root() || open === isMenuOpen()) return;
    root().classList.toggle('menu-open', open);
    const btn = document.getElementById('pdmMenuBtn');
    btn.setAttribute('aria-expanded', String(open));
    btn.querySelector('span').textContent = open ? 'Fechar' : 'Menu';
    if (open) {
      const active = document.querySelector('.pdm-nav-btn.active');
      if (active) { active.focus({ preventScroll: true }); active.scrollIntoView({ block: 'nearest' }); }
    } else setTimeout(() => { if (!isMenuOpen()) nextMenuPose(); }, 300); // depois da cortina fechar
    syncBackGuard();
  }
  function pdmToggleMenu() { setMenu(!isMenuOpen()); }

  // ---------------------------------------------------------------
  // TROCA DE TELA
  // ---------------------------------------------------------------
  // A troca em si é imediata (pdmGoto não espera nada). A tela antiga fica por
  // cima, parada no mesmo lugar, só enquanto se desfaz.
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  let leaving = null;
  function endLeave() {
    if (!leaving) return;
    leaving.classList.remove('leaving');
    leaving.inert = false;
    leaving.style.cssText = '';
    leaving = null;
  }
  // pdmGoto chama antes de trocar: depois, a tela antiga já não tem posição.
  function pdmNavBeforeGoto(view) {
    endLeave();
    const old = document.querySelector('.pdm-view.active');
    if (!old || old.dataset.view === view || calm.matches || isMenuOpen()) return;
    const box = old.getBoundingClientRect();
    old.style.cssText = 'top:' + box.top + 'px;left:' + box.left + 'px;width:' + box.width + 'px';
    old.inert = true;
    leaving = old;
  }
  function playLeave() {
    const buttons = Array.from(document.querySelectorAll('.pdm-nav-btn'), (b) => b.dataset.view);
    const forward = buttons.indexOf(currentView) > buttons.indexOf(leaving.dataset.view);
    root().style.setProperty('--dir', forward ? 1 : -1);
    leaving.classList.add('leaving');
    clearTimeout(playLeave._t);
    playLeave._t = setTimeout(endLeave, 130);
    const blades = document.getElementById('pdmWipe');
    blades.classList.remove('run');
    void blades.offsetWidth; // reinicia a animação
    blades.classList.add('run');
    clearTimeout(playLeave._b);
    playLeave._b = setTimeout(() => blades.classList.remove('run'), 450);
  }

  // Os painéis só entram deslizando logo depois de trocar de tela.
  function playEnter() {
    root().classList.add('entering');
    clearTimeout(playEnter._t);
    playEnter._t = setTimeout(() => root().classList.remove('entering'), 560);
  }

  // ---------------------------------------------------------------
  // MOSAICO (só no computador)
  // ---------------------------------------------------------------
  // [data-masonry] vira grade de linhas de 4px; aqui cada filho recebe quantas
  // linhas ocupa. O CSS só usa isso a partir de 1120px.
  const tileWide = window.matchMedia('(min-width: 1120px)');
  function measureTile(el) {
    const h = el.offsetHeight;
    if (h) el.style.setProperty('--span', Math.ceil((h + parseFloat(getComputedStyle(el).marginBottom)) / 4));
  }
  const tileSizes = new ResizeObserver((entries) => entries.forEach((e) => measureTile(e.target)));
  const tileLists = new MutationObserver((changes) => changes.forEach((c) => watchTiles(c.target)));
  function watchTiles(box) {
    if (!tileWide.matches) return;
    Array.from(box.children).forEach((el) => { measureTile(el); tileSizes.observe(el); });
  }
  function syncTiles() {
    tileSizes.disconnect();
    document.querySelectorAll('[data-masonry]').forEach((box) => {
      box.classList.toggle('tiled', tileWide.matches);
      watchTiles(box);
      tileLists.observe(box, { childList: true });
    });
  }
  tileWide.addEventListener('change', syncTiles);
  syncTiles();

  function pdmNavOnGoto(view) {
    const fromMenu = isMenuOpen(); // a cortina do menu fechando já é a transição
    const changed = currentView !== null && currentView !== view;
    currentView = view;
    closeSubpage = null;
    if (['diet', 'treinos', 'saude'].includes(view)) bodyView = view;
    document.querySelectorAll('.pdm-nav-btn, .pdm-dock-btn[data-view]').forEach((b) => {
      const on = b.dataset.view.split(' ').indexOf(view) !== -1; // um botão pode valer por duas views irmãs
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    // Views que não têm botão próprio na barra acendem o "Menu".
    const inDock = !!document.querySelector('.pdm-dock-btn[data-view~="' + view + '"]');
    document.getElementById('pdmMenuBtn').classList.toggle('active', !inDock);
    renderTitle(view);
    setMenu(false);
    if (changed) window.scrollTo(0, 0);
    if (leaving) playLeave();
    else if (fromMenu) root().style.setProperty('--dir', 1);
    syncSidePose();
    playEnter();
    syncBackGuard();
  }

  // ---------------------------------------------------------------
  // BOTÃO VOLTAR (Android) E TECLA ESC
  // ---------------------------------------------------------------
  // Sem isto, Voltar no app instalado FECHA o app, mesmo com um formulário
  // aberto. A ideia: enquanto existir algo "por cima" da Home, uma entrada
  // extra fica no histórico; Voltar consome essa entrada e nós desfazemos
  // uma camada (modal -> menu -> Home). Na Home limpa, Voltar sai do app.
  function topModal() {
    const open = Array.from(document.querySelectorAll('.pdm-modal-bg.open'));
    return open[open.length - 1] || null; // ordem no DOM = ordem de empilhamento
  }
  function hasLayer() { return !!topModal() || isMenuOpen() || (currentView && currentView !== 'home'); }

  function syncBackGuard() {
    if (hasLayer() && !(history.state && history.state.pdmLayer)) history.pushState({ pdmLayer: true }, '');
  }

  function closeTopLayer() {
    const modal = topModal();
    if (modal) {
      if (STICKY_MODALS.indexOf(modal.id) === -1) modal.classList.remove('open');
      return true;
    }
    if (isMenuOpen()) { setMenu(false); return true; }
    if (closeSubpage) { const close = closeSubpage; closeSubpage = null; close(); return true; }
    return false;
  }

  window.addEventListener('popstate', () => {
    if (/^#(ir|dose)=/.test(location.hash)) return; // atalho do ícone, não é Voltar (js/day-summary.js)
    pdmNavBack();
    syncBackGuard();
  });
  // Desfaz uma camada; false = já está na Home limpa. O app Android chama direto
  // (js/native.js), porque o histórico do WebView ignora o que abriu sem toque.
  function pdmNavBack() {
    if (closeTopLayer()) return true;
    if (!currentView || currentView === 'home') return false;
    window.pdmGoto('home');
    return true;
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeTopLayer(); return; }
    // Linhas clicáveis (role="button") respondem ao teclado como um botão.
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="button"][tabindex]')) {
      e.preventDefault();
      e.target.click();
    }
  });

  // Todo modal abre/fecha pela classe `open`, em vários módulos. Observar a
  // classe cobre todos eles sem cada um precisar conhecer a navegação.
  const modalObserver = new MutationObserver(syncBackGuard);
  document.querySelectorAll('.pdm-modal-bg').forEach((m) =>
    modalObserver.observe(m, { attributes: true, attributeFilter: ['class'] })
  );

  // Com treino aberto, Corpo leva direto a ele.
  function pdmGotoBody() { pdmGoto(window.PdmWorkouts && PdmWorkouts.getActive() ? 'treinos' : bodyView); }
  function pdmNavSetSubpage(close) { closeSubpage = close || null; root().style.setProperty('--dir', close ? 1 : -1); playEnter(); if (close) window.scrollTo(0, 0); }

  Object.assign(window, { pdmToggleMenu, pdmNavBeforeGoto, pdmNavOnGoto, pdmNavBack, pdmNavSetSubpage, pdmGotoBody, pdmPlayDone, pdmCutoutHtml: cutoutHtml });
})();
