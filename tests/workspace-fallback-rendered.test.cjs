const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

test('rendered fallback retains originating captions and closes only its own workspace tab', async t => {
  const {installedBrowsers} = await import('../scripts/browser-platform.mjs');
  const browser = (await installedBrowsers()).find(item=>item.browser==='chrome');
  if (!browser?.binary) {t.skip('Chrome is not installed'); return;}
  const {runChromiumSurface} = await import('../scripts/rendered-surface-checks.mjs');
  const {verifyWorkspaceFallback} = await import('./fixtures/workspace-fallback-browser.mjs');
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(),'captionkeep-fallback-rendered-'));
  try {
    const result = await runChromiumSurface(browser.binary,path.resolve(__dirname,'../teams-captions-saver'),path.join(temporary,'settings.png'),{
      afterSurface:async(surface,cdp)=>surface==='workspace'
        ? await verifyWorkspaceFallback(cdp,{screenshot:path.join(temporary,'fallback.png')}) : undefined
    });
    const checks=result.checks.filter(check=>/originating|Workspace Close|Panel refusal/.test(check.name));
    assert.equal(checks.length,4);
    assert(checks.every(check=>check.passed));
  } finally {
    const owned=path.resolve(temporary),parent=path.resolve(os.tmpdir());
    if (path.dirname(owned)!==parent || !path.basename(owned).startsWith('captionkeep-fallback-rendered-')) {
      throw new Error('Unsafe fallback-test cleanup path');
    }
    await fs.rm(owned,{recursive:true,force:true,maxRetries:5,retryDelay:250});
  }
});
