// Sai pro navegador e volta pelo atalho, muitas vezes: foi assim que o app travou.
// node android/teste/travar.js <api>
const { PKG, t, sleep, adb, sh, until, shot, find, front, frozen, attach, js, ready, start, score } = require('./base.js');
(async () => {
  sh('settings put global hidden_api_policy 1; wm dismiss-keyguard; input keyevent 82; svc power stayon true'); adb('reverse', 'tcp:8765', 'tcp:8765');
  adb('install', '-r', 'android/app/build/outputs/apk/debug/app-debug.apk'); start(); await attach(); await ready();
  await js("localStorage.setItem('mestre-onboarding',JSON.stringify({completed:true,skipped:false,step:7}));location.reload()"); await sleep(3000); await attach(); await ready();
  await js("document.querySelectorAll('.pdm-modal-bg.open').forEach(m=>m.classList.remove('open'));PdmProjects.createTask({title:'Tarefa de exemplo',date:todayISO()});pdmRenderAll()");
  const N = 24; let slow = 0, opened = 0, worst = 0;
  for (let i = 0; i < N; i++) {
    if (i % 2 === 0) { await js("location.href='https://example.com/'").catch(() => {}); await sleep(1800 + (i % 5) * 300); sh('input keyevent HOME'); }
    else { sh('input keyevent HOME'); await sleep(500); }
    start(); await sleep(300 + (i % 4) * 400); const t0 = Date.now(); start('--es go nova-tarefa');
    const ok = await until(() => js("return document.getElementById('pdmTaskModal').classList.contains('open')").catch(() => false), 12000, 200); const ms = Date.now() - t0; if (ok) opened++; worst = Math.max(worst, ms); if (ms > 4000) slow++;
    sh('input keyevent BACK'); const closed = await until(() => js("return !document.querySelector('.pdm-modal-bg.open')").catch(() => false), 6000, 200);
    const stuck = find(/isn't responding/); if (stuck || !closed || !ok) { console.log('volta', i, ok ? '' : 'não abriu', closed ? '' : 'não fechou', stuck ? stuck.text : '', front()); shot('volta-' + i); if (stuck) { const w = find(/^Wait$/); if (w) sh(`input tap ${Math.round(w.x)} ${Math.round(w.y)}`); await sleep(3000); } if (!closed) { start(); await sleep(1500); } }
  }
  console.log('aberturas', opened, 'de', N, '| lentas', slow, '| pior', worst, 'ms'); t('todas abriram', opened === N, opened); frozen();
  const other = sh('dumpsys dropbox --print data_app_anr').split(/\n={10,}\n/).filter((x) => /Process: /.test(x) && !x.includes('Process: ' + PKG)).map((x) => (x.match(/Process: (\S+)/) || [])[1]); console.log('outros apps que travaram neste emulador:', other.join(', ') || 'nenhum', '|', (sh('dumpsys dropbox --print system_app_anr').match(/Process: \S+/g) || []).join(', '));
  process.exit(score()[1] ? 1 : 0);
})().catch((e) => { console.log('QUEBROU', e.stack); frozen(); shot('99-quebrou'); process.exit(1); });
