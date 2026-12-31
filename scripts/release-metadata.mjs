import {releaseStatePaths} from './release-state.mjs';
import {validateReleaseStatus, reconcileStatusDocument} from './release-status.mjs';

const publicationGates = ['storeApproval', 'publicParity', 'installedUpgrade'];
const canonical = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object'
  && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);

// This validates a status update against its base, never a package or Store upload.
// All frozen identity, owner exceptions and acceptance evidence must be preserved.
export function isReleaseMetadataChange({base, head, paths, readGit}) {
  try {
    const read = (ref, file) => {
      const entry = readGit(['ls-tree', '-z', ref, '--', file]);
      if (!/^100644 blob [a-f0-9]{40}\t[^\0]+\0$/.test(entry)) throw new Error('Expected one regular tracked file');
      return readGit(['show', `${ref}:${file}`]);
    };
    const manifest = JSON.parse(read(base, 'teams-captions-saver/manifest.json'));
    const routes = releaseStatePaths(manifest.version);
    const allowed = new Set([routes.record, ...routes.documents]);
    if (!paths.length || !paths.includes(routes.record) || !paths.every(file => allowed.has(file))) return false;
    if (read(base, 'teams-captions-saver/manifest.json') !== read(head, 'teams-captions-saver/manifest.json')) return false;
    const before = validateReleaseStatus(JSON.parse(read(base, routes.record)), manifest.version);
    const after = validateReleaseStatus(JSON.parse(read(head, routes.record)), manifest.version);
    if (!['candidate', 'released'].includes(before.state) || !before.candidate?.frozen
        || !['candidate', 'released'].includes(after.state)
        || (before.state === 'released' && after.state !== 'released')) return false;
    const immutable = record => {
      const copy = structuredClone(record);
      delete copy.state;
      for (const gate of publicationGates) delete copy.releaseGates[gate];
      return canonical(copy);
    };
    if (immutable(before) !== immutable(after)) return false;
    for (const gate of publicationGates) {
      if (typeof after.releaseGates[gate] !== 'boolean'
          || (before.releaseGates[gate] && !after.releaseGates[gate])) return false;
    }
    for (const file of routes.documents) reconcileStatusDocument(read(head, file), after);
    return true;
  } catch {
    return false;
  }
}
