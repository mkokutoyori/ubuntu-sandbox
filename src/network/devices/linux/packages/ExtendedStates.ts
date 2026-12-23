import type { VirtualFileSystem } from '../VirtualFileSystem';
import { NATIVE_ARCHITECTURE } from './PackageInfo';

const APT_STATE_DIRECTORY = '/var/lib/apt';
export const EXTENDED_STATES_PATH = `${APT_STATE_DIRECTORY}/extended_states`;

export function automaticPackages(vfs: VirtualFileSystem): Set<string> {
  const stanzas = (vfs.readFile(EXTENDED_STATES_PATH) ?? '').split(/\n\s*\n/);
  return new Set(stanzas.filter((stanza) => /^Auto-Installed: 1$/m.test(stanza))
    .map((stanza) => /^Package: (\S+)$/m.exec(stanza)?.[1])
    .filter((name): name is string => name !== undefined));
}

export function markAutomatic(vfs: VirtualFileSystem, name: string, automatic: boolean): void {
  const known = automaticPackages(vfs);
  if (known.has(name) === automatic) return;
  if (automatic) known.add(name); else known.delete(name);
  if (!vfs.exists(APT_STATE_DIRECTORY)) vfs.mkdirp(APT_STATE_DIRECTORY, 0o755, 0, 0);
  const text = [...known].sort()
    .map((known) => `Package: ${known}\nArchitecture: ${NATIVE_ARCHITECTURE}\nAuto-Installed: 1\n\n`).join('');
  vfs.writeFile(EXTENDED_STATES_PATH, text, 0, 0, 0o022);
}
