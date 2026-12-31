const test = require('node:test');
const assert = require('node:assert/strict');

test('Linux discovery identifies real Chrome paths without silently certifying Chromium as Chrome', async () => {
  const {browserCandidates} = await import('../scripts/browser-platform.mjs');
  const chrome = browserCandidates('linux').find(item => item.browser === 'chrome');
  assert(chrome.paths.includes('/usr/bin/google-chrome'));
  assert(!chrome.paths.some(candidate => candidate.includes('chromium')));
  assert.equal(browserCandidates('linux').length, 5);
});

test('Windows and macOS discovery retain separate browser identities', async () => {
  const {browserCandidates} = await import('../scripts/browser-platform.mjs');
  for (const platform of ['win32','darwin']) {
    assert.deepEqual(browserCandidates(platform, {LOCALAPPDATA:'C:/Synthetic'}).map(item => item.browser),
      ['chrome','edge','brave','opera','firefox']);
    assert.equal(browserCandidates(platform).find(item => item.browser === 'firefox').chromium, false);
  }
});

function workspaceApi({panel='success', options='success', query='success', tab={id:7,windowId:3}, fallback='success', sidebar=false} = {}) {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const calls = [];
  const api = {
    runtime:{getURL:file => `chrome-extension://synthetic/${file}`},
    tabs:{
      async query() { calls.push('query'); if (query === 'failed') throw new Error('query refused'); return tab ? [tab] : []; },
      async create(value) { calls.push(['create',value]); if (fallback === 'failed') throw new Error('tab refused'); },
      async update() { assert.fail('Meeting navigation is forbidden'); },
      async remove() { assert.fail('Meeting removal is forbidden'); }
    }
  };
  if (panel !== 'absent') api.sidePanel = {
    async setOptions(value) { calls.push(['options',value]); if (options === 'failed') throw new Error('options refused'); },
    async open(value) { calls.push(['panel',value]); if (panel === 'failed') throw new Error('panel refused'); }
  };
  if (sidebar) api.sidebarAction={async open() { calls.push('sidebar'); }};
  const context = vm.createContext({chrome:api});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../teams-captions-saver/browserCompat.js'),'utf8'),context);
  return {open:() => context.CaptionKeepBrowserCompat.openWorkspace(), calls};
}

test('workspace keeps successful panel and Firefox sidebar paths', async () => {
  const panel=workspaceApi();
  assert.equal(await panel.open(),'side-panel');
  assert.equal(panel.calls.filter(item => Array.isArray(item)&&item[0]==='create').length,0);
  const sidebar=workspaceApi({sidebar:true});
  assert.equal(await sidebar.open(),'sidebar');
  assert.deepEqual(sidebar.calls,['sidebar']);
});

test('workspace panel refusal recovers with exactly one separate extension tab', async () => {
  for (const state of [{panel:'failed'},{options:'failed'},{query:'failed'},{tab:null},{tab:{id:7}},{panel:'absent'}]) {
    const flow=workspaceApi(state);
    assert.equal(await flow.open(),'tab');
    const created=flow.calls.filter(item => Array.isArray(item)&&item[0]==='create');
    assert.equal(created.length,1);
    assert.equal(created[0][1].url,'chrome-extension://synthetic/sidepanel.html');
    assert.deepEqual(Object.keys(created[0][1]),['url']);
  }
});

test('workspace reports failure if the recovery tab cannot open', async () => {
  const flow=workspaceApi({panel:'failed',fallback:'failed'});
  await assert.rejects(flow.open(),/tab refused/);
});
