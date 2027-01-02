const {chromium,devices}=require('playwright');const OUT=(process.argv[2]||'.')+'/'; // pasta dos prints
let ok=0,bad=0;const t=(n,c,x)=>{if(c)ok++;else{bad++;console.log('FALHOU',n,x===undefined?'':JSON.stringify(x));}};
(async()=>{const b=await chromium.launch();const c=await b.newContext({...devices['Pixel 7'],deviceScaleFactor:1,serviceWorkers:'block'});const p=await c.newPage();p.setDefaultTimeout(4000);const errs=[];
p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/ERR_|Failed to load/.test(m.text()))errs.push(m.text())});
await p.addInitScript(()=>{localStorage.setItem('mestre-onboarding',localStorage.getItem('mestre-onboarding')||JSON.stringify({completed:true,skipped:false,step:7}));});
await p.goto('http://localhost:8765/');await p.waitForSelector('#pdmApp',{state:'visible'});
await p.evaluate(()=>{const m=document.getElementById('pdmRecoveryModal');if(m)m.classList.remove('open')});
const shot=(n,full)=>p.screenshot({path:OUT+n+'.png',fullPage:!!full});
const wait=(ms)=>p.waitForTimeout(ms);
const ls=(k)=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)||'null'),k);
await p.click('.pdm-dock-btn[data-view=quests]');await wait(700);await shot('01-tarefas-vazio',1);
t('titulo',(await p.textContent('#pdmViewTitle')).replace(/\s/g,'').toLowerCase().includes('missões'),await p.textContent('#pdmViewTitle'));
// captura rápida
await p.fill('#pdmInboxAdd','Pagar a luz amanhã 9h');await p.keyboard.press('Enter');await wait(100);
let T=await ls('mestre-tasks');t('captura',T.length===1&&T[0].title==='Pagar a luz'&&T[0].time==='09:00'&&T[0].remind===0,T);
t('filtro foi pra proximas',await p.textContent('.pdm-segmented .active').then(x=>x.startsWith('Próximas')));
await p.fill('#pdmInboxAdd','Ligar pro banco hoje');await p.keyboard.press('Enter');await wait(100);
t('foco continua no campo',await p.evaluate(()=>document.activeElement.id==='pdmInboxAdd'));
// marcar tarefa enquanto digita outra
await p.fill('#pdmInboxAdd','rascunho');await p.click('.pdm-view.active .pdm-task .pdm-mission-check');await wait(200);
t('rascunho sobrevive',await p.inputValue('#pdmInboxAdd')==='rascunho');await p.fill('#pdmInboxAdd','');
t('xp da tarefa',(await p.evaluate(()=>PdmGamification.getTotalXP()))===10,await p.evaluate(()=>PdmGamification.getTotalXP()));
await p.click('#pdmToastAction');await wait(100);t('desfazer devolve xp',(await p.evaluate(()=>PdmGamification.getTotalXP()))===0);
// lista
await p.click('.pdm-view.active .pdm-fab');await wait(300);await shot('02-criar');await p.click('#pdmQuestCreateModal >> text=Lista');
await p.fill('#pjTitle','Mercado');await wait(200);await shot('03-form-lista');await p.click('#pdmProjectFormBtn');await wait(300);
for(const i of ['2 leite 1/2 gordo','Pão','Café']){await p.fill('#pdmProjAdd',i);await p.keyboard.press('Enter');await wait(60);}
T=await ls('mestre-tasks');t('lista entra literal',T.some(x=>x.title==='2 leite 1/2 gordo'&&!x.date));
await p.click('.pdm-view.active .pdm-task >> nth=1');await wait(100);T=await ls('mestre-tasks');t('tocar risca o item',T.find(x=>x.title==='Pão').done&&!T.find(x=>x.title==='Pão').xpAwarded);
await shot('04-lista',1);
await p.goBack();await wait(200);t('lista mora em Missões e o voltar cai nas tarefas',await p.isVisible('.pdm-view[data-view=quests] #pdmInboxAdd')&&await p.isVisible('#pdmAgendaPanel'));
{const y=await p.evaluate(()=>{scrollTo(0,500);const y=scrollY;document.querySelector('.pdm-list-tile').click();return y});await wait(200);t('abrir a lista esconde a agenda',!(await p.isVisible('#pdmAgendaPanel')));await p.click('.pdm-modal-back.page');await wait(200);t('fechar volta pro mesmo lugar',Math.abs(await p.evaluate(()=>scrollY)-y)<5);}
// dia à frente na agenda: a aba e a tarefa nova seguem o dia
await p.evaluate(()=>pdmAgendaSelectDay(addDaysISO(todayISO(),3)));await p.fill('#pdmInboxAdd','Levar o carro');await p.keyboard.press('Enter');await wait(100);
t('tarefa entra no dia aberto',await p.evaluate(()=>PdmProjects.listForDay(addDaysISO(todayISO(),3)).map(x=>x.title).join()==='Levar o carro')&&(await p.textContent('#pdmTasksPanel')).includes('Levar o carro'));
await p.evaluate(()=>{pdmAgendaGoToday();PdmProjects.deleteTask(PdmProjects.listForDay(addDaysISO(todayISO(),3))[0].id);pdmRenderAll()});
// Projetos: só o que é de projeto
await p.click('.pdm-dock-btn[data-view=projetos]');await wait(300);t('Projetos sem tarefa solta nem lista',!/Ligar pro banco|Mercado|Listas/.test(await p.textContent('#pdmProjectsRoot')));
await p.click('.pdm-view.active .pdm-fab');await wait(200);t('criar em Projetos',(await p.$$eval('#pdmProjectCreateModal .pdm-quick-create-row',r=>r.map(x=>x.textContent.trim()).join()))==='Projeto,Plano de estudo');await p.evaluate(()=>pdmCloseModal('pdmProjectCreateModal'));
{const r=await p.evaluate(()=>{const q=PdmProjects.createFromPlan({kind:'estudo',title:'E'},PdmProjects.parsePlanText('## Passou (01/01/2020 a 02/01/2020)\n- velha\n## Agora (01/01/2021 a 02/01/2099)\n- atual\n## Depois (01/01/2099 a 02/01/2099)\n- futura')),s=PdmProjects.createProject({kind:'projeto',title:'P'});PdmProjects.createTask({title:'sem data',projectId:s.id});PdmProjects.createTask({title:'com data',projectId:s.id,date:todayISO()});pdmRenderAll();
const out=PdmProjects.listFromProjects().map(x=>x.title).join()+'|'+[...document.querySelectorAll('#pdmProjectsRoot .pdm-task-title')].map(x=>x.textContent).join();PdmProjects.deleteProject(q.id);PdmProjects.deleteProject(s.id);pdmRenderAll();return out});const L='com data,atual,sem data';const M='com data,sem data,atual';t('tarefas dos projetos',r===L+'|'+L||r===M+'|'+M,r);}
// plano PMP
await p.evaluate(()=>pdmOpenProjectForm('estudo'));const target=await p.evaluate(()=>addDaysISO(todayISO(),107));await p.fill('#pjTarget',target);await p.dispatchEvent('#pjTarget','change');await wait(200);await shot('05-form-estudo');
console.log(await p.textContent('#pjPlanHint'));
await p.click('#pdmProjectFormBtn');await wait(400);await shot('06-plano',1);
const P=(await ls('mestre-projects')).find(x=>x.kind==='estudo');t('plano 16 etapas',P&&P.sections.length===16&&P.mocks.length===4&&P.domains.length===3,P&&P.sections.length);
await p.click('.pdm-view.active .pdm-page-tabs >> text=Simulados');await wait(150);
{const ok='#pdmProjectItemModal .pdm-modal-row .pdm-btn',open=()=>p.evaluate(()=>document.getElementById('pdmProjectItemModal').classList.contains('open')),base=()=>p.textContent('.pdm-mock-base'),nota=()=>p.textContent('#bsScore');
await p.click('.pdm-mock-base');t('base começa em 40',await p.inputValue('#bsAllT')==='40');await p.click(ok);t('base vazia não salva',await open());
await p.fill('#bsHitT','41');await p.click(ok);t('acertos demais não salva',await open());await p.fill('#bsHitT','18');t('nota pelo total',await nota()==='Nota: 45%',await nota());await p.click(ok);await wait(150);t('base salva',(await base()).includes('45%')&&(await base()).includes('18 de 40 questões'),await base());
await p.click('.pdm-mock-base');for(const [i,h,a] of [[0,'6','13'],[1,'9','16'],[2,'2','11']]){await p.fill('#bsHit'+i,h);await p.fill('#bsAll'+i,a)}t('áreas somam o total',await p.inputValue('#bsHitT')==='17'&&await p.inputValue('#bsAllT')==='40');t('nota pelos pesos',await nota()==='Nota: 43%',await nota());await shot('06b-form-base');
await p.fill('#bsAll2','');await p.fill('#bsHit2','18');t('área só em porcentagem',await nota()==='Nota: 43%',await nota());await p.fill('#bsHit2','2');await p.fill('#bsAll2','11');await p.click(ok);await wait(150);t('uma linha de base só',await p.evaluate(()=>PdmProjects.listProjects('estudo')[0].mocks.length)===5);await shot('06c-base',1);}await p.click('.pdm-view.active .pdm-mock.next');await wait(200);
await p.fill('#itScore0','60');await p.fill('#itScore1','70');await p.fill('#itScore2','50');await shot('07-form-simulado');await p.click('#pdmProjectItemModal .pdm-btn');await wait(700);await shot('08-metabatida');await wait(1600);await shot('09-simulados',1);
const P2=(await ls('mestre-projects')).find(x=>x.kind==='estudo');t('nota ponderada',await p.evaluate(id=>{const q=PdmProjects.getProject(id);return PdmProjects.mockScore(q,q.mocks[0])},P.id)===62&&(await p.textContent('.pdm-view.active')).includes('+19 pontos desde a linha de base'),await p.evaluate(id=>{const q=PdmProjects.getProject(id);return PdmProjects.mockScore(q,q.mocks[0])},P.id));
await p.click('.pdm-view.active .pdm-page-tabs >> text=Erros');await wait(100);await p.click('text=Guardar erro');await wait(200);await p.fill('#itRule','Avalio o impacto antes de levar ao comitê');await p.fill('#itCue','Chegou um pedido de mudança. E agora?');await shot('10-form-erro');await p.click('#pdmProjectItemModal .pdm-btn');await wait(200);
await p.evaluate(id=>{const q=PdmProjects.getProject(id);PdmProjects.updateItem(id,'errors',q.errors[0].id,{reviewAt:todayISO()});pdmRenderProjects();},P.id);await wait(100);await shot('11-erros',1);
await p.click('text=Mostrar a regra');await wait(100);await shot('12-regra');await p.click('text=Lembrei >> nth=0');await wait(200);
const qa=()=>p.$$eval('.pdm-qa',r=>r.map(x=>[...x.children].slice(0,-1).map(c=>c.textContent)));const QA=['Chegou um pedido de mudança. E agora?','Avalio o impacto antes de levar ao comitê'];
t('pista e regra na lista',JSON.stringify(await qa())===JSON.stringify([QA]),await qa());await p.click('#pdmQuizToggle');t('resposta escondida',JSON.stringify(await qa())===JSON.stringify([[QA[0],'Toque pra ver a resposta']]),await qa());
await p.click('.pdm-qa');t('tocar abre a resposta',JSON.stringify(await qa())===JSON.stringify([QA]),await qa());await p.click('#pdmQuizToggle');await p.click('.pdm-qa');t('à mostra, tocar edita',await p.inputValue('#itCue')===QA[0]);await p.evaluate(()=>pdmCloseModal('pdmProjectItemModal'));
console.log(await p.textContent('#pdmToastMsg'));
// tarefa completa
await p.evaluate(()=>pdmOpenTask(null));await p.fill('#tkTitle','Reunião com o contador');await p.click('text=Amanhã');await p.fill('#tkTime','15:30');await p.selectOption('#tkRemind','30');await p.fill('#tkCheck','Levar recibos');await p.click('[aria-label="Adicionar passo"]');await p.click('#pdmTaskModal >> text=Alta');
t('form preserva ao redesenhar',await p.inputValue('#tkTitle')==='Reunião com o contador'&&await p.inputValue('#tkTime')==='15:30'&&await p.inputValue('#tkRemind')==='30');
await shot('13-form-tarefa');await p.evaluate(()=>{document.querySelector('#pdmTaskModal .pdm-modal').scrollTop=600});await wait(100);await shot('14-form-tarefa2');
await p.click('#pdmTaskModal .pdm-modal-row .pdm-btn');await wait(200);T=await ls('mestre-tasks');t('tarefa completa',T.some(x=>x.title==='Reunião com o contador'&&x.remind===30&&x.checklist.length===1&&x.priority==='alta'));
// home e agenda
await p.click('.pdm-dock-btn[data-view=home]');await wait(600);t('home mostra tarefas',await p.isVisible('#pdmHomeTasksPanel'));await shot('15-home',1);
await p.click('.pdm-dock-btn[data-view=quests]');await wait(600);await p.evaluate(()=>pdmAgendaSelectDay(addDaysISO(todayISO(),1)));await wait(100);await shot('16-agenda',1);t('agenda mostra tarefa',(await p.textContent('#pdmTasksPanel')).includes('contador'));
await p.click('.pdm-dock-btn[data-view=home]');await wait(300);await p.click('#pdmHomeTasksPanel .pdm-head-btn');await wait(300);t('Ver todas leva às tarefas',await p.evaluate(()=>{const r=document.getElementById('pdmTasksPanel').getBoundingClientRect();return r.top>-5&&r.top<innerHeight/2&&pdmAgendaDate()===todayISO()}));
await p.click('.pdm-dock-btn[data-view=projetos]');await wait(600);await shot('17-proj',1);
// colar texto
const res=await p.evaluate(()=>{const pl=PdmProjects.parsePlanText('# X\n@prova 20/06/2027\n@dominio Pessoas | 33\n@simulado S1 | 15/05/2027 | 55\n@rotina 15 | revisar\n## A (30/12 a 03/01)\n- [x] um\n- dois');const q=PdmProjects.createFromPlan({kind:'estudo',title:'X',targetDate:pl.targetDate},pl);const r={q:PdmProjects.getProject(q.id),tasks:PdmProjects.listTasks(q.id)};PdmProjects.deleteProject(q.id);return r});
t('plano colado',res.q.targetDate==='2027-06-20'&&res.q.domains[0].id&&res.q.mocks[0].target===55&&res.tasks.length===2&&res.tasks.filter(x=>x.done).length===1,res);
// excluir direto da edição: some só ele, com as tarefas dele
const ids=await p.evaluate(()=>{const mk=(title)=>PdmProjects.createFromPlan({kind:'estudo',title},PdmProjects.parsePlanText('## A\n- um\n- dois')).id;const r=[mk('Velho'),mk('Novo')];PdmProjects.addError(r[0],{rule:'x',cause:'y'});pdmOpenProject(r[0]);pdmOpenProjectForm('estudo',r[0]);return r});await wait(200);
await p.click('#pdmProjectFormModal .pdm-ghost-danger');await wait(200);const ask=await p.textContent('#pdmConfirmModal');t('confirma dizendo o que apaga',/Velho/.test(ask)&&/2 tarefas e 1 erro do caderno/.test(ask),ask);await shot('18-excluir');
await p.evaluate(()=>pdmCloseModal('pdmConfirmModal'));t('cancelar não apaga',await p.evaluate(id=>!!PdmProjects.getProject(id),ids[0]));await p.click('#pdmProjectFormModal .pdm-ghost-danger');await wait(200);
await p.click('#pdmConfirmBtn');await wait(400);
const after=await p.evaluate(ids=>({p:ids.map(i=>!!PdmProjects.getProject(i)),t:ids.map(i=>PdmProjects.listTasks(i).length),open:document.querySelectorAll('.pdm-modal-bg.open').length,list:!!document.querySelector('.pdm-view.active[data-view=projetos] .pdm-proj-card')}),ids);t('excluiu só o velho e voltou pra lista',JSON.stringify(after)==='{"p":[false,true],"t":[0,2],"open":0,"list":true}',after);await shot('19-apos-excluir');
console.log('ok',ok,'falhas',bad,'erros',errs);await b.close();})().catch(e=>{console.error(e);process.exit(1)});
