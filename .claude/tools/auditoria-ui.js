// Auditoria de usabilidade usada pelo agente `persona-ux`. Mede, em cada uma
// das telas, alvo de toque < 40px, texto < 11,5px, contraste abaixo do WCAG AA
// e erros de console. Com uma pasta como 2o argumento, salva prints.
//
//   python3 -m http.server 8765 &            (na raiz do projeto)
//   node .claude/tools/auditoria-ui.js dark [pasta] [320x568]
//
// Além das telas do menu, abre as páginas internas (plano, simulados, erros,
// lista, treino em andamento, exercício) e o próprio menu.
//
// Limite conhecido: o contraste lê o fundo dos ancestrais e das camadas em
// ::before/::after com z-index negativo, mas não enxerga clip-path. A frase do
// cabeçalho (.pdm-brand-text), que fica sobre a placa de cor da página, e os
// checks vazios (o ✓ é transparente de propósito) aparecem como falso
// positivo: confira esses no print.
const { chromium, devices } = require('/opt/node22/lib/node_modules/playwright');
const VIEWS=['home','quests','habits','goals','habilidades','pass','diet','treinos','saude','projetos','estatisticas','config','perfil'];
// Páginas dentro de uma tela: não têm botão no menu, então cada uma se abre à mão.
const PAGES=[['menu',()=>{pdmGoto('home');pdmToggleMenu()}],
  ['plano',()=>pdmOpenProject(PdmProjects.listProjects('estudo')[0].id)],
  ['simulados',()=>{pdmOpenProject(PdmProjects.listProjects('estudo')[0].id);pdmStudyTab('simulados')}],
  ['base-form',()=>{pdmOpenBaselineForm(PdmProjects.listProjects('estudo')[0].id);bsHitT.value='18';pdmBaselineChanged()}], ['base',()=>{pdmSubmitProjectItem()}],
  ['erros',()=>{const p=PdmProjects.listProjects('estudo')[0];PdmProjects.updateItem(p.id,'errors',p.errors[0].id,{reviewAt:todayISO(),cue:'Chegou um pedido de mudança. E agora?'});pdmOpenProject(p.id);pdmStudyTab('erros');pdmRevealError(p.errors[0].id)}],
  ['erros-perguntas',()=>pdmToggleQuiz()],
  ['lista',()=>{const l=PdmProjects.listProjects('lista')[0];PdmProjects.listTasks(l.id).forEach(t=>{if(!t.done)PdmProjects.toggleTask(t.id)});pdmOpenProject(l.id)}],
  ['exercicio',()=>pdmOpenExercise('Supino reto')],
  ['sessao',()=>{pdmStartWorkout(PdmWorkouts.listWorkouts()[0].id);const s=PdmWorkouts.getActive(),e=s.exercises[0];e.sets.forEach((x,i)=>PdmWorkouts.setDone(s.id,e.id,i,true));pdmRenderWorkouts()}],
  ['abdomen',()=>{pdmGoto('diet');pdmBodyMetric('cm')}], ['medidas-form',()=>pdmOpenBodyForm()], ['medidas-fim',()=>{pdmCloseModal('pdmBodyModal');pdmBodyMetric('kg')}],
  ['saude-geral',()=>{pdmGoto('saude');pdmHealthTab('geral')}],
  ['saude-exames',()=>pdmHealthTab('exames')], ['saude-indicadores',()=>pdmHealthTab('indicadores')], ['saude-remedios',()=>pdmHealthTab('remedios')], ['saude-lembretes',()=>pdmHealthTab('lembretes')],
  ['saude-exame',()=>pdmOpenExam(PdmHealth.listExams()[0].id)], ['saude-indicador',()=>pdmOpenIndicator('glicose|mg/dl')], ['saude-remedio',()=>pdmOpenMed(PdmHealth.listMeds()[0].id)],
  ['saude-form-exame',()=>{pdmOpenExamForm(PdmHealth.listExams()[0].id);pdmExamOpenRow(0)}], ['saude-form-remedio',()=>{pdmCancelExam();pdmOpenMedForm();pdmMedType('weekly')}], ['saude-dose',()=>{pdmCloseModal('pdmMedModal');pdmOpenDose(PdmHealth.dosesOn(todayISO())[0].id)}],
  ['saude-ler',()=>{pdmCloseModal('pdmDoseModal');pdmOpenExamImport()}], ['saude-fim',()=>{pdmCancelExam();pdmGoto('home')}],
  ['treino-aberto',()=>pdmGoto('treinos')]];
async function boot(browser,{theme='dark',device='Pixel 7',dsf,reduced,seed=true,size}={}){
  const o={...devices[device],serviceWorkers:'block'}; if(size)o.viewport=size; if(dsf)o.deviceScaleFactor=dsf; if(reduced)o.reducedMotion='reduce';
  const ctx=await browser.newContext(o); const page=await ctx.newPage(); const errors=[];
  page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  page.on('console',m=>{if(m.type()==='error'&&!/ERR_|Failed to load/.test(m.text()))errors.push('console: '+m.text())});
  await page.route(/gstatic|googleapis|openfoodfacts/,r=>r.abort());
  if(seed) await page.addInitScript(()=>{ if(!localStorage.getItem('mestre-onboarding')) localStorage.setItem('mestre-onboarding',JSON.stringify({completed:true,skipped:false,currentStep:6,draft:{}})); });
  await page.goto('http://localhost:8765/index.html'); await page.waitForTimeout(900);
  if(seed) await page.evaluate(async(theme)=>{
    document.querySelectorAll('.pdm-modal-bg.open').forEach(e=>e.classList.remove('open'));
    const g=PdmGoals.createGoal({name:'Correr 10 km',description:'Terminar uma prova de 10 km',category:'saude',status:'em_andamento',hasNumericGoal:true,initialValue:0,targetValue:10,unit:'km'});
    PdmHM.createHabit({name:'Treino de corrida',category:'saude',frequency:{type:'daily'},goalId:g.id,xp:25,time:'07:00',priority:'alta',icon:'dumbbell',color:'#4FA890'});
    PdmHM.createHabit({name:'Ler 20 páginas antes de dormir',category:'hobbies',frequency:{type:'daily'},xp:15,icon:'book',color:'#D98A4A'});
    const ms=PdmHM.listMissionsForDate(todayISO()); PdmHM.completeMission(ms[0].id); if(ms[1])PdmHM.completeMission(ms[1].id);
    PdmDiet.addEntry({mealType:'cafe',name:'Pão com manteiga',grams:80,kcal:336,protein:4.8,carbs:33,fat:19});
    PdmDiet.addEntry({mealType:'almoco',name:'Arroz com feijão',grams:300,kcal:306,protein:10.8,carbs:62,fat:1.2});
    PdmDiet.setGoals({kcal:2200,protein:140,carbs:220,fat:70});
    PdmProjects.createTask({title:'Pagar a conta de luz',date:addDaysISO(todayISO(),-1),priority:'alta'});
    PdmProjects.createTask({title:'Reunião com o contador',date:todayISO(),time:'23:30',remind:30,checklist:[{id:'a',text:'Levar recibos',done:false}]});
    const lista=PdmProjects.createProject({kind:'lista',title:'Mercado',icon:'cart',color:'teal'}); ['Leite','Pão','Café'].forEach(title=>PdmProjects.createTask({title,projectId:lista.id}));
    const alvo=addDaysISO(todayISO(),90),plano=PdmStudyPlans.TEMPLATES[0];
    const est=PdmProjects.createFromPlan({kind:'estudo',title:'Plano PMP',targetDate:alvo,color:'blue',icon:'book'},PdmStudyPlans.schedule(plano,PdmStudyPlans.idealStart(plano,alvo),alvo));
    PdmProjects.updateItem(est.id,'mocks',est.mocks[0].id,{scores:{dom_pessoas:60,dom_processos:70,dom_negocios:50}});
    PdmProjects.addError(est.id,{rule:'Avalio o impacto antes de levar ao comitê',cue:'Chegou um pedido de mudança. E agora?',domain:'dom_processos',cause:PdmProjects.ERROR_CAUSES[0]});
    PdmWorkouts.addPreset('abc'); const ficha=PdmWorkouts.listWorkouts()[0];
    for(let i=6;i>0;i--){const s=PdmWorkouts.startSession(ficha.id,addDaysISO(todayISO(),-i*6)); s.exercises.forEach(e=>e.sets.forEach(x=>{if(e.type==='carga'){x.kg=65-i*2.5;x.reps=10}x.done=true})); PdmWorkouts.finishSession(s.id,52);}
    const res=(name,value,unit,ref)=>Object.assign({name,value,unit,ref},PdmHealth.parseRef(ref));
    [[200,'88'],[20,'108']].forEach(([d,v])=>PdmHealth.saveExam({date:addDaysISO(todayISO(),-d),lab:'Laboratório Exemplo',results:[res('Glicose',v,'mg/dL','70 a 99 mg/dL'),res('HIV 1 e 2','Não reagente','','Não reagente')]}));
    PdmHealth.saveMed({name:'Vitamina D',category:'vitamina',dose:'2.000 UI',amount:'1 cápsula',remind:true,start:todayISO(),end:addDaysISO(todayISO(),2),schedule:{type:'daily',times:['00:00','23:59']}});
    if(theme==='light')PdmTheme.setMode('light'); pdmRenderAll();
  },theme);
  return {ctx,page,errors};
}
const theme=process.argv[2]||'dark', dir=process.argv[3], [w,h]=(process.argv[4]||'').split('x').map(Number);
(async()=>{const b=await chromium.launch(); const {page,errors}=await boot(b,{theme,size:w?{width:w,height:h}:null});
const imp=await page.evaluate(()=>[...document.styleSheets].flatMap(s=>{try{return [...s.cssRules].filter(r=>r.type===3||r.type===5).map(r=>r.cssText.slice(0,90))}catch(e){return['x']}}));
console.log('@import/@font-face ativos:',imp.length, 'fontes no document.fonts:',await page.evaluate(()=>[...document.fonts].map(f=>f.family+f.weight+':'+f.status).join(', ')));
for(const [v,open] of VIEWS.map(v=>[v,null]).concat(PAGES)){if(open)await page.evaluate(open);else await page.evaluate(v=>{pdmGoto(v);scrollTo(0,0)},v);await page.waitForTimeout(600);
if(dir)await page.screenshot({path:`${dir}/${theme}-${v}.png`});
const r=await page.evaluate(()=>{
 const vis=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};
 const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
 const rgb=x=>{c.clearRect(0,0,1,1);c.fillStyle=x;c.fillRect(0,0,1,1);const d=c.getImageData(0,0,1,1).data;return[d[0],d[1],d[2],d[3]/255]};
 const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
 const bg=e=>{let st=[];for(let n=e;n;n=n.parentElement){const s=getComputedStyle(n);const layer=['::after','::before'].map(p=>getComputedStyle(n,p)).find(q=>q.content!=='none'&&+q.zIndex<0&&parseFloat(q.width)>n.offsetWidth*.6&&rgb(q.backgroundColor)[3]>=1);if(layer){st.push(rgb(layer.backgroundColor));break}let col=rgb(s.backgroundColor);if(s.backgroundImage.includes('gradient')&&s.backgroundRepeat!=='no-repeat'){const m=s.backgroundImage.match(/rgba?\([^)]+\)/g);if(m){const q=rgb(m[0]);if(q[3]>.9)col=q}}st.push(col);if(col[3]>=1)break}let o=[10,13,24];for(const k of st.reverse())o=o.map((v,i)=>v*(1-k[3])+k[i]*k[3]);return o};
 const root=document.querySelector('.pdm-modal-bg.open .pdm-modal')||document.querySelector('#pdmApp'); let small=[],tiny=new Map(),low=new Map();
 root.querySelectorAll('button,[onclick],input,select,summary').forEach(e=>{if(!vis(e)||e.type==='file')return;const r=e.getBoundingClientRect();if(r.height<39.5||r.width<39.5)small.push((e.className||e.id||e.tagName)+' '+Math.round(r.width)+'x'+Math.round(r.height))});
 const w=document.createTreeWalker(root,4);while(w.nextNode()){const t=w.currentNode;if(!t.textContent.trim())continue;const e=t.parentElement;if(!vis(e))continue;const s=getComputedStyle(e),fs=parseFloat(s.fontSize);const k=(e.className||e.parentElement.className||e.tagName)+'';if(fs<11.5)tiny.set(k+' '+fs,1);
 let op=1;for(let n=e;n;n=n.parentElement)op*=getComputedStyle(n).opacity;const B=bg(e),F=rgb(s.color).slice(0,3).map((v,i)=>v*op+B[i]*(1-op));const a=lum(F),d=lum(B),cr=(Math.max(a,d)+.05)/(Math.min(a,d)+.05);if(cr<(fs>=24||(fs>=18.6&&s.fontWeight>=700)?3:4.5))low.set(k+' '+cr.toFixed(1),1)}
 return{overflow:document.documentElement.scrollWidth-innerWidth,small:[...new Set(small)],tiny:[...tiny.keys()],low:[...low.keys()]}});
console.log('\n#'+v,'overflowX',r.overflow,'\n toque<40:',r.small.join(' | ')||'ok','\n texto<11,5px:',r.tiny.join(' | ')||'ok','\n contraste:',r.low.join(' | ')||'ok');}
console.log('erros',errors);await b.close()})();
