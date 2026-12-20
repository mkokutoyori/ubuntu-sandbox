import { findPackage } from '../packages/PackageDatabase';
import { parseDebianVersion } from '../packages/DebianVersion';

export function bindVersionOf(packageName: 'bind9' | 'dnsutils'): string {
  const version = parseDebianVersion(findPackage(packageName)!.version)!;
  return `${version.upstream}-${version.revision}-Ubuntu`;
}

export function bindPackageVersion(): string {
  return bindVersionOf('bind9');
}

export function bindStatusVersion(): string {
  return `BIND ${bindPackageVersion()} (Extended Support Version) <id:>`;
}
