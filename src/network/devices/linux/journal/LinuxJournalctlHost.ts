import { simulationNowMs } from '@/network/core/SystemClock';
import type { LinuxCommandExecutor } from '../LinuxCommandExecutor';
import type { JournalctlHost, PathStat } from './JournalctlTool';
import type { JournalDisk } from './JournalOpener';
import { systemdCatalog } from './Catalog';
import { systemdPalette, type SystemdPalette } from '../systemd/SystemdColors';
import { installedVersionIn } from '../packages/PackageState';
import { kernelHostname } from '../KernelHostname';

const INTERPRETER = /^#!\s*(\S+)/;

function randomId128(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function journalDisk(executor: LinuxCommandExecutor): JournalDisk {
  const { vfs } = executor;
  const path = (name: string) => executor.pathAsCurrentUser(name);
  const isDirectory = (name: string): boolean => path(name).isDirectory();
  return {
    absolute: (name) => vfs.normalizePath(name, executor.getCwd()),
    listNames: (name) => (isDirectory(name) && path(name).canRead() ? vfs.listDirectory(path(name).value)?.map((entry) => entry.name).filter((entry) => entry !== '.' && entry !== '..') ?? null : null),
    existsNoFollow: (name) => vfs.resolveInode(path(name).value, false) !== null,
    isDirectory,
    open: (name) => {
      const refusal = path(name).openRefusal();
      if (refusal !== null) return { errno: refusal === 'Permission denied' ? 'EACCES' : refusal === 'No such file or directory' ? 'ENOENT' : 'ELOOP' };
      const type = vfs.resolveInode(path(name).value)?.type;
      return { kind: type === 'file' ? 'regular' : type === 'directory' ? 'directory' : 'other' };
    },
    read: (name) => vfs.readFile(name) ?? '',
    remove: (name) => { vfs.deleteFile(name); },
  };
}

export function journalctlHost(executor: LinuxCommandExecutor, onTty = false, palette: SystemdPalette = systemdPalette(false)): JournalctlHost {
  const { vfs, userMgr } = executor;
  const journald = executor.logMgr.journald;
  const groupNames = (): string[] => userMgr.processGroups().map((group) => group.name);
  const machineId = (): string => executor.identity.machineId;
  const keyPath = (): string => `/var/log/journal/${machineId()}/fss`;
  return {
    palette,
    packageVersion: installedVersionIn(vfs, 'systemd'),
    sealing: {
      persistentDirectory: () => {
        const inode = vfs.resolveInode('/var/log/journal');
        return inode === null ? 'missing' : inode.type === 'directory' ? 'directory' : 'other';
      },
      machineId,
      bootId: () => journald.bootId,
      hostname: () => kernelHostname(vfs),
      keyPath,
      keyExists: () => vfs.resolveInode(keyPath()) !== null,
      removeKey: () => (vfs.deleteFile(keyPath()) || vfs.resolveInode(keyPath()) === null ? null : 'EACCES'),
      writeKey: (content) => {
        const temporary = `${keyPath()}.tmp.${randomId128().slice(0, 6)}`;
        if (!vfs.writeFile(temporary, content, userMgr.currentUid, userMgr.currentGid, 0o077)) return 'EACCES';
        if (vfs.rename(temporary, keyPath())) return null;
        vfs.deleteFile(temporary);
        return 'EIO';
      },
      randomBytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
      onTty: () => onTty,
    },
    disk: journalDisk(executor),
    files: () => journald.fileInfos(),
    varlink: (method) => {
      if (userMgr.currentUid !== 0) return { error: 'Access denied' };
      if (method === 'io.systemd.Journal.Rotate') {
        journald.rotate();
        executor.logMgr.syncJournalFiles();
      }
      if (method === 'io.systemd.Journal.FlushToVar') journald.markFlushed();
      return { ok: true };
    },
    vacuum: (spec) => {
      const results = journald.vacuum(spec);
      executor.logMgr.syncJournalFiles();
      return results;
    },
    flushed: () => journald.isFlushed(),
    newId128: randomId128,
    records: () => journald.records(),
    journalDirectory: () => journald.directory,
    hasJournalFiles: () => journald.records().length > 0,
    nowUsec: () => simulationNowMs() * 1000,
    zoneName: () => executor.localZone(),
    uid: () => userMgr.currentUid,
    canReadJournal: () => userMgr.currentUid === 0 || groupNames().some((name) => name === 'adm' || name === 'systemd-journal'),
    currentBootId: () => journald.bootId,
    columns: () => 80,
    hasPersistentStorage: () => vfs.resolveInode('/var/log/journal') !== null,
    statPath: (path): PathStat => {
      const absolute = vfs.normalizePath(path, executor.getCwd());
      const inode = vfs.resolveInode(absolute);
      if (!inode) return { errno: 'ENOENT' };
      if (inode.type !== 'file') return { kind: 'other' };
      const content = vfs.readFile(absolute) ?? '';
      const interpreter = INTERPRETER.exec(content)?.[1] ?? null;
      return { kind: 'regular', executable: (inode.permissions & 0o111) !== 0, interpreter, interpreterIsLink: false, name: absolute.slice(absolute.lastIndexOf('/') + 1) };
    },
    readFile: (path) => vfs.readFile(vfs.normalizePath(path, executor.getCwd())),
    writeFile: (path, content) => (vfs.writeFile(vfs.normalizePath(path, executor.getCwd()), content, userMgr.currentUid, userMgr.currentGid, 0o022) ? null : 'EACCES'),
    catalog: () => systemdCatalog(),
    locale: () => ({ messages: executor.identity.locale || 'C', utf8: /utf-?8/i.test(executor.identity.locale || '') }),
    updateCatalog: () => (userMgr.currentUid === 0 ? null : 'Operation not permitted'),
    diskUsageBytes: () => journald.usageBytes(),
  };
}
