import { formatLocalTime } from '../system/SystemInfo';
import type { PackageEntry } from './PackageDatabase';

const DPKG_CONFIGURATION = '/etc/dpkg/dpkg.cfg';
const NO_VERSION = '<none>';

export interface DpkgLogHost {
  readonly vfs: {
    readFile(path: string): string | null;
    exists(path: string): boolean;
    writeFile(path: string, content: string, uid: number, gid: number, umask: number, append?: boolean): unknown;
  };
  nowMs(): number;
  zone(): string | undefined;
}

export interface PackageChange {
  readonly entry: PackageEntry;
  readonly from?: string;
  readonly to: string;
}

export interface PackageRemoval {
  readonly entry: PackageEntry;
  readonly version: string;
  readonly wasInstalled: boolean;
  readonly leavesConfiguration: boolean;
}

export class DpkgLog {
  constructor(private readonly host: DpkgLogHost) {}

  private write(lines: readonly string[]): void {
    const { vfs } = this.host;
    const file = /^log[= ]\s*(\S+)/m.exec(vfs.readFile(DPKG_CONFIGURATION) ?? '')?.[1];
    if (file === undefined || lines.length === 0) return;
    const stamp = formatLocalTime('%Y-%m-%d %H:%M:%S', this.host.nowMs(), this.host.zone());
    vfs.writeFile(file, lines.map((line) => `${stamp} ${line}\n`).join(''), 0, 0, 0o022, true);
  }

  unpacked(changes: readonly PackageChange[]): void {
    if (changes.length === 0) return;
    this.write(['startup archives unpack', ...changes.flatMap(({ entry, from, to }) => {
      const name = architectureName(entry);
      if (from === undefined) return [`install ${name} ${NO_VERSION} ${to}`, `status half-installed ${name} ${to}`, `status unpacked ${name} ${to}`];
      return [
        `upgrade ${name} ${from} ${to}`,
        ...['half-configured', 'unpacked', 'half-installed'].map((status) => `status ${status} ${name} ${from}`), `status unpacked ${name} ${to}`,
      ];
    })]);
  }

  configured(changes: readonly PackageChange[]): void {
    this.write(['startup packages configure', ...changes.flatMap(({ entry, to }) => {
      const name = architectureName(entry);
      return [`configure ${name} ${to} ${NO_VERSION}`, ...['unpacked', 'half-configured', 'installed'].map((status) => `status ${status} ${name} ${to}`)];
    })]);
  }

  removed(action: 'remove' | 'purge', removals: readonly PackageRemoval[]): void {
    if (removals.length === 0) return;
    this.write([`startup packages ${action}`, ...removals.flatMap(({ entry, version, wasInstalled, leavesConfiguration }) => {
      const name = architectureName(entry);
      const at = (status: string): string => `status ${status} ${name} ${version}`;
      const lines = wasInstalled
        ? [at('installed'), `remove ${name} ${version} ${NO_VERSION}`, at('half-configured'), at('half-installed'), at('config-files')]
        : [at('config-files')];
      if (action === 'purge' && leavesConfiguration) lines.push(`purge ${name} ${version} ${NO_VERSION}`);
      return action === 'purge' || !leavesConfiguration ? [...lines, `status not-installed ${name} ${NO_VERSION}`] : lines;
    })]);
  }

  purgedPending(removals: readonly PackageRemoval[]): void {
    if (removals.length === 0) return;
    this.write(['startup packages purge', ...removals.flatMap(({ entry, version }) => {
      const name = architectureName(entry);
      return [`purge ${name} ${version} ${NO_VERSION}`, `status config-files ${name} ${version}`, `status not-installed ${name} ${NO_VERSION}`];
    })]);
  }
}

export const architectureName = (entry: PackageEntry): string => `${entry.name}:${entry.arch}`;
