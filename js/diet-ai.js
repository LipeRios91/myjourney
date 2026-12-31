// IA (Gemini, Google AI) aplicada à Dieta de três formas — refeição descrita em
// TEXTO (estimateMeal, a principal), reconhecimento por FOTO e estimativa por NOME (quando a busca por nome não acha nada na
// base local nem no Open Food Facts). Todas usam a mesma chave/config
// (#pdmGeminiConfigModal): credencial que o PRÓPRIO usuário cria e cola no
// app (mesmo padrão do Google Agenda: restrita por domínio, guardada só em
// localStorage neste aparelho, nunca em window.storage — é preferência de
// dispositivo, não progresso).
//
// Diferença importante em relação ao Client ID do Google Agenda: uma chave
// de API do Gemini autoriza chamadas cobráveis (mesmo que dentro da faixa
// gratuita), então ela SÓ é seguro expor no app se for restrita por
// referenciador HTTP (HTTP referrer) no Google AI Studio/Cloud Console, ao
// domínio onde o app está publicado — isso é explicado no modal de config.
// Sem essa restrição, qualquer pessoa que inspecione o app no navegador
// poderia copiar a chave.
//
// Sem SDK: a API do Gemini é um REST simples (fetch direto), não precisa de
// script carregado sob demanda como o Firebase.

(function () {
  const KEY = 'mestre-gemini-api-key';
  // Modelo com suporte a visão + texto + saída em JSON. Se a Google
  // descontinuar este nome de modelo no futuro, troque só esta constante.
  // Histórico: 'gemini-2.0-flash' devolvia 429 (sem cota gratuita pra chave
  // nova); 'gemini-2.5-flash' devolvia 404 ("no longer available to new
  // users" — a família 2.5 inteira será desligada em out/2026). Confirmado
  // via docs oficiais (ai.google.dev, agosto/2026): gemini-3.6-flash é o
  // modelo GA atual, elegível pro nível gratuito, com suporte a imagem.
  const MODEL = 'gemini-3.6-flash';

  function getApiKey() { return (localStorage.getItem(KEY) || '').trim(); }

  // Grava pelo window.storage (e não localStorage direto) porque é ele que
  // dispara o envio pra nuvem — ver CREDENTIAL_KEYS em js/sync.js. É o que
  // faz a chave aparecer sozinha no outro aparelho e voltar sozinha depois
  // de limpar o navegador, em vez de ter que recolá-la toda vez.
  function setApiKey(key) { window.storage.set(KEY, (key || '').trim()); }

  // Remover grava VAZIO em vez de apagar a chave: apagar só sumiria daqui, e
  // o próximo boot baixaria a chave da nuvem de volta. Gravando vazio, a
  // remoção viaja junto e vale em todo aparelho.
  function clearApiKey() { window.storage.set(KEY, ''); }
  function isConfigured() { return !!getApiKey(); }

  function dataUrlToBase64(dataUrl) {
    const m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl || '');
    if (!m) throw new Error('invalid-image-data');
    return { mime: m[1], base64: m[2] };
  }

  // Chamada de baixo nível: envia as `parts` do prompt e devolve o JSON da
  // resposta. É genérica de propósito, pra montar plano de estudo com a mesma
  // chave (js/projects-ui.js) sem uma segunda integração com a API.
  async function askJson(parts) {
    const apiKey = getApiKey();
    if (!apiKey) throw new Error('gemini-not-configured');
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + MODEL + ':generateContent?key=' + encodeURIComponent(apiKey);
    const body = {
      contents: [{ parts }],
      generationConfig: { responseMimeType: 'application/json' },
    };
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error('gemini-api-' + res.status + ': ' + text.slice(0, 200));
    }
    const data = await res.json();
    const text = data && data.candidates && data.candidates[0] && data.candidates[0].content &&
      data.candidates[0].content.parts && data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;
    if (!text) throw new Error('gemini-empty-response');
    try { return JSON.parse(text); } catch (e) { throw new Error('gemini-invalid-json'); }
  }

  // Mesmo formato "por 100g + porção" de PdmFoodSearch.searchByName.
  async function askFood(parts) {
    const parsed = await askJson(parts);
    return {
      name: String(parsed.name || 'Alimento não identificado'),
      estimatedGrams: Math.round(Number(parsed.estimatedGrams) || 100),
      kcal100: Number(parsed.kcal100) || 0,
      protein100: Number(parsed.protein100) || 0,
      carbs100: Number(parsed.carbs100) || 0,
      fat100: Number(parsed.fat100) || 0,
    };
  }

  const PHOTO_PROMPT = 'Você é um nutricionista analisando uma foto de comida. ' +
    'Identifique o alimento ou prato principal visível na foto e estime seus ' +
    'valores nutricionais. Responda SOMENTE com um JSON no formato exato: ' +
    '{"name": "nome do alimento em português", "estimatedGrams": número (porção ' +
    'visível na foto, em gramas), "kcal100": número (calorias por 100g), ' +
    '"protein100": número (proteína em g por 100g), "carbs100": número ' +
    '(carboidratos em g por 100g), "fat100": número (gordura em g por 100g)}. ' +
    'Use sua melhor estimativa com base em tabelas nutricionais conhecidas. ' +
    'Não inclua texto além do JSON.';

  // Retorna { name, estimatedGrams, kcal100, protein100, carbs100, fat100 }.
  async function recognizeFood(imageDataUrl) {
    const { mime, base64 } = dataUrlToBase64(imageDataUrl);
    return askFood([{ text: PHOTO_PROMPT }, { inline_data: { mime_type: mime, data: base64 } }]);
  }

  // Fallback quando a busca por nome (base brasileira + Open Food Facts) não
  // acha nada: pede pra própria IA estimar os valores a partir só do nome
  // digitado, com o mesmo formato "por 100g + porção" das outras fontes.
  function textPrompt(query) {
    return 'Você é um nutricionista. Estime os valores nutricionais do alimento ' +
      'ou prato a seguir, usando tabelas nutricionais conhecidas (ex: TACO, USDA) ' +
      'como referência: "' + query + '". Responda SOMENTE com um JSON no formato ' +
      'exato: {"name": "nome padronizado do alimento em português", ' +
      '"estimatedGrams": número (porção típica de uma refeição, em gramas), ' +
      '"kcal100": número (calorias por 100g), "protein100": número (proteína em ' +
      'g por 100g), "carbs100": número (carboidratos em g por 100g), "fat100": ' +
      'número (gordura em g por 100g)}. Se o nome for vago ou não for um ' +
      'alimento reconhecível, faça sua melhor estimativa mesmo assim. Não ' +
      'inclua texto além do JSON.';
  }
  async function estimateFromName(query) {
    const q = (query || '').trim();
    if (!q) throw new Error('empty-query');
    return askFood([{ text: textPrompt(q) }]);
  }

  // Refeição inteira em texto livre ("2 ovos, pão com manteiga e café"). Devolve
  // cada comida separada, já com o total da porção: a soma é feita aqui, e não
  // pela IA, e a lista deixa a pessoa conferir o que foi entendido.
  function mealPrompt(text) {
    return 'Você é um nutricionista brasileiro. Uma pessoa descreveu o que comeu: ' + JSON.stringify(text) + '. ' +
      'Separe em alimentos e estime os macronutrientes de cada um na quantidade descrita, usando tabelas nutricionais conhecidas ' +
      '(ex: TACO, USDA). Se a quantidade não foi dita, use uma porção típica. Se a pessoa informou macros ou gramas, respeite. ' +
      'Responda SOMENTE com um JSON no formato exato: {"name": "nome curto da refeição em português, até 40 letras", "items": ' +
      '[{"name": "alimento", "grams": número (gramas da porção), "protein": número (g na porção), "carbs": número (g na porção), ' +
      '"fat": número (g na porção)}]}. Os valores são da porção inteira, nunca por 100g. Se o texto não descrever comida ou bebida, ' +
      'devolva "items": [].';
  }
  async function estimateMeal(text) {
    const parsed = await askJson([{ text: mealPrompt(text) }]);
    const n = (v) => Math.max(0, Math.round((Number(v) || 0) * 10) / 10);
    const items = (Array.isArray(parsed.items) ? parsed.items : []).map((i) => ({ name: String(i.name || 'Alimento'), grams: Math.round(n(i.grams)), protein: n(i.protein), carbs: n(i.carbs), fat: n(i.fat) }));
    if (!items.length) throw new Error('no-food');
    const sum = (k) => n(items.reduce((t, i) => t + i[k], 0));
    return { name: String(parsed.name || text).slice(0, 60), items, grams: Math.round(sum('grams')), protein: sum('protein'), carbs: sum('carbs'), fat: sum('fat') };
  }

  window.PdmDietAI = { getApiKey, setApiKey, clearApiKey, isConfigured, recognizeFood, estimateFromName, estimateMeal, askJson };
})();
