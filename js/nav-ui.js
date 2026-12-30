// Navegação e "moldura" do app: menu de comandos em tela cheia, barra
// inferior, título da tela e o botão Voltar do Android.
//
// Só apresentação: quem troca de view continua sendo pdmGoto() (script
// legado em index.html), que avisa este módulo por window.pdmNavOnGoto().
// Nada aqui lê ou grava dado do usuário.

(function () {
  const VIEW_TITLES = {
    home: 'Herói', quests: 'Missões', habits: 'Hábitos', goals: 'Objetivos',
    habilidades: 'Habilidades', pass: 'Passe', evolution: 'Evolução',
    diet: 'Dieta', estatisticas: 'Estatísticas', config: 'Configurações', perfil: 'Perfil',
  };
  // Modais que exigem uma decisão explícita: o Voltar não pode fechá-los,
  // senão o usuário descartaria sem querer a escolha entre duas versões dos
  // próprios dados (ver "Proteção de dados" no CLAUDE.md).
  const STICKY_MODALS = ['pdmSyncConflictModal', 'pdmRecoveryModal'];

  let currentView = null;

  const root = () => document.getElementById('pdmRoot');
  const isMenuOpen = () => root().classList.contains('menu-open');

  // ---------------------------------------------------------------
  // TÍTULO EM LETRAS RECORTADAS
  // ---------------------------------------------------------------
  // O recorte é só decoração: o leitor de tela recebe a palavra inteira pelo
  // aria-label do título, e as letras soltas ficam escondidas dele.
  function cutoutHtml(word) {
    return word.toUpperCase().split('').map((ch, i) =>
      '<span class="pdm-cut pdm-cut-' + ((i * 7 + word.length) % 5) + '" aria-hidden="true">' + escapeHtml(ch) + '</span>'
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
  // MENU DE COMANDOS
  // ---------------------------------------------------------------
  function setMenu(open) {
    if (!root() || open === isMenuOpen()) return;
    root().classList.toggle('menu-open', open);
    const btn = document.getElementById('pdmMenuBtn');
    btn.setAttribute('aria-expanded', String(open));
    btn.querySelector('span').textContent = open ? 'Fechar' : 'Menu';
    if (open) {
      const active = document.querySelector('.pdm-nav-btn.active');
      if (active) active.focus({ preventScroll: true });
    }
    syncBackGuard();
  }
  function pdmToggleMenu() { setMenu(!isMenuOpen()); }

  function playWipe() {
    const el = document.getElementById('pdmWipe');
    if (!el) return;
    el.classList.remove('run');
    void el.offsetWidth; // reinicia a animação
    el.classList.add('run');
  }

  function pdmNavOnGoto(view) {
    const changed = currentView !== null && currentView !== view;
    currentView = view;
    document.querySelectorAll('.pdm-nav-btn, .pdm-dock-btn[data-view]').forEach((b) => {
      const on = b.dataset.view === view;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    // Views que não têm botão próprio na barra acendem o "Menu".
    const inDock = !!document.querySelector('.pdm-dock-btn[data-view="' + view + '"]');
    document.getElementById('pdmMenuBtn').classList.toggle('active', !inDock);
    renderTitle(view);
    setMenu(false);
    if (changed) { window.scrollTo(0, 0); playWipe(); }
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
    return false;
  }

  window.addEventListener('popstate', () => {
    if (!closeTopLayer() && currentView && currentView !== 'home') window.pdmGoto('home');
    syncBackGuard();
  });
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

  Object.assign(window, { pdmToggleMenu, pdmNavOnGoto });
})();
