// Ferramentas comuns aos testes no celular emulado.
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
  const a = all[0]; console.log((a.match(/Subject:[^\n]*/) || [''])[0]);
  // Tela, parte gráfica do Android e parte gráfica da página: uma espera a outra.
  a.split(/\n(?=")/).filter((x) => /^"(main|RenderThread|VizWebView|Chrome_InProcGp|CrGpuMain|Gpu|heroi)/.test(x) || (/hwui|GLES|EGL|goldfish|vulkan|gfxstream/i.test(x) && !/Binder/.test(x.slice(0, 40)))).slice(0, 8).forEach((x) => console.log(x.split('\n').filter((l) => /^"|#\d|^ {2}(at|-)/.test(l)).slice(0, 26).map((l) => l.replace(/\(BuildId[^)]*\)/, '').slice(0, 190)).join('\n')));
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

module.exports = { API, PKG, OUT, t, sleep, adb, sh, until, shot, nodes, find, tap, front, notes, frozen, attach, js, ready, kill, start, fs, execSync, spawnSync, score: () => [ok, bad] };
