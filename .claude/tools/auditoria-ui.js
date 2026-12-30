// Auditoria de usabilidade usada pelo agente `persona-ux`. Mede, em cada uma
// das telas, alvo de toque < 40px, texto < 11px, contraste abaixo do WCAG AA
// e erros de console. Com uma pasta como 2o argumento, salva prints.
//
//   python3 -m http.server 8765 &            (na raiz do projeto)
//   node .claude/tools/auditoria-ui.js dark [pasta]
//
// Limite conhecido: o contraste lê background-color dos ancestrais e não
// enxerga pseudo-elementos nem clip-path. Cabeçalho (.pdm-brand-text), barra
// inferior (.pdm-dock-btn) e checks vazios aparecem como falso positivo:
// confira esses no print.
const { chromium, devices } = require('/opt/node22/lib/node_modules/playwright');
const VIEWS=['home','quests','habits','goals','habilidades','pass','evolution','diet','estatisticas','config','perfil'];
async function boot(browser,{theme='dark',device='Pixel 7',dsf,reduced,seed=true}={}){
  const o={...devices[device],serviceWorkers:'block'}; if(dsf)o.deviceScaleFactor=dsf; if(reduced)o.reducedMotion='reduce';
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
    if(theme==='light')PdmTheme.setMode('light'); pdmRenderAll();
  },theme);
  return {ctx,page,errors};
}
const theme=process.argv[2]||'dark', dir=process.argv[3];
(async()=>{const b=await chromium.launch(); const {page,errors}=await boot(b,{theme});
const imp=await page.evaluate(()=>[...document.styleSheets].flatMap(s=>{try{return [...s.cssRules].filter(r=>r.type===3||r.type===5).map(r=>r.cssText.slice(0,90))}catch(e){return['x']}}));
console.log('@import/@font-face ativos:',imp.length, 'fontes no document.fonts:',await page.evaluate(()=>[...document.fonts].map(f=>f.family+f.weight+':'+f.status).join(', ')));
for(const v of VIEWS){await page.evaluate(v=>{pdmGoto(v);scrollTo(0,0)},v);await page.waitForTimeout(600);
if(dir)await page.screenshot({path:`${dir}/${theme}-${v}.png`});
const r=await page.evaluate(()=>{
 const vis=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};
 const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
 const rgb=x=>{c.clearRect(0,0,1,1);c.fillStyle=x;c.fillRect(0,0,1,1);const d=c.getImageData(0,0,1,1).data;return[d[0],d[1],d[2],d[3]/255]};
 const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
 const bg=e=>{let st=[];for(let n=e;n;n=n.parentElement){const s=getComputedStyle(n);let col=rgb(s.backgroundColor);if(s.backgroundImage.includes('gradient')){const m=s.backgroundImage.match(/rgba?\([^)]+\)/g);if(m){const q=rgb(m[0]);if(q[3]>.9)col=q}}st.push(col);if(col[3]>=1)break}let o=[10,13,24];for(const k of st.reverse())o=o.map((v,i)=>v*(1-k[3])+k[i]*k[3]);return o};
 const root=document.querySelector('#pdmApp'); let small=[],tiny=new Map(),low=new Map();
 root.querySelectorAll('button,[onclick],input,select,summary').forEach(e=>{if(!vis(e)||e.type==='file')return;const r=e.getBoundingClientRect();if(r.height<39.5||r.width<39.5)small.push((e.className||e.id||e.tagName)+' '+Math.round(r.width)+'x'+Math.round(r.height))});
 const w=document.createTreeWalker(root,4);while(w.nextNode()){const t=w.currentNode;if(!t.textContent.trim())continue;const e=t.parentElement;if(!vis(e))continue;const s=getComputedStyle(e),fs=parseFloat(s.fontSize);const k=(e.className||e.parentElement.className||e.tagName)+'';if(fs<11)tiny.set(k+' '+fs,1);
 let op=1;for(let n=e;n;n=n.parentElement)op*=getComputedStyle(n).opacity;const B=bg(e),F=rgb(s.color).slice(0,3).map((v,i)=>v*op+B[i]*(1-op));const a=lum(F),d=lum(B),cr=(Math.max(a,d)+.05)/(Math.min(a,d)+.05);if(cr<(fs>=24||(fs>=18.6&&s.fontWeight>=700)?3:4.5))low.set(k+' '+cr.toFixed(1),1)}
 return{overflow:document.documentElement.scrollWidth-innerWidth,small:[...new Set(small)],tiny:[...tiny.keys()],low:[...low.keys()]}});
console.log('\n#'+v,'overflowX',r.overflow,'\n toque<40:',r.small.join(' | ')||'ok','\n texto<11px:',r.tiny.join(' | ')||'ok','\n contraste:',r.low.join(' | ')||'ok');}
console.log('erros',errors);await b.close()})();
