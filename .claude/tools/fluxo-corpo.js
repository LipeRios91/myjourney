// Evolução (peso e abdômen), resumo do dia e atalhos do ícone. Uso, com o servidor na 8765:
//   NODE_PATH=/opt/node22/lib/node_modules node .claude/tools/fluxo-corpo.js <pasta> [LxA] [light]
// A notificação é simulada (o navegador de teste não mostra nenhuma): o que se
// confere aqui é o texto, quando ela é trocada e aonde os toques levam.
const {chromium}=require('playwright');const OUT=(process.argv[2]||'.')+'/',[w,h]=(process.argv[3]||'412x839').split('x').map(Number),light=process.argv[4]==='light';
let ok=0,bad=0;const t=(n,c,x)=>{if(c)ok++;else{bad++;console.log('FALHOU',n,x===undefined?'':JSON.stringify(x))}};
(async()=>{const b=await chromium.launch(),c=await b.newContext({viewport:{width:w,height:h},serviceWorkers:'block',isMobile:w<900,hasTouch:w<900}),p=await c.newPage();p.setDefaultTimeout(4000);const errs=[];
p.on('pageerror',e=>{if(!/localStorage/.test(e.message))errs.push(e.message)});p.on('console',m=>{if(m.type()==='error'&&!/ERR_|Failed to load/.test(m.text()))errs.push(m.text())});
await p.addInitScript(()=>{if(!localStorage.getItem('mestre-onboarding'))localStorage.setItem('mestre-onboarding',JSON.stringify({completed:true,step:7}));
 window.__perm='granted';window.__sent=0;window.__n=[];const N=function(){};Object.defineProperty(N,'permission',{get:()=>window.__perm});N.requestPermission=async()=>window.__perm;Object.defineProperty(window,'Notification',{value:N,configurable:true});
 const reg={active:true,getNotifications:async({tag})=>window.__n.filter(n=>n.tag===tag),showNotification:async(title,o)=>{window.__sent++;window.__n=window.__n.filter(n=>n.tag!==o.tag).concat([Object.assign({title,close(){window.__n=window.__n.filter(n=>n!==this)}},o)])}};
 const sw=new EventTarget();sw.getRegistration=async()=>reg;sw.register=async()=>reg;sw.ready=Promise.resolve(reg);Object.defineProperty(navigator,'serviceWorker',{value:sw,configurable:true})});
const ready=async()=>{await p.waitForFunction(()=>pdmApp.style.display==='block');await p.evaluate(()=>{const m=document.getElementById('pdmRecoveryModal');if(m)m.classList.remove('open')})};
const wait=ms=>p.waitForTimeout(ms),shot=(n,full)=>p.screenshot({path:OUT+n+'-'+w+'.png',fullPage:!!full}),toast=()=>p.textContent('#pdmToastMsg');
const open=id=>p.evaluate(id=>document.getElementById(id).classList.contains('open'),id),root=()=>p.textContent('#pdmBodyRoot'),save='#pdmBodyModal .pdm-modal-row .pdm-btn';
await p.goto('http://localhost:8765/');await ready();if(light)await p.evaluate(()=>PdmTheme.setMode('light'));

// EVOLUÇÃO
await p.evaluate(()=>pdmGoto('diet'));await wait(600);await p.click('.pdm-weight-add');await p.click(save);t('vazio não salva',await open('pdmBodyModal'));
await p.fill('#pdmBodyCm','9,2');await p.click(save);t('abdômen absurdo não salva',await open('pdmBodyModal')&&/cent[ií]metros/.test(await toast()),await toast());
await p.fill('#pdmBodyCm','92,54');await p.click(save);await wait(150);t('só abdômen vale',/92,5 cm/.test(await root())&&/abdômen atual/.test(await root()),await root());
await p.click('#pdmBodyRoot >> text=Peso');t('peso vazio explica',/Nenhum peso registrado/.test(await root()),await root());
await p.click('.pdm-weight-add');t('foco no peso',await p.evaluate(()=>document.activeElement.id)==='pdmBodyKg');await p.fill('#pdmBodyKg','80');await p.click(save);await wait(150);
t('mesmo dia soma sem perguntar',!(await open('pdmConfirmModal'))&&/80 kg/.test(await root())&&/abdômen 92,5 cm/.test(await root()),await root());
await p.evaluate(async()=>{for(const [d,kg,cm] of [[-60,84,97],[-40,82.6,95.5],[-20,81.2,94]])await PdmBody.save({date:addDaysISO(todayISO(),d),kg,cm});await PdmBody.save({date:addDaysISO(todayISO(),-5),kg:80.6});pdmRenderAll()});
await p.locator('#pdmBodyRoot').scrollIntoViewIfNeeded();await shot('peso',1);await p.click('#pdmBodyRoot >> text=Abdômen');await wait(150);await shot('abdomen',1);
t('lista só com medida',await p.locator('.pdm-weight-row').count()===4);t('variação em cm',/−4,5 cm/.test(await root()),await root());t('gráfico',await p.locator('#pdmWeightPlot svg circle').count()>=4);
await p.click('.pdm-weight-add');await p.fill('#pdmBodyCm','91');await p.click(save);await wait(100);t('trocar pergunta',await open('pdmConfirmModal')&&/92,5 cm.*91 cm/.test(await p.textContent('#pdmConfirmText')),await p.textContent('#pdmConfirmText'));await p.click('#pdmConfirmBtn');await wait(150);
t('trocou e o peso ficou',JSON.stringify(await p.evaluate(()=>{const r=PdmBody.get(todayISO());return [r.kg,r.cm]}))==='[80,91]');
await p.click('.pdm-weight-row >> nth=0');await wait(400);await shot('form');await p.fill('#pdmBodyKg','');await p.click(save);await wait(150);t('editar e apagar só o peso',JSON.stringify(await p.evaluate(()=>{const r=PdmBody.get(todayISO());return [r.kg,r.cm]}))==='[null,91]');
await p.click('.pdm-weight-row >> nth=0');await p.evaluate(()=>{pdmBodyDate.value=addDaysISO(todayISO(),-1)});await p.click(save);await wait(150);t('mudar a data leva a medida',await p.evaluate(()=>!PdmBody.get(todayISO())&&PdmBody.get(addDaysISO(todayISO(),-1)).cm===91));
await p.reload();await ready();t('fica depois de recarregar',await p.evaluate(()=>PdmBody.list().filter(r=>r.cm).length)===4);
t('peso do dia ignora medida sem peso',await p.evaluate(()=>PdmBody.weightOn(todayISO()))===80.6);t('conta no backup',await p.evaluate(()=>PdmBackup.dataWeight('mestre-waist',localStorage.getItem('mestre-waist')))===4);

// RESUMO DO DIA
const note=()=>p.evaluate(()=>{const n=__n.find(n=>n.tag==='resumo-dia');return n?{title:n.title,body:n.body,silent:n.silent}:null});
await p.evaluate(()=>{PdmHM.listHabits().slice().forEach(h=>PdmHM.archiveHabit(h.id));PdmHM.listMissionsForDate(todayISO()).slice().forEach(m=>PdmHM.deleteMission(m.id));PdmProjects.createTask({title:'Pagar a luz',date:todayISO(),time:'09:00'});PdmProjects.createTask({title:'Ligar pro banco',date:addDaysISO(todayISO(),-1)});PdmProjects.createTask({title:'Sem data'});
 PdmHM.createHabit({name:'Ler 10 páginas',category:'hobbies',frequency:{type:'daily'},schedule:{startTime:'07:30'},startDate:todayISO(),xp:10,priority:'media'});pdmRenderAll();pdmGoto('config')});await wait(500);t('desligado não mostra nada',!(await note()));
await p.evaluate(()=>{__perm='denied'});await p.click('text=Ligar resumo do dia');await wait(100);t('bloqueado explica',/bloqueadas/.test(await p.textContent('#pdmDaySummaryStatus')));await p.evaluate(()=>{__perm='granted';pdmRenderConfig()});
await p.click('text=Ligar resumo do dia');await wait(200);let n=await note();t('título',/^\S+, \d\d\/\d\d: faltam 1 missão e 2 tarefas$/.test(n&&n.title),n);t('linhas em ordem',n&&n.body==='07:30 Ler 10 páginas\n09:00 Pagar a luz\n• Ligar pro banco (atrasada)',n);t('silenciosa',n&&n.silent===true);
await p.locator('#pdmDaySummaryStatus').scrollIntoViewIfNeeded();await shot('resumo');
let sent=await p.evaluate(()=>__sent);await p.evaluate(()=>pdmRenderAll());await wait(450);t('igual não reenvia',await p.evaluate(()=>__sent)===sent);
await p.evaluate(()=>{const x=PdmProjects.listOpenUntil(todayISO()).find(x=>x.title==='Pagar a luz');PdmProjects.toggleTask(x.id);pdmRenderAll()});await wait(450);n=await note();t('riscar atualiza',/1 missão e 1 tarefa$/.test(n.title)&&!/luz/.test(n.body),n);
await p.evaluate(()=>{PdmProjects.listOpenUntil(todayISO()).forEach(x=>PdmProjects.toggleTask(x.id));PdmHM.completeMission(PdmHM.listMissionsForDate(todayISO())[0].id);pdmRenderAll()});await wait(450);n=await note();t('tudo feito',/tudo feito!$/.test(n.title),n);
const before=await p.evaluate(()=>PdmHM.listAllMissions().length);t('amanhã soma o hábito sem criar missão',await p.evaluate(()=>{const s=PdmDaySummary.summaryFor(addDaysISO(todayISO(),1));return /falta 1 missão$/.test(s.title)&&s.body==='07:30 Ler 10 páginas'})&&await p.evaluate(()=>PdmHM.listAllMissions().length)===before);
t('próximos dias prontos',await p.evaluate(async()=>{const r=await (await caches.open('heroi-resumo')).match('./resumo-dia.json');return Object.keys(await r.json()).length})===7);
await p.click('#pdmDaySummaryStatus >> text=Desligar');await wait(200);t('desligar tira',!(await note())&&!(await p.evaluate(()=>caches.has('heroi-resumo'))));await p.evaluate(()=>pdmRenderAll());await wait(450);t('e não volta',!(await note()));

// ATALHOS
const view=()=>p.evaluate(()=>document.querySelector('.pdm-view.active').dataset.view),closeAll=()=>p.evaluate(()=>document.querySelectorAll('.pdm-modal-bg.open').forEach(m=>m.classList.remove('open')));
const fresh=async x=>{await p.goto('about:blank');await p.goto('http://localhost:8765/index.html#ir='+x);await p.waitForFunction(()=>pdmApp.style.display==='block');await wait(300)};
await p.evaluate(()=>{PdmSync.shouldOfferRecovery=()=>false});await fresh('nova-tarefa');t('abre nova tarefa',await open('pdmTaskModal'));t('limpa o endereço',await p.evaluate(()=>location.hash)==='');
await fresh('missoes');t('abre missões',await view()==='quests');await fresh('refeicao');t('abre refeição',await view()==='diet'&&await open('pdmDietAddModal'));
await p.fill('#pdmDietAddModal textarea','2 ovos');await p.evaluate(()=>{location.hash='#ir=nova-tarefa'});await wait(300);t('com formulário aberto não atropela',await open('pdmDietAddModal')&&!(await open('pdmTaskModal'))&&await p.inputValue('#pdmDietAddModal textarea')==='2 ovos');
await closeAll();await p.evaluate(()=>{location.hash='#ir=missoes'});await wait(300);t('atalho com o app aberto',await view()==='quests');
await p.evaluate(()=>navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{type:'go',to:'nova-tarefa'}})));await wait(200);t('toque na notificação',await open('pdmTaskModal'));
await p.goBack();await wait(300);t('voltar fecha a tarefa',!(await open('pdmTaskModal'))&&await view()==='quests',await view());await p.goBack();await wait(300);t('voltar vai pra Home',await view()==='home',await view());
t('nada estoura',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
console.log(w,light?'claro':'','ok',ok,'falhas',bad,'erros',errs);await b.close()})().catch(e=>{console.error(w,'ok',ok,'falhas',bad,e.message.slice(0,600));process.exit(1)});
