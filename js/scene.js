// A cena animada do pôster da Home (window.PdmScene).
//
// O personagem acompanha o dia: de manhã o casaco ao vento, à tarde ajeitando os
// óculos, à noite sentado com a lua atrás, e comemorando quando tudo de hoje foi
// feito. A regra de "noite" e "dia completo" é a mesma do papel de parede do app
// Android (Plan.java), então os dois nunca discordam.
//
// Os quadros vêm de art/cena-*.bin (feitos por .claude/tools/monta-cenas.py) e
// guardam máscaras: vermelho = branco do desenho, verde = cor do tema. Quem pinta
// é o filtro SVG #pdmInk. Só anima à vista; fora disso não gasta nada.

(function () {
  const FRAME_MS = 83; // 12 quadros por segundo
  const FILES = { manha: 'dia', noite: 'noite', completo: 'vitoria' };
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let hero = null, figure = null, scene = '', player = null;

  function now() {
    const day = PdmDaySummary.summaryFor(todayISO()), h = new Date().getHours();
    if (!day.left && day.done) return 'completo';
    return h >= 20 || h < 6 ? 'noite' : h < 12 ? 'manha' : 'tarde';
  }

  async function load(name) {
    const res = await fetch('./art/cena-' + FILES[name] + '.bin');
    if (!res.ok) throw new Error('cena ' + res.status);
    const buf = await res.arrayBuffer(), view = new DataView(buf), n = view.getUint32(0, true), frames = [];
    for (let i = 0, at = 4 + n * 4; i < n; i++) { const size = view.getUint32(4 + i * 4, true); frames.push(new Blob([new Uint8Array(buf, at, size)], { type: 'image/webp' })); at += size; }
    return frames;
  }

  function play(name) {
    const canvas = figure.querySelector('canvas'), ctx = canvas.getContext('2d');
    const me = { seen: true, stopped: false, timer: 0 };
    let frames = null, tick = 0, busy = false;
    const index = (n) => { if (name !== 'noite') return tick % n; const k = tick % (2 * n - 2); return k < n ? k : 2 * n - 2 - k; }; // a noite vai e volta
    async function step() {
      if (me.stopped || busy || !frames) return;
      busy = true;
      const started = performance.now();
      try {
        const image = await createImageBitmap(frames[index(frames.length)]);
        if (!me.stopped) { ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(image, 0, 0); tick++; }
        image.close();
      } catch (e) { me.stopped = true; }
      busy = false;
      if (me.seen && !document.hidden && !still.matches) { clearTimeout(me.timer); me.timer = setTimeout(step, Math.max(20, FRAME_MS - (performance.now() - started))); }
    }
    const watch = new IntersectionObserver((list) => { me.seen = list[list.length - 1].isIntersecting; if (me.seen && tick) step(); });
    watch.observe(canvas);
    me.wake = () => { if (me.seen) step(); };
    me.stop = () => { me.stopped = true; clearTimeout(me.timer); watch.disconnect(); };
    load(name).then((f) => { frames = f; return step(); }).catch(() => { if (!me.stopped) show('tarde'); }); // sem a cena, fica o retrato, que já vem com o app
    return me;
  }

  const CITY = [[0, 250, 120], [128, 330, 96], [232, 210, 130], [800, 300, 110], [918, 400, 130], [1056, 260, 150]]; // x, altura, largura
  const NIGHT = '<svg viewBox="0 0 1189 916"><circle cx="667" cy="352" r="330" fill="#FFF"/><circle class="tone" cx="652" cy="362" r="330"/>' +
    CITY.map(([x, h, w], i) => '<rect x="' + x + '" y="' + (916 - h) + '" width="' + w + '" height="' + h + '" fill="#08070C"/>' +
      [0, 1, 2, 3, 4, 5].filter((k) => (k * 5 + i * 3) % 7 < 4).map((k) => '<rect class="tone" x="' + (x + 18 + (k % 2) * 40) + '" y="' + (916 - h + 24 + (k >> 1) * 44) + '" width="17" height="24"/>').join('')).join('') + '</svg>';

  function show(name) {
    if (player) { player.stop(); player = null; }
    scene = name;
    hero.dataset.scene = name;
    if (name === 'tarde') { figure.innerHTML = portrait; return; }
    figure.innerHTML = (name === 'noite' ? NIGHT : '') + '<canvas width="816" height="680"></canvas>';
    player = play(name);
  }

  // Chamado a cada desenho da Home; só mexe na tela quando a cena muda.
  let portrait = '';
  function render(heroEl, figureEl, portraitHtml) {
    hero = heroEl; figure = figureEl; portrait = portraitHtml;
    const name = now();
    if (name !== scene) show(name);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !hero) return;
    const name = now(); // o app pode ter ficado aberto de um dia pro outro
    if (name !== scene) show(name); else if (player) player.wake();
  });

  window.PdmScene = { render, now };
})();
