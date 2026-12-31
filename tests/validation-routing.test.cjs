const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const load = () => import('../scripts/validation-routing.mjs');

function repository(t) {
  const temporaryRoot = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temporaryRoot, 'captionkeep-validation-routing-'));
  const git = args => execFileSync('git', ['-c', `safe.directory=${root.replaceAll('\\', '/')}`,
    '-c', 'core.autocrlf=false', ...args], {cwd:root, encoding:'utf8', windowsHide:true, stdio:['ignore','pipe','pipe']});
  const write = (file, content = 'synthetic fixture\n') => {
    const destination = path.join(root, file);
    fs.mkdirSync(path.dirname(destination), {recursive:true});
    fs.writeFileSync(destination, content);
  };
  const commit = label => {
    git(['add', '--all']);
    git(['commit', '-m', label]);
    return git(['rev-parse', 'HEAD']).trim();
  };
  t.after(() => {
    // Validate the actual removal target under the fixture's named temp root.
    const real = fs.realpathSync(root);
    const relative = path.relative(temporaryRoot, real);
    assert(relative && !path.isAbsolute(relative) && !relative.startsWith('..'));
    assert(path.basename(real).startsWith('captionkeep-validation-routing-'));
    fs.rmSync(real, {recursive:true, force:true});
  });
  git(['init', '--initial-branch=master']);
  git(['config', 'user.name', 'Synthetic Routing Test']);
  git(['config', 'user.email', 'routing@example.invalid']);
  write('teams-captions-saver/runtime.js', 'original runtime\n');
  write('readme.md', 'original readme\n');
  const base = commit('baseline');
  git(['update-ref', 'refs/remotes/origin/master', base]);
  return {root, git, write, commit, base};
}

const pullRequest = (base, headRef = 'codex/research', baseRef = 'master') => ({
  eventName:'pull_request', ref:'refs/pull/184/merge',
  event:{pull_request:{base:{sha:base, ref:baseRef}, head:{ref:headRef}}}
});
const push = (ref, before, after) => ({eventName:'push', ref, event:{ref, before, after}});

test('the nonshipping boundary permits only the two scoped trees and explicit control files', async () => {
  const {isNonshippingPath, classifyChangedPaths, NONSHIPPING_CONTROL_FILES} = await load();
  assert.deepEqual(NONSHIPPING_CONTROL_FILES, [
    '.github/workflows/validate.yml', '.github/workflows/promotion.yml', '.github/workflows/release.yml',
    'scripts/check-promotion.mjs', 'scripts/check-release-promotion.mjs',
    'tests/promotion-policy.test.cjs', 'tests/release-promotion.test.cjs',
    'tests/reliability.test.cjs',
    'scripts/validation-routing.mjs', 'tests/validation-routing.test.cjs',
    'scripts/release-status.mjs', 'scripts/release-metadata.mjs',
    'tests/release-status.test.cjs', 'tests/release-metadata.test.cjs',
    'deployment/intune/Enterprise-Setup.ps1', 'deployment/intune/Enterprise-Endpoint.ps1',
    'deployment/intune/Enterprise-Launcher.ps1', 'scripts/build-enterprise-package.mjs',
    'tests/enterprise-setup.test.cjs', 'tests/enterprise-launcher.test.cjs',
    'tests/enterprise-endpoint-verification.test.cjs', 'tests/fixtures/enterprise-registry-harness.ps1',
    'docs/wiki/Deployment-Security-and-Permissions.md', 'docs/wiki/Administrator-Deployment.md',
    'docs/BROWSER-INSTALLATION-AND-MICROSOFT-365.md',
    'docs/ENTRA-GRAPH-APP-REGISTRATION.md',
    'docs/wiki/Browser-Installation-and-Microsoft-365.md',
    'docs/wiki/Installation.md', 'docs/wiki/Microsoft-365-Connection.md', 'docs/wiki/_Sidebar.md',
    'PRIVACY.md', 'SUPPORT.md', 'docs/wiki/Home.md', 'docs/wiki/Getting-Started.md',
    'docs/wiki/Troubleshooting.md', 'docs/wiki/Support.md', 'docs/wiki/Release-Status.md',
    'docs/wiki/Privacy-and-Data-Boundaries.md',
    'docs/wiki/Development-and-UAT.md', 'docs/wiki/Three-Lane-Release-Workflow.md'
  ]);
  const permitted = [...NONSHIPPING_CONTROL_FILES, '.agents/skills/software-team/SKILL.md',
    '.agents/skills/software-team/references/people-operations.md', 'docs/software-team/research.md'];
  assert(permitted.every(isNonshippingPath));
  assert.equal(classifyChangedPaths(permitted), 'nonshipping');
  for (const file of ['teams-captions-saver/runtime.js', 'manifests/manifest.chrome.json',
    'package.json', 'package-lock.json', 'scripts/verify-release.mjs', 'azure-pipelines.yml',
    'docs/release-state/6.0.json', 'docs/RELEASE-6.0.md', 'readme.md', 'AGENTS.md',
    '.agents/skills/another-skill/SKILL.md', 'docs/software-team-other/research.md']) {
    assert.equal(isNonshippingPath(file), false, file);
    assert.equal(classifyChangedPaths([...permitted, file]), 'candidate', file);
  }
  assert.equal(classifyChangedPaths([]), 'candidate');
  assert.equal(classifyChangedPaths(null), 'candidate');
});

test('five-browser documentation routes without repackaging, while mixed runtime and adjacent unknown files require the candidate gate', async t => {
  const {determineValidationMode} = await load();
  const fixture = repository(t);
  for (const file of ['docs/BROWSER-INSTALLATION-AND-MICROSOFT-365.md',
    'docs/ENTRA-GRAPH-APP-REGISTRATION.md', 'docs/wiki/Browser-Installation-and-Microsoft-365.md',
    'docs/wiki/Installation.md', 'docs/wiki/Microsoft-365-Connection.md', 'docs/wiki/_Sidebar.md']) {
    fixture.write(file, '# Synthetic browser setup instructions\n');
  }
  fixture.commit('six-file browser documentation update');
  assert.equal(determineValidationMode({...pullRequest(fixture.base, 'codex/browser-docs', 'dev'), root:fixture.root}), 'nonshipping');
  fixture.write('teams-captions-saver/runtime.js', 'changed runtime\n');
  fixture.commit('runtime change alongside documentation');
  assert.equal(determineValidationMode({...pullRequest(fixture.base, 'codex/browser-docs', 'dev'), root:fixture.root}), 'candidate');
  fixture.write('teams-captions-saver/runtime.js', 'original runtime\n');
  fixture.write('docs/ENTRA-GRAPH-APP-REGISTRATION.json', '{"not":"approved Markdown"}\n');
  fixture.commit('unrecognized adjacent file');
  assert.equal(determineValidationMode({...pullRequest(fixture.base, 'codex/browser-docs', 'dev'), root:fixture.root}), 'candidate');
});

test('pinned publication metadata selects its own route while mixed source and record tampering require candidate validation', async t => {
  const {determineValidationMode} = await load();
  const {renderReleaseStatus} = await import('../scripts/release-status.mjs');
  const {releaseStatePaths} = await import('../scripts/release-state.mjs');
  const fixture = repository(t);
  const record = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/release-state/6.0.3.json'), 'utf8'));
  // Pin the scenario rather than depending on today's mutable publication record.
  record.state = 'candidate';
  for (const gate of ['storeApproval', 'publicParity', 'installedUpgrade']) record.releaseGates[gate] = false;
  const routes = releaseStatePaths(record.version);
  fixture.write('teams-captions-saver/manifest.json', JSON.stringify({version:record.version}));
  fixture.write(routes.record, JSON.stringify(record));
  for (const file of routes.documents) fixture.write(file, renderReleaseStatus(record));
  const base = fixture.commit('frozen record');
  for (const gate of ['storeApproval', 'publicParity', 'installedUpgrade']) record.releaseGates[gate] = true;
  record.state = 'released';
  fixture.write(routes.record, JSON.stringify(record));
  for (const file of routes.documents) fixture.write(file, renderReleaseStatus(record));
  fixture.commit('publication confirmed');
  assert.equal(determineValidationMode({...pullRequest(base, 'codex/publication', 'dev'), root:fixture.root}), 'release-metadata');
  fixture.write('teams-captions-saver/runtime.js', 'changed runtime');
  fixture.commit('mixed source');
  assert.equal(determineValidationMode({...pullRequest(base, 'codex/publication', 'dev'), root:fixture.root}), 'candidate');
  fixture.write('teams-captions-saver/runtime.js', 'original runtime\n');
  record.candidate.hashes.chrome = 'e'.repeat(64);
  fixture.write(routes.record, JSON.stringify(record));
  fixture.commit('tampered frozen identity');
  assert.equal(determineValidationMode({...pullRequest(base, 'codex/publication', 'dev'), root:fixture.root}), 'candidate');
});

test('admin npm convenience command cannot hide dependency or extension build changes', async () => {
  const {isAdminBuildCommandOnly,determineValidationMode} = await load();
  const before={name:'synthetic',scripts:{build:'unchanged'},devDependencies:{example:'1.0.0'}};
  const after=structuredClone(before);after.scripts['build:enterprise-setup']='node scripts/build-enterprise-package.mjs';
  assert.equal(isAdminBuildCommandOnly(JSON.stringify(before),JSON.stringify(after)),true);
  for (const mutate of [v=>{v.devDependencies.example='2.0.0';},v=>{v.scripts.build='other';},v=>{v.scripts['build:enterprise-setup']='node evil.mjs';}]) {
    const altered=structuredClone(after);mutate(altered);
    assert.equal(isAdminBuildCommandOnly(JSON.stringify(before),JSON.stringify(altered)),false);
  }
  const base='a'.repeat(40),head='b'.repeat(40);
  const readGit=args=>args[0]==='rev-parse'?head:args[0]==='diff'?'package.json\0deployment/intune/Enterprise-Setup.ps1\0'
    :args[0]==='show'?JSON.stringify(args[1].startsWith(base)?before:after):'';
  assert.equal(determineValidationMode({...pullRequest(base),readGit}),'nonshipping');
  assert.equal(determineValidationMode({...pullRequest(base),readGit:args=>args[0]==='diff'?'package.json\0teams-captions-saver/runtime.js\0':readGit(args)}),'candidate');
});

test('administrator README discovery permits only its marked pilot section', async () => {
  const {isAdminReadmeOnly}=await load();
  const before='# Product\n\nStable release metadata stays unchanged.\n';
  const block='<!-- administrator-setup-pilot:start -->\nDevelopment pilot: Start-Setup.cmd; docs/wiki/Administrator-Deployment.md; docs/wiki/Deployment-Security-and-Permissions.md\n<!-- administrator-setup-pilot:end -->';
  const after=before.trimEnd()+'\n\n'+block+'\n';
  assert.equal(isAdminReadmeOnly(before,after),true);
  assert.equal(isAdminReadmeOnly(before,after.replace('Stable release metadata','Forged release metadata')),false);
  assert.equal(isAdminReadmeOnly(before,after.replace('Start-Setup.cmd','unknown.exe')),false);
  assert.throws(()=>isAdminReadmeOnly(before,after+'\n'+block),/Malformed/);
  assert.throws(()=>isAdminReadmeOnly(before,after.replace('<!-- administrator-setup-pilot:end -->','')),/Malformed/);
});

const statusBlock=(key,body='Recorded release state remains unchanged.')=>`<!-- captionkeep-${key}-status:start -->\n${body}\n<!-- captionkeep-${key}-status:end -->`;

test('customer README prose may change only with an identical unique generated-status block map',async()=>{
  const {isReadmeDocumentationOnly}=await load();
  const current=statusBlock('6.0.3'),historical=statusBlock('6.0');
  const before=`# Engineering notes\n\n${current}\n\nOld instructions\n\n${historical}\n`;
  const after=`# Better CaptionKeep\n\nCustomer installation and support.\n\n<details><summary>Release records</summary>\n\n${historical}\n\n${current}\n\n</details>\n`;
  assert.equal(isReadmeDocumentationOnly(before,after),true);
  for(const invalid of [
    '# No generated state\n',
    after.replace(current,''),
    after.replace('Recorded release state remains unchanged.','Forged approval'),
    after+'\n'+current,
    after.replace('<!-- captionkeep-6.0.3-status:end -->',''),
    after.replace('captionkeep-6.0.3-status:end','captionkeep-6.0-status:end'),
    after.replace('<!-- captionkeep-6.0.3-status:start -->','<!-- captionkeep-6.0.3-status:start-- >'),
    after.replace('captionkeep-6.0.3-status:start','CAPTIONKEEP-6.0.3-status:start'),
    after.replace(current,statusBlock('6.0.4')),
    after.replace(current,statusBlock('6.0.3',historical)),
    after.replace(current,statusBlock('6.0.3','Uncertain encoding \uFFFD'))
  ]) assert.equal(isReadmeDocumentationOnly(before,invalid),false);
  assert.equal(isReadmeDocumentationOnly('# No machine blocks\n',after),false);
  assert.equal(isReadmeDocumentationOnly(before+'\n'+current,after),false);
  assert.equal(isReadmeDocumentationOnly(undefined,after),false);
});

test('public Markdown and customer-first README updates use nonshipping validation only while machine state remains intact',async t=>{
  const {determineValidationMode,isNonshippingPath}=await load();
  const fixture=repository(t);
  const blocks=[statusBlock('6.0.3'),statusBlock('6.0')].join('\n\n');
  fixture.write('readme.md',`# Internal orientation\n\n${blocks}\n`);
  const base=fixture.commit('synthetic generated release-state baseline');
  const customer=`# Better CaptionKeep\n\nInstallation, privacy and support for customers.\n\n<details><summary>Recorded release status</summary>\n\n${blocks}\n\n</details>\n`;
  for(const file of ['PRIVACY.md','SUPPORT.md','docs/wiki/Home.md','docs/wiki/Getting-Started.md',
    'docs/wiki/Troubleshooting.md','docs/wiki/Support.md','docs/wiki/Release-Status.md',
    'docs/wiki/Privacy-and-Data-Boundaries.md','docs/wiki/Development-and-UAT.md',
    'docs/wiki/Three-Lane-Release-Workflow.md']) fixture.write(file,'# Synthetic customer instructions\n');
  fixture.write('readme.md',customer);
  fixture.commit('public documentation and customer-first README');
  const classify=()=>determineValidationMode({...pullRequest(base,'codex/customer-docs','dev'),root:fixture.root});
  assert.equal(isNonshippingPath('readme.md'),false);
  assert.equal(classify(),'nonshipping');

  fixture.write('readme.md',customer.replace('Recorded release state remains unchanged.','Forged release approval'));
  fixture.commit('modified generated state');
  assert.equal(classify(),'candidate');

  fixture.write('readme.md',customer);
  fixture.write('docs/wiki/Privacy-and-Data-Boundaries.json','{"unknown":"adjacent JSON"}\n');
  fixture.commit('unknown adjacent public document');
  assert.equal(classify(),'candidate');
  fs.unlinkSync(path.join(fixture.root,'docs/wiki/Privacy-and-Data-Boundaries.json'));
  fixture.write('teams-captions-saver/runtime.js','changed runtime\n');
  fixture.commit('mixed runtime with customer documentation');
  let readmeReads=0;
  assert.equal(determineValidationMode({...pullRequest(base,'codex/customer-docs','dev'),readGit:args=>{
    if(args[0]==='show'&&args[1].endsWith(':readme.md')) readmeReads++;
    return fixture.git(args);
  }}),'candidate');
  assert.equal(readmeReads,0,'README exception must not run for mixed runtime paths');
});

test('the older administrator README exception cannot launder added generated-status blocks',async t=>{
  const {determineValidationMode,isAdminReadmeOnly}=await load();
  const fixture=repository(t);
  const before=fs.readFileSync(path.join(fixture.root,'readme.md'),'utf8');
  const pilot=`<!-- administrator-setup-pilot:start -->\nDevelopment pilot: Start-Setup.cmd; docs/wiki/Administrator-Deployment.md; docs/wiki/Deployment-Security-and-Permissions.md\n${statusBlock('6.0.3')}\n<!-- administrator-setup-pilot:end -->`;
  const after=before.trimEnd()+'\n\n'+pilot+'\n';
  assert.equal(isAdminReadmeOnly(before,after),true,'the existing pilot check alone would accept this block');
  fixture.write('readme.md',after);
  fixture.commit('synthetic pilot with forged generated state');
  assert.equal(determineValidationMode({...pullRequest(fixture.base),root:fixture.root}),'candidate');
});

test('path traversal, absolute paths and control characters never qualify as nonshipping', async () => {
  const {isNonshippingPath} = await load();
  for (const file of ['../docs/software-team/a.md', '/docs/software-team/a.md',
    'C:/docs/software-team/a.md', 'docs/software-team/../release-state/6.0.json',
    'docs/software-team/./a.md', 'docs/software-team//a.md', 'docs\\software-team\\a.md',
    'docs/software-team/a.md\nmode=nonshipping', 'docs/software-team/a\0.md',
    '.agents/skills/software-team/../../runtime.js', '.github/workflows/validate.yml/other',
    'docs/software-team/', 'docs/software-team', '', null, 1]) {
    assert.equal(isNonshippingPath(file), false, String(file));
  }
});

test('Dev and QA pushes inspect their complete change from production and never hide runtime changes', async () => {
  const {determineValidationMode} = await load();
  const base = 'a'.repeat(40), head = 'b'.repeat(40);
  for (const lane of ['dev','qa']) {
    const ref = `refs/heads/${lane}`;
    const calls = [];
    const readGit = args => {
      calls.push(args);
      if (args[0] === 'rev-parse') return head;
      if (args[0] === 'merge-base' && args[1] === '--all') return base;
      if (args[0] === 'diff') return 'docs/software-team/research.md\0';
      return '';
    };
    assert.equal(determineValidationMode({...push(ref, base, head), readGit}), 'nonshipping');
    assert(calls.some(args => args[0] === 'merge-base' && args[2] === 'refs/remotes/origin/master'));
    assert.equal(determineValidationMode({...push(ref, base, head),
      readGit:args => args[0] === 'diff' ? 'teams-captions-saver/runtime.js\0docs/software-team/research.md\0' : readGit(args)}), 'candidate');
  }
});

test('release push, PR head and PR base always force the complete candidate gate', async () => {
  const {determineValidationMode} = await load();
  let reads = 0;
  const readGit = () => { reads += 1; throw new Error('must not inspect paths'); };
  for (const input of [push('refs/heads/release/6.0', 'a'.repeat(40), 'b'.repeat(40)),
    pullRequest('a'.repeat(40), 'release/6.0'),
    pullRequest('a'.repeat(40), 'codex/research', 'release/6.0')]) {
    assert.equal(determineValidationMode({...input, readGit}), 'candidate');
  }
  assert.equal(reads, 0);
});

test('a PR compares its pinned base with HEAD and supports the exact control-plane bootstrap', async t => {
  const {determineValidationMode, NONSHIPPING_CONTROL_FILES} = await load();
  const fixture = repository(t);
  for (const file of NONSHIPPING_CONTROL_FILES) fixture.write(file);
  fixture.write('docs/software-team/proposal.md');
  const head = fixture.commit('nonshipping control-plane bootstrap');
  assert.notEqual(head, fixture.base);
  assert.equal(determineValidationMode({...pullRequest(fixture.base), root:fixture.root}), 'nonshipping');
  fixture.write('teams-captions-saver/runtime.js', 'changed runtime\n');
  fixture.commit('mixed runtime change');
  assert.equal(determineValidationMode({...pullRequest(fixture.base), root:fixture.root}), 'candidate');
});

test('a codex push checks the whole branch so a later docs commit cannot launder runtime changes', async t => {
  const {determineValidationMode} = await load();
  const fixture = repository(t);
  fixture.git(['checkout', '-b', 'codex/research']);
  fixture.write('teams-captions-saver/runtime.js', 'changed runtime\n');
  const runtimeCommit = fixture.commit('earlier runtime change');
  fixture.write('docs/software-team/proposal.md');
  const head = fixture.commit('last commit only changes docs');
  assert.equal(determineValidationMode({...push('refs/heads/codex/research', runtimeCommit, head),
    root:fixture.root}), 'candidate');
  // The narrow last-commit diff is demonstrably harmless, which is why using it
  // instead of the complete branch would have missed the earlier runtime change.
  assert.equal(determineValidationMode({...pullRequest(runtimeCommit), root:fixture.root}), 'nonshipping');
});

test('a docs-only codex branch compares against the master merge base', async t => {
  const {determineValidationMode} = await load();
  const fixture = repository(t);
  fixture.git(['checkout', '-b', 'codex/research']);
  fixture.write('.agents/skills/software-team/SKILL.md');
  const head = fixture.commit('skill update');
  assert.equal(determineValidationMode({...push('refs/heads/codex/research', fixture.base, head),
    root:fixture.root}), 'nonshipping');
});

test('a content-identical ancestry merge requires no new artifact build but an earlier runtime change still does',async t=>{
  const {determineValidationMode}=await load();
  const fixture=repository(t);
  fixture.git(['checkout','-b','production-ancestry']);
  fixture.git(['commit','--allow-empty','-m','synthetic production-only ancestry']);
  fixture.git(['commit','--allow-empty','-m','second synthetic production-only ancestry']);
  fixture.git(['checkout','-b','codex/sync-production-ancestry',fixture.base]);
  fixture.git(['merge','--no-ff','production-ancestry','-m','return production ancestry without content changes']);
  const head=fixture.git(['rev-parse','HEAD']).trim();
  assert.notEqual(head,fixture.base);
  assert.equal(fixture.git(['diff','--name-only','-z',fixture.base,head]),'');
  assert.equal(fixture.git(['rev-parse',`${fixture.base}^{tree}`]),fixture.git(['rev-parse',`${head}^{tree}`]));
  assert.equal(determineValidationMode({...pullRequest(fixture.base,'codex/sync-production-ancestry','dev'),root:fixture.root}),'nonshipping');
  assert.equal(determineValidationMode({...push('refs/heads/codex/sync-production-ancestry',fixture.base,head),root:fixture.root}),'nonshipping');
  assert.equal(determineValidationMode({...pullRequest(fixture.base,'release/ancestry','dev'),root:fixture.root}),'candidate');

  fixture.git(['tag','-a','synthetic-base-alias',fixture.base,'-m','annotated tag is not the pinned commit identity']);
  const tag=fixture.git(['rev-parse','refs/tags/synthetic-base-alias']).trim();
  assert.notEqual(tag,fixture.base);
  assert.equal(determineValidationMode({...pullRequest(tag,'codex/sync-production-ancestry','dev'),root:fixture.root}),'candidate');

  fixture.write('teams-captions-saver/runtime.js','changed runtime remains on the branch\n');
  const runtime=fixture.commit('runtime change before empty final commit');
  fixture.git(['commit','--allow-empty','-m','empty final event must not hide the earlier runtime']);
  const runtimeHead=fixture.git(['rev-parse','HEAD']).trim();
  assert.equal(fixture.git(['diff','--name-only','-z',runtime,runtimeHead]),'');
  assert.equal(determineValidationMode({...push('refs/heads/codex/sync-production-ancestry',runtime,runtimeHead),root:fixture.root}),'candidate');
});

test('empty diff output reduces validation only with literal commit and complete equal-tree proof',async()=>{
  const {determineValidationMode,classifyChangedPaths}=await load();
  const base='a'.repeat(40),head='b'.repeat(40),tree='c'.repeat(40),other='d'.repeat(40);
  const readGit=args=>{
    if(args[0]==='rev-parse') return ({'HEAD^{commit}':head,[`${base}^{commit}`]:base,
      [`${head}^{commit}`]:head,[`${base}^{tree}`]:tree,[`${head}^{tree}`]:tree})[args[2]];
    if(args[0]==='merge-base'&&args[1]==='--all') return base;
    return '';
  };
  const classify=reader=>determineValidationMode({...pullRequest(base,'codex/ancestry','dev'),readGit:reader});
  assert.equal(classify(readGit),'nonshipping');
  assert.equal(classifyChangedPaths([]),'candidate','an empty path array alone is never proof');
  for(const invalid of ['',undefined,'malformed','0'.repeat(40),other]) {
    assert.equal(classify(args=>args[0]==='rev-parse'&&args[2]===`${base}^{tree}`?invalid:readGit(args)),'candidate');
    assert.equal(classify(args=>args[0]==='rev-parse'&&args[2]===`${head}^{tree}`?invalid:readGit(args)),'candidate');
  }
  for(const pinned of [base,head]) {
    assert.equal(classify(args=>args[0]==='rev-parse'&&args[2]===`${pinned}^{commit}`?other:readGit(args)),'candidate');
  }
  for(const failingCommand of ['cat-file','merge-base','diff']) {
    assert.equal(classify(args=>{if(args[0]===failingCommand) throw new Error('synthetic Git failure');return readGit(args);}),'candidate');
  }
  assert.equal(classify(args=>{if(args[0]==='rev-parse'&&args[2]===`${head}^{tree}`) throw new Error('missing tree');return readGit(args);}),'candidate');
  assert.equal(determineValidationMode({...pullRequest(head,'codex/ancestry','dev'),readGit}),'candidate','same-commit no-op events remain full-validation');
});

test('master pushes use event.before and reject a new or missing baseline', async t => {
  const {determineValidationMode} = await load();
  const fixture = repository(t);
  fixture.write('docs/software-team/proposal.md');
  const head = fixture.commit('docs on master');
  const classify = before => determineValidationMode({...push('refs/heads/master', before, head), root:fixture.root});
  assert.equal(classify(fixture.base), 'nonshipping');
  assert.equal(classify('0'.repeat(40)), 'candidate');
  assert.equal(classify(undefined), 'candidate');
  assert.equal(classify('f'.repeat(40)), 'candidate');
});

test('renaming runtime into an allowed documentation tree cannot hide the removed runtime path', async t => {
  const {determineValidationMode} = await load();
  const fixture = repository(t);
  fixture.write('docs/software-team/placeholder.md');
  fs.renameSync(path.join(fixture.root, 'teams-captions-saver/runtime.js'),
    path.join(fixture.root, 'docs/software-team/moved-runtime.md'));
  fixture.commit('move runtime into docs');
  assert.equal(determineValidationMode({...pullRequest(fixture.base), root:fixture.root}), 'candidate');
});

test('missing history, unknown events and mismatched pushed HEAD fail closed', async t => {
  const {determineValidationMode} = await load();
  const fixture = repository(t);
  fixture.write('docs/software-team/proposal.md');
  const head = fixture.commit('docs');
  for (const base of [undefined, '', '0'.repeat(40), 'bad', 'f'.repeat(40), `${fixture.base};echo unsafe`]) {
    assert.equal(determineValidationMode({...pullRequest(base), root:fixture.root}), 'candidate');
  }
  const invalid = [
    {eventName:'workflow_dispatch', ref:'refs/heads/master', event:{}},
    {...pullRequest(fixture.base), event:{}},
    {...push('refs/heads/master', fixture.base, head), event:{ref:'refs/heads/other', before:fixture.base, after:head}},
    push('refs/heads/master', fixture.base, fixture.base),
    push('refs/heads/feature/research', fixture.base, head)
  ];
  for (const input of invalid) assert.equal(determineValidationMode({...input, root:fixture.root}), 'candidate');
  fixture.git(['update-ref', '-d', 'refs/remotes/origin/master']);
  assert.equal(determineValidationMode({...push('refs/heads/codex/research', fixture.base, head),
    root:fixture.root}), 'candidate');
});

test('malformed diff output and Git errors cannot emit a reduced-validation route', async () => {
  const {determineValidationMode} = await load();
  for (const diff of ['', 'docs/software-team/a.md', 'docs/software-team/a.md\0\0',
    'docs/software-team/a.md\0teams-captions-saver/runtime.js\0']) {
    const readGit = args => args[0] === 'rev-parse' ? 'b'.repeat(40)
      : args[0] === 'diff' ? diff : '';
    assert.equal(determineValidationMode({...pullRequest('a'.repeat(40)), readGit}), 'candidate');
  }
  assert.equal(determineValidationMode({...pullRequest('a'.repeat(40)),
    readGit:() => { throw new Error('missing history'); }}), 'candidate');
});

test('the CLI writes only a safe mode enum and missing event data falls back to candidate', async t => {
  const fixture = repository(t);
  fixture.write('scripts/validation-routing.mjs', fs.readFileSync(path.join(__dirname, '../scripts/validation-routing.mjs'), 'utf8'));
  fixture.write('docs/software-team/proposal.md');
  const head = fixture.commit('classifier and docs');
  for (const file of ['release-metadata.mjs', 'release-status.mjs', 'release-state.mjs']) {
    fixture.write(`scripts/${file}`, fs.readFileSync(path.join(__dirname, '../scripts', file), 'utf8'));
  }
  const eventPath = path.join(fixture.root, 'synthetic-event.json');
  const outputPath = path.join(fixture.root, 'synthetic-output.txt');
  fs.writeFileSync(eventPath, JSON.stringify(push('refs/heads/master', fixture.base, head).event));
  const env = {...process.env, GITHUB_EVENT_PATH:eventPath, GITHUB_OUTPUT:outputPath,
    GITHUB_EVENT_NAME:'push', GITHUB_REF:'refs/heads/master'};
  const run = () => execFileSync(process.execPath, ['scripts/validation-routing.mjs'],
    {cwd:fixture.root, encoding:'utf8', env, windowsHide:true});
  assert.equal(run(), 'mode=nonshipping\n');
  fs.writeFileSync(eventPath, '{malformed event');
  assert.equal(run(), 'mode=candidate\n');
  fs.unlinkSync(eventPath);
  assert.equal(run(), 'mode=candidate\n');
  assert.equal(fs.readFileSync(outputPath, 'utf8'), 'mode=nonshipping\nmode=candidate\nmode=candidate\n');
});
