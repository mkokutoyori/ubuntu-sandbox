import { newGuid } from '@/powershell/runtime/newGuid';
import { formatDotNetDate } from '@/powershell/runtime/dotnetDateFormat';
import { driveLetterOf, uncRootOf } from '../windowsPath';
import { ERROR_FILE_CORRUPT, ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND } from '../win32ErrorText';
import type { WindowsFileSystem } from '../WindowsFileSystem';
import { nodeAt, packImage, recoverNode, selectedImageOf, unpackImage, type ImageNode, type RecoveryOptions, type RecoveryTally } from './BackupImage';
import type { ShadowCopyStore } from './ShadowCopyStore';

const IMAGE_FOLDER = 'WindowsImageBackup';
const LOCAL_CATALOG = 'C:\\System Volume Information\\WindowsImageBackup\\Catalog\\GlobalCatalog';
const LOG_FOLDER = 'C:\\Windows\\Logs\\WindowsServerBackup';
const SYSTEM_STATE_FILE = 'SystemState.xml';
const NEVER_BACKED_UP = ['system volume information', '$recycle.bin', 'windowsimagebackup', 'pagefile.sys', 'hiberfil.sys'];

export interface BackupVersion {
  readonly createdMs: number;
  readonly machine: string;
  readonly target: string;
  readonly folder: string;
  readonly snapshotId?: string;
  readonly volumes: readonly { readonly volume: string; readonly file: string; readonly selections: readonly string[] }[];
  readonly systemState: boolean;
  readonly bareMetal: boolean;
}

export interface SystemStatePort {
  capture(): string;
  restore(state: string): void;
}

export interface BackupHost {
  readonly fs: WindowsFileSystem;
  readonly shadows: ShadowCopyStore;
  readonly systemState: SystemStatePort;
  hostname(): string;
  nowMs(): number;
}

export interface BackupRequest {
  readonly target: string;
  readonly include: readonly string[];
  readonly exclude: readonly string[];
  readonly systemState: boolean;
  readonly bareMetal: boolean;
}

export interface BackupOutcome {
  readonly version: BackupVersion;
  readonly log: string;
  readonly files: number;
}

const utc = (ms: number): Date => {
  const instant = new Date(ms);
  return new Date(instant.getUTCFullYear(), instant.getUTCMonth(), instant.getUTCDate(), instant.getUTCHours(), instant.getUTCMinutes(), instant.getUTCSeconds());
};

export const versionIdentifier = (ms: number): string => formatDotNetDate(utc(ms), 'MM/dd/yyyy-HH:mm');

const isRemoteTarget = (target: string): boolean => uncRootOf(target) !== null;
const targetRoot = (target: string): string => target.replace(/\\+$/, '');
const relativeOf = (path: string): string => path.slice(3).replace(/\\+$/, '');

const countFiles = (node: ImageNode): number => (node.type === 'file' ? 1 : (node.children ?? []).reduce((sum, child) => sum + countFiles(child), 0));

const matcher = (pattern: string): ((path: string) => boolean) => {
  const key = pattern.toLowerCase();
  if (!key.includes('*')) return path => path === key || path.startsWith(`${key}\\`);
  const expression = new RegExp(`^${key.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^\\\\]*')}$`);
  return path => expression.test(path);
};

export class WindowsImageBackup {
  constructor(private readonly host: BackupHost) {}

  versions(target?: string, machine: string = this.host.hostname()): readonly BackupVersion[] {
    if (target === undefined) return this.readCatalog(LOCAL_CATALOG);
    return this.readCatalog(this.catalogOf(target, machine)).map(version => this.relocated(version, target));
  }

  find(identifier: string, target?: string, machine?: string): BackupVersion | null {
    return [...this.versions(target, machine)].reverse().find(version => versionIdentifier(version.createdMs) === identifier) ?? null;
  }

  run(request: BackupRequest): BackupOutcome | string {
    const { fs, shadows } = this.host;
    const root = targetRoot(request.target);
    if (!fs.isDirectory(isRemoteTarget(root) ? root : `${root}\\`)) return ERROR_PATH_NOT_FOUND;
    const missing = request.include.find(path => !fs.exists(path.length === 2 ? `${path}\\` : path) && !path.includes('*'));
    if (missing !== undefined) return ERROR_FILE_NOT_FOUND;
    const createdMs = this.host.nowMs();
    const volumes = [...new Set([...request.include.map(path => `${driveLetterOf(path)}:`), ...(request.bareMetal || request.systemState ? ['C:'] : [])])];
    const home = `${root}\\${IMAGE_FOLDER}\\${this.host.hostname()}`;
    const folder = `Backup ${formatDotNetDate(utc(createdMs), 'yyyy-MM-dd HHmmss')}`;
    return fs.withoutInspection(() => {
      if (isRemoteTarget(root)) for (const stale of fs.listDirectory(home)) if (stale.name.startsWith('Backup ')) fs.rmdirRecursive(`${home}\\${stale.name}`);
      const made = fs.mkdirp(`${home}\\${folder}`);
      if (!made.ok) return made.error ?? ERROR_PATH_NOT_FOUND;
      const written: Array<BackupVersion['volumes'][number]> = [];
      let files = 0;
      for (const volume of volumes) {
        const shadow = shadows.create(volume, 'ApplicationRollback');
        if (shadow === null) return ERROR_PATH_NOT_FOUND;
        const selections = request.bareMetal && volume === 'C:' ? [''] : request.include.filter(path => driveLetterOf(path) === volume[0]).map(relativeOf);
        const excluded = [...NEVER_BACKED_UP, ...request.exclude.filter(path => driveLetterOf(path) === volume[0]).map(relativeOf)].map(matcher);
        const image = selectedImageOf(shadow.root, selections, relative => excluded.some(matches => matches(relative.toLowerCase())));
        shadows.release(shadow);
        const file = `${newGuid()}.vhdx`;
        const stored = fs.createFile(`${home}\\${folder}\\${file}`, packImage(volume, image));
        if (!stored.ok) return stored.error ?? ERROR_PATH_NOT_FOUND;
        files += countFiles(image);
        written.push({ volume, file, selections });
      }
      if (request.systemState || request.bareMetal) fs.createFile(`${home}\\${folder}\\${SYSTEM_STATE_FILE}`, this.host.systemState.capture());
      const version: BackupVersion = {
        createdMs, machine: this.host.hostname(), target: root, folder: `${home}\\${folder}`, volumes: written,
        ...(isRemoteTarget(root) ? {} : { snapshotId: `{${newGuid()}}` }),
        systemState: request.systemState || request.bareMetal, bareMetal: request.bareMetal,
      };
      const others = this.versions().filter(held => !(isRemoteTarget(root) && held.target.toLowerCase() === root.toLowerCase()));
      this.writeCatalog(LOCAL_CATALOG, [...others, version]);
      this.writeCatalog(this.catalogOf(root, this.host.hostname()), isRemoteTarget(root) ? [version] : [...this.versions(root), version]);
      return { version, files, log: this.writeLog('Backup', createdMs, written.flatMap(({ volume, selections }) => selections.map(path => `${volume}\\${path}`))) };
    });
  }

  recover(version: BackupVersion, items: readonly string[], folder: string | null, options: RecoveryOptions): (RecoveryTally & { readonly log: string }) | string {
    const { fs } = this.host;
    const tally: RecoveryTally = { recovered: [], failed: [], bytes: 0 };
    const refusal = fs.withoutInspection(() => {
      for (const item of items) {
        const volume = `${driveLetterOf(item)}:`;
        const stored = version.volumes.find(held => held.volume === volume);
        if (stored === undefined) return ERROR_FILE_NOT_FOUND;
        const read = fs.readFile(`${version.folder}\\${stored.file}`);
        if (!read.ok) return read.error ?? ERROR_FILE_NOT_FOUND;
        const image = unpackImage(read.content ?? '');
        if (image === null) return ERROR_FILE_CORRUPT;
        const node = nodeAt(image.root, relativeOf(item));
        if (node === null) return ERROR_FILE_NOT_FOUND;
        recoverNode(fs, node, folder ?? item.slice(0, Math.max(3, item.lastIndexOf('\\'))), options, tally);
      }
      return null;
    });
    if (refusal !== null) return refusal;
    return { ...tally, log: this.writeLog('FileRestore', this.host.nowMs(), tally.recovered) };
  }

  recoverSystemState(version: BackupVersion): string | null {
    const read = this.host.fs.withoutInspection(() => this.host.fs.readFile(`${version.folder}\\${SYSTEM_STATE_FILE}`));
    if (!read.ok) return read.error ?? ERROR_FILE_NOT_FOUND;
    try {
      this.host.systemState.restore(read.content ?? '');
      return null;
    } catch {
      return ERROR_FILE_CORRUPT;
    }
  }

  private catalogOf(target: string, machine: string): string {
    return `${targetRoot(target)}\\${IMAGE_FOLDER}\\${machine}\\Catalog\\GlobalCatalog`;
  }

  private relocated(version: BackupVersion, target: string): BackupVersion {
    const root = targetRoot(target);
    return { ...version, target: root, folder: `${root}\\${IMAGE_FOLDER}\\${version.machine}\\${version.folder.slice(version.folder.lastIndexOf('\\') + 1)}` };
  }

  private readCatalog(path: string): readonly BackupVersion[] {
    const { fs } = this.host;
    const read = fs.withoutInspection(() => fs.readFile(path));
    if (!read.ok) return [];
    try {
      return JSON.parse(read.content ?? '[]') as BackupVersion[];
    } catch {
      return [];
    }
  }

  private writeCatalog(path: string, versions: readonly BackupVersion[]): void {
    const { fs } = this.host;
    fs.mkdirp(path.slice(0, path.lastIndexOf('\\')));
    fs.createFile(path, JSON.stringify(versions));
  }

  private writeLog(kind: string, ms: number, paths: readonly string[]): string {
    const path = `${LOG_FOLDER}\\${kind}-${formatDotNetDate(utc(ms), 'dd-MM-yyyy_HH-mm-ss')}.log`;
    this.host.fs.mkdirp(LOG_FOLDER);
    this.host.fs.createFile(path, `${paths.join('\r\n')}\r\n`);
    return path;
  }
}
