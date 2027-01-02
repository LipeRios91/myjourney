// Testa o APK num Android de verdade (emulado): instala, usa, fecha, reinicia.
// node android/teste/celular.js <api>   (servidor do site na 8765 e adb no PATH)
const { execSync, spawnSync } = require('child_process'), fs = require('fs');
const API = Number(process.argv[2] || 35), PKG = 'io.github.liperios91.heroi', OUT = '/tmp/prints/';
fs.mkdirSync(OUT, { recursive: true });
let ok = 0, bad = 0;
const t = (n, c, x) => { if (c) { ok++; console.log('ok    ', n); } else { bad++; console.log('FALHOU', n, x === undefined ? '' : String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 700)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...a) => { const r = spawnSync('adb', a, { encoding: 'utf8', timeout: 60000, maxBuffer: 1 << 28 }); return (r.stdout || '') + (r.stderr || ''); };
const sh = (c) => adb('shell', c);
const until = async (f, ms = 15000, step = 400) => { const end = Date.now() + ms; for (;;) { let r; try { r = await f(); } catch (e) { r = null; } if (r) return r; if (Date.now() > end) return null; await sleep(step); } };
function shot(name) { const r = spawnSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }); fs.writeFileSync('/tmp/s.png', r.stdout); try { execSync(`python3 -c "from PIL import Image;i=Image.open('/tmp/s.png').convert('RGB');i.resize((540,i.height*540//i.width)).save('${OUT}${API}-${name}.webp',quality=78)"`); } catch (e) { console.log('sem print', name); } }
// Elementos da tela do sistema (diálogos, launcher)
function nodes() { sh('uiautomator dump /sdcard/u.xml'); const x = sh('cat /sdcard/u.xml'); return [...x.matchAll(/<node [^>]*>/g)].map(([n]) => { const g = (k) => (n.match(new RegExp(' ' + k + '="([^"]*)"')) || [])[1] || ''; const b = (g('bounds').match(/\d+/g) || []).map(Number); return { text: g('text'), desc: g('content-desc'), cls: g('class'), pkg: g('package'), x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, b }; }); }
const find = (re) => nodes().find((n) => re.test(n.text) || re.test(n.desc));
const tap = async (re, ms = 12000) => { const n = await until(() => find(re), ms, 700); if (n) sh(`input tap ${Math.round(n.x)} ${Math.round(n.y)}`); return n; };
const front = () => (sh('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity)[=:].*?\{[^}]* (\S+\/\S+)/) || [])[1] || '';
const notes = () => sh('dumpsys notification --noredact');

// Conversa com a página pelo depurador (só existe no APK de teste)
// Travamentos ("não está respondendo") que o Android anotou, com o ponto em que parou.
function frozen() {
  const all = sh('dumpsys dropbox --print data_app_anr').split(/\n={10,}\n/).filter((x) => x.includes('Process: ' + PKG));
  t('nenhum travamento', !all.length, all.length + ' vez(es)'); if (!all.length) return;
  const a = all[0], i = a.indexOf('"main"'); console.log((a.match(/Subject:[^\n]*/) || [''])[0]); console.log(a.slice(i, i + 2600));
}
let ws, seq = 0, calls = {};
async function attach() {
  if (ws) try { ws.close(); } catch (e) { /* já caiu */ }
  const url = await until(async () => {
    const pid = sh('pidof ' + PKG).trim(); if (!pid) return null;
    adb('forward', 'tcp:9333', 'localabstract:webview_devtools_remote_' + pid);
    const l = await (await fetch('http://127.0.0.1:9333/json')).json(); const p = l.find((x) => x.type === 'page'); return p && p.webSocketDebuggerUrl;
  }, 40000);
  if (!url) throw new Error('página não apareceu');
  ws = new WebSocket(url); calls = {};
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (calls[m.id]) { calls[m.id](m); delete calls[m.id]; } };
}
function js(code) { return new Promise((r, j) => { const id = ++seq; calls[id] = (m) => { const x = m.result && m.result.exceptionDetails; x ? j(new Error(x.exception ? x.exception.description : x.text)) : r(m.result && m.result.result.value); }; ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true } })); setTimeout(() => { if (calls[id]) { delete calls[id]; j(new Error('sem resposta: ' + code.slice(0, 60))); } }, 20000); }); }
const ready = () => until(async () => { try { return await js("return document.getElementById('pdmApp').style.display==='block' && PdmNative.active && !!document.querySelector('#pdmNativePanel [data-rows]').children.length"); } catch (e) { await attach(); return null; } }, 40000);
const kill = () => sh(`run-as ${PKG} kill -9 $(pidof ${PKG})`);
const start = (extra = '') => sh(`am start -W -n ${PKG}/.MainActivity ${extra}`);

(async () => {
  try { execSync('python3 -c "import PIL" 2>/dev/null || pip install -q --break-system-packages pillow'); } catch (e) { /* sem prints */ }
  const D = 'android/app/build/outputs/apk/';
  sh('settings put global hidden_api_policy 1; wm dismiss-keyguard; input keyevent 82; svc power stayon true; settings put secure immersive_mode_confirmations confirmed');
  sh("setprop persist.sys.timezone America/Sao_Paulo; cmd alarm set-timezone America/Sao_Paulo");
  if (API >= 33) { // controle: o emulador sozinho trava ao reiniciar?
    adb('reboot'); await sleep(4000); adb('wait-for-device'); await until(() => sh('getprop sys.boot_completed').trim() === '1', 150000, 1500); await sleep(14000); const anr = sh('dumpsys activity lastanr');
    console.log('        controle, reinício sem o app:', /no ANR has occurred/i.test(anr) ? 'nada travou' : (anr.match(/(ANR in|Reason|Subject)[^\n]*/g) || [anr.slice(0, 200)]).slice(0, 4).join(' / ')); const w = find(/^Wait$/); if (w) sh(`input tap ${Math.round(w.x)} ${Math.round(w.y)}`); sh('wm dismiss-keyguard; input keyevent 82; svc power stayon true');
  }
  adb('reverse', 'tcp:8765', 'tcp:8765');
  console.log(adb('install', '-r', D + 'debug/app-debug.apk').trim(), '| WebView', (sh('dumpsys webviewupdate').match(/Current WebView package[^\n]*/) || [''])[0]);

  // WebView de fábrica muito antigo (Android 10 sem atualizar): explica em vez de abrir uma tela vazia
  if (API < 33) {
    start(); await sleep(3500); shot('01-navegador-antigo'); t('avisa que falta atualizar', !!find(/FALTA UMA ATUALIZAÇÃO/)); await tap(/Abrir mesmo assim/i); await sleep(4000); t('dá pra insistir', !find(/FALTA UMA ATUALIZAÇÃO/)); t('não cai', front().includes(PKG), front());
    const crash = sh('logcat -d -b crash').split('\n').filter((l) => l.includes(PKG)); t('nenhuma queda', !crash.length, crash.slice(0, 12).join('\n')); console.log(`\nAPI ${API}: ${ok} ok, falhas ${bad}`); process.exit(bad ? 1 : 0);
  }

  // 1. Primeira abertura sem internet
  adb('reverse', '--remove-all'); start(); await sleep(3500); shot('01-sem-internet');
  t('sem internet na 1ª vez: tela própria', !!find(/Tentar de novo/i));
  adb('reverse', 'tcp:8765', 'tcp:8765'); await tap(/Tentar de novo/i);
  await attach(); t('abre depois de voltar a internet', await ready());
  await js("localStorage.setItem('mestre-onboarding',JSON.stringify({completed:true,skipped:false,step:7}));location.reload()"); await sleep(2500); await attach(); await ready();

  // 2. Dados de exemplo
  await js(`document.querySelectorAll('.pdm-modal-bg.open').forEach(m=>m.classList.remove('open'));const T=todayISO();PdmHM.listHabits().forEach(h=>PdmHM.archiveHabit(h.id));
    PdmHM.createHabit({name:'Treino de força',category:'saude',icon:'dumbbell',color:'gold',frequency:{type:'daily'},schedule:{startTime:'23:40'},priority:'media',xp:20,reminder:{type:'10min'},startDate:T});
    PdmHM.createHabit({name:'Estudar inglês',category:'trabalho',icon:'book',color:'gold',frequency:{type:'daily'},schedule:{startTime:'23:50'},priority:'media',xp:20,reminder:{type:'10min'},startDate:T});
    PdmProjects.createTask({title:'Pagar a conta de luz',date:T});pdmApplyThemeAccent('#E5121B');pdmRenderAll()`); await sleep(900);
  shot('02-home');

  // 3. Permissão de notificação pelo botão da Home
  if (API >= 33) { await js("document.querySelector('#pdmNativeTip .pdm-btn').click()"); t('pergunta do Android aparece', !!(await tap(/^(Allow|Permitir)$/i))); await sleep(900); }
  t('avisos ligados', await js('return PdmNative.notificationsOn()')); t('alarme exato liberado', !(await js("return /Hora certa/.test(document.getElementById('pdmNativePanel').innerText)")));

  // 4. Resumo do dia e lembrete com o app fechado e o celular dormindo
  await js('pdmGoto("config");await pdmDaySummaryOn()'); await sleep(1200); t('resumo do dia fixo', /faltam 2 missões e 1 tarefa/.test(notes()), (notes().match(/android.title=[^\n]*/g) || []).join('|')); await sleep(500); shot('03-config');
  const at = await js("const d=new Date(Date.now()+130000);d.setSeconds(0,0);const hh=d.toTimeString().slice(0,5);PdmProjects.createTask({title:'Lembrete de teste',date:dateToISO(d),time:hh,remind:0});PdmHealth.saveMed({name:'Vitamina Exemplo',category:'vitamina',dose:'1000 UI',amount:'1 cápsula',schedule:{type:'daily',times:[hh]},start:todayISO(),remind:true});pdmRenderAll();return d.getTime()");
  await sleep(900); sh('input keyevent HOME'); await sleep(800); kill(); await sleep(700); t('processo morreu', !sh('pidof ' + PKG).trim());
  sh('svc power stayon false; dumpsys battery unplug; input keyevent SLEEP'); await sleep(500); console.log('       ', sh('dumpsys deviceidle force-idle').trim());
  t('alarme marcado', sh('dumpsys alarm').includes('LEMBRAR'));
  const rang = await until(() => (/Lembrete de teste às/.test(notes()) ? Date.now() : null), at - Date.now() + 30000, 500);
  t('lembrete tocou com tudo fechado', !!rang); t('na hora certa', rang && rang - at < 8000, rang && rang - at + ' ms'); t('dose também tocou', /Hora de tomar: 1 cápsula de Vitamina Exemplo|Hora de tomar:.*Vitamina Exemplo/.test(notes()));
  sh('dumpsys deviceidle unforce; dumpsys battery reset; svc power stayon true; settings put secure lock_screen_allow_private_notifications 0; settings put secure lock_screen_show_notifications 1; locksettings set-pin 1234; input keyevent SLEEP'); await sleep(1500);
  sh('input keyevent WAKEUP'); await sleep(1500); const locked = nodes().map((n) => n.text + ' ' + n.desc).join('|'); shot('04-tela-bloqueada'); t('tela bloqueada não mostra o remédio', !/Vitamina/.test(locked), locked.slice(0, 500)); t('e mostra o resumo ou o aviso', /lembrete de saúde|faltam|Lembrete de teste|Herói/i.test(locked), locked.slice(0, 500));
  sh('wm dismiss-keyguard'); await sleep(900); sh('input text 1234; input keyevent ENTER'); await sleep(1500); sh('locksettings clear --old 1234; locksettings set-disabled true'); await sleep(800);
  await until(() => { sh('cmd statusbar expand-notifications'); return find(/Vitamina Exemplo|Lembrete de teste/); }, 12000, 1200); await sleep(700); shot('05-notificacoes');

  // 5. "Tomei" direto da notificação
  // O botão fica dentro do aviso, que pode estar recolhido (sozinho ou num grupo).
  let took = null;
  for (let i = 0; i < 5 && !took; i++) {
    const all = nodes(), btn = all.find((n) => /^Tomei$/i.test(n.text)), title = all.find((n) => /Hora de tomar/.test(n.text));
    if (btn) { took = btn; sh(`input tap ${Math.round(btn.x)} ${Math.round(btn.y)}`); break; }
    const arrows = all.filter((n) => /^Expand$/i.test(n.desc)); if (!title || !arrows.length) { await sleep(900); continue; }
    const e = arrows.sort((p, q) => Math.abs(p.y - title.y) - Math.abs(q.y - title.y))[0]; sh(`input tap ${Math.round(e.x)} ${Math.round(e.y)}`); await sleep(1300);
  } shot('05b-notificacao-aberta');
  sh('cmd statusbar collapse'); await sleep(800); if (!front().includes(PKG)) { start(); } await sleep(2200); await attach(); await ready(); await sleep(900);
  t('Tomei marcou a dose', !!took && await js("return PdmHealth.dosesOn(todayISO()).some(d=>d.status==='tomada')"), took ? 'não marcou' : 'botão não apareceu');
  sh('cmd statusbar collapse');

  // 6. Segurança: outro app não consegue marcar dose nem acordar os lembretes
  const before = await js("return JSON.stringify(PdmHealth.dosesOn(todayISO()).map(d=>d.status))"), id = await js("return PdmHealth.dosesOn(todayISO())[0].id");
  await js("PdmHealth.answerDose(PdmHealth.dosesOn(todayISO())[0].id,'n');pdmRenderAll()"); start(`--es dose '${id}' --es act taken --es token 123`); await sleep(1500);
  t('dose sem a senha interna é ignorada', await js("return PdmHealth.dosesOn(todayISO())[0].status!=='tomada'"), before);
  sh('input keyevent HOME'); await sleep(600); kill(); await sleep(900); sh(`am broadcast -n ${PKG}/.Reminders -a io.github.liperios91.heroi.LEMBRAR`); await sleep(1500);
  t('lembretes não aceitam chamada de fora', !sh('pidof ' + PKG).trim(), 'a chamada acordou o app'); start(); await sleep(1500); await attach(); await ready();
  await js("location.href='https://example.com/'"); await sleep(2500); const f = front(); t('site de fora abre fora', !f.includes(PKG), f); sh('input keyevent HOME'); start(); await sleep(1200);
  t('a página continua a nossa', await js("return location.origin==='http://localhost:8765'"));
  await js("location.href='intent://x#Intent;scheme=tel;end'").catch(() => {}); await sleep(600); t('esquema estranho não abre nada', front().includes(PKG), front());

  // 7. Atalho e botão Voltar
  let t0 = Date.now(); start('--es go nova-tarefa'); t('atalho abre nova tarefa', await until(() => js("return document.getElementById('pdmTaskModal').classList.contains('open')"), 9000, 250), await js("return JSON.stringify([location.hash,document.visibilityState,[...document.querySelectorAll('.open')].map(x=>x.id)])")); console.log('        atalho:', Date.now() - t0, 'ms'); await sleep(600); shot('06-nova-tarefa');
  sh('input keyevent BACK'); await sleep(900); t('Voltar fecha a janela', await js("return !document.querySelector('.pdm-modal-bg.open')")); t('sem sair do app', front().includes(PKG), front());
  await js("pdmGoto('quests')"); await sleep(600); sh('input keyevent BACK'); await sleep(700); t('Voltar leva pra Home', await js("return document.querySelector('.pdm-view.active').dataset.view==='home'"));
  let n = 0; while (front().includes(PKG) && n < 4) { sh('input keyevent BACK'); n++; await sleep(900); } t('na Home, Voltar sai', n === 1, n); start(); await sleep(1200);

  // 8. Login sem conta Google no aparelho: a resposta chega e tem nome
  const login = await js("return await Promise.race([PdmNative.login(PdmSyncDefaults.googleClientId).then(()=>'entrou',e=>e.code),new Promise(r=>setTimeout(()=>r('aberto'),9000))])"); console.log('        login:', login, '|', front()); shot('07-login');
  sh('input keyevent BACK'); await sleep(900); if (!front().includes(PKG)) { start(); await sleep(900); } t('login responde', typeof login === 'string', login);
  const wrong = await js("return await PdmNative.login('errado').catch(e=>e.code)"); t('identificador inválido é barrado', wrong === 'native/config', wrong);

  // 9. Arquivos
  await js("PdmNative.saveFile('teste.json','{\"a\":1}').then(r=>window.__s=r)"); await sleep(2500); shot('08-salvar'); await tap(/^(Save|Salvar)$/i); await sleep(2200);
  t('backup salvo onde a pessoa escolheu', (await js('return window.__s&&window.__s.ok')) === true, await js('return JSON.stringify(window.__s||null)'));
  await js("document.getElementById('pdmBackupFileInput').click()"); await sleep(2500); t('escolher arquivo abre o seletor', !front().includes(PKG), front()); sh('input keyevent BACK'); await sleep(900); t('desistir volta ao app', await js('return 1') === 1);

  // 10. Widget
  await js("pdmNativeOpen('widget')"); await sleep(2500); shot('09-widget-pedido'); const pin = await tap(/^(Add automatically|Add to home screen|Add|Adicionar.*)$/i, 6000); await sleep(1500); sh('input keyevent HOME'); await sleep(2500);
  start(); await sleep(1500); await until(() => js("return /Widget[^]*?PRONTO/i.test(document.getElementById('pdmNativePanel').innerText)||document.querySelector('#pdmNativePanel').innerText"), 3000); t('widget na tela inicial', !!pin && /heroi\.HeroWidget/.test(sh('dumpsys appwidget').split(/\nWidgets:/)[1] || ''), !!pin); sh('input keyevent HOME'); await sleep(1500); shot('10-widget'); if (API === 35) { const r0 = spawnSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }); fs.writeFileSync(OUT + '35-widget-alta.png', r0.stdout); try { execSync(`python3 -c "from PIL import Image;i=Image.open('${OUT}35-widget-alta.png').convert('RGB');i.crop((0,150,i.width,900)).save('${OUT}35-widget-alta.png',optimize=True)"`); } catch (e) { /* só prévia */ } }
  start(); await sleep(1200); await js("PdmHM.listMissionsForDate(todayISO()).forEach(m=>PdmHM.completeMission(m.id));PdmProjects.listOpenUntil(todayISO()).forEach(t=>PdmProjects.toggleTask?PdmProjects.toggleTask(t.id):PdmProjects.updateTask(t.id,{done:true}));pdmRenderAll()"); await sleep(1500); t('resumo vira "tudo feito"', /tudo feito!/.test(notes()), (notes().match(/android.title=[^\n]*/g) || []).join('|'));
  sh('input keyevent HOME'); await sleep(2000); shot('11-widget-completo');

  // 11. Papel de parede animado
  start(); await sleep(900); await js("pdmNativeOpen('wallpaper')"); await sleep(4000); shot('12-papel-previa'); const size = sh('wm size').match(/(\d+)x(\d+)/), W = +size[1], H = +size[2];
  // Com a tela animada o Android às vezes não deixa ler os botões: toca no lugar conhecido.
  if (!(await tap(/^(Set wallpaper|Definir.*)$/i, 5000))) sh(`input tap ${W / 2} ${Math.round(H * 0.937)}`); await sleep(2000); shot('12b-papel-onde'); console.log('        opções:', nodes().map((n) => n.text).filter(Boolean).join(' | '));
  await tap(/^Home and lock screens?$|^Home screen and lock screen$|^Home screen$/i, 5000); await sleep(3000); sh('input keyevent HOME'); await sleep(2500);
  const live = sh('dumpsys wallpaper'); t('papel de parede em uso', live.includes('HeroWallpaper'), live.slice(0, 400)); shot('13-papel-completo');
  const crop = () => { const r = spawnSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }); return require('crypto').createHash('md5').update(r.stdout).digest('hex'); }; const a = crop(); await sleep(700); t('está animado', a !== crop());
  const cpu = () => { const p = sh('pidof ' + PKG).trim(); return p ? Number((sh(`cat /proc/${p}/stat`).split(') ')[1] || '').split(' ').slice(11, 13).reduce((x, y) => x + Number(y), 0)) : 0; };
  const threads = () => { const p = sh('pidof ' + PKG).trim(), o = {}; sh(`for t in /proc/${p}/task/*; do cat $t/stat; done`).split('\n').forEach((l) => { const m = l.match(/^(\d+) \((.*)\) (.*)$/); if (m) { const x = m[3].split(' '); o[m[1] + ' ' + m[2]] = Number(x[11]) + Number(x[12]); } }); return o; };
  await sleep(1500); let c0 = cpu(); await sleep(5000); console.log('        CPU à vista:', (cpu() - c0) / 5, '% de um núcleo (sem placa de vídeo)');
  sh('am start -a android.settings.SETTINGS'); await sleep(2500); let hidden = 99; for (let i = 0; i < 5 && hidden >= 1.5; i++) { c0 = cpu(); await sleep(4000); hidden = (cpu() - c0) / 4; } console.log('        CPU coberto:', hidden); { const x = threads(); await sleep(5000); const y = threads(); console.log('        quem trabalha coberto:', Object.keys(y).map((k) => [k, (y[k] - (x[k] || 0)) / 5]).filter((v) => v[1] > 0.3).sort((p, q) => q[1] - p[1]).slice(0, 6).join(' | '), '|', front(), '| visíveis:', (sh('dumpsys wallpaper').match(/[^\n]*[vV]isible[^\n]*/g) || []).slice(0, 4).join(';').replace(/\s+/g, ' ')); } t('coberto por outro app, para', hidden < 1.5, hidden); sh('input keyevent HOME');
  // Outros momentos do dia, mudando o relógio do aparelho (precisa de root no emulador)
  adb('root'); await sleep(2500); adb('reverse', 'tcp:8765', 'tcp:8765'); sh('settings put global auto_time 0');
  for (const [hour, name] of [['09', 'manha'], ['17', 'tarde'], ['21', 'noite']]) {
    const day = '0' + (3 + ['manha', 'tarde', 'noite'].indexOf(name)); sh(`date 01${day}${hour}302027.00`); sh('am broadcast -a android.intent.action.TIME_SET'); await sleep(3500); sh('input keyevent HOME'); await sleep(2500); shot('14-' + name);
  }
  t('dia seguinte no widget e no resumo sem abrir o app', /(Ter|Seg), 0[45]\/01: faltam 2 missões/.test(notes()), (notes().match(/android.title=[^\n]*/g) || []).join('|'));

  // 12. Reinício do celular
  adb('reboot'); await sleep(4000); adb('wait-for-device'); await until(() => sh('getprop sys.boot_completed').trim() === '1', 150000, 1500); await sleep(6000); sh('wm dismiss-keyguard; input keyevent 82');
  const armed = await until(() => sh('dumpsys alarm').includes('LEMBRAR'), 60000, 2000); t('lembretes voltam depois de reiniciar', !!armed); t('resumo volta também', !!(await until(() => /faltam 2 missões|tudo feito/.test(notes()), 20000, 1500)), (notes().match(/android.title=[^\n]*/g) || []).join('|')); { const t1 = Date.now(); await until(() => /nexuslauncher/.test(front()) && find(/^(Gmail|Phone|YouTube)$/), 90000, 2000); console.log('        tela inicial pronta em', Date.now() - t1, 'ms'); } await sleep(4000); sh('input swipe 900 1200 100 1200 200'); await sleep(2500); shot('15-reiniciou'); const anr = sh('dumpsys activity lastanr'); console.log('        travou no reinício:', /no ANR has occurred/i.test(anr) ? 'nada' : (anr.match(/(ANR in|Reason|Subject)[^\n]*/g) || [anr.slice(0, 200)]).slice(0, 4).join(' / ')); t('o app não travou', !/ANR in io\.github\.liperios91/.test(anr)); const wait = find(/^Wait$/); if (wait) sh(`input tap ${Math.round(wait.x)} ${Math.round(wait.y)}`);

  // 13. Sem internet, com o app já usado
  start(); await sleep(3000); await attach(); t('dados continuam', await ready() && await js("return PdmHM.listHabits().some(h=>h.name==='Estudar inglês')").catch(() => false)); // sem a ponte do cabo: offline

  // Abrir e fechar várias vezes, com a máquina sobrecarregada de propósito: aparelho lento
  adb('shell', 'for i in 1 2 3 4; do (timeout 45 sh -c "while :; do :; done" &) ; done'); for (let i = 0; i < 7; i++) { sh(`am start -S -W -n ${PKG}/.MainActivity`); await sleep(1500 + i * 500); sh('input tap 500 1400'); sh('input keyevent BACK'); await sleep(500); } await sleep(6000); frozen();

  // 14. Versão final, no site de verdade
  const S = D + 'release/app-release-unsigned.apk';
  if (fs.existsSync(S)) {
    execSync(`rm -f /tmp/k.jks /tmp/r.apk /tmp/r2.apk; keytool -genkeypair -keystore /tmp/k.jks -storepass teste123 -alias t -keyalg RSA -dname CN=teste -validity 2 2>/dev/null; zipalign -f 4 ${S} /tmp/r.apk; apksigner sign --ks /tmp/k.jks --ks-pass pass:teste123 /tmp/r.apk`);
    adb('uninstall', PKG); t('instala a versão final', /Success/.test(adb('install', '/tmp/r.apk')));
    sh('settings put global auto_time 1'); sh('date ' + new Date().toISOString().replace(/(\d+)-(\d+)-(\d+)T(\d+):(\d+):(\d+).*/, '$2$3$4$5$1.$6') + ' -u'); start(); await sleep(1300); shot('16-final-abrindo'); await sleep(14000); shot('17-final-site');
    // (Num Android de fábrica a depuração da página fica desligada; neste emulador o sistema a liga pra todos.)
    t('não é depurável', /not debuggable/.test(sh('run-as ' + PKG + ' ls')));
  }
  const crash = sh('logcat -d -b crash').split('\n').filter((l) => l.includes(PKG)); t('nenhuma queda', !crash.length, crash.slice(0, 12).join('\n')); frozen();
  console.log(`\nAPI ${API}: ${ok} ok, falhas ${bad}`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('QUEBROU', e.stack); frozen(); shot('99-quebrou'); console.log(sh('logcat -d -t 120 *:W').split('\n').filter((l) => /heroi|AndroidRuntime|chromium/i.test(l)).join('\n').slice(-5000)); process.exit(1); });
