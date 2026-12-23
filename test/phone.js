// Opens the page as an iPhone would see it (in Edge, with a stand-in share sheet) and, separately, as an older phone without light-dark().
// Usage: node phone.js WORK_FOLDER picture
const { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const [, , work, picture] = process.argv, pause = ms => new Promise(r => setTimeout(r, ms));
const profile = path.join(work, 'profile'), got = path.join(work, 'downloads'), built = path.join(__dirname, '../docs/index.html');
fs.mkdirSync(got, { recursive: true }); fs.rmSync(path.join(profile, 'DevToolsActivePort'), { force: true });
const old = path.join(work, 'old.html'); fs.writeFileSync(old, fs.readFileSync(built, 'utf8').replaceAll('light-dark(', 'not-known('));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
(async () => {
  const f = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(f); i++) await pause(100);
  await pause(200);
  const tab = (await (await fetch(`http://127.0.0.1:${fs.readFileSync(f, 'utf8').split('\n')[0]}/json`)).json()).find(t => t.type === 'page');
  const ws = new WebSocket(tab.webSocketDebuggerUrl), wait = new Map(), log = []; let n = 0;
  await new Promise(r => ws.onopen = r);
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { wait.get(m.id)(m.result || m); wait.delete(m.id); } else if (/exceptionThrown/.test(m.method)) log.push(JSON.stringify(m.params).slice(0, 300)); };
  const send = (method, params = {}) => new Promise(r => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async expression => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })).result?.value;
  const shot = async name => fs.writeFileSync(path.join(work, name), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  const until = async test => { const t = Date.now(); while (Date.now() - t < 20000) { if (await js(test)) return 'yes'; await pause(100); } return 'NEVER'; };
  const open = async p => { await send('Page.navigate', { url: 'file:///' + path.resolve(p).replace(/\\/g, '/') }); return until('document.querySelectorAll("section img").length === 3'); };
  for (const d of ['Page', 'Runtime', 'DOM']) await send(d + '.enable');
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: got });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1', platform: 'iPhone' });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.shared=[];navigator.canShare=d=>!!d.files;navigator.share=async d=>{const f=d.files[0];shared.push(f.name+" "+f.type+" "+f.size);if(window.fail)throw new DOMException("no",window.fail)}' });
  console.log('iphone page ready:', await open(built));
  const { root } = await send('DOM.getDocument'), { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
  await send('DOM.setFileInputFiles', { nodeId, files: [path.resolve(picture)] });
  console.log('converted:', await until('/ready/.test(document.getElementById("status").textContent)'));
  const press = async () => { await js('document.querySelector("section > button").click()'); await pause(700); return fs.readdirSync(got).length; };
  console.log('share sheet: files in Downloads', await press(), '| shared', await js('shared.join()'));
  await js('window.fail="AbortError"'); console.log('share cancelled: files in Downloads', await press());
  await js('window.fail="NotAllowedError"'); console.log('share refused, so it downloads: files in Downloads', await press());
  await js('document.getElementById("all").click()'); await pause(1500); console.log('zip:', fs.readdirSync(got).join(', '));
  console.log('older phone ready:', await open(old), '| band', await js('getComputedStyle(document.querySelector(".band")).backgroundColor'), '| text', await js('getComputedStyle(document.body).color')); await shot('old-phone.png');
  console.log('errors:', log.join('\n') || 'none');
  await send('Browser.close');
})().catch(e => { console.log('FAILED', e); process.exitCode = 1; }).finally(() => setTimeout(() => edge.kill(), 500));
