import { readAptConfiguration } from './AptConfiguration';
import type { PackageHost } from './PackageInstaller';

const ARCHIVE_CONTENT = '!<arch>\n';
const ARCHIVE_NAME = /^([^_]+)_([^_]+)_[^_]+\.deb$/;

export interface PackageArchive {
  readonly name: string;
  readonly version: string;
  readonly arch: string;
}

export function archiveFileName({ name, version, arch }: PackageArchive): string {
  return `${name}_${version.replace(/:/g, '%3a')}_${arch}.deb`;
}

function archivesDirectory(host: PackageHost): string {
  return readAptConfiguration(host.vfs).findDirectory('Dir::Cache::archives').replace(/\/$/, '');
}

export function storeArchives(host: PackageHost, archives: readonly PackageArchive[]): void {
  const directory = archivesDirectory(host);
  host.vfs.mkdirp(`${directory}/partial`, 0o755, 0, 0);
  for (const archive of archives) {
    const path = `${directory}/${archiveFileName(archive)}`;
    if (!host.vfs.exists(path)) host.vfs.writeFile(path, ARCHIVE_CONTENT, 0, 0, 0o022);
  }
}

function storedArchives(host: PackageHost): Array<{ path: string; name: string; version: string; size: number }> {
  const directory = archivesDirectory(host);
  return (host.vfs.listDirectory(directory) ?? []).flatMap((entry) => {
    const match = ARCHIVE_NAME.exec(entry.name);
    const path = `${directory}/${entry.name}`;
    return match === null ? [] : [{ path, name: match[1], version: match[2].replace(/%3a/g, ':'), size: host.vfs.resolveInode(path)?.size ?? 0 }];
  });
}

export function removeArchives(host: PackageHost): void {
  for (const { path } of storedArchives(host)) host.vfs.deleteFile(path);
}

export function removeObsoleteArchives(host: PackageHost, downloadable: (name: string) => readonly string[], simulate: boolean): string[] {
  const obsolete = storedArchives(host).filter((archive) => !downloadable(archive.name).includes(archive.version));
  if (!simulate) for (const { path } of obsolete) host.vfs.deleteFile(path);
  return obsolete.map((archive) => `Del ${archive.name} ${archive.version} [${archive.size} B]`);
}
