// A cena animada do pôster da Home (js/scene.js): troca conforme a hora e o dia,
// anima só à vista, segue a cor do tema e cai no retrato se o arquivo faltar.
//   python3 -m http.server 8765 &  →  node .claude/tools/fluxo-cena.js
// Tem que terminar em "falhas 0 erros []".
const { chromium, devices } = require('/opt/node22/lib/node_modules/playwright');
async function boot(browser, extra = {}) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block', ...extra }), page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/gstatic|googleapis/, (r) => r.abort());
  await page.addInitScript(() => { if (!localStorage.getItem('mestre-onboarding')) localStorage.setItem('mestre-onboarding', JSON.stringify({ completed: true })); });
  await page.goto('http://localhost:8765/index.html'); await page.waitForTimeout(900);
  await page.evaluate(() => {
    document.querySelectorAll('.pdm-modal-bg.open').forEach((e) => e.classList.remove('open'));
    PdmHM.createHabit({ name: 'Ler 20 páginas', category: 'hobbies', frequency: { type: 'daily' }, xp: 15, icon: 'book', color: '#D98A4A' });
    PdmProjects.createTask({ title: 'Pagar a conta de luz', date: todayISO() });
    pdmRenderAll();
  });
  return { page, errors };
}
let bad = 0; const errs = [];
const ok = (t, c, x = '') => { if (!c) bad++; console.log((c ? 'ok ' : 'FALHA ') + t, x); };
const hour = (page, h) => page.evaluate((h) => { Date.prototype.getHours = function () { return h; }; pdmRenderAll(); }, h);
const scene = (page) => page.evaluate(() => document.querySelector('.pdm-poster-hero').dataset.scene);
const draws = async (page, ms = 1000) => { await page.evaluate(() => { if (!window.__n) { window.__n = { v: 0 }; const d = CanvasRenderingContext2D.prototype.drawImage; CanvasRenderingContext2D.prototype.drawImage = function (...a) { __n.v++; return d.apply(this, a); }; } __n.v = 0; }); await page.waitForTimeout(ms); return page.evaluate(() => __n.v); };
(async () => {
  const b = await chromium.launch();
  await Promise.all([(async () => {
    const { page, errors } = await boot(b);
    for (const [h, want] of [[5, 'noite'], [6, 'manha'], [11, 'manha'], [12, 'tarde'], [19, 'tarde'], [20, 'noite']]) { await hour(page, h); const s = await scene(page); ok(h + 'h é ' + want, s === want, s); }
    await page.waitForTimeout(900);
    let n = await draws(page); ok('anima à vista, perto de 12 por segundo', n >= 7 && n <= 14, n);
    const before = await page.evaluate(() => { document.querySelector('#pdmHomeFigure canvas').id = 'mesma'; pdmRenderAll(); pdmRenderAll(); return !!document.getElementById('mesma'); });
    ok('redesenhar a Home não recomeça a cena', before);
    await page.evaluate(() => pdmGoto('diet')); await page.waitForTimeout(500);
    n = await draws(page); ok('parada em outra tela', n === 0, n);
    await page.evaluate(() => pdmGoto('home')); await page.waitForTimeout(500);
    n = await draws(page); ok('volta ao abrir a Home', n >= 7, n);
    await page.evaluate(() => scrollTo(0, 1600)); await page.waitForTimeout(500);
    n = await draws(page); ok('parada fora da rolagem', n === 0, n);
    await page.evaluate(() => scrollTo(0, 0));
    const ink = await page.evaluate(() => { PdmTheme.setAccent('#336699'); return document.getElementById('pdmInkMatrix').getAttribute('values').split(' ').filter((x, i) => i % 5 === 1).slice(0, 3).map((x) => Math.round(x * 255)).join(); });
    ok('segue a cor do tema', ink === '51,102,153', ink);
    await page.evaluate(() => { PdmHM.listMissionsForDate(todayISO()).forEach((m) => { if (m.status !== 'concluida') PdmHM.completeMission(m.id); }); pdmRenderAll(); });
    ok('com tarefa aberta ainda não comemora', await scene(page) === 'noite');
    await page.evaluate(() => { PdmProjects.listOpenUntil(todayISO()).forEach((t) => PdmProjects.toggleTask(t.id)); pdmRenderAll(); });
    ok('dia completo ganha da noite', await scene(page) === 'completo');
    await page.evaluate(() => { PdmHM.reopenMission(PdmHM.listMissionsForDate(todayISO())[0].id); pdmRenderAll(); });
    ok('reabriu uma missão, volta pra noite', await scene(page) === 'noite');
    errs.push(...errors);
  })(), (async () => {
    const { page, errors } = await boot(b, { reducedMotion: 'reduce' });
    await hour(page, 21); await page.waitForTimeout(900);
    const n = await draws(page), drawn = await page.evaluate(() => document.querySelector('#pdmHomeFigure canvas').getContext('2d').getImageData(408, 500, 1, 1).data[3]);
    ok('movimento reduzido: desenha e fica parada', n === 0 && drawn > 200, n + ' ' + drawn);
    errs.push(...errors);
  })(), (async () => {
    const { page, errors } = await boot(b);
    await page.route(/cena-/, (r) => r.abort());
    await hour(page, 21); await page.waitForTimeout(700);
    const s = await page.evaluate(() => [document.querySelector('.pdm-poster-hero').dataset.scene, !!document.querySelector('#pdmHomeFigure b')].join());
    ok('sem o arquivo da cena fica o retrato', s === 'tarde,true', s);
    errs.push(...errors);
  })()]);
  await b.close();
  console.log('falhas', bad, 'erros', JSON.stringify(errs));
})();
