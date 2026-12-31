import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import {nativeBrowserStartupArguments} from './browser-platform.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const execute = promisify(execFile);

function waitForBrowserExit(child, timeoutMs) {
  if (!child || child.pid === undefined || child.exitCode !== null || child.signalCode) return Promise.resolve(true);
  return new Promise(resolve => {
    const finished = exited => {clearTimeout(timer);child.removeListener('exit',onExit);resolve(exited);};
    const onExit = () => finished(true);
    const timer = setTimeout(() => finished(false),timeoutMs);
    child.once('exit',onExit);
  });
}

async function terminateBrowserTree(child) {
  if (process.platform === 'win32') {
    // Kill only this invocation's spawned tree, before its parent can orphan children.
    if (!Number.isSafeInteger(child.pid) || child.pid <= 0) throw new Error('Invalid browser process identity.');
    await execute(path.join(process.env.SystemRoot,'System32','taskkill.exe'),
      ['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:10000});
  } else child.kill('SIGKILL');
}

export async function cleanupChromiumSurface({child,cdp,profile,temporaryRoot=os.tmpdir()},
  {terminate=terminateBrowserTree,remove=rm,exitTimeoutMs=3000} = {}) {
  const root=path.resolve(temporaryRoot),resolved=path.resolve(profile),prefix=path.join(root,'captionkeep-surface-');
  if (path.dirname(resolved)!==root || !resolved.startsWith(prefix) || resolved===prefix) {
    throw new Error('Unsafe Chromium surface cleanup path.');
  }
  try {
    // Closing only the launcher leaves Windows browser descendants holding files
    // and inherited stderr handles. Ask the browser to exit before killing a tree.
    if (cdp) {try {await cdp.send('Browser.close');} catch { /* A closing socket may reject its final reply. */ }}
    if (!await waitForBrowserExit(child,exitTimeoutMs)) {
      try {await terminate(child);} catch(error) {
        if (!await waitForBrowserExit(child,exitTimeoutMs)) throw error;
      }
      if (!await waitForBrowserExit(child,exitTimeoutMs)) throw new Error('Browser did not exit during surface cleanup.');
    }
  } finally {cdp?.close();}
  // Retry transient Windows locks only for the checked directory created by mkdtemp.
  // A persistent lock still fails the gate.
  await remove(resolved,{recursive:true,force:true,maxRetries:8,retryDelay:250});
}

export async function waitForPageTarget(port,{timeoutMs=10000,intervalMs=100,
  targets=async () => {
    const response=await fetch(`http://127.0.0.1:${port}/json/list`);
    if (!response.ok) throw new Error('Browser debugging target request failed.');
    return response.json();
  }} = {}) {
  const deadline=Date.now()+timeoutMs;
  do {
    const page=(await targets()).find(target => target.type==='page' && target.webSocketDebuggerUrl);
    if (page) return page;
    if (Date.now()>=deadline) break;
    await delay(intervalMs);
  } while (true);
  throw new Error('Browser page debugging target is unavailable within the startup budget.');
}

export function validateSurfaceResult(result, exceptions = []) {
  if (exceptions.length) throw new Error(`Browser script exception: ${exceptions.join('; ')}`);
  if (!result || !Array.isArray(result.checks) || !result.checks.length) throw new Error('No rendered assertions ran.');
  const failed = result.checks.filter(check => check.passed !== true);
  if (failed.length) throw new Error(failed.map(check => check.name + (check.actual ? ` (actual: ${JSON.stringify(check.actual)})` : '')).join('; '));
  return result;
}

async function connection(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, {once:true});
    socket.addEventListener('error', reject, {once:true});
  });
  let id = 0;
  const pending = new Map();
  const exceptions = [];
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      exceptions.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    }
    const request = pending.get(message.id);
    if (!request) return;
    clearTimeout(request.timer);
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  });
  return {
    exceptions,
    send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const requestId = ++id;
        const timer = setTimeout(() => { pending.delete(requestId); reject(new Error(`Timed out: ${method}`)); }, 10000);
        pending.set(requestId, {resolve, reject, timer});
        socket.send(JSON.stringify({id:requestId, method, params}));
      });
    },
    close() { socket.close(); }
  };
}

// These APIs are fixtures for file-based UI checks, not extension/provider tests.
const fixture = `(() => {
  const area = {async get(keys) {
    if (keys === 'viewer_payload_surface') return {viewer_payload_surface:{meetingTitle:'Synthetic UI verification',
      sessionId:'synthetic-surface',isHistorical:true,expiresAt:Date.now()+60000,
      transcriptArray:[{key:'synthetic-1',Name:'Synthetic speaker',Time:'10:00',capturedAt:'2026-10-13T10:00:00Z',Text:'Synthetic test caption.'}]}};
    return {};
  }, async set() {}, async remove() {}, async getBytesInUse() {return 0;}};
  const noopEvent = {addListener() {}};
  globalThis.chrome = Object.assign(globalThis.chrome || {}, {
    storage:{sync:area,local:area,session:area,managed:area,onChanged:noopEvent},
    runtime:{id:'surface-fixture',getManifest:()=>({version:'6.0.0',name:'Better CaptionKeep'}),
      getURL:p=>new URL(p,location.href).href,sendMessage:async()=>({ok:true,connected:false}),onMessage:noopEvent},
    tabs:{query:async()=>[],create:async()=>({}),sendMessage:async()=>({}),onActivated:noopEvent,onUpdated:noopEvent},
    downloads:{search:async()=>[]},permissions:{contains:async()=>false},
    i18n:{getUILanguage:()=> 'en',getMessage:()=> ''}
  });
})();`;

const settingsAssertions = `(async () => {
  const checks = [];
  const visible = element => !!element && element.getBoundingClientRect().height > 0 &&
    getComputedStyle(element).visibility !== 'hidden' && getComputedStyle(element).display !== 'none';
  const add = (name, passed) => checks.push({name,passed:!!passed});
  add('Settings main is visible',visible(document.querySelector('.popup-main')));
  add('Settings navigation is visible',visible(document.querySelector('.settings-cockpit-nav')));
  add('Settings has no horizontal overflow',document.documentElement.scrollWidth <= innerWidth + 1);
  const links = [...document.querySelectorAll('.settings-cockpit-nav a[href^="#"]')];
  add('Settings navigation has sections',links.length > 0);
  for (const link of links) {
    const target = document.getElementById(decodeURIComponent(link.hash.slice(1)));
    if (target instanceof HTMLDetailsElement) target.open = false;
    link.click();
    await new Promise(resolve => setTimeout(resolve,60));
    add('Settings navigation opens '+link.hash,target instanceof HTMLDetailsElement && target.open && visible(target));
    const top = target?.getBoundingClientRect().top;
    add('Settings navigation reaches '+link.hash,typeof top === 'number' && top >= -1 && top < innerHeight);
  }
  return {checks};
})()`;

const popupAssertions = `(() => {
  const checks = [];
  const add = (name, passed) => checks.push({name,passed:!!passed});
  add('Popup has no horizontal overflow',document.documentElement.scrollWidth <= innerWidth + 1);
  for (const selector of ['.v6-status-card','#liveWorkspaceButton','#openLastTranscriptButton']) {
    const element = document.querySelector(selector);
    element?.scrollIntoView({block:'center'});
    const rect = element?.getBoundingClientRect();
    add('Popup control is visible and reachable: '+selector,rect && rect.width > 0 && rect.height > 0 &&
      rect.left >= -1 && rect.right <= innerWidth + 1 &&
      (selector === '.v6-status-card' || (rect.top >= -1 && rect.bottom <= innerHeight + 1)));
  }
  return {checks};
})()`;

// Company identity must survive theme changes, not merely exist in hidden markup.
const brandingAssertions = `(async () => {
  const checks = [];
  const settings = document.documentElement.dataset.view === 'settings';
  const header = document.querySelector(settings ? 'header.settings-page-intro' : '.brand.v6-popup-only');
  const original = document.documentElement.dataset.themePreference;
  const luminance = color => {
    const channels = color.match(/[\\d.]+/g).slice(0,3).map(value => {
      const channel = Number(value) / 255;
      return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
    });
    return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
  };
  for (const theme of ['captionkeep','light','midnight','slate','high-contrast']) {
    CaptionKeepTheme.apply(theme);
    await new Promise(resolve => setTimeout(resolve,200));
    window.scrollTo(0,0);
    const image = header?.querySelector('img');
    const rect = header?.getBoundingClientRect();
    const visible = rect && rect.width > 0 && rect.height > 0 && rect.left >= -1 && rect.right <= innerWidth + 1 && getComputedStyle(header).visibility !== 'hidden';
    checks.push({name:'Company branding visible in '+theme,passed:!!visible && header.innerText.includes('DAF-TECH') && header.innerText.includes('Better CaptionKeep')});
    checks.push({name:'Approved company sphere loaded in '+theme,passed:!!image && image.complete && image.naturalWidth > 0 && image.getBoundingClientRect().width > 0 && image.getAttribute('src') === 'icons/daf-tech-sphere.png'});
    if (settings && header) {
      const background = luminance(getComputedStyle(document.body).backgroundColor);
      for (const selector of ['h2','.company-signature']) {
        const foreground = luminance(getComputedStyle(header.querySelector(selector)).color);
        const contrast = (Math.max(background,foreground)+.05)/(Math.min(background,foreground)+.05);
        checks.push({name:'Company '+selector+' contrast in '+theme,passed:contrast >= 4.5,actual:{contrast,foreground:getComputedStyle(header.querySelector(selector)).color,background:getComputedStyle(document.body).backgroundColor}});
      }
    }
  }
  CaptionKeepTheme.apply(original);
  return {checks};
})()`;

const viewerAssertions = `(() => {
  const checks = [];
  const visible = element => !!element && element.getBoundingClientRect().height > 0 && !element.closest('[hidden]');
  for (const id of ['copy-all-btn-primary','save-all-btn-primary']) {
    const button = document.getElementById(id);
    checks.push({name:'Viewer primary action visible: '+id,passed:visible(button) && !button.closest('.more-tools')});
  }
  const more = document.querySelector('.more-tools');
  checks.push({name:'Viewer secondary tools collapsed initially',passed:!!more && !more.open});
  more?.querySelector('summary')?.click();
  checks.push({name:'Viewer secondary tools open on request',passed:!!more?.open && visible(document.getElementById('print-pdf-btn'))});
  return {checks};
})()`;

const handoffAssertions = `(() => {
  const visible = element => !!element && element.getBoundingClientRect().height > 0 && !element.closest('[hidden]');
  const checks = [{name:'Handoff empty state visible',passed:visible(document.getElementById('handoff-empty'))},
    {name:'Handoff workspace hidden with no payload',passed:document.getElementById('handoff-workspace')?.hidden === true}];
  for (const id of ['copy','saveEvidence','discard','copyChunk','previousChunk','nextChunk']) {
    checks.push({name:'Handoff empty state hides unusable action: '+id,passed:!visible(document.getElementById(id))});
  }
  return {checks};
})()`;

const workspaceAssertions = `(() => {
  const visible = element => !!element && element.getBoundingClientRect().height > 0 && !element.closest('[hidden]');
  return {checks:[{name:'Live workspace main visible',passed:visible(document.querySelector('main'))},
    {name:'Live workspace has no horizontal overflow',passed:document.documentElement.scrollWidth <= innerWidth + 1}]};
})()`;

// CDP acknowledges media emulation before Chromium dispatches matchMedia change
// events. Wait for the observable application state, not an arbitrary 75ms sleep.
// Do not reapply the theme here: that would conceal a broken change listener.
export async function observeThemeState(cdp, expected, {timeoutMs = 2000, intervalMs = 25} = {}) {
  const deadline = Date.now() + timeoutMs;
  let actual;
  do {
    const state = await cdp.send('Runtime.evaluate',{returnByValue:true,expression:`(() => ({
      theme:document.documentElement.dataset.theme,
      preference:document.documentElement.dataset.themePreference,
      media:matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
      native:getComputedStyle(document.documentElement).colorScheme,
      nativeField:getComputedStyle(document.querySelector('input,select,textarea') || document.body).colorScheme
    }))()`});
    if (state.exceptionDetails) throw new Error(state.exceptionDetails.exception?.description || state.exceptionDetails.text);
    actual = state.result.value;
    if (actual && Object.entries(expected).every(([key,value]) => actual[key] === value)) return {passed:true,actual};
    if (Date.now() >= deadline) break;
    await delay(intervalMs);
  } while (true);
  return {passed:false,actual};
}

async function emulateAppearance(cdp, scheme) {
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:scheme}]});
  // Allow media-query change listeners to run before testing an explicit theme
  // that already matched before emulation. Otherwise a broken listener could
  // change it just after an early successful observation.
  const result = await cdp.send('Runtime.evaluate',{awaitPromise:true,
    expression:'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))'});
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
}

async function themeChecks(cdp, surface) {
  const checks = [];
  await cdp.send('Runtime.evaluate',{expression:"CaptionKeepTheme.apply('system')"});
  for (const scheme of ['light','dark','light']) {
    await emulateAppearance(cdp,scheme);
    const observed = await observeThemeState(cdp,{preference:'system',
      theme:scheme === 'light' ? 'light' : 'captionkeep',media:scheme,native:scheme,nativeField:scheme});
    checks.push({name:surface+' system theme follows '+scheme,...observed});
  }
  await cdp.send('Runtime.evaluate',{expression:"CaptionKeepTheme.apply('light')"});
  await emulateAppearance(cdp,'dark');
  const explicit = await observeThemeState(cdp,{preference:'light',theme:'light',media:'dark',native:'light',nativeField:'light'});
  checks.push({name:surface+' explicit light stays light on dark OS',...explicit});
  validateSurfaceResult({checks},cdp.exceptions);
  return checks;
}

export function chromiumSurfaceArguments(profile, {binary, platform = process.platform} = {}) {
  // Match the native-extension harness's fresh-profile isolation. Background
  // networking is unrelated to these loopback-only surface assertions.
  return [...nativeBrowserStartupArguments(binary,{platform}),'--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
    '--disable-background-networking','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'];
}

export async function runChromiumSurface(binary, directory, screenshot, options = {}) {
  if (typeof WebSocket !== 'function') throw new Error('Rendered checks require Node.js with built-in WebSocket support.');
  const profile = await mkdtemp(path.join(os.tmpdir(), 'captionkeep-surface-'));
  let child;
  let cdp;
  let startupStderr = '';
  // Serving the exact packaged files avoids file:// fetch restrictions in the
  // localization and dynamically loaded archive modules.
  const server = createServer(async (request,response) => {
    try {
      const requested = decodeURIComponent(new URL(request.url,'http://localhost').pathname);
      const file = path.resolve(directory, `.${requested}`);
      if (!file.startsWith(path.resolve(directory) + path.sep)) {response.writeHead(403); response.end(); return;}
      const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png'};
      response.setHeader('Content-Type',types[path.extname(file)] || 'application/octet-stream');
      response.end(await readFile(file));
    } catch {response.writeHead(404); response.end();}
  });
  await new Promise((resolve,reject) => { server.once('error',reject); server.listen(0,'127.0.0.1',resolve); });
  try {
    child = spawn(binary, chromiumSurfaceArguments(profile,{binary}),
      {windowsHide:true,stdio:['ignore','ignore','pipe']});
    child.stderr.on('data', bytes => {startupStderr = (startupStderr + bytes.toString('utf8')).slice(-8192);});
    let launchError;
    child.on('error', error => { launchError = error; });
    let port;
    for (let attempt = 0; attempt < 300; attempt++) {
      if (launchError) throw launchError;
      if (child.exitCode !== null || child.signalCode) throw new Error(`Browser exited before debugging connection: code=${child.exitCode}; signal=${child.signalCode || 'none'}`);
      try { port = (await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]; break; } catch { await delay(100); }
    }
    if (!port) throw new Error('Browser did not open a debugging connection within the 30-second startup budget.');
    const page = await waitForPageTarget(port);
    cdp = await connection(page.webSocketDebuggerUrl);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    // Headless pages can otherwise update activeElement without dispatching
    // focusin, unlike the active browser page these keyboard checks exercise.
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:fixture});
    const checks = [];
    for (const surface of ['settings','popup','viewer','handoff','workspace']) {
      const viewport = options.viewportForSurface?.(surface) || {width:surface === 'popup' ? 364 : 1280, height:surface === 'popup' ? 600 : 900};
      await cdp.send('Emulation.setDeviceMetricsOverride',{...viewport,deviceScaleFactor:1,mobile:false});
      const pageName = surface === 'viewer' ? 'viewer.html?payload=viewer_payload_surface'
        : surface === 'handoff' ? 'handoff.html' : surface === 'workspace' ? 'sidepanel.html'
          : surface === 'settings' ? 'popup.html?view=settings' : 'popup.html';
      const url = `http://127.0.0.1:${server.address().port}/${pageName}`;
      await cdp.send('Page.navigate',{url});
      await cdp.send('Page.bringToFront');
      let ready = false;
      for (let attempt = 0; attempt < 100; attempt++) {
        const result = await cdp.send('Runtime.evaluate',{expression:'document.readyState',returnByValue:true});
        if (result.result.value === 'complete') {ready = true; break;}
        await delay(50);
      }
      if (!ready) throw new Error(`${surface} page did not finish loading.`);
      await delay(200);
      const focused = await cdp.send('Runtime.evaluate',{expression:'document.hasFocus()',returnByValue:true});
      const focusCheck = {name:surface+' document is focused for keyboard checks',passed:focused.result.value === true};
      validateSurfaceResult({checks:[focusCheck]},cdp.exceptions);
      checks.push(focusCheck);
      if (options.beforeAssertions) {
        const injected = await cdp.send('Runtime.evaluate',{expression:options.beforeAssertions,awaitPromise:true});
        if (injected.exceptionDetails) {
          throw new Error(`Browser script exception: ${injected.exceptionDetails.exception?.description || injected.exceptionDetails.text}`);
        }
      }
      const expression = surface === 'settings' ? settingsAssertions : surface === 'popup' ? popupAssertions
        : surface === 'viewer' ? viewerAssertions : surface === 'workspace' ? workspaceAssertions : handoffAssertions;
      const result = await cdp.send('Runtime.evaluate',{expression,
        returnByValue:true,awaitPromise:true});
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      validateSurfaceResult(result.result.value,cdp.exceptions);
      checks.push(...result.result.value.checks);
      checks.push(...await themeChecks(cdp,surface));
      if (surface === 'settings' || surface === 'popup') {
        const brand = await cdp.send('Runtime.evaluate',{expression:brandingAssertions,returnByValue:true,awaitPromise:true});
        if (brand.exceptionDetails) throw new Error(brand.exceptionDetails.exception?.description || brand.exceptionDetails.text);
        validateSurfaceResult(brand.result.value,cdp.exceptions);
        checks.push(...brand.result.value.checks);
      }
      if (options.afterSurface) {
        const extra = await options.afterSurface(surface, cdp);
        if (extra) {
          validateSurfaceResult(extra,cdp.exceptions);
          checks.push(...extra.checks);
        }
      }
      if (surface === 'settings') {
        await cdp.send('Runtime.evaluate',{expression:'window.scrollTo(0,0)'});
        const captured = await cdp.send('Page.captureScreenshot',{format:'png'});
        await writeFile(screenshot,Buffer.from(captured.data,'base64'));
      }
    }
    return {checks};
  } catch (error) {
    if (!cdp) {
      const reason = startupStderr.replaceAll(profile,'[profile]').replaceAll(os.homedir(),'[home]')
        .replace(/[\u0000-\u001f\u007f]/g,' ').replace(/https?:\/\/[^\s]+/g,'[url]').slice(-2400);
      throw new Error(`${error.message}; browser startup code=${child?.exitCode ?? 'running'}; signal=${child?.signalCode || 'none'}; stderr=${reason || '[no stderr captured]'}`, {cause:error});
    }
    throw error;
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await cleanupChromiumSurface({child,cdp,profile});
  }
}
