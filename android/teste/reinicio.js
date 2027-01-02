// O papel de parede atrapalha o celular a ligar? Reinicia várias vezes com e sem ele.
// node android/teste/reinicio.js
const { spawnSync, execSync } = require('child_process'), fs = require('fs');
const PKG = 'io.github.liperios91.heroi';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...a) => { const r = spawnSync('adb', a, { encoding: 'utf8', timeout: 60000, maxBuffer: 1 << 28 }); return (r.stdout || '') + (r.stderr || ''); };
const sh = (c) => adb('shell', c);
const nodes = () => { sh('uiautomator dump /sdcard/u.xml'); return [...sh('cat /sdcard/u.xml').matchAll(/<node [^>]*>/g)].map(([n]) => { const g = (k) => (n.match(new RegExp(' ' + k + '="([^"]*)"')) || [])[1] || ''; const b = (g('bounds').match(/\d+/g) || []).map(Number); return { text: g('text') || g('content-desc'), x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 }; }); };
const find = (re) => nodes().find((n) => re.test(n.text));
const tap = async (re, ms = 8000) => { const end = Date.now() + ms; for (;;) { const n = find(re); if (n) { sh(`input tap ${Math.round(n.x)} ${Math.round(n.y)}`); return true; } if (Date.now() > end) return false; await sleep(700); } };
let bad = 0;
async function boot(name) {
  adb('reboot'); await sleep(4000); adb('wait-for-device');
  const t0 = Date.now(); while (sh('getprop sys.boot_completed').trim() !== '1' && Date.now() - t0 < 150000) await sleep(700);
  const t1 = Date.now(); let home = 0, asked = false;
  while (Date.now() - t1 < 60000 && !home) { const all = nodes(); const say = all.find((n) => /isn't responding/.test(n.text)); if (say) { asked = say.text; const w = all.find((n) => n.text === 'Wait'); if (w) sh(`input tap ${Math.round(w.x)} ${Math.round(w.y)}`); } if (all.some((n) => /^(Gmail|Phone|YouTube)$/.test(n.text))) home = Date.now() - t1; else await sleep(1000); }
  const anr = sh('dumpsys activity lastanr'), stuck = !/no ANR has occurred/i.test(anr);
  console.log(name, '| ligou em', t1 - t0, 'ms | tela inicial', home || 'não apareceu', '|', stuck ? 'TRAVOU ' + (anr.match(/ANR in[^\n]*/) || [''])[0] : 'sem travar', asked ? '(aviso: ' + asked + ')' : '');
  if (stuck && !boot.shown) { boot.shown = true; const tr = sh('dumpsys activity lastanr-traces'); const i = tr.search(/Cmd line: com\.android\.systemui/); console.log(anr.split('\n').slice(0, 24).join('\n')); console.log(tr.slice(i < 0 ? 0 : i).split('\n').filter((l) => /^"main"|^ {2}(at|native|-)|Cmd line|^"Wall|^"Render/.test(l)).slice(0, 70).join('\n')); const j = tr.search(/Cmd line: io\.github\.liperios91/); if (j >= 0) console.log('--- nosso app\n' + tr.slice(j).split('\n').slice(0, 260).filter((l) => /^"|^ {2}at/.test(l)).slice(0, 60).join('\n')); }
  const r = spawnSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }); fs.writeFileSync('/tmp/s.png', r.stdout); try { execSync(`python3 -c "from PIL import Image;i=Image.open('/tmp/s.png').convert('RGB');i.resize((360,i.height*360//i.width)).save('/tmp/prints/${name.replace(/\W+/g, '-')}.webp',quality=70)"`); } catch (e) { /* só print */ }
  sh('wm dismiss-keyguard'); return stuck || !home;
}
(async () => {
  fs.mkdirSync('/tmp/prints', { recursive: true }); try { execSync('python3 -c "import PIL" 2>/dev/null || pip install -q --break-system-packages pillow'); } catch (e) { /* sem prints */ }
  sh('wm dismiss-keyguard; input keyevent 82; svc power stayon true');
  for (let i = 1; i <= 4; i++) await boot(i + ' sem app');
  adb('install', '-r', 'android/app/build/outputs/apk/debug/app-debug.apk');
  for (let i = 1; i <= 2; i++) await boot(i + ' app sem papel');
  sh(`am start -a android.service.wallpaper.CHANGE_LIVE_WALLPAPER --ecn android.service.wallpaper.extra.LIVE_WALLPAPER_COMPONENT ${PKG}/.HeroWallpaper`); await sleep(5000);
  for (let i = 0; i < 3 && !(await tap(/^Set wallpaper$/, 5000)); i++) { const z = sh('wm size').match(/(\d+)x(\d+)/); sh(`input tap ${z[1] / 2} ${Math.round(z[2] * 0.937)}`); await sleep(1500); if (find(/^Home screen/)) break; } await sleep(1500); await tap(/^Home screen and lock screen$|^Home and lock screen/); await sleep(3000); sh('input keyevent HOME'); await sleep(1500);
  console.log('papel em uso:', sh('dumpsys wallpaper').includes('HeroWallpaper'));
  for (let i = 1; i <= 4; i++) if (await boot(i + ' com papel')) bad++;
  console.log('travadas com o papel:', bad, 'de 4'); process.exit(bad ? 1 : 0);
})();
