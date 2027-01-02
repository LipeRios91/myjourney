// O outro lado da ponte do APK (js/native.js), de mentira. Entra com addInitScript.
const ANDROID=()=>{delete window.Notification;window.__msgs=[];window.__info={type:'info',version:'1.1',alarm:true,fullscreen:false,notifications:false,exact:true,battery:false,widgets:0,wallpaper:false,xiaomi:true};window.__login={idToken:'token-falso'};window.__save={ok:true};
 const say=m=>setTimeout(()=>HeroiNative.onmessage({data:JSON.stringify(m)}),10);window.__say=say;
 window.HeroiNative={onmessage:null,postMessage(s){const m=JSON.parse(s);__msgs.push(m);if(m.type==='hello')say(__info);if(m.type==='notifications'){__info.notifications=!window.__deny;say(__info)}if(m.type==='login')say(Object.assign({type:'login'},__login));if(m.type==='save')say(Object.assign({type:'saved'},__save))}}};
module.exports=ANDROID;
