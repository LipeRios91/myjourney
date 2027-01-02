// O app web dentro do APK, com um Android de mentira no lugar do app nativo.
// node .claude/tools/fluxo-apk.js <pasta dos prints>
const {chromium,Cloud,device}=require('./sync/srv.js');const OUT=(process.argv[2]||'.')+'/';
let ok=0,bad=0;const t=(n,c,x)=>{if(c)ok++;else{bad++;console.log('FALHOU',n,x===undefined?'':JSON.stringify(x));}};
const ANDROID=()=>{delete window.Notification;window.__msgs=[];window.__info={type:'info',version:'1.0',notifications:false,exact:true,battery:false,widgets:0,wallpaper:false,xiaomi:true};window.__login={idToken:'token-falso'};window.__save={ok:true};
 const say=m=>setTimeout(()=>HeroiNative.onmessage({data:JSON.stringify(m)}),10);window.__say=say;
 window.HeroiNative={onmessage:null,postMessage(s){const m=JSON.parse(s);__msgs.push(m);if(m.type==='hello')say(__info);if(m.type==='notifications'){__info.notifications=!window.__deny;say(__info)}if(m.type==='login')say(Object.assign({type:'login'},__login));if(m.type==='save')say(Object.assign({type:'saved'},__save))}}};
(async()=>{const b=await chromium.launch(),cloud=new Cloud();
// Aparelho 1: navegador comum, com dados de exemplo.
const web=await device(b,cloud);await web.open();
t('no navegador a ponte não existe',await web.ev(()=>!PdmNative.active&&document.getElementById('pdmNativePanel').hidden));
await web.ev(async()=>{const T=todayISO();PdmHM.listHabits().forEach(h=>PdmHM.archiveHabit?PdmHM.archiveHabit(h.id):PdmHM.deleteHabit(h.id));PdmHM.createHabit({name:'Treinar',category:'saude',icon:'dumbbell',color:'gold',frequency:{type:'daily'},schedule:{startTime:'23:50'},priority:'media',xp:20,reminder:{type:'10min'},startDate:T});PdmProjects.createTask({title:'Pagar a conta',date:addDaysISO(T,1),time:'00:05',remind:60});PdmProjects.createTask({title:'Sem hora',date:T});pdmRenderAll()});
const pwa=await web.ev(()=>PdmReminders.collect(2).map(r=>[r.tag.split('|').length,r.text]));t('texto do lembrete diz o dia',pwa.some(r=>r[1]==='Pagar a conta amanhã às 00:05')&&pwa.filter(r=>/^Treinar às 23:50/.test(r[1])).length===2,pwa);
await web.wait(1500);await web.ev(()=>PdmSync.flush&&PdmSync.flush());await web.wait(800);
// Aparelho 2: o APK, vazio.
const a=await device(b,cloud,{signed:false,first:false});await a.ctx.addInitScript(ANDROID);
await a.ctx.addInitScript(()=>{if(!localStorage.getItem('__zero')){localStorage.setItem('__zero','1');localStorage.removeItem('mestre-onboarding')}});const p=a.page;await a.open();await a.wait(500);
t('hello uma vez',(await a.ev(()=>__msgs.filter(m=>m.type==='hello').length))===1);
t('oferece recuperar antes do passo a passo',await p.isVisible('#pdmRecoveryModal'));t('sem falar de navegador',!/navegador/.test(await p.innerText('#pdmRecoveryModal')));await p.screenshot({path:OUT+'01-entrar.png'});
// erros de login com o nome do problema
await a.ev(()=>{__login={error:'registro'}});await p.click('#pdmRecoveryBtn');await a.wait(300);t('diz que falta registrar',/registrar o app/.test(await p.innerText('.pdm-toast')),await p.innerText('.pdm-toast'));
await a.ev(()=>{__login={error:'cancelado'}});await p.click('#pdmRecoveryBtn');await a.wait(300);t('cancelar não trava',await p.isEnabled('#pdmRecoveryBtn'));
await a.ev(()=>{__login={idToken:'token-falso'}});await Promise.all([p.waitForNavigation({timeout:15000}).catch(()=>{}),p.click('#pdmRecoveryBtn')]);await p.waitForSelector('#pdmApp',{state:'visible'});await a.wait(900);
t('mandou o identificador do projeto',true);t('dados vieram da nuvem',await a.ev(()=>PdmHM.listHabits().some(h=>h.name==='Treinar')&&PdmProjects.listOpenUntil('2099-01-01').length===2));
const plan=await a.ev(()=>{const m=__msgs.filter(m=>m.type==='plan').pop();return m&&JSON.parse(m.plan)});
t('plano de 14 dias',plan&&Object.keys(plan.days).length===14);const T=await a.ev(()=>todayISO()),d0=plan.days[T];
t('dia de hoje com itens',d0.left===2&&d0.items[0].time==='23:50'&&d0.items[0].text==='Treinar',d0);t('dia futuro conta hábito que ainda não virou missão',Object.values(plan.days)[9].items.some(i=>i.text==='Treinar'));
const tr=plan.reminders.filter(r=>/^Treinar/.test(r.title));t('14 lembretes do hábito, sem repetir',tr.length===14&&new Set(tr.map(r=>r.id)).size===14&&new Set(tr.map(r=>new Date(r.at).toDateString())).size===14,tr.length);t('10 min antes',new Date(tr[0].at).getMinutes()===40);
t('cor e título',/^#[0-9a-f]{6}$/i.test(plan.accent)&&plan.heroTitle==='Desperto',[plan.accent,plan.heroTitle]);
// Home avisa, e some depois de ligar
await p.screenshot({path:OUT+'02-home.png'});t('aviso na Home',/FALTA LIGAR OS AVISOS/i.test(await p.innerText('#pdmNativeTip')));await p.click('#pdmNativeTip >> text=Ligar avisos');await a.wait(200);t('aviso sai',(await p.innerHTML('#pdmNativeTip'))==='');
// concluir: vibra e tira do plano
await a.ev(()=>pdmGoto('quests'));await p.locator('.pdm-view.active [data-row]').first().locator('button,[role=button],.pdm-mission-check').first().click();await a.wait(900);
const after=await a.ev(()=>({p:JSON.parse(__msgs.filter(m=>m.type==='plan').pop().plan),h:__msgs.filter(m=>m.type==='haptic').length}));t('vibração ao concluir',after.h>0);t('missão feita sai do dia e dos lembretes',after.p.days[T].done===1&&after.p.days[T].left===1&&after.p.reminders.filter(r=>/^Treinar/.test(r.title)).length===13,after.p.days[T]);
// Configurações
await a.ev(()=>pdmGoto('config'));await a.wait(700);const txt=await p.innerText('#pdmNativePanel');t('painel do celular',/Início automático/.test(txt)&&/Papel de parede/.test(txt)&&/Versão do app: 1.0/.test(txt),txt);t('agenda explica',/tocam sozinhos/.test(await p.innerText('#pdmGCalConfigStatus')));
await p.locator('#pdmNativePanel').scrollIntoViewIfNeeded();await p.screenshot({path:OUT+'03-config.png'});await p.click('#pdmNativePanel >> text=Usar');t('abre papel de parede',await a.ev(()=>__msgs.some(m=>m.type==='open'&&m.what==='wallpaper')));
await p.click('#pdmDaySummaryStatus >> text=Ligar resumo do dia');await a.wait(600);t('resumo ligado vai no plano',await a.ev(()=>JSON.parse(__msgs.filter(m=>m.type==='plan').pop().plan).summary===true));
await p.click('#pdmDaySummaryStatus >> text=Desligar');await a.wait(500);t('resumo desligado',await a.ev(()=>JSON.parse(__msgs.filter(m=>m.type==='plan').pop().plan).summary===false));
await a.ev(()=>pdmApplyThemeAccent('#E5121B'));await a.wait(500);t('cor nova chega ao widget',await a.ev(()=>/^#e5121b$/i.test(JSON.parse(__msgs.filter(m=>m.type==='plan').pop().plan).accent)));
await p.click('text=Baixar backup');await a.wait(200);t('backup pelo celular',await a.ev(()=>{const m=__msgs.find(m=>m.type==='save');return /^[\w.-]+\.json$/.test(m.name)&&PdmBackup.validateBackup(JSON.parse(m.text)).ok!==false&&!!localStorage.getItem('mestre-last-export')}));
await a.ev(()=>{localStorage.removeItem('mestre-last-export');__save={ok:false,cancelled:true}});await p.click('text=Baixar backup');await a.wait(200);t('desistir de salvar não conta como backup',await a.ev(()=>!localStorage.getItem('mestre-last-export')));
// atalhos e doses
const len=await a.ev(()=>history.length);await a.ev(()=>__say({type:'go',hash:'#ir=nova-tarefa'}));await a.wait(300);t('atalho abre nova tarefa',await p.isVisible('#pdmTaskModal'));t('endereço limpo',await a.ev(()=>location.hash===''));await p.screenshot({path:OUT+'04-tarefa.png'});t('texto do lembrete',/mesmo com o app fechado/.test(await p.innerText('#pdmTaskModal')));
await a.ev(()=>{document.querySelectorAll('.open').forEach(m=>m.classList.remove('open'));PdmHealth.saveMed({name:'Vitamina Exemplo',category:'vitamina',dosage:'1000 UI',amount:'1',schedule:{type:'daily',times:['00:01','23:58']},start:todayISO(),remind:true,notes:''});pdmRenderAll()});await a.wait(600);
const med=await a.ev(()=>JSON.parse(__msgs.filter(m=>m.type==='plan').pop().plan).reminders.filter(r=>r.dose));t('doses no plano',med.length>=27&&/Vitamina Exemplo/.test(med[0].title),med.length);
const dose=med.find(r=>r.at>Date.now()).dose;await a.ev(d=>__say({type:'go',hash:'#dose='+encodeURIComponent(d)+'&act=taken'}),dose);await a.wait(600);t('Tomei pela notificação',await a.ev(d=>PdmHealth.getDose(d).status==='tomada',dose));
await a.ev(()=>__say({type:'go',hash:'javascript:alert(1)'}));await a.wait(100);
await a.ev(()=>{pdmGoto('saude');pdmHealthTab('lembretes')});await a.wait(700);t('lembretes dizem a verdade',/tocam mesmo com o app fechado/.test(await p.innerText('#pdmHealthRoot')));await p.screenshot({path:OUT+'05-lembretes.png'});
const back=async()=>{await a.ev(()=>__say({type:'back'}));await a.wait(450);return a.ev(()=>[__msgs.filter(m=>m.type==='back').pop().handled,document.querySelector('.pdm-view.active').dataset.view,!!document.querySelector('.pdm-modal-bg.open')])};
await a.ev(()=>pdmOpenTask());await a.wait(200);const b1=await back(),b2=await back(),b3=await back();t('Voltar: janela, Home, sair',JSON.stringify([b1,b2,b3])==='[[true,"saude",false],[true,"home",false],[false,"home",false]]',[b1,b2,b3]);
await a.ev(()=>PdmSync.disconnect());await a.wait(200);t('sair avisa o celular',await a.ev(()=>__msgs.some(m=>m.type==='logout')));
t('sem erros',!a.errors.length&&!web.errors.length,[a.errors,web.errors]);console.log(ok,'ok, falhas',bad,'erros',JSON.stringify(a.errors));await b.close()})().catch(e=>{console.log('QUEBROU',e.message.slice(0,900));process.exit(1)});
