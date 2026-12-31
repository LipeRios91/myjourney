// Evolução corporal: peso por data, com foto opcional (window.PdmBody).
// Só dados; a tela é js/body-ui.js, dentro da view Dieta.
//
//   mestre-weights         { 'AAAA-MM-DD': { kg, updatedAt } }
//   mestre-monthly-photos  { 'AAAA-MM-DD': { photo, weight } }
//
// As fotos ficam numa chave separada porque são grandes: junto delas, cada
// pesagem reenviaria todas as fotos pra nuvem, e o peso ficaria de fora dos
// pontos de restauração (que não guardam foto).
//
// Até a v42 o registro era um por MÊS ('AAAA-MM'), com o peso junto da foto e
// sem o dia. Esses registros são lidos como estão, nunca convertidos em
// massa: o dia não existe no dado, e um aparelho ainda na versão antiga pode
// continuar gravando assim. Só viram um registro com dia se a pessoa editar.

(function () {
  const MIN_KG = 20, MAX_KG = 400;
  let WEIGHTS = {};
  let PHOTOS = {};

  async function read(key) {
    try { const r = await window.storage.get(key); const v = r ? JSON.parse(r.value) : {}; return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
    catch (e) { return {}; }
  }
  async function init() {
    WEIGHTS = await read('mestre-weights');
    PHOTOS = await read('mestre-monthly-photos');
    // Formato mais antigo ainda: a foto direto no valor.
    Object.keys(PHOTOS).forEach((k) => { if (typeof PHOTOS[k] === 'string') PHOTOS[k] = { photo: PHOTOS[k], weight: null }; });
  }
  // Lança se o aparelho não tiver espaço: quem chamou avisa na tela.
  const saveWeights = async () => window.storage.set('mestre-weights', JSON.stringify(WEIGHTS));
  const savePhotos = async () => window.storage.set('mestre-monthly-photos', JSON.stringify(PHOTOS));

  // { key, date, monthOnly, kg|null, photo|null }, do mais antigo ao mais novo.
  function list() {
    const out = Object.keys(WEIGHTS).map((d) => ({ key: d, date: d, monthOnly: false, kg: Number(WEIGHTS[d].kg) || null, photo: (PHOTOS[d] && PHOTOS[d].photo) || null }));
    Object.keys(PHOTOS).forEach((k) => {
      const p = PHOTOS[k];
      if (WEIGHTS[k] || !p || (!p.photo && !p.weight)) return;
      const monthOnly = k.length === 7;
      out.push({ key: k, date: monthOnly ? k + '-01' : k, monthOnly, kg: Number(p.weight) || null, photo: p.photo || null });
    });
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }
  const get = (key) => list().find((r) => r.key === key) || null;
  // O peso que valia numa data. Antes do primeiro registro, vale o primeiro.
  function weightOn(date) {
    const all = list().filter((r) => r.kg);
    return all.length ? (all.filter((r) => r.date <= date).pop() || all[0]).kg : null;
  }

  function isValidKg(kg) { return isFinite(kg) && kg >= MIN_KG && kg <= MAX_KG; }

  // `fromKey` é o registro em edição (muda de data = muda de chave).
  // `photo`: undefined mantém a que havia, null tira, texto troca.
  // Devolve { photoFailed } se o peso entrou mas a foto não coube.
  async function save({ fromKey, date, kg, photo }) {
    const old = fromKey ? PHOTOS[fromKey] : null, moved = fromKey && fromKey !== date;
    WEIGHTS[date] = { kg: Math.round(kg * 10) / 10, updatedAt: new Date().toISOString() };
    if (moved) delete WEIGHTS[fromKey];
    await saveWeights(); // o peso primeiro: é ele que não pode faltar
    const before = Object.assign({}, PHOTOS);
    const kept = photo === undefined ? (old && old.photo) || (PHOTOS[date] && PHOTOS[date].photo) || null : photo;
    if (moved) delete PHOTOS[fromKey];
    if (kept) PHOTOS[date] = { photo: kept, weight: null }; else delete PHOTOS[date];
    if (JSON.stringify(before) === JSON.stringify(PHOTOS)) return {};
    try { await onPurpose(savePhotos); return {}; }
    catch (e) { PHOTOS = before; return { photoFailed: true }; }
  }

  // Histórico colado: só entra em data sem peso. O que já existe nunca muda.
  const hasWeight = (date) => { const r = get(date); return !!(r && r.kg); };
  async function addMissing(rows) {
    const before = WEIGHTS;
    const added = rows.filter((r) => isValidKg(r.kg) && !hasWeight(r.date));
    WEIGHTS = Object.assign({}, WEIGHTS);
    added.forEach((r) => { WEIGHTS[r.date] = { kg: Math.round(r.kg * 10) / 10, updatedAt: new Date().toISOString() }; });
    try { if (added.length) await saveWeights(); } catch (e) { WEIGHTS = before; throw e; }
    return added.length;
  }

  // Tirar o último registro esvazia a chave, e a proteção da nuvem seguraria
  // esse envio achando que é defeito.
  async function onPurpose(fn) {
    if (window.PdmSync) window.PdmSync.allowDestructive();
    try { await fn(); } finally { if (window.PdmSync) window.PdmSync.endDestructive(); }
  }
  function remove(key) {
    delete WEIGHTS[key];
    delete PHOTOS[key];
    return onPurpose(async () => { await saveWeights(); await savePhotos(); });
  }

  window.PdmBody = { init, list, get, weightOn, isValidKg, hasWeight, addMissing, save, remove };
})();
