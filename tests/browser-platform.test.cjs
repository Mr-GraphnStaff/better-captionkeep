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

function workspaceApi({panel='success', options='success', query='success',
  tab={id:7,windowId:3,url:'https://meet.google.com/abc-defg-hij'}, fallback='success',
  sidebar=false, href='', current} = {}) {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const {webcrypto} = require('node:crypto');
  const calls = [];
  const api = {
    runtime:{getURL:file => `chrome-extension://synthetic/${file}`},
    tabs:{
      async query() { calls.push('query'); if (query === 'failed') throw new Error('query refused'); return tab ? [tab] : []; },
      async create(value) { calls.push(['create',value]); if (fallback === 'failed') throw new Error('tab refused'); },
      async getCurrent() { calls.push('getCurrent'); return current; },
      async update() { assert.fail('Meeting navigation is forbidden'); },
      async remove(id) { calls.push(['remove',id]); }
    }
  };
  if (panel !== 'absent') api.sidePanel = {
    async setOptions(value) { calls.push(['options',value]); if (options === 'failed') throw new Error('options refused'); },
    async open(value) { calls.push(['panel',value]); if (panel === 'failed') throw new Error('panel refused'); },
    async close(value) { calls.push(['close-panel',value]); }
  };
  if (sidebar) api.sidebarAction={
    async open() { calls.push('sidebar'); }, async close() { calls.push('close-sidebar'); }
  };
  const location=href ? new URL(href) : {search:''};
  const context = vm.createContext({chrome:api, crypto:webcrypto, TextEncoder, URL, URLSearchParams, location});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../teams-captions-saver/browserCompat.js'),'utf8'),context);
  return {open:() => context.CaptionKeepBrowserCompat.openWorkspace(),
    close:() => context.CaptionKeepBrowserCompat.closeWorkspace(), calls};
}

test('workspace keeps successful panel and Firefox sidebar open/close paths', async () => {
  const panel=workspaceApi();
  assert.equal(await panel.open(),'side-panel');
  await panel.close();
  assert.equal(panel.calls.filter(item => Array.isArray(item)&&item[0]==='create').length,0);
  assert.equal(panel.calls.filter(item => Array.isArray(item)&&item[0]==='close-panel').length,1);
  const sidebar=workspaceApi({sidebar:true});
  assert.equal(await sidebar.open(),'sidebar');
  await sidebar.close();
  assert.deepEqual(sidebar.calls,['sidebar','close-sidebar']);
});

test('workspace panel refusal opens exactly one tab bound to the originating meeting', async () => {
  const {createHash}=require('node:crypto');
  for (const state of [{panel:'failed'},{options:'failed'},
    {tab:{id:7,url:'https://meet.google.com/abc-defg-hij'}},{panel:'absent'},
    {tab:{id:0,url:'https://meet.google.com/abc-defg-hij'},panel:'absent'}]) {
    const flow=workspaceApi(state);
    assert.equal(await flow.open(),'tab');
    const created=flow.calls.filter(item => Array.isArray(item)&&item[0]==='create');
    assert.equal(created.length,1);
    const url=new URL(created[0][1].url);
    assert.equal(url.protocol,'chrome-extension:');
    assert.equal(url.hostname,'synthetic');
    assert.equal(url.username,'');
    assert.equal(url.password,'');
    assert.equal(url.port,'');
    assert.equal(url.pathname,'/sidepanel.html');
    assert.equal(url.hash,'');
    assert.deepEqual([...url.searchParams.keys()].sort(),['sourceTab','sourceUrlHash','workspace']);
    assert.equal(url.searchParams.get('workspace'),'tab');
    assert.equal(url.searchParams.get('sourceTab'),String(state.tab?.id ?? 7));
    assert.equal(url.searchParams.get('sourceUrlHash'),
      createHash('sha256').update('https://meet.google.com/abc-defg-hij').digest('hex'));
    assert.deepEqual(Object.keys(created[0][1]),['url']);
  }
});

test('workspace refuses a fallback without a valid supported source identity', async () => {
  for (const tab of [null,{id:-1},{id:1.5},{id:Number.MAX_SAFE_INTEGER+1},
    {id:7,url:'https://evil.example/'},{id:7,url:'chrome-extension://synthetic/sidepanel.html'},
    {id:7,url:'https://meet.google.com/abc-defg-hij',pendingUrl:'https://meet.google.com/other'}]) {
    const flow=workspaceApi({panel:'absent',tab});
    await assert.rejects(flow.open(),/Open Live Workspace from a supported meeting tab/);
    assert(!flow.calls.some(item => Array.isArray(item)&&item[0]==='create'));
  }
  await assert.rejects(workspaceApi({query:'failed'}).open(),/query refused/);
});

test('workspace reports failure if the recovery tab cannot open', async () => {
  const flow=workspaceApi({panel:'failed',fallback:'failed'});
  await assert.rejects(flow.open(),/tab refused/);
});

test('tab-hosted workspace Close removes only its own verified tab even when panel APIs exist', async () => {
  const href='chrome-extension://synthetic/sidepanel.html?workspace=tab&sourceTab=7';
  const flow=workspaceApi({href,current:{id:99,url:href}});
  await flow.close();
  assert.deepEqual(flow.calls,['getCurrent',['remove',99]]);
  for (const current of [{id:7,url:'https://meet.google.com/abc-defg-hij'},
    {id:99,url:'chrome-extension://synthetic/viewer.html'}, {id:99,url:href+'&different=1'}]) {
    const wrong=workspaceApi({href,current});
    await assert.rejects(wrong.close());
    assert(!wrong.calls.some(item => Array.isArray(item)&&['remove','close-panel'].includes(item[0])));
  }
});

test('explicit archive-only workspace Close removes its own marked tab', async () => {
  const href='chrome-extension://synthetic/sidepanel.html?workspace=tab&source=none';
  const flow=workspaceApi({href,current:{id:99,url:href}});
  await flow.close();
  assert.deepEqual(flow.calls,['getCurrent',['remove',99]]);
});
