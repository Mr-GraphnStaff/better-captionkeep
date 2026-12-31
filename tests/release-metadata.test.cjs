const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = 'a'.repeat(40), head = 'b'.repeat(40);

async function fixture() {
  const api = await import('../scripts/release-metadata.mjs');
  const status = await import('../scripts/release-status.mjs');
  const {releaseStatePaths} = await import('../scripts/release-state.mjs');
  const before = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/release-state/6.0.3.json'), 'utf8'));
  // The live record can already be released; this scenario always starts before publication.
  before.state = 'candidate';
  for (const gate of ['storeApproval', 'publicParity', 'installedUpgrade']) before.releaseGates[gate] = false;
  const after = structuredClone(before);
  for (const gate of ['storeApproval', 'publicParity', 'installedUpgrade']) after.releaseGates[gate] = true;
  after.state = 'released';
  const routes = releaseStatePaths(before.version);
  const docs = Object.fromEntries(routes.documents.map(file => [file, status.renderReleaseStatus(after)]));
  const paths = [routes.record, ...routes.documents];
  const modes = {};
  const readGit = args => {
    if (args[0] === 'ls-tree') return `${modes[args[4]] || '100644'} blob ${'c'.repeat(40)}\t${args[4]}\0`;
    assert.equal(args[0], 'show');
    const [ref, file] = args[1].split(':');
    if (file === 'teams-captions-saver/manifest.json') return JSON.stringify({version:before.version});
    if (file === routes.record) return JSON.stringify(ref === base ? before : after);
    if (file in docs) return docs[file];
    throw new Error('Unknown file');
  };
  return {api, before, after, docs, paths, modes, routes, readGit,
    check() { return api.isReleaseMetadataChange({base, head, paths, readGit}); }};
}

test('publication status updates validate without changing frozen source identity', async () => {
  const f = await fixture();
  assert.equal(f.check(), true);
  f.after.state = 'candidate';
  const {renderReleaseStatus} = await import('../scripts/release-status.mjs');
  for (const file of f.routes.documents) f.docs[file] = renderReleaseStatus(f.after);
  assert.equal(f.check(), true);
});

test('metadata route rejects changes to identity, exceptions, acceptance, certification and extra fields', async () => {
  for (const mutate of [
    r => {r.candidate.commit = 'd'.repeat(40);},
    r => {r.candidate.hashes.chrome = 'e'.repeat(64);},
    r => {r.candidate.frozen = false;},
    r => {r.candidate.ownerException.reason += ' changed';},
    r => {r.candidate.promotion.approvedBy = 'other';},
    r => {r.liveCertification.chrome = 'passed';},
    r => {r.releaseGates.fullScopeAcceptance = true;},
    r => {r.boardEpic++;},
    r => {r.branch = 'other';},
    r => {r.extra = true;}
  ]) {
    const f = await fixture(); mutate(f.after);
    assert.equal(f.check(), false, mutate.toString());
  }
});

test('metadata route fails closed on runtime, workflow, tooling, new evidence, deletes and symlinks', async () => {
  for (const file of ['teams-captions-saver/service_worker.js', '.github/workflows/release.yml',
    'scripts/validation-routing.mjs', 'scripts/release-status.mjs', 'docs/release-state/new-evidence.md']) {
    const f = await fixture(); f.paths.push(file); assert.equal(f.check(), false, file);
  }
  for (const mode of ['120000', '160000', '100755']) {
    const f = await fixture(); f.modes[f.routes.record] = mode; assert.equal(f.check(), false, mode);
  }
  const f = await fixture(); delete f.docs[f.routes.documents[0]]; assert.equal(f.check(), false);
});

test('metadata route rejects contradictory generated status and regressed publication checks', async () => {
  const f = await fixture(); f.docs['readme.md'] += '\n' + f.docs['readme.md'];
  assert.equal(f.check(), false);
  const g = await fixture(); g.docs['readme.md'] = g.docs['readme.md'].replace('is released', 'is candidate');
  assert.equal(g.check(), false);
  const h = await fixture(); h.before.releaseGates.storeApproval = true; h.after.releaseGates.storeApproval = false;
  h.after.state = 'candidate'; assert.equal(h.check(), false);
});
