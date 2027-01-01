// Nuvem falsa (no Node, dividida entre os aparelhos) e aparelhos simulados.
const fs=require('fs');const {chromium,devices}=require('/opt/node22/lib/node_modules/playwright');
const FAKE=fs.readFileSync(__dirname+'/fakefb.js','utf8');
class Cloud{constructor(){this.m=new Map();this.v=0;this.writes=0}
 get(p){const d=this.m.get(p);return d?JSON.parse(JSON.stringify(d)):null}
 list(p){return [...this.m].filter(([k])=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/')).map(([k,d])=>[k.split('/').pop(),d]).sort((a,b)=>a[0]<b[0]?-1:1)}
 commit({ops,reads}){for(const p in(reads||{})){const d=this.m.get(p);if((d?d.v:0)!==reads[p])return 'aborted'}
  for(const [o,p,d] of ops)if(o==='set'&&Buffer.byteLength(JSON.stringify(d))>1048576)return 'invalid-argument';
  for(const [o,p,d] of ops){if(o==='set')this.m.set(p,{d,v:++this.v});else this.m.delete(p);this.writes++}return 'ok'}
 handler(op,a){return this[op](a)}
}
async function device(b,cloud,{signed=true,first=true}={}){const ctx=await b.newContext({...devices['Pixel 7'],serviceWorkers:'block'});await ctx.exposeFunction('__srv',(o,a)=>cloud.handler(o,a));
 await ctx.addInitScript(({s,f})=>{if(!localStorage.getItem('__init')){localStorage.setItem('__init','1');localStorage.setItem('mestre-onboarding',JSON.stringify({completed:true,skipped:false,currentStep:6,draft:{}}));if(s)localStorage.setItem('__signed','1');if(f)localStorage.setItem('mestre-sync-first-done','1')}window.__online=localStorage.getItem('__off')!=='1';window.__lat=Number(localStorage.getItem('__latv')||5)},{s:signed,f:first});
 await ctx.addInitScript(FAKE);
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const d={ctx,page,errors,async open(){await page.goto('http://localhost:8765/index.html');await page.waitForFunction(()=>pdmApp.style.display==='block',null,{timeout:20000});await page.waitForTimeout(250)},
  net:(on)=>page.evaluate(on=>{window.__online=on;localStorage.setItem('__off',on?'0':'1');window.dispatchEvent(new Event(on?'online':'offline'))},on),ev:(f,a)=>page.evaluate(f,a),wait:(ms)=>page.waitForTimeout(ms*(Number(process.env.ESPERA)||1))};return d}
let fails=0;const eq=(l,a,e)=>{const ok=JSON.stringify(a)===JSON.stringify(e);if(!ok)fails++;console.log((ok?'OK    ':'FALHA ')+l+(ok?'':' -> '+JSON.stringify(a)+' esperado '+JSON.stringify(e)))};
module.exports={chromium,Cloud,device,eq,fails:()=>fails};
