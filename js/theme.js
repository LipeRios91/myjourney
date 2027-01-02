// Tema — modo (escuro/claro) e cor de destaque (accent), personalizáveis
// pelo usuário.
//
// O app inteiro usa um punhado de tokens de cor (--void/--panel pro fundo,
// --gold/--gold-pale/--gold-dim pro destaque) reaproveitados em tudo que é
// interativo: botões, nav ativa, barras de XP, badges, bordas. Esta camada
// deixa o usuário trocar tanto o modo (escuro navy, o padrão histórico do
// app, ou claro com tons pastel) quanto a cor de destaque dentro de cada
// modo — sem precisar tocar em cada componente.
//
// Cada modo guarda sua própria cor de destaque (trocar de modo não perde a
// escolha feita no outro) e tem seus próprios presets/padrão, porque uma
// cor que funciona bem sobre navy escuro não necessariamente funciona bem
// sobre um fundo claro (e vice-versa) — ver deriveShades() abaixo.
//
// É preferência de dispositivo, não progresso: "Zerar todo o progresso"
// não mexe nela (não é progresso).

(function () {
  const KEY = 'mestre-theme';
  // Roxo da marca (Jornada do Herói) — vira o padrão em ambos os modos desde
  // o rebrand. Quem já tinha personalizado a própria cor não é afetado (só
  // muda o padrão de instalações novas ou de quem clicar em "Restaurar cor
  // padrão").
  const DEFAULT_HEX_DARK = '#8B7BFF';
  const DEFAULT_HEX_LIGHT = '#A88BD9';

  const PRESETS_DARK = [
    { key: 'purple', name: 'Roxo (marca)', hex: '#8B7BFF' },
    { key: 'red', name: 'Vermelho', hex: '#E5121B' },
    { key: 'yellow', name: 'Amarelo', hex: '#FFD900' },
    { key: 'gold', name: 'Dourado', hex: '#D4AF37' },
    { key: 'blue', name: 'Azul', hex: '#5C7FE0' },
    { key: 'rose', name: 'Rosa', hex: '#C9515F' },
    { key: 'teal', name: 'Verde-água', hex: '#3FB88F' },
    { key: 'orange', name: 'Laranja', hex: '#D98A4A' },
  ];
  const PRESETS_LIGHT = [
    { key: 'lilac', name: 'Lilás (marca)', hex: '#A88BD9' },
    { key: 'rose', name: 'Rosa', hex: '#D9639D' },
    { key: 'peach', name: 'Pêssego', hex: '#E8996B' },
    { key: 'mint', name: 'Menta', hex: '#3FA98A' },
    { key: 'sky', name: 'Céu', hex: '#6690D9' },
    { key: 'coral', name: 'Coral', hex: '#DC6D6D' },
  ];

  function clamp(n) { return Math.max(0, Math.min(255, n)); }
  function hexToRgb(hex) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
    return m ? { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) } : hexToRgb(DEFAULT_HEX_DARK);
  }
  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map((v) => clamp(Math.round(v)).toString(16).padStart(2, '0')).join('');
  }
  function mix(hex, targetHex, amount) {
    const c = hexToRgb(hex), t = hexToRgb(targetHex);
    return rgbToHex(c.r + (t.r - c.r) * amount, c.g + (t.g - c.g) * amount, c.b + (t.b - c.b) * amount);
  }
  // No modo escuro, "pale" é mais clara que a base (pra texto pop sobre
  // fundo escuro) e "dim" é mais escura (discreta). No modo claro essa
  // relação se inverte — "pale" continua sendo o tom usado como texto de
  // destaque, só que agora precisa ser mais ESCURO que a base pra ler bem
  // sobre um fundo claro; "dim" (bordas/traços sutis) fica mais claro.
  //
  // "pale" é usada como TEXTO, e o usuário escolhe qualquer cor: a mistura
  // avança até passar de 4,5:1 (WCAG AA) sobre o fundo dos painéis, senão um
  // amarelo no modo claro ou um azul-marinho no escuro sumiriam.
  function deriveShades(hex, mode) {
    const light = mode === 'light';
    const surface = light ? '#FBE8F1' : '#22222F';
    const target = light ? '#000000' : '#FFFFFF';
    let amount = light ? 0.35 : 0.55;
    let pale = mix(hex, target, amount);
    while (contrast(pale, surface) < 4.5 && amount < 1) { amount += 0.05; pale = mix(hex, target, amount); }
    return {
      accent: hex, pale,
      dim: light ? mix(hex, '#FFFFFF', 0.55) : mix(hex, '#000000', 0.42),
      onAccent: contrast(hex, INK) >= contrast(hex, '#FFFFFF') ? INK : '#FFFFFF',
    };
  }

  const INK = '#07070B';
  function luminance(hex) {
    const c = hexToRgb(hex);
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }
  function contrast(a, b) {
    const x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  function readStore() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; }
  }
  function writeStore(obj) { localStorage.setItem(KEY, JSON.stringify(obj)); }

  function getMode() { return readStore().mode === 'light' ? 'light' : 'dark'; }

  function getAccent(mode) {
    mode = mode || getMode();
    const s = readStore();
    const stored = mode === 'light' ? s.accentLight : s.accentDark;
    if (stored) return stored;
    return mode === 'light' ? DEFAULT_HEX_LIGHT : DEFAULT_HEX_DARK;
  }

  function apply(hex, mode) {
    mode = mode || getMode();
    const shades = deriveShades(hex, mode);
    const root = document.documentElement;
    root.style.setProperty('--user-gold', shades.accent);
    root.style.setProperty('--user-gold-pale', shades.pale);
    root.style.setProperty('--user-gold-dim', shades.dim);
    root.style.setProperty('--user-on-accent', shades.onAccent);
    // Cena animada da Home: máscara vermelha vira branco, verde vira a cor.
    const ink = document.getElementById('pdmInkMatrix');
    if (ink) ink.setAttribute('values', [1, 3, 5].map((i) => '1 ' + parseInt(shades.accent.slice(i, i + 2), 16) / 255 + ' 0 0 0').join(' ') + ' 0 0 0 1 0');
    // A barra de status do Android continua a placa de cor do cabeçalho.
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', shades.accent);
    const pdmRoot = document.getElementById('pdmRoot');
    if (pdmRoot) {
      if (mode === 'light') pdmRoot.setAttribute('data-theme', 'light');
      else pdmRoot.removeAttribute('data-theme');
    }
    PdmNative.refresh(); // widget e papel de parede usam a mesma cor
  }

  function setAccent(hex) {
    const mode = getMode();
    const s = readStore();
    if (mode === 'light') s.accentLight = hex; else s.accentDark = hex;
    writeStore(s);
    apply(hex, mode);
  }

  function setMode(mode) {
    mode = mode === 'light' ? 'light' : 'dark';
    const s = readStore();
    s.mode = mode;
    writeStore(s);
    apply(getAccent(mode), mode);
  }

  function resetAccent() {
    const mode = getMode();
    const s = readStore();
    if (mode === 'light') delete s.accentLight; else delete s.accentDark;
    writeStore(s);
    apply(getAccent(mode), mode);
  }

  function init() {
    const mode = getMode();
    apply(getAccent(mode), mode);
  }

  // ---------------------------------------------------------------
  // UI — painel "Aparência" na view Perfil (index.html)
  // ---------------------------------------------------------------
  function pdmRenderThemeSettings() {
    const input = document.getElementById('pdmThemeColorInput');
    const presetsEl = document.getElementById('pdmThemePresets');
    const modeEscuroBtn = document.getElementById('pdmThemeModeEscuro');
    const modeClaroBtn = document.getElementById('pdmThemeModeClaro');
    if (!input || !presetsEl) return;
    const mode = getMode();
    const current = getAccent(mode);
    input.value = current;
    presetsEl.innerHTML = (mode === 'light' ? PRESETS_LIGHT : PRESETS_DARK).map((p) =>
      '<button type="button" aria-label="' + p.name + '" class="pdm-color-swatch' + (p.hex.toLowerCase() === current.toLowerCase() ? ' active' : '') + '" style="background:' + p.hex + ';" title="' + p.name + '" onclick="pdmApplyThemeAccent(\'' + p.hex + '\')"></button>'
    ).join('');
    if (modeEscuroBtn) modeEscuroBtn.classList.toggle('active', mode === 'dark');
    if (modeClaroBtn) modeClaroBtn.classList.toggle('active', mode === 'light');
  }

  function pdmApplyThemeAccent(hex) {
    setAccent(hex);
    pdmRenderThemeSettings();
    if (window.pdmToast) window.pdmToast('Cor do app atualizada.');
  }

  function pdmResetThemeAccent() {
    resetAccent();
    pdmRenderThemeSettings();
    if (window.pdmToast) window.pdmToast('Cor padrão restaurada.');
  }

  function pdmSetThemeMode(mode) {
    setMode(mode);
    pdmRenderThemeSettings();
    if (window.pdmToast) window.pdmToast(mode === 'light' ? 'Modo claro ativado.' : 'Modo escuro ativado.');
  }

  window.PdmTheme = {
    init, apply, getMode, setMode, getAccent, setAccent, resetAccent,
    getPresets: (mode) => (mode === 'light' ? PRESETS_LIGHT : PRESETS_DARK).slice(),
    DEFAULT_HEX_DARK, DEFAULT_HEX_LIGHT,
  };
  Object.assign(window, { pdmRenderThemeSettings, pdmApplyThemeAccent, pdmResetThemeAccent, pdmSetThemeMode });
})();
