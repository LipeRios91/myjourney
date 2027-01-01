// Evolução corporal: peso e circunferência abdominal por data, com foto
// opcional (window.PdmBody).
// Só dados; a tela é js/body-ui.js, dentro da view Dieta.
//
//   mestre-weights         { 'AAAA-MM-DD': { kg, updatedAt } }
//   mestre-waist           { 'AAAA-MM-DD': { cm, updatedAt } }
//   mestre-monthly-photos  { 'AAAA-MM-DD': { photo, weight } }
//
// As fotos ficam numa chave separada porque são grandes: junto delas, cada
// pesagem reenviaria todas as fotos pra nuvem, e o peso ficaria de fora dos
// pontos de restauração (que não guardam foto).
//
// O abdômen também tem chave própria: um aparelho numa versão anterior regrava
// o peso do dia inteiro, e levaria a medida junto. E pesar no celular e medir no
// PC no mesmo dia vira duas mudanças que se juntam, não uma que vence a outra.
//
// Até a v42 o registro era um por MÊS ('AAAA-MM'), com o peso junto da foto e
// sem o dia. Esses registros são lidos como estão, nunca convertidos em
// massa: o dia não existe no dado, e um aparelho ainda na versão antiga pode
// continuar gravando assim. Só viram um registro com dia se a pessoa editar.

(function () {
  const MIN_KG = 20, MAX_KG = 400, MIN_CM = 40, MAX_CM = 250;
  let WEIGHTS = {};
  let WAISTS = {};
  let PHOTOS = {};

  async function read(key) {
    try { const r = await window.storage.get(key); const v = r ? JSON.parse(r.value) : {}; return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
    catch (e) { return {}; }
  }
  async function init() {
    WEIGHTS = await read('mestre-weights');
    WAISTS = await read('mestre-waist');
    PHOTOS = await read('mestre-monthly-photos');
    // Formato mais antigo ainda: a foto direto no valor.
    Object.keys(PHOTOS).forEach((k) => { if (typeof PHOTOS[k] === 'string') PHOTOS[k] = { photo: PHOTOS[k], weight: null }; });
  }
  // Lança se o aparelho não tiver espaço: quem chamou avisa na tela.
  const saveWeights = async () => window.storage.set('mestre-weights', JSON.stringify(WEIGHTS));
  const saveWaists = async () => window.storage.set('mestre-waist', JSON.stringify(WAISTS));
  const savePhotos = async () => window.storage.set('mestre-monthly-photos', JSON.stringify(PHOTOS));

  // { key, date, monthOnly, kg|null, cm|null, photo|null }, do mais antigo ao mais novo.
  function list() {
    const keys = new Set([].concat(Object.keys(WEIGHTS), Object.keys(WAISTS), Object.keys(PHOTOS)));
    const out = Array.from(keys).map((k) => {
      const w = WEIGHTS[k], c = WAISTS[k], p = PHOTOS[k] || {}, monthOnly = k.length === 7;
      return { key: k, date: monthOnly ? k + '-01' : k, monthOnly, kg: Number(w ? w.kg : p.weight) || null, cm: (c && Number(c.cm)) || null, photo: p.photo || null };
    }).filter((r) => r.kg || r.cm || r.photo);
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }
  const get = (key) => list().find((r) => r.key === key) || null;
  // O peso que valia numa data. Antes do primeiro registro, vale o primeiro.
  function weightOn(date) {
    const all = list().filter((r) => r.kg);
    return all.length ? (all.filter((r) => r.date <= date).pop() || all[0]).kg : null;
  }

  function isValidCm(cm) { return isFinite(cm) && cm >= MIN_CM && cm <= MAX_CM; }
  function isValidKg(kg) { return isFinite(kg) && kg >= MIN_KG && kg <= MAX_KG; }

  // `fromKey` é o registro em edição (muda de data = muda de chave).
  // `kg`, `cm` e `photo`: undefined mantém o que havia, null tira, valor troca.
  // Devolve { photoFailed } se as medidas entraram mas a foto não coube.
  async function save({ fromKey, date, kg, cm, photo }) {
    const old = fromKey ? PHOTOS[fromKey] : null, moved = fromKey && fromKey !== date;
    const next = (map, field, v) => {
      const out = Object.assign({}, map);
      if (v === undefined && moved && map[fromKey]) v = map[fromKey][field];
      const value = v == null ? v : Math.round(v * 10) / 10;
      // Valor igual não é mudança: renovar a data dele venceria uma edição do outro aparelho.
      if (value != null) { if (!out[date] || out[date][field] !== value) out[date] = { [field]: value, updatedAt: new Date().toISOString() }; }
      else if (value === null && fromKey === date) delete out[date];
      if (moved) delete out[fromKey];
      return out;
    };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), lost = (a, b) => Object.keys(a).some((k) => !b[k]);
    const was = [WEIGHTS, WAISTS];
    WEIGHTS = next(WEIGHTS, 'kg', kg); WAISTS = next(WAISTS, 'cm', cm);
    const write = async () => { if (!same(was[0], WEIGHTS)) await saveWeights(); if (!same(was[1], WAISTS)) await saveWaists(); };
    // As medidas primeiro: são elas que não podem faltar.
    try { await (lost(was[0], WEIGHTS) || lost(was[1], WAISTS) ? onPurpose(write) : write()); }
    catch (e) { [WEIGHTS, WAISTS] = was; await saveWeights().catch(() => {}); throw e; }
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
    const waist = !!WAISTS[key];
    delete WEIGHTS[key];
    delete WAISTS[key];
    delete PHOTOS[key];
    return onPurpose(async () => { await saveWeights(); if (waist) await saveWaists(); await savePhotos(); });
  }

  window.PdmBody = { init, list, get, weightOn, isValidKg, isValidCm, hasWeight, addMissing, save, remove };
})();
