import {readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL, fileURLToPath} from 'node:url';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readReleaseState,releaseStatePaths} from './release-state.mjs';
import {isNonshippingPath} from './validation-routing.mjs';

const BROWSERS = ['chrome', 'edge', 'brave', 'firefox', 'opera'];
const ARTIFACTS = [...BROWSERS, 'chrome-store', 'edge-store', 'sbom'];
const GATES = ['fullScopeAcceptance', 'accessibilityAndFailureUat', 'artworkApproved',
  'unchangedWindow', 'storeApproval', 'publicParity', 'installedUpgrade'];
const EXCEPTION_GATES = ['fullScopeAcceptance', 'accessibilityAndFailureUat', 'unchangedWindow'];
// Retain the historical export for callers explicitly inspecting the 6.0 record.
export const statusDocuments = ['readme.md', 'docs/RELEASE-6.0.md', 'docs/wiki/Release-Status.md'];

export function inspectCandidateIdentity({root, candidateCommit,version='6.0.0'} = {}) {
  if (!/^[a-f0-9]{40}$/i.test(candidateCommit || '')) throw new Error('Invalid frozen candidate source commit');
  const routes=releaseStatePaths(version);
  const candidateMetadataDocuments=new Set([routes.record,...routes.documents]);
  const run = args => execFileSync('git', args, {cwd:root, encoding:'utf8', windowsHide:true}).trim();
  const head = run(['rev-parse','HEAD']);
  if (head !== candidateCommit) {
    try {
      execFileSync('git', ['merge-base','--is-ancestor',candidateCommit,head], {cwd:root,stdio:'ignore',windowsHide:true});
    } catch {
      throw new Error('Frozen candidate source is not an ancestor of the release metadata commit');
    }
  }
  // Committed paths that validate.yml already admitted as nonshipping ("does not
  // change frozen-candidate inputs") are not candidate drift. --no-renames keeps a
  // shipping file renamed into a nonshipping path visible as a deletion.
  // Uncommitted working-tree changes stay strict.
  const committed = head === candidateCommit ? [] : run(['diff','--name-only','--no-renames',`${candidateCommit}..${head}`])
    .split(/\r?\n/).filter(Boolean)
    .filter(file => !candidateMetadataDocuments.has(file) && !isNonshippingPath(file));
  const working = run(['status','--porcelain','--untracked-files=normal'])
    .split(/\r?\n/).filter(Boolean).filter(line => !candidateMetadataDocuments.has(line.slice(3)));
  return {commit:candidateCommit, head, changes:[...committed, ...working]};
}

// An owner exception accepts named unfinished checks; it never records them as passed.
function ownerException(record) {
  const exception = record.candidate?.ownerException;
  if (!exception) return null;
  const candidate = record.candidate;
  if (!candidate.frozen || exception.commit !== candidate.commit || !exception.hashes
      || Object.keys(exception.hashes).length !== ARTIFACTS.length
      || ARTIFACTS.some(name => exception.hashes[name] !== candidate.hashes?.[name])) {
    throw new Error('Owner exception is not bound to the frozen source and every artifact');
  }
  for (const field of ['approvedBy', 'reason']) {
    if (typeof exception[field] !== 'string' || !exception[field].trim() || exception[field].length > 2000) {
      throw new Error(`Owner exception requires explicit ${field}`);
    }
  }
  if (typeof exception.approvedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(exception.approvedAt)
      || !Number.isFinite(Date.parse(exception.approvedAt))) throw new Error('Owner exception requires an approval timestamp');
  for (const [field, allowed] of [['waivedGates', EXCEPTION_GATES], ['waivedLiveCertification', BROWSERS]]) {
    const values = exception[field];
    if (!Array.isArray(values) || new Set(values).size !== values.length
        || values.some(value => !allowed.includes(value))) throw new Error(`Invalid owner exception scope: ${field}`);
  }
  if (!exception.waivedGates.length && !exception.waivedLiveCertification.length) throw new Error('Owner exception has no scope');
  for (const browser of exception.waivedLiveCertification) {
    if (record.liveCertification[browser] === 'failed') throw new Error('Owner exception cannot waive a failed live certification');
  }
  validateReportIdentity(exception.evidence);
  return exception;
}

function validateReportIdentity(report) {
  if (!report || typeof report.path !== 'string' || !report.path || report.path.includes('\\')
      || report.path.split('/').some(part => !part || part === '.' || part === '..')
      || path.isAbsolute(report.path) || /^[a-z]:/i.test(report.path)
      || !/^[a-f0-9]{64}$/i.test(report.sha256 || '')) throw new Error('Missing candidate acceptance report identity');
}

export function validateReleaseStatus(record, version) {
  if (record.product !== 'Better CaptionKeep' || record.version !== version) throw new Error('Release identity mismatch');
  if (typeof record.branch !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9_.\/-]*$/.test(record.branch)
      || record.branch.includes('..') || record.branch.endsWith('/')) throw new Error('Invalid source branch identity');
  if (!['development', 'candidate', 'released'].includes(record.state)) throw new Error('Unknown release state');
  if (!Array.isArray(record.requiredBrowsers) || record.requiredBrowsers.length !== BROWSERS.length
      || !BROWSERS.every(browser => record.requiredBrowsers.includes(browser))) throw new Error('Five-browser commitment is incomplete');
  for (const browser of BROWSERS) {
    if (!['pending', 'passed', 'failed', 'blocked'].includes(record.liveCertification?.[browser])) throw new Error(`Missing live certification: ${browser}`);
  }
  for (const gate of GATES) if (typeof record.releaseGates?.[gate] !== 'boolean') throw new Error(`Missing release gate: ${gate}`);
  if (!Number.isInteger(record.boardEpic) || record.boardEpic <= 0) throw new Error('Missing authoritative Board epic');
  if (!record.candidate || typeof record.candidate.frozen !== 'boolean') throw new Error('Missing candidate state');
  if (record.state === 'development' && record.candidate.frozen) throw new Error('Development cannot claim a frozen candidate');
  if (Object.keys(record.candidate.hashes || {}).some(name => /byomcp/i.test(name))) {
    throw new Error('Deferred MCP artifacts cannot be promoted with 6.0');
  }
  const exception = ownerException(record);
  const waivedGate = gate => exception?.waivedGates.includes(gate);
  if (record.state !== 'development') {
    if (!record.candidate.frozen || !/^[a-f0-9]{40}$/i.test(record.candidate.commit || '')
        || !record.candidate.hashes || ARTIFACTS.some(name => !/^[a-f0-9]{64}$/i.test(record.candidate.hashes[name] || ''))) throw new Error('Frozen candidate requires exact commit and artifact hashes for all browser/Store packages and SBOM');
    if (!BROWSERS.every(browser => record.liveCertification[browser] === 'passed' || exception?.waivedLiveCertification.includes(browser))
        || !(record.releaseGates.fullScopeAcceptance || waivedGate('fullScopeAcceptance'))
        || !(record.releaseGates.accessibilityAndFailureUat || waivedGate('accessibilityAndFailureUat'))
        || !record.releaseGates.artworkApproved) throw new Error('Candidate acceptance/certification remains open');
  }
  if (record.state === 'released' && GATES.some(gate => !record.releaseGates[gate] && !waivedGate(gate))) throw new Error('Release still has open gates');
  return record;
}

export function requireFrozenCandidate(record) {
  if (record.state !== 'candidate' || !record.candidate?.frozen) {
    throw new Error('Release packaging requires an explicitly frozen candidate');
  }
  return record;
}

export function verifyCandidateArtifacts(record, {commit, hashes, workingTreeDirty = false} = {}) {
  if (record.state === 'development') return {verified:false, reason:'development'};
  // A released record keeps its frozen candidate; rebuilding it must still reproduce
  // the frozen commit and hashes. Store packaging (--require-candidate) stays candidate-only.
  if (!['candidate', 'released'].includes(record.state) || !record.candidate?.frozen) {
    throw new Error('Artifact verification requires a frozen candidate or released record');
  }
  if (commit !== record.candidate.commit) throw new Error('Built source commit differs from the frozen candidate');
  if (workingTreeDirty) throw new Error('Frozen candidate build contains unreviewed working-tree changes');
  for (const name of ARTIFACTS) {
    const actual = hashes?.[name];
    if (!/^[a-f0-9]{64}$/i.test(actual || '')
        || actual.toLowerCase() !== record.candidate.hashes[name].toLowerCase()) {
      throw new Error(`Built artifact differs from frozen candidate: ${name}`);
    }
  }
  return {verified:true};
}

// CAP-09/10/12: promotion consumes evidence for the same immutable candidate.
// The normal development/package gate intentionally does not invoke this guard.
export async function verifyStorePromotion({channel, action, target, packagePath, version,
  read = readFile, identity, now = Date.now(), root = fileURLToPath(new URL('../', import.meta.url))} = {}) {
  if (!['chrome', 'edge'].includes(channel)) throw new Error('Invalid Store promotion channel');
  assertVerifiableStoreAction(action);
  const manifest = JSON.parse(await read(path.join(root, 'teams-captions-saver/manifest.json'), 'utf8'));
  const {record}=await readReleaseState(root,{version:manifest.version,read});
  validateReleaseStatus(record, manifest.version);
  if (record.state !== 'candidate' || !record.candidate.frozen) throw new Error('Store promotion requires a frozen candidate');
  if (version && version !== record.version) throw new Error('Store promotion version mismatch');
  const exception = ownerException(record);
  for (const gate of ['fullScopeAcceptance','accessibilityAndFailureUat','artworkApproved','unchangedWindow']) {
    if (!record.releaseGates[gate] && !exception?.waivedGates.includes(gate)) throw new Error(`Store promotion gate remains open: ${gate}`);
  }
  const candidate = record.candidate, evidence = candidate.promotion;
  const bound = value => value?.commit === candidate.commit && value.hashes
    && ARTIFACTS.every(name => value.hashes[name] === candidate.hashes[name]);
  if (!bound(evidence) || typeof evidence.approvedBy !== 'string' || !evidence.approvedBy.trim()
      || evidence.approvedBy.length > 200) throw new Error('Missing or stale candidate promotion approval');
  if (typeof target !== 'string' || !target || evidence.targets?.[channel] !== target) {
    throw new Error('Store target differs from candidate approval');
  }
  const unfinishedAcceptance = ['fullScopeAcceptance', 'accessibilityAndFailureUat']
    .filter(gate => !record.releaseGates[gate]);
  const acceptanceException = unfinishedAcceptance.length > 0
    && unfinishedAcceptance.every(gate => exception?.waivedGates.includes(gate));
  if (!bound(evidence.uat) || typeof evidence.uat.passed !== 'boolean'
      || (!evidence.uat.passed && !acceptanceException)) throw new Error('Missing or stale candidate UAT evidence');
  if (!bound(evidence.permissionDelta) || evidence.permissionDelta.approved !== true) throw new Error('Missing or stale permission delta approval');
  const reports = [evidence.uat.report, evidence.permissionDelta.report];
  if (exception) {
    if (!Number.isFinite(now) || Date.parse(exception.approvedAt) > now) throw new Error('Owner exception approval is in the future');
    reports.push(exception.evidence);
  }
  for (const report of reports) {
    validateReportIdentity(report);
    if (createHash('sha256').update(await read(path.join(root, report.path))).digest('hex') !== report.sha256.toLowerCase()) {
      throw new Error('Candidate acceptance report changed');
    }
  }
  const started = Date.parse(evidence.unchangedSince);
  if (typeof evidence.unchangedSince !== 'string' || !Number.isFinite(started) || !Number.isFinite(now)
      || started > now || (!exception?.waivedGates.includes('unchangedWindow') && now - started < 48 * 60 * 60 * 1000)) throw new Error('Candidate has not completed the 48-hour unchanged window');
  // candidate.commit identifies the reviewed source commit. A later metadata-only
  // commit records hashes and gates without creating an impossible self-reference.
  const observed = identity ? await identity() : inspectCandidateIdentity({root, candidateCommit:candidate.commit,version:record.version});
  if (observed?.commit !== candidate.commit || !Array.isArray(observed.changes) || observed.changes.length) {
    throw new Error('Candidate source commit changed or worktree contains unreviewed changes');
  }
  const filename = packagePath || path.join(root, 'dist', 'prod',
    channel === 'chrome' ? `better_captionkeep-chrome-${record.version}.zip` : `better_captionkeep-${record.version}.zip`);
  const bytes = await read(filename);
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (digest !== candidate.hashes[`${channel}-store`].toLowerCase()) throw new Error('Store package differs from frozen candidate hash');
  return {bytes, packagePath:filename, version:record.version, sha256:digest};
}

export function assertVerifiableStoreAction(action) {
  if (action === 'publish-staged' || action?.startsWith('submit-existing')) {
    throw new Error('Existing Store drafts cannot be verified against the candidate bytes. Use a fresh upload-and-submit action; staged publication requires independently verified immutable remote revision evidence and is disabled.');
  }
}

export function renderReleaseStatus(record) {
  const {start:START,end:END,key}=releaseStatePaths(record.version);
  const pending = BROWSERS.filter(browser => record.liveCertification[browser] !== 'passed');
  const open = GATES.filter(gate => !record.releaseGates[gate]);
  const exception = ownerException(record);
  const exceptionStatus = exception ? `\n> Owner publication exception: ${exception.approvedBy}; accepted unfinished gates: ${exception.waivedGates.join(', ') || 'none'}; live certifications: ${exception.waivedLiveCertification.join(', ') || 'none'}. These checks remain unpassed.` : '';
  const history=record.version==='6.0.0'?'This status does not change historical 5.4 publication records.':'This development record does not change prior publication records or inherit prior owner exceptions.';
  return `${START}\n> **${key} delivery status:** ${record.version} is ${record.state} on \`${record.branch}\`. Candidate frozen: ${record.candidate.frozen ? 'yes' : 'no'}.\n> Live provider certification outstanding: ${pending.join(', ') || 'none'}.\n> Open release gates: ${open.join(', ') || 'none'}. Azure Boards epic: **#${record.boardEpic}**.${exceptionStatus}\n> ${history}\n${END}`;
}

export function reconcileStatusDocument(text, record, write = false) {
  const {start:START,end:END}=releaseStatePaths(record.version);
  const start = text.indexOf(START), end = text.indexOf(END);
  if (start < 0 || end < start || text.indexOf(START, start + START.length) !== -1
      || text.indexOf(END, end + END.length) !== -1) throw new Error('Missing or duplicate generated status boundary');
  const expected = renderReleaseStatus(record);
  const actual = text.slice(start, end + END.length).replaceAll('\r\n', '\n');
  if (!write && actual !== expected) throw new Error('Release status contradicts the authoritative record; run release-status.mjs --write');
  return text.slice(0, start) + expected + text.slice(end + END.length);
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const manifest = JSON.parse(await readFile(path.join(root, 'teams-captions-saver/manifest.json'), 'utf8'));
  const index=process.argv.indexOf('--version');
  const version=index<0?manifest.version:process.argv[index+1];
  const {record,routes}=await readReleaseState(root,{version});
  validateReleaseStatus(record,version);
  if (process.argv.includes('--require-candidate')) requireFrozenCandidate(record);
  for (const file of routes.documents) {
    const absolute = path.join(root, file);
    const text = await readFile(absolute, 'utf8');
    const updated = reconcileStatusDocument(text, record, process.argv.includes('--write'));
    if (process.argv.includes('--write')) await writeFile(absolute, updated, 'utf8');
  }
  console.log(`Verified ${record.version} release status across ${routes.documents.length} views; state=${record.state}.`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
