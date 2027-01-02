// Modo alarme e botões dos avisos, num Android de verdade (emulado) com o app fechado.
// node android/teste/alarme.js <api>   (servidor do site na 8765 e adb no PATH)
const { API, PKG, t, sleep, adb, sh, until, shot, nodes, find, tap, front, notes, frozen, attach, js, ready, kill, start, execSync, score } = require('./base.js');
const CH = { ring: 'alarmes', plain: 'lembretes' };
// Um aviso na lista do Android: canal, se insiste e se tem botões
const note = (re) => { const all = notes().split(/\n(?=\s*NotificationRecord\()/); const r = all.find((x) => re.test((x.match(/android\.title=[^\n]*/) || [''])[0]) && /NotificationRecord/.test(x)); if (!r) return null; const flags = (r.match(/\bflags=([^\s)]+)/) || [])[1] || ''; return { channel: (r.match(/channel=(\w+)/) || [])[1], ring: /INSISTENT/.test(flags) || (parseInt(flags, 16) & 4) === 4, flags, actions: [...r.matchAll(/\[\d\] "([^"]+)"/g)].map((m) => m[1]).join() }; };
const clock = (ms) => sh(`date -u @${Math.floor(ms / 1000)}; am broadcast -a android.intent.action.TIME_SET --receiver-foreground >/dev/null`);
const nowMs = () => Number(sh('date +%s').trim()) * 1000;
const sleepPhone = async () => { sh('input keyevent SLEEP'); await sleep(1500); };
// O Android anota cada vez que um aviso vibra ou toca: notification_alert [chave, vibrou, tocou, ...]
const alerts = () => sh('logcat -d -b events -s notification_alert').split('\n').filter((l) => l.includes(PKG));
const alerted = (n) => alerts().slice(n).filter((l) => /,1,1,|,1,0,|,0,1,/.test(l.slice(l.indexOf('[')))).length;
const awake = () => /mWakefulness=Awake/.test(sh('dumpsys power'));
const alarmOn = () => awake() && /AlarmActivity/.test(front());
// Retrato do estado quando algo não acontece
const diag = (why) => { console.log('   ---', why, sh('date').trim(), '|', front(), '|', (sh('dumpsys power').match(/mWakefulness=\w+/) || [''])[0]); console.log('      avisos:', notes().split(/\n(?=\s*NotificationRecord\()/).filter((x) => x.includes('pkg=' + PKG) && /android\.title/.test(x)).map((x) => [(x.match(/android\.title=[^\n]*/) || [''])[0].slice(14, 60), (x.match(/channel=(\w+)/) || [])[1], (x.match(/\bflags=([^\s)]+)/) || [])[1], (x.match(/groupKey=([^\n]*)/) || [])[1]].join(' / ')).join('\n              ')); console.log('      guardado:', (sh(`run-as ${PKG} cat shared_prefs/plano.xml`).match(/<(string name="(adiados|tocando)"|long name="ultimo")[^\n]*/g) || []).join(' ')); console.log('      despertador:', (sh('dumpsys alarm').match(/[^\n]*LEMBRAR[^\n]*\n[^\n]*\n[^\n]*/g) || []).slice(0, 2).join(' ').replace(/\s+/g, ' ').slice(0, 500)); };

(async () => {
  try { execSync('python3 -c "import PIL" 2>/dev/null || pip install -q --break-system-packages pillow'); } catch (e) { /* sem prints */ }
  sh('wm dismiss-keyguard; input keyevent 82; svc power stayon false; settings put secure immersive_mode_confirmations confirmed; setprop persist.sys.timezone America/Sao_Paulo; cmd alarm set-timezone America/Sao_Paulo');
  adb('root'); await sleep(2500); adb('wait-for-device'); sh('settings put global auto_time 0'); adb('reverse', 'tcp:8765', 'tcp:8765');
  clock(Math.floor(nowMs() / 864e5) * 864e5 + 13 * 3600e3); // 10h em Brasília: longe da virada do dia
  console.log(adb('install', '-r', 'android/app/build/outputs/apk/debug/app-debug.apk').trim()); sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
  start(); await attach(); await ready();
  await js("localStorage.setItem('mestre-onboarding',JSON.stringify({completed:true,skipped:false,step:7}));location.reload()"); await sleep(2500); await attach(); await ready();
  const perm = sh(`appops get ${PKG} USE_FULL_SCREEN_INTENT`); console.log('        tela cheia:', perm.trim());
  t('o app diz que tem alarme', await js("return PdmNative.canAlarm()"));

  // Dois alarmes no mesmo minuto (tarefa e remédio) e um aviso comum
  await js("PdmHM.listHabits().forEach(h=>PdmHM.archiveHabit(h.id));pdmApplyThemeAccent('#E5121B')");
  const mk = (title, inMin, alarm) => js(`const d=new Date(Date.now()+${inMin}*60000);d.setSeconds(0,0);window.__last=PdmProjects.createTask({title:${JSON.stringify(title)},date:dateToISO(d),time:d.toTimeString().slice(0,5),remind:0,alarm:${!!alarm}}).id;pdmRenderAll();return d.getTime()`);
  const at = await mk('Entregar o relatório do projeto', 2, true); await mk('Regar as plantas', 2, false);
  await js("const d=new Date(Date.now()+120000);PdmHealth.saveMed({name:'Vitamina Exemplo',category:'vitamina',dose:'1000 UI',amount:'1 cápsula',schedule:{type:'daily',times:[d.toTimeString().slice(0,5)]},start:todayISO(),remind:true,alarm:true});pdmRenderAll()");
  await sleep(900); sh('input keyevent HOME'); await sleep(700); kill(); await sleep(500); t('processo morreu', !sh('pidof ' + PKG).trim());
  t('o Android vê um despertador', /LEMBRAR[^]{0,900}Alarm clock:/.test(sh('dumpsys alarm')), (sh('dumpsys alarm').match(/LEMBRAR[^]{0,700}/) || [''])[0]);
  sh('settings put secure lock_screen_allow_private_notifications 0; settings put secure lock_screen_show_notifications 1; locksettings set-disabled false; locksettings set-pin 1234'); await sleepPhone(); sh('dumpsys battery unplug; dumpsys deviceidle force-idle');
  const rang = await until(() => (note(/Entregar o relatório/) ? nowMs() : null), at - nowMs() + 40000, 500);
  t('alarme tocou na hora, com tudo fechado', rang && rang - at < 9000, rang && rang - at); await sleep(2500); sh('dumpsys deviceidle unforce; dumpsys battery reset');
  const n1 = note(/Entregar o relatório/), plain = note(/Regar as plantas/); t('toca sem parar, no canal de alarme', n1 && n1.ring && n1.channel === CH.ring, n1); t('com os botões', n1 && n1.actions === 'Feito,Adiar 15 min', n1);
  t('o aviso comum não insiste', plain && !plain.ring && plain.channel === CH.plain && plain.actions === 'Feito,Adiar 15 min', plain); t('som e vibração de despertador', /mId='alarmes'[^}]*mSound=content[^}]*mVibrationEnabled=true/.test(notes()) || /alarmes[^\n]*mVibrationEnabled=true/.test(notes()), (notes().match(/[^\n]*mId='alarmes'[^\n]*/) || [''])[0].slice(0, 500));
  t('acendeu a tela por cima do bloqueio', alarmOn() && /mWakefulness=Awake/.test(sh('dumpsys power')), front()); await sleep(600); shot('a1-alarme-bloqueado');
  let text = nodes().map((n) => n.text).join('|'); t('mostra a tarefa e os três botões', /Entregar o relatório|lembrete de saúde/.test(text) && /Adiar 15 min/.test(text) && /Parar/.test(text), text); t('remédio não aparece na tela bloqueada', !/Vitamina/.test(text), text);

  // Adiar sem desbloquear: sai um, o outro continua tocando
  t('o Android registrou que tocou', alerted(0) > 0, alerts().slice(-4).join('\n')); let seen = alerts().length;
  const first = /lembrete de saúde/.test(text) ? 'dose' : 'tarefa'; await tap(/^Adiar 15 min$/); await sleep(2500); text = nodes().map((n) => n.text).join('|'); shot('a2-segundo-alarme');
  t('adiar mostra o outro alarme', alarmOn() && (first === 'dose' ? /Entregar o relatório/ : /lembrete de saúde/).test(text), text); const other = note(first === 'dose' ? /Entregar o relatório/ : /Hora de tomar/); t('que voltou a tocar', other && other.ring && alerted(seen) > 0, [other, alerts().slice(seen)]); t('o adiado saiu', !note(first === 'dose' ? /Hora de tomar/ : /Entregar o relatório/));
  t('nada abriu o app', !/MainActivity/.test(front()));
  await tap(/^Parar$/); await sleep(2500); t('parar fecha a tela', !alarmOn(), front()); const quiet = note(first === 'dose' ? /Entregar o relatório/ : /Hora de tomar/); t('e deixa o aviso calado', quiet && !quiet.ring, quiet); t('o serviço do alarme saiu', !/ServiceRecord[^\n]*RingService/.test(sh('dumpsys activity services ' + PKG)));
  sh('input keyevent SLEEP'); await sleep(800); shot('a3-depois');

  // O adiado volta 15 minutos depois, ainda com o app fechado
  const t15 = nowMs(); clock(t15 + 14 * 60000 + 30000); await sleep(1500); t('antes dos 15 minutos não toca', !note(first === 'dose' ? /Hora de tomar/ : /Entregar o relatório/)); clock(t15 + 15 * 60000 + 5000);
  const back = await until(() => { const n = note(first === 'dose' ? /Hora de tomar/ : /Entregar o relatório/); return n && n.ring ? n : null; }, 15000, 600); t('adiado toca de novo', !!back); t('e acende a tela', !!(await until(alarmOn, 9000, 500)) || diag('adiado'));

  // Dez minutos sem resposta: cala, mas o aviso fica
  clock(nowMs() + 10 * 60000 + 5000); const tired = await until(() => { const n = note(first === 'dose' ? /Hora de tomar/ : /Entregar o relatório/); return n && !n.ring ? n : null; }, 15000, 600); t('depois de 10 minutos vira aviso comum', !!tired); await sleep(1800); t('e a tela sai', !alarmOn(), front());

  // Desbloqueia e abre: nada foi marcado sozinho
  sh('input keyevent WAKEUP; wm dismiss-keyguard'); await sleep(900); sh('input text 1234; input keyevent ENTER'); await sleep(1800); start(); await sleep(1500); await attach(); await ready();
  t('nada foi concluído sozinho', await js("return PdmProjects.listOpenUntil(todayISO()).length===2&&PdmHealth.dosesOn(todayISO()).every(d=>d.status==='pendente')"));

  // "Feito" na tela do alarme, com senha, e com a barra já cheia de avisos do app
  for (const n of ['Um', 'Dois', 'Três', 'Quatro']) await mk('Aviso ' + n, 2, false); await sleep(900); clock(nowMs() + 125000); await until(() => note(/Aviso Quatro/), 15000, 600); await sleep(1500); diag('barra cheia'); seen = alerts().length;
  await mk('Ligar pro banco', 2, true); const id = await js('return window.__last'); await sleep(900); sh('input keyevent HOME'); await sleep(600); await sleepPhone(); clock(nowMs() + 125000);
  t('com a barra cheia também acende a tela', !!(await until(alarmOn, 15000, 600)) || diag('barra cheia, alarme')); t('e toca', alerted(seen) > 0, alerts().slice(seen)); await sleep(1800); shot('a4-alarme-tarefa'); t('alarme da tarefa na tela', /Ligar pro banco/.test(nodes().map((n) => n.text).join('|'))); await tap(/^Feito$/); await sleep(2000); const hushed = note(/Ligar pro banco/); t('calou na hora', hushed && !hushed.ring, hushed); shot('a5-senha');
  sh('input text 1234; input keyevent ENTER'); await sleep(3500); await attach(); await ready(); t('desbloqueou e marcou a tarefa', !!await until(() => js(`return PdmProjects.getTask('${id}').done`), 9000, 500), front()); await sleep(500); shot('a6-feito'); t('aviso saiu', !note(/Ligar pro banco/)); t('a tela do alarme não sobrou', !alarmOn());
  sh('locksettings clear --old 1234; locksettings set-disabled true'); await sleep(800);

  // Com o celular em uso: botão "Feito" do aviso comum, e dispensar o alarme arrastando a barra
  await js("PdmProjects.listOpenUntil(todayISO()).forEach(t=>PdmProjects.deleteTask(t.id));PdmHealth.listMeds().forEach(m=>PdmHealth.removeMed(m.id));pdmRenderAll()"); await sleep(900);
  await mk('Comprar pão', 2, false); const id2 = await js('return window.__last'); await sleep(900); sh('input keyevent HOME'); await sleep(600); kill(); await sleep(600); clock(nowMs() + 125000); if (!(await until(() => note(/Comprar pão/), 15000, 600))) diag('aviso comum');
  await until(() => { sh('cmd statusbar expand-notifications'); return find(/Comprar pão/); }, 12000, 1200); await sleep(900); let done = null;
  for (let i = 0; i < 4 && !done; i++) { done = find(/^Feito$/i); if (done) { shot('a7-aviso'); sh(`input tap ${Math.round(done.x)} ${Math.round(done.y)}`); break; } const e = find(/^Expand$/i); if (e) sh(`input tap ${Math.round(e.x)} ${Math.round(e.y)}`); await sleep(1300); }
  await sleep(1500); sh('cmd statusbar collapse'); await sleep(2500); await attach(); await ready(); t('Feito no aviso marca com o app fechado', !!done && await until(() => js(`return PdmProjects.getTask('${id2}').done`), 9000, 500), done ? 'não marcou' : 'botão não apareceu');

  // Arrastar o alarme pro lado e tocar nele também param o som
  const quietNow = (re) => !note(re) && !/ServiceRecord[^\n]*RingService/.test(sh('dumpsys activity services ' + PKG)), ringingNow = (re) => until(() => { const n = note(re); return n && n.ring; }, 15000, 600);
  await mk('Alarme em uso', 2, true); await sleep(900); sh('input keyevent HOME'); await sleep(600); clock(nowMs() + 125000); await ringingNow(/Alarme em uso/); await sleep(1500); shot('a8-em-uso'); t('com o celular em uso não toma a tela', !alarmOn(), front());
  await until(() => { sh('cmd statusbar expand-notifications'); return find(/Alarme em uso/); }, 12000, 1200); await sleep(700); shot('a9-barra'); await tap(/Alarme em uso/); await sleep(2500); await attach(); await ready(); t('tocar no alarme abre o app e para o som', !!(await until(() => quietNow(/Alarme em uso/), 5000, 500)) && await js("return document.querySelector('.pdm-view.active').dataset.view==='quests'&&PdmProjects.listOpenUntil(todayISO()).some(t=>t.title==='Alarme em uso')"), note(/Alarme em uso/));
  // O Android encerra o app no meio do alarme: ele volta
  await mk('Resistente', 2, true); await sleep(900); sh('input keyevent HOME'); await sleep(600); clock(nowMs() + 125000); await ringingNow(/Resistente/); kill(); await sleep(500); t('alarme volta depois de o app ser encerrado', !!(await until(() => { const n = note(/Resistente/); return n && n.ring && sh('pidof ' + PKG).trim(); }, 25000, 800)) || diag('encerrado'));
  start(); await sleep(1500); await attach(); await ready(); await js("PdmProjects.listOpenUntil(todayISO()).forEach(t=>PdmProjects.deleteTask(t.id));pdmRenderAll()"); t('apagar a tarefa no app cala o alarme', !!(await until(() => quietNow(/Resistente/), 8000, 600)), note(/Resistente/));

  // Segurança: outro app não marca nada, não adia e não abre a tela do alarme
  await mk('Protegida', 600, true); const id3 = await js('return window.__last'); start(`--es item '${id3}' --es act done --es token 123`); await sleep(1500); t('sem a senha interna não marca', await js(`return !PdmProjects.getTask('${id3}').done`));
  adb('unroot'); await sleep(3000); adb('wait-for-device'); adb('reverse', 'tcp:8765', 'tcp:8765');
  t('a tela do alarme não abre por fora', /Permission Denial|not exported|SecurityException/.test(sh(`am start -n ${PKG}/.AlarmActivity 2>&1`))); const c = sh(`am broadcast -n ${PKG}/.Reminders -a io.github.liperios91.heroi.ADIAR.x --es id ${id3} 2>&1`); await sleep(800); t('adiar não aceita chamada de fora', !/Adiado/.test(sh('dumpsys notification | grep -i toast')) , c);

  const crash = sh('logcat -d -b crash').split('\n').filter((l) => l.includes(PKG)); t('nenhuma queda', !crash.length, crash.slice(0, 12).join('\n')); frozen();
  console.log(`\nAPI ${API}: ${score()[0]} ok, falhas ${score()[1]}`); process.exit(score()[1] ? 1 : 0);
})().catch((e) => { console.log('QUEBROU', e.stack); frozen(); shot('99-quebrou'); console.log(sh('logcat -d -t 150 *:W').split('\n').filter((l) => /heroi|AndroidRuntime/i.test(l)).join('\n').slice(-5000)); process.exit(1); });
