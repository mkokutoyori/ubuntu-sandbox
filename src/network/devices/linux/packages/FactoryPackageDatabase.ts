import { DPKG_INFO_DIRECTORY, writeDpkgText } from './PackageInfo';
import { DPKG_STATUS_PATH, packageRecords, type PackageStateHost } from './PackageState';

interface DpkgText {
  readonly path: string;
  readonly text: string;
}

export interface MachineImage {
  readonly shipped: object;
  readonly additions: string;
}

const textsByImage = new WeakMap<object, Map<string, readonly DpkgText[]>>();

function writtenTexts({ vfs }: PackageStateHost): DpkgText[] {
  const names = (vfs.listDirectory(DPKG_INFO_DIRECTORY) ?? []).filter(({ inode }) => inode.type === 'file').map(({ name }) => `${DPKG_INFO_DIRECTORY}/${name}`);
  return [...names, DPKG_STATUS_PATH].map((path) => ({ path, text: vfs.readFile(path) ?? '' }));
}

export function openFactoryPackageDatabase({ shipped, additions }: MachineImage, host: PackageStateHost): void {
  const variants = textsByImage.get(shipped) ?? new Map<string, readonly DpkgText[]>();
  textsByImage.set(shipped, variants);
  const known = variants.get(additions);
  if (known === undefined || host.vfs.exists(DPKG_STATUS_PATH)) {
    const factory = !host.vfs.exists(DPKG_STATUS_PATH);
    packageRecords(host);
    if (factory) variants.set(additions, writtenTexts(host));
    return;
  }
  host.vfs.mkdirp(DPKG_INFO_DIRECTORY, 0o755, 0, 0);
  for (const { path, text } of known) writeDpkgText(host.vfs, path, text);
}
