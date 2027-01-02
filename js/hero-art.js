// O personagem do app: a ilustração do dono da Jornada em três tons.
//
// São duas imagens sobrepostas. A de tinta traz só preto e branco; onde ela é
// transparente aparece a silhueta, pintada por CSS com a cor de destaque. Por
// isso o personagem acompanha o tema sem existir um arquivo por cor.
//
// É decoração: sempre aria-hidden, nunca recebe toque, e as animações (CSS em
// index.html, bloco "PERSONAGEM") somem com prefers-reduced-motion.

(function () {
  // Pálpebras fechadas, no sistema de coordenadas da imagem (900 x 677).
  const EYELIDS =
    '<path fill="#FFF" d="M385 248C390 224 407 205 428 205C446 205 454 219 464 227L464 240C442 252 408 254 385 248Z"/>' +
    '<path fill="none" stroke="#000" stroke-width="6" stroke-linecap="round" d="M389 236Q421 259 460 231M396 244l-7 7M410 249l-4 8"/>' +
    '<path fill="#FFF" d="M501 216C503 195 514 181 530 181C543 182 549 196 551 216C538 224 514 224 501 216Z"/>' +
    '<path fill="none" stroke="#000" stroke-width="5" stroke-linecap="round" d="M504 205Q526 222 549 205"/>';

  // Poses. As com `n` são folhas de quadros (art/anim-*): `s` é a duração e
  // `once` toca uma vez e segura o último quadro. As demais são uma imagem só.
  const POSES = {
    treino: { n: 12, s: 1.5 }, estudo: { n: 12, s: 2.4 }, vitoria: { n: 8, s: 1 },
    apontar: { n: 8, s: 0.8, once: true }, oculos: { n: 10, s: 1, once: true },
    bracos: {}, comer: {}, lista: {}, descanso: {}, relogio: {},
  };
  function poseHtml(variant, name) {
    const p = POSES[name], file = './art/' + (p.n ? 'anim-' : 'pose-') + name;
    // As telas redesenham a cada toque: entrar no laço pelo relógio faz o
    // personagem seguir o movimento em vez de recomeçar do primeiro quadro.
    const phase = p.n && !p.once ? ';--d:-' + (Date.now() / 1000 % p.s).toFixed(2) + 's' : '';
    return '<span class="pdm-art pdm-pose pdm-art--' + variant + (p.n ? ' anim' : '') + (p.once ? ' once' : '') + '" aria-hidden="true" style="--tinta:url(' + file + '-tinta.webp);--sil:url(' + file + '-silhueta.webp)' +
      (p.n ? ';--n:' + p.n + ';--t:' + p.s + 's' : '') + phase + '"><span class="pdm-pose-fig"><i></i><b></b></span></span>';
  }

  // `variant` só escolhe tamanho e enquadramento (classe pdm-art--<variant>).
  // Sem `pose` é o retrato original, que respira e pisca.
  function pdmArtHtml(variant, pose) {
    if (pose && POSES[pose]) return poseHtml(variant, pose);
    return '<span class="pdm-art pdm-art--' + variant + '" aria-hidden="true"><span class="pdm-art-fig">' +
      '<i></i><img src="./art/heroi-tinta.webp" width="900" height="677" alt="" draggable="false">' +
      '<svg viewBox="0 0 900 677">' + EYELIDS + '</svg></span></span>';
  }

  // Faixa que cruza a tela nos momentos raros: dia completo (close dos olhos,
  // sem `pose`), recorde, treino terminado, meta batida.
  const CUTIN_MS = 1900;
  function pdmShowCutin(title, detail, pose) {
    const el = document.getElementById('pdmCutin');
    if (!el) return;
    PdmNative.haptic('big');
    document.getElementById('pdmCutinTitle').textContent = title;
    document.getElementById('pdmCutinDetail').textContent = detail || '';
    el.classList.toggle('pose', !!pose);
    document.getElementById('pdmCutinPose').innerHTML = pose ? pdmArtHtml('cutin', pose) : '';
    el.classList.remove('show');
    void el.offsetWidth; // reinicia a animação
    el.classList.add('show');
    clearTimeout(pdmShowCutin._t);
    pdmShowCutin._t = setTimeout(() => el.classList.remove('show'), CUTIN_MS);
  }

  Object.assign(window, { pdmArtHtml, pdmShowCutin, PDM_CUTIN_MS: CUTIN_MS });

  // Lugares fixos no HTML declaram <x data-art="variante"> e são preenchidos
  // aqui, antes do boot: a tela de carregamento é um deles.
  document.querySelectorAll('[data-art]').forEach((slot) => { slot.innerHTML = pdmArtHtml(slot.dataset.art, slot.dataset.pose); });
})();
