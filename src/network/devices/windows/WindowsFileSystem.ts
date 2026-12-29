/**
 * Windows Virtual File System for Windows device simulation.
 * Follows the same architectural pattern as linux/VirtualFileSystem.ts
 * but with Windows-specific semantics:
 *   - Drive letters (C:, D:, etc.)
 *   - Case-insensitive paths
 *   - Backslash path separators
 *   - Windows file attributes (archive, hidden, system, read-only)
 *   - NTFS-style ACLs (owner + access control entries)
 */

import { BITLOCKER_ERRORS } from './bitlocker/BitLockerErrors';
import { appendContent, deferContent, holdPackedText, readPackedAhead, type PackedText } from '@/network/core/DeferredContent';
import { simulationNowMs } from '../../core/SystemClock';
import { IanaServiceRegistry } from '../../core/ports/IanaServiceRegistry';
import { normalizeWindowsPath, uncRootOf } from './windowsPath';
import { WINDOWS_PROGRAMS, type WinProgram } from './WinPrograms';
import { homeModuleManifests } from './PowerShellHomeModules';
import { sharedModuleFiles } from './PowerShellSharedModules';
import {
  ERROR_ACCESS_DENIED, ERROR_DIR_NOT_EMPTY, ERROR_DIRECTORY, ERROR_DUPLICATE_NAME, ERROR_FILE_NOT_FOUND,
  ERROR_INVALID_NAME, ERROR_NOT_SAME_DEVICE, ERROR_NOT_SUPPORTED, ERROR_PATH_NOT_FOUND, ERROR_SHARING_VIOLATION,
} from './win32ErrorText';
import {
  RemoteEntry, type RemoteVolume, type RemoteVolumeInformation, type RemoteVolumes,
} from './RemoteVolume';
import { SYSTEM_CONFIG_PATH } from '@/powershell/policySettings';
import { SHIPPED_POWERSHELL_CONFIG } from '@/powershell/executionPolicy';
import { HostsFile } from '../HostsFile';
import { accountNameOf, type PrincipalKey } from './PrincipalName';
import { fileRightsMask } from './FileRights';
import { dominates, objectLevel, subjectLevel, type IntegrityLevel, type MandatoryLabel } from './security/MandatoryLabel';

/**
 * `%SystemRoot%\System32\drivers\etc\services` content — rendered from the
 * shared IANA registry so the Windows and Linux port⇄name databases match.
 */
const WINDOWS_SERVICES_FILE = IanaServiceRegistry.standard().render();

export type WinFileType = 'file' | 'directory';

/** Access Control Entry — one permission rule in a DACL */
export type AceInheritFlag = 'OI' | 'CI' | 'IO' | 'NP';

export function isAceInheritFlag(flag: string): flag is AceInheritFlag {
  return flag === 'OI' || flag === 'CI' || flag === 'IO' || flag === 'NP';
}

export interface WinACE {
  principal: string;    // e.g. "BUILTIN\\Administrators", "User", "Guest"
  type: 'allow' | 'deny';
  permissions: string[];  // e.g. ['FullControl'], ['Read', 'Write']
  inherit?: readonly AceInheritFlag[];
  inherited?: boolean;
  generic?: boolean;
}

export type FsAccessRight = 'read' | 'write' | 'create-folder' | 'read-permissions' | 'change-permissions' | 'take-ownership';

const ROOT_ACL: readonly WinACE[] = [
  { principal: 'BUILTIN\\Administrators', type: 'allow', permissions: ['FullControl'], inherit: ['OI', 'CI'] },
  { principal: 'NT AUTHORITY\\SYSTEM', type: 'allow', permissions: ['FullControl'], inherit: ['OI', 'CI'] },
  { principal: 'BUILTIN\\Users', type: 'allow', permissions: ['ReadAndExecute', 'Read', 'Execute'], inherit: ['OI', 'CI'] },
  { principal: 'NT AUTHORITY\\Authenticated Users', type: 'allow', permissions: ['Modify', 'Read', 'Write', 'Execute', 'Delete'], inherit: ['OI', 'CI', 'IO'], generic: true },
  { principal: 'NT AUTHORITY\\Authenticated Users', type: 'allow', permissions: ['AppendData'] },
];

const READING_RIGHTS: ReadonlySet<FsAccessRight> = new Set<FsAccessRight>(['read', 'read-permissions']);

interface InheritableRule {
  permissions: string[];
  inherit?: readonly AceInheritFlag[];
  inherited?: boolean;
  generic?: boolean;
}

function inheritedBy<Rule extends InheritableRule>(parentRules: readonly Rule[], isDirectory: boolean): Rule[] {
  const children: Rule[] = [];
  for (const rule of parentRules) {
    const { inherit: flags = [], generic, ...own } = rule;
    const objectInherit = flags.includes('OI');
    const containerInherit = flags.includes('CI');
    const noPropagate = flags.includes('NP');
    const base = { ...own, permissions: [...rule.permissions], inherited: true } as unknown as Rule;
    if (!isDirectory) {
      if (objectInherit) children.push(base);
      continue;
    }
    if (containerInherit) {
      if (noPropagate) children.push(base);
      else if (generic) {
        children.push(base);
        children.push({ ...base, inherit: [...flags.filter((flag) => flag !== 'IO'), 'IO'], generic: true });
      } else children.push({ ...base, inherit: flags.filter((flag) => flag !== 'IO') });
    } else if (objectInherit && !noPropagate) {
      children.push({ ...base, inherit: ['OI', 'IO'], ...(generic ? { generic: true } : {}) });
    }
  }
  return children;
}

const rank = (ace: WinACE): number => (ace.inherited ? 2 : 0) + (ace.type === 'deny' ? 0 : 1);

export function isCanonical(acl: readonly WinACE[]): boolean {
  return acl.every((ace, index) => index === 0 || rank(acl[index - 1]) <= rank(ace));
}

function canonicalOrder(acl: readonly WinACE[]): WinACE[] {
  return acl.map((ace, index) => ({ ace, index })).sort((x, y) => rank(x.ace) - rank(y.ace) || x.index - y.index).map(({ ace }) => ace);
}

const ACCESS_NEEDED: Readonly<Record<FsAccessRight, readonly string[]>> = {
  read: ['ReadData'], write: ['WriteData'], 'create-folder': ['CreateDirectories'],
  'read-permissions': ['ReadPermissions'], 'change-permissions': ['ChangePermissions'], 'take-ownership': ['TakeOwnership'],
};

export function grantsRight(permissions: readonly string[], right: FsAccessRight): boolean {
  const needed = fileRightsMask(ACCESS_NEEDED[right]);
  return (fileRightsMask(permissions) & needed) === needed;
}

/**
 * Une entrée de SACL — la liste d'audit, distincte de la DACL.
 *
 * La DACL dit qui *peut* ; la SACL dit ce qu'on *journalise*. Les deux
 * sont indépendantes, et c'est important ici : `checkAccess` ne lit que
 * la DACL, si bien qu'auditer un objet ne change jamais qui y accède.
 */
export interface WinAuditACE {
  principal: string;
  /** Ce qui déclenche : un accès réussi, un accès refusé, ou les deux. */
  flags: Array<'success' | 'failure'>;
  /** Les droits surveillés — `ReadData`, `Delete`, `FullControl`… */
  permissions: string[];
  inherit?: readonly AceInheritFlag[];
  inherited?: boolean;
}

export interface WinFSEntry {
  name: string;                         // original-case name
  type: WinFileType;
  content: string;                      // file content (empty for dirs)
  children: Map<string, WinFSEntry>;    // directory entries (key = lowercase name)
  size: number;
  mtime: Date;
  ctime: Date;
  attributes: Set<string>;             // 'archive' | 'hidden' | 'system' | 'readonly'
  owner: string;                        // owner principal (e.g. "BUILTIN\\Administrators")
  acl: WinACE[];                        // discretionary ACL
  aclProtected?: boolean;              // true = inheritance disabled, only explicit ACEs apply
  sacl?: WinAuditACE[];
  label?: MandatoryLabel;
  keepsAclOrder?: true;
}

export interface WinDirEntry {
  name: string;
  entry: WinFSEntry;
}

export interface WinSecurityDescriptor {
  readonly owner: string;
  readonly acl: readonly WinACE[];
  readonly aclProtected: boolean;
  readonly sacl: readonly WinAuditACE[];
  readonly label?: MandatoryLabel;
  readonly keepsAclOrder?: true;
}

const copiedAce = (ace: WinACE): WinACE => ({ ...ace, permissions: [...ace.permissions], ...(ace.inherit ? { inherit: [...ace.inherit] } : {}) });
const copiedAuditAce = (ace: WinAuditACE): WinAuditACE => ({ ...ace, flags: [...ace.flags], permissions: [...ace.permissions], ...(ace.inherit ? { inherit: [...ace.inherit] } : {}) });

export type SecurityMarks = Pick<WinSecurityDescriptor, 'label' | 'keepsAclOrder'>;

export function securityMarksOf({ label, keepsAclOrder }: SecurityMarks): SecurityMarks {
  return { ...(label === undefined ? {} : { label }), ...(keepsAclOrder ? { keepsAclOrder } : {}) };
}

function mark(entry: WinFSEntry, { label, keepsAclOrder }: SecurityMarks): void {
  if (label === undefined) delete entry.label;
  else entry.label = label;
  if (keepsAclOrder) entry.keepsAclOrder = true;
  else delete entry.keepsAclOrder;
}

export interface WindowsProcessDirectories {
  driveDirectory(letter: string): string;
  directoriesInUse(): readonly string[];
  imagesInUse(): readonly string[];
}

const directoryKey = (path: string): string => path.toLowerCase().replace(/\\+$/, '');

export interface FileActor { readonly user: string; readonly groups?: readonly string[]; readonly process: string; readonly pid?: number }

export type AuditedRight = 'read' | 'write' | 'delete';

export interface FileAccessAuditor {
  used(path: string, entry: WinFSEntry, right: AuditedRight, actor?: FileActor): void;
  renamed(path: string, entry: WinFSEntry, actor?: FileActor): void;
  refused(path: string, right: AuditedRight, actor?: FileActor): void;
}

const AUDITED_RIGHT_MASK: Readonly<Record<AuditedRight, number>> = { read: 0x1, write: 0x6, delete: 0x10000 };

export interface FileContentInspector {
  written(path: string, content: string, actor?: FileActor): void;
  refusesToOpen(path: string, content: string, actor?: FileActor): string | null;
}

interface RemoteLocation {
  readonly volume: RemoteVolume;
  readonly root: string;
  readonly path: string;
}

type Outcome = { ok: boolean; error?: string };

const joinRemote = (directory: string, name: string): string => (directory === '' ? name : `${directory}\\${name}`);

const directoriesFirstByName = (a: WinDirEntry, b: WinDirEntry): number => {
  if (a.entry.type !== b.entry.type) return a.entry.type === 'directory' ? -1 : 1;
  return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
};

const LARGEST_INSPECTED_FILE = 4096;

export interface VolumeLocks {
  isLocked(letter: string): boolean;
}

export class WindowsFileSystem {
  /** Root of each drive: key = uppercase drive letter with colon, e.g. 'C:' */
  private drives: Map<string, WinFSEntry> = new Map();

  private volumeLocks: VolumeLocks | null = null;

  private processes: WindowsProcessDirectories | null = null;

  private remoteVolumes: RemoteVolumes | null = null;
  private backupIntent = false;

  private contentInspector: FileContentInspector | null = null;

  private accessAuditor: FileAccessAuditor | null = null;

  private actor: FileActor | undefined;

  /**
   * Last timestamp handed out by now(). The displayed clock still tracks
   * wall-time (so LastWriteTime shows "today"), but successive writes are
   * forced strictly increasing. Real disks don't guarantee that, however
   * it makes `Sort-Object LastWriteTime` reflect creation order
   * deterministically — without it, two devices running the SAME script
   * (debug pc vs server transcripts) order same-minute files differently
   * depending on sub-millisecond JIT timing.
   */
  private lastTickMs = 0;

  /** Host this FS belongs to — drives the (deterministic, per-machine)
   *  volume serial so `vol` and `dir` agree and two machines differ. */
  private readonly hostname: string;
  private principalKey: PrincipalKey = accountNameOf;

  /**
   * Per-drive capacity in bytes. Each drive gets a deterministic but
   * differentiated default — C: is the system partition (the largest,
   * 100 GB), D: is the data partition (50 GB), anything else gets a
   * 50 GB default. Tests / callers can override via {@link setDriveCapacity}.
   * The map is consulted lazily so drives mounted at runtime via
   * {@link mkdirp} pick up the default sized capacity without needing
   * extra setup.
   */
  private driveCapacityBytes: Map<string, number> = new Map();

  /**
   * L'étiquette de volume, source UNIQUE pour `vol`, `dir`, `Get-Volume`
   * et `wmic logicaldisk get volumename`. Elle vivait auparavant dans
   * l'adaptateur PowerShell seul, si bien que `Get-Volume` annonçait
   * « Windows » quand `vol` répondait « has no label » sur le même
   * lecteur au même instant. Elle est SEMÉE depuis la partition qui
   * porte le volume, pas écrite ici une seconde fois.
   */
  private volumeLabels: Map<string, string> = new Map();

  /** Default capacity for a drive that hasn't been configured. */
  private readonly DEFAULT_DRIVE_CAPACITY = 53_687_091_200; // 50 GB
  /** Capacity for the system drive (C:) — 100 GB. */
  private readonly SYSTEM_DRIVE_CAPACITY = 107_374_182_400;

  private nowMs: () => number = simulationNowMs;

  setClock(now: () => number): void { this.nowMs = now; }

  constructor(hostname: string = 'DESKTOP') {
    this.hostname = hostname;
    this.initializeDefaultFS(hostname);
  }

  /** Monotonic "now": wall-clock, but never equal to / behind the
   *  previous call so file mtimes preserve creation order. */
  private now(): Date {
    const ms = Math.max(this.nowMs(), this.lastTickMs + 1);
    this.lastTickMs = ms;
    return new Date(ms);
  }

  // ─── Initialization ──────────────────────────────────────────────

  private initializeDefaultFS(hostname: string): void {
    // Create C: drive root
    const cRoot = this.createEntry('C:', 'directory');
    this.drives.set('C:', cRoot);

    // Standard Windows directories
    const dirs = [
      'C:\\PerfLogs',
      'C:\\Program Files',
      'C:\\Program Files (x86)',
      'C:\\Users',
      'C:\\Users\\User',
      'C:\\Users\\User\\Desktop',
      'C:\\Users\\User\\Documents',
      'C:\\Users\\User\\Downloads',
      'C:\\Users\\User\\Pictures',
      'C:\\Users\\User\\Videos',
      'C:\\Users\\User\\Music',
      'C:\\Users\\User\\AppData',
      'C:\\Users\\User\\AppData\\Local',
      'C:\\Users\\User\\AppData\\Roaming',
      'C:\\Users\\Public',
      'C:\\Windows',
      'C:\\Windows\\System32',
      'C:\\Windows\\System32\\drivers',
      'C:\\Windows\\SysWOW64',
      'C:\\Windows\\Temp',
      'C:\\Windows\\Logs',
      'C:\\Windows\\security',
      'C:\\Windows\\security\\database',
      'C:\\Windows\\security\\logs',
    ];
    for (const dir of dirs) {
      this.mkdirp(dir);
    }

    // Additional realistic Windows directories
    const extraDirs = [
      'C:\\Users\\User\\AppData\\Local\\Temp',
      'C:\\Users\\User\\AppData\\Local\\Microsoft',
      'C:\\Users\\User\\AppData\\Roaming\\Microsoft',
      'C:\\Users\\User\\Favorites',
      'C:\\Users\\User\\Contacts',
      'C:\\Users\\User\\Saved Games',
      'C:\\Users\\User\\Links',
      'C:\\Users\\User\\Searches',
      'C:\\Users\\User\\OneDrive',
      'C:\\Users\\User\\OneDrive\\Documents',
      'C:\\Users\\Default',
      'C:\\Windows\\System32\\config',
      'C:\\Windows\\System32\\WindowsPowerShell',
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0',
      'C:\\Windows\\System32\\wbem',
      'C:\\Windows\\Fonts',
      'C:\\Windows\\INF',
      'C:\\Windows\\Prefetch',
      'C:\\Windows\\Microsoft.NET',
      'C:\\Windows\\Microsoft.NET\\Framework64',
      'C:\\Windows\\WinSxS',
      'C:\\Windows\\Cursors',
      'C:\\Windows\\Help',
      'C:\\Windows\\Globalization',
      'C:\\Windows\\Boot',
      'C:\\Windows\\Panther',
      'C:\\Windows\\System32\\oobe',
      'C:\\Windows\\System32\\Tasks',
      'C:\\Program Files\\Common Files',
      'C:\\Program Files\\PowerShell\\7',
      'C:\\Program Files\\PowerShell\\Modules',
      'C:\\Program Files\\Internet Explorer',
      'C:\\Program Files\\Windows Defender',
      'C:\\ProgramData\\Microsoft\\Windows Defender',
      'C:\\Program Files\\Windows NT',
      'C:\\Program Files (x86)\\Common Files',
      'C:\\Program Files (x86)\\Internet Explorer',
    ];
    for (const dir of extraDirs) {
      this.mkdirp(dir);
    }

    // Standard cast home directories. WindowsUserManager seeds the
    // accounts alice/bob/carl/dave with passwords equal to usernames so
    // cross-equipment SSH tests authenticate without per-pairing setup;
    // mirror that here on the filesystem so an SSH'd `dir` / `cd` /
    // `mkdir` does NOT silently fall back to C:\\Users\\User's tree —
    // a coherency leak that surfaced as "carl's prompt lies about cwd".
    for (const u of ['alice', 'bob', 'carl', 'dave']) {
      const home = `C:\\Users\\${u}`;
      for (const sub of [
        '', '\\Desktop', '\\Documents', '\\Downloads', '\\Pictures',
        '\\Videos', '\\Music', '\\AppData', '\\AppData\\Local',
        '\\AppData\\Local\\Temp', '\\AppData\\Local\\Microsoft',
        '\\AppData\\Roaming', '\\AppData\\Roaming\\Microsoft',
        '\\Favorites', '\\Contacts', '\\Saved Games', '\\Links',
        '\\Searches', '\\OneDrive', '\\OneDrive\\Documents',
      ]) {
        this.mkdirp(home + sub);
      }
    }

    // Administrator profile — the built-in account exists in
    // WindowsUserManager, so its %USERPROFILE% must exist on disk too.
    // Without this an SSH `Administrator` login (or `runas`) lands in
    // a phantom directory: `cd .` shows `C:\Users\Administrator` but
    // `dir` reports "path not found" because nothing was ever seeded.
    const adminHome = 'C:\\Users\\Administrator';
    for (const sub of [
      '', '\\Desktop', '\\Documents', '\\Downloads', '\\Pictures',
      '\\Videos', '\\Music', '\\AppData', '\\AppData\\Local',
      '\\AppData\\Local\\Temp', '\\AppData\\Local\\Microsoft',
      '\\AppData\\Roaming', '\\AppData\\Roaming\\Microsoft',
      '\\Favorites', '\\Contacts', '\\Saved Games', '\\Links',
      '\\Searches', '\\OneDrive', '\\OneDrive\\Documents',
    ]) {
      this.mkdirp(adminHome + sub);
    }

    // Secondary data volume. A real Windows box almost always exposes
    // at least one extra drive (D:) for user data; seeding it keeps
    // `D:`, `cd /d D:\`, and PS `Set-Location D:` from face-planting
    // on a phantom drive that exists in the path parser but holds no
    // entries.
    for (const dir of [
      'D:\\',
      'D:\\Data',
      'D:\\Backup',
      'D:\\Projects',
      'D:\\Shared',
    ]) {
      this.mkdirp(dir);
    }

    this.seedDefaultAcls();

    // The static name table — seeded with this machine's own name so it
    // resolves itself, mirroring the Linux 127.0.1.1 convention.
    const hostsContent = HostsFile.defaultWindows(hostname).serialize();

    // Realistic system files
    const systemFiles: Array<[string, string, number, string[]]> = [
      // [path, content, size, attributes]
      ['C:\\Windows\\System32\\notepad.exe', '', 201216, ['archive']],
      ['C:\\Windows\\System32\\calc.exe', '', 26112, ['archive']],
      ['C:\\Windows\\System32\\mspaint.exe', '', 6656, ['archive']],
      ['C:\\Windows\\System32\\taskmgr.exe', '', 368128, ['archive']],
      ['C:\\Windows\\System32\\regedit.exe', '', 360448, ['archive']],
      ['C:\\Windows\\System32\\explorer.exe', '', 4883944, ['archive']],
      ['C:\\Windows\\System32\\mmc.exe', '', 147968, ['archive']],
      ['C:\\Windows\\System32\\drivers\\etc\\hosts', hostsContent, hostsContent.length, []],
      ['C:\\Windows\\System32\\drivers\\etc\\networks', '# Copyright (c) 1993-2009 Microsoft Corp.\n#\n# This file contains network name/number mappings.\n#\nloopback        127\n', 407, []],
      ['C:\\Windows\\System32\\drivers\\etc\\protocol', '# Copyright (c) 1993-2009 Microsoft Corp.\n#\nicmp    1   ICMP\ntcp     6   TCP\nudp    17   UDP\n', 1795, []],
      ['C:\\Windows\\System32\\drivers\\etc\\services', WINDOWS_SERVICES_FILE, WINDOWS_SERVICES_FILE.length, []],
      ['C:\\Windows\\notepad.exe', '', 201216, ['archive']],
      ['C:\\Windows\\explorer.exe', '', 4883944, ['archive']],
      ['C:\\Windows\\regedit.exe', '', 360448, ['archive']],
      ['C:\\Windows\\write.exe', '', 10752, ['archive']],
      ['C:\\Windows\\win.ini', '; for 16-bit app support\n[fonts]\n[extensions]\n[mci extensions]\n[files]\n[Mail]\nMAPI=1\n', 92, ['archive']],
      // DLL files in System32
      ['C:\\Windows\\System32\\ntdll.dll', '', 2027520, ['archive']],
      ['C:\\Windows\\System32\\kernel32.dll', '', 1248768, ['archive']],
      ['C:\\Windows\\System32\\user32.dll', '', 1671168, ['archive']],
      ['C:\\Windows\\System32\\msvcrt.dll', '', 822272, ['archive']],
      ['C:\\Windows\\System32\\advapi32.dll', '', 696320, ['archive']],
      ['C:\\Windows\\System32\\shell32.dll', '', 23224832, ['archive']],
      ['C:\\Windows\\System32\\ole32.dll', '', 1503232, ['archive']],
      ['C:\\Windows\\System32\\gdi32.dll', '', 483328, ['archive']],
      ['C:\\Windows\\System32\\config\\SYSTEM', '', 26214400, ['system', 'hidden']],
      ['C:\\Windows\\System32\\config\\SOFTWARE', '', 104857600, ['system', 'hidden']],
      ['C:\\Windows\\System32\\config\\SAM', '', 262144, ['system', 'hidden']],
      ['C:\\Windows\\System32\\config\\SECURITY', '', 262144, ['system', 'hidden']],
      // User files
      ['C:\\Users\\User\\Desktop\\desktop.ini', '[.ShellClassInfo]\nLocalizedResourceName=@%SystemRoot%\\system32\\shell32.dll,-21769\n', 282, ['system', 'hidden']],
      ['C:\\Users\\User\\Documents\\desktop.ini', '[.ShellClassInfo]\nLocalizedResourceName=@%SystemRoot%\\system32\\shell32.dll,-21770\n', 282, ['system', 'hidden']],
      ['C:\\Users\\User\\NTUSER.DAT', '', 3145728, ['system', 'hidden']],
      ['C:\\Users\\User\\ntuser.dat.LOG1', '', 524288, ['system', 'hidden']],
      ['C:\\Users\\User\\ntuser.ini', '', 20, ['system', 'hidden']],
      // Program Files
      [SYSTEM_CONFIG_PATH, SHIPPED_POWERSHELL_CONFIG, SHIPPED_POWERSHELL_CONFIG.length, []],
      ['C:\\Program Files\\desktop.ini', '[.ShellClassInfo]\nLocalizedResourceName=@%SystemRoot%\\system32\\shell32.dll,-21781\n', 174, ['system', 'hidden']],
      ['C:\\Program Files (x86)\\desktop.ini', '[.ShellClassInfo]\nLocalizedResourceName=@%SystemRoot%\\system32\\shell32.dll,-21781\n', 174, ['system', 'hidden']],
    ];

    for (const [path, content, size, attrs] of systemFiles) {
      // Ensure parent directory exists
      const lastSep = path.lastIndexOf('\\');
      if (lastSep > 2) {
        this.mkdirp(path.substring(0, lastSep));
      }
      this.createFile(path, content);
      const entry = this.resolve(path);
      if (entry) {
        entry.size = size;
        for (const attr of attrs) entry.attributes.add(attr);
      }
    }

    // Service and process binaries (matching WindowsServiceManager + WindowsProcessManager)
    const serviceBinaries: Array<[string, number]> = [
      // Core service host
      ['C:\\Windows\\System32\\svchost.exe', 51768],
      // Service-specific binaries
      ['C:\\Windows\\System32\\spoolsv.exe', 69632],
      ['C:\\Windows\\System32\\lsass.exe', 58880],
      ['C:\\Windows\\System32\\services.exe', 72192],
      ['C:\\Windows\\System32\\csrss.exe', 6144],
      ['C:\\Windows\\System32\\wininit.exe', 39936],
      ['C:\\Windows\\System32\\smss.exe', 107008],
      ['C:\\Windows\\System32\\winlogon.exe', 620544],
      ['C:\\Windows\\System32\\dwm.exe', 92672],
      ['C:\\Windows\\System32\\sihost.exe', 81920],
      ['C:\\Windows\\System32\\taskhostw.exe', 82944],
      ['C:\\Windows\\System32\\conhost.exe', 862208],
      ['C:\\Windows\\System32\\RuntimeBroker.exe', 126464],
      ['C:\\Windows\\System32\\fontdrvhost.exe', 45056],
      ['C:\\Windows\\System32\\ctfmon.exe', 20480],
      // System drivers (in drivers directory)
      ['C:\\Windows\\System32\\drivers\\tcpip.sys', 2437120],
      ['C:\\Windows\\System32\\drivers\\afd.sys', 562176],
      ['C:\\Windows\\System32\\drivers\\netbt.sys', 299008],
    ];
    for (const [binPath, binSize] of serviceBinaries) {
      const lastSep = binPath.lastIndexOf('\\');
      if (lastSep > 2) this.mkdirp(binPath.substring(0, lastSep));
      if (!this.resolve(binPath)) {
        this.createFile(binPath, '');
        const entry = this.resolve(binPath);
        if (entry) {
          entry.size = binSize;
          entry.attributes.add('archive');
        }
      }
    }

    for (const program of WINDOWS_PROGRAMS) this.installProgram(program);
    for (const [path, content] of [...homeModuleManifests(), ...sharedModuleFiles()]) {
      this.mkdirp(path.slice(0, path.lastIndexOf('\\')));
      this.createFile(path, content);
    }

    // Pre-populated sample data files used by tests and demonstrations
    const dataFiles: Array<[string, string]> = [
      ['C:\\nums.txt', '1\n2\n3\n4\n5'],
      ['C:\\numbers.txt', '1\n2\n3\n4\n5'],
    ];
    for (const [filePath, content] of dataFiles) {
      this.createFile(filePath, content);
    }

    // Hidden/system directories at C:\
    const hiddenRootDirs = ['C:\\$Recycle.Bin', 'C:\\System Volume Information'];
    for (const hd of hiddenRootDirs) {
      this.mkdirp(hd);
      const entry = this.resolve(hd);
      if (entry) { entry.attributes.add('hidden'); entry.attributes.add('system'); }
    }

    // Mark PerfLogs as hidden/system (Windows hides it by default)
    // C:\Windows is NOT hidden — it's visible in normal directory listings
    const hiddenSystemDirs = ['C:\\PerfLogs'];
    for (const sd of hiddenSystemDirs) {
      const entry = this.resolve(sd);
      if (entry) {
        entry.attributes.add('system');
        entry.attributes.add('hidden');
      }
    }
  }

  // ─── Entry Creation ──────────────────────────────────────────────

  private createEntry(name: string, type: WinFileType, parent?: WinFSEntry): WinFSEntry {
    const now = this.now();
    // Mimic real Windows: newly created files get the archive bit set.
    const attributes = new Set<string>();
    if (type === 'file') attributes.add('archive');
    return {
      name,
      type,
      content: '',
      children: new Map(),
      size: 0,
      mtime: now,
      ctime: now,
      attributes,
      owner: 'BUILTIN\\Administrators',
      acl: [],
    };
  }

  // ─── Path Utilities ──────────────────────────────────────────────

  /**
   * Normalize a Windows path:
   * - Convert forward slashes to backslashes
   * - Resolve . and .. components
   * - If relative, resolve against cwd
   */
  normalizePath(path: string, cwd: string): string {
    const processes = this.processes;
    return normalizeWindowsPath(path, cwd, processes ? letter => processes.driveDirectory(letter) : undefined);
  }

  attachProcesses(processes: WindowsProcessDirectories): void {
    this.processes = processes;
  }

  attachContentInspector(inspector: FileContentInspector): void { this.contentInspector = inspector; }

  actingAs<T>(actor: FileActor, work: () => T): T {
    const previous = this.actor;
    this.actor = actor;
    try { return work(); } finally { this.actor = previous; }
  }

  openingForBackup<T>(work: () => T): T {
    const previous = this.backupIntent;
    this.backupIntent = true;
    try { return work(); } finally { this.backupIntent = previous; }
  }

  private intended(volume: RemoteVolume | null): RemoteVolume | null {
    return this.backupIntent ? volume?.openedForBackup?.() ?? volume : volume;
  }

  stampModified(absPath: string, epochMs: number): void {
    const entry = this.resolve(absPath);
    if (entry) entry.mtime = new Date(epochMs);
  }

  withoutInspection<T>(work: () => T): T {
    const inspector = this.contentInspector;
    const auditor = this.accessAuditor;
    const locks = this.volumeLocks;
    this.contentInspector = null;
    this.accessAuditor = null;
    this.volumeLocks = null;
    try { return work(); } finally {
      this.volumeLocks = locks;
      this.contentInspector = inspector;
      this.accessAuditor = auditor;
    }
  }

  attachAccessAuditor(auditor: FileAccessAuditor): void { this.accessAuditor = auditor; }

  private noteUse(absPath: string, entry: WinFSEntry, right: AuditedRight): void {
    this.accessAuditor?.used(absPath, entry, right, this.actor);
  }

  noteRefusal(absPath: string, right: AuditedRight, actor: FileActor | undefined = this.actor): void {
    if (this.resolve(absPath) !== null) this.accessAuditor?.refused(absPath, right, actor);
  }

  enumerateDirectory(absPath: string): WinDirEntry[] {
    const entry = this.isRemote(absPath) ? null : this.resolve(absPath);
    if (entry?.type === 'directory') this.noteUse(absPath, entry, 'read');
    return this.listDirectory(absPath);
  }

  openRefusal(absPath: string): string | null {
    const entry = this.resolve(absPath);
    if (this.contentInspector === null || entry?.type !== 'file' || entry.size > LARGEST_INSPECTED_FILE) return null;
    return this.contentInspector.refusesToOpen(absPath, entry.content, this.actor);
  }

  private inspectWritten(absPath: string, entry: WinFSEntry): void {
    if (entry.size <= LARGEST_INSPECTED_FILE) this.contentInspector?.written(absPath, entry.content, this.actor);
  }

  attachVolumeLocks(locks: VolumeLocks): void { this.volumeLocks = locks; }

  private isLockedDrive(drive: string): boolean { return this.volumeLocks?.isLocked(drive.charAt(0)) === true; }

  private openedDrive(drive: string): WinFSEntry | undefined {
    return this.isLockedDrive(drive) ? undefined : this.drives.get(drive);
  }

  localDriveLetters(): string[] {
    return [...this.drives.keys()].map(drive => drive.charAt(0).toUpperCase()).sort();
  }

  attachRemoteVolumes(volumes: RemoteVolumes): void {
    this.remoteVolumes = volumes;
  }

  listNetworkDrives(): string[] {
    return this.remoteVolumes?.letters() ?? [];
  }

  isRemote(absPath: string): boolean {
    return this.remoteAt(absPath) !== null;
  }

  volumeRefusal(absPath: string): string | null {
    const remote = this.remoteAt(absPath);
    if (remote === null) return this.isLockedDrive(absPath) ? BITLOCKER_ERRORS.LOCKED_VOLUME.text : null;
    const found = remote.volume.stat(remote.path);
    if (found.ok || found.error === ERROR_FILE_NOT_FOUND || found.error === ERROR_PATH_NOT_FOUND) return null;
    return found.error ?? null;
  }

  private remoteAt(absPath: string): RemoteLocation | null {
    if (this.remoteVolumes === null) return null;
    const share = uncRootOf(absPath);
    if (share !== null) {
      const [server, name] = share.slice(2).split('\\');
      const volume = this.intended(this.remoteVolumes.shareAt(server, name));
      return volume === null ? null : { volume, root: share, path: absPath.slice(share.length).replace(/\//g, '\\').replace(/^\\+|\\+$/g, '') };
    }
    if (absPath.charAt(1) !== ':') return null;
    const root = absPath.substring(0, 2).toUpperCase();
    const volume = this.intended(this.remoteVolumes.volumeAt(root));
    if (volume === null) return null;
    return { volume, root, path: absPath.substring(2).replace(/\//g, '\\').replace(/^\\+|\\+$/g, '') };
  }

  private remoteInformation(drive: string): RemoteVolumeInformation | null {
    if (this.remoteVolumes === null) return null;
    const share = uncRootOf(drive);
    const volume = share === null
      ? this.remoteVolumes.volumeAt(`${this.normaliseDriveLetter(drive)}:`)
      : this.remoteVolumes.shareAt(...(share.slice(2).split('\\') as [string, string]));
    const reported = volume === null ? null : volume.volumeInfo();
    return reported !== null && reported.ok ? reported.volume ?? null : null;
  }

  hasDrive(letter: string): boolean {
    const key = `${letter.toUpperCase()}:`;
    return (this.drives.has(key) && !this.isLockedDrive(key)) || (this.remoteVolumes?.volumeAt(key) ?? null) !== null;
  }

  canonicalPath(absPath: string): string {
    const remote = this.remoteAt(absPath);
    if (remote !== null) {
      const found = remote.volume.stat(remote.path);
      const relative = found.ok ? found.canonical ?? remote.path : remote.path;
      return relative === '' && remote.root.startsWith('\\\\') ? remote.root : `${remote.root}\\${relative}`;
    }
    const root = this.openedDrive(absPath.substring(0, 2).toUpperCase());
    const letter = `${absPath.substring(0, 1).toUpperCase()}:`;
    if (!root) return absPath;
    const names: string[] = [];
    let current: WinFSEntry | undefined = root;
    for (const part of absPath.substring(3).split('\\').filter(Boolean)) {
      current = current?.children.get(part.toLowerCase());
      names.push(current?.name ?? part);
    }
    return names.length === 0 ? `${letter}\\` : `${letter}\\${names.join('\\')}`;
  }

  canonicalLeaf(absPath: string): string {
    const separator = absPath.lastIndexOf('\\');
    if (separator <= 2 || uncRootOf(absPath) === absPath) return absPath;
    const leaf = this.resolve(absPath)?.name;
    return leaf === undefined ? absPath : `${absPath.slice(0, separator + 1)}${leaf}`;
  }

  isDirectoryInUse(absPath: string): boolean {
    return this.directoriesHeldWithin(absPath).length > 0;
  }

  private directoriesHeldWithin(absPath: string): string[] {
    const root = directoryKey(absPath);
    return (this.processes?.directoriesInUse() ?? []).filter(directory => {
      const key = directoryKey(directory);
      return key === root || key.startsWith(`${root}\\`);
    });
  }

  private holdsDirectory(absPath: string): boolean {
    const key = directoryKey(absPath);
    return (this.processes?.directoriesInUse() ?? []).some(directory => directoryKey(directory) === key);
  }

  private runsImage(absPath: string): boolean {
    const key = directoryKey(absPath);
    return (this.processes?.imagesInUse() ?? []).some(image => directoryKey(image) === key);
  }

  private refusalToRemove(entry: WinFSEntry, absPath: string): string | null {
    if (entry.children.size > 0) return ERROR_DIR_NOT_EMPTY;
    return this.holdsDirectory(absPath) ? ERROR_SHARING_VIOLATION : null;
  }

  private emptyDirectory(entry: WinFSEntry, absPath: string): string[] {
    const errors: string[] = [];
    for (const [key, child] of [...entry.children]) {
      const childPath = absPath.endsWith('\\') ? absPath + child.name : `${absPath}\\${child.name}`;
      if (child.type === 'file') {
        this.noteUse(childPath, child, 'delete');
        entry.children.delete(key);
        continue;
      }
      errors.push(...this.emptyDirectory(child, childPath));
      const refusal = this.refusalToRemove(child, childPath);
      if (refusal === null) {
        this.noteUse(childPath, child, 'delete');
        entry.children.delete(key);
      } else errors.push(refusal);
    }
    return errors;
  }

  private noteTreeRemoval(absPath: string, entry: WinFSEntry): void {
    for (const child of entry.children.values()) this.noteTreeRemoval(`${absPath}\\${child.name}`, child);
    this.noteUse(absPath, entry, 'delete');
  }
  // ─── Resolution ──────────────────────────────────────────────────

  /**
   * Resolve a normalized absolute path to its WinFSEntry, or null if not found.
   */
  resolve(absPath: string): WinFSEntry | null {
    const remote = this.remoteAt(absPath);
    if (remote !== null) return this.remoteEntry(remote);
    const drive = absPath.substring(0, 2).toUpperCase();
    const root = this.openedDrive(drive);
    if (!root) return null;

    // Just the drive root?
    if (absPath.length <= 3) return root; // "C:" or "C:\"

    const rest = absPath.substring(3); // after "C:\"
    const parts = rest.split('\\').filter(Boolean);

    let current = root;
    for (const part of parts) {
      if (current.type !== 'directory') return null;
      const key = part.toLowerCase();
      const child = current.children.get(key);
      if (!child) return null;
      current = child;
    }
    return current;
  }

  private remoteEntry(remote: RemoteLocation): WinFSEntry | null {
    const found = remote.volume.stat(remote.path);
    if (!found.ok || found.node === undefined) return null;
    return new RemoteEntry(remote.volume, remote.path, found.node, remote.path === '' ? remote.root : undefined);
  }

  /**
   * Resolve parent directory and return [parentEntry, childName] or null.
   */
  private resolveParent(absPath: string): [WinFSEntry, string] | null {
    const lastSep = absPath.lastIndexOf('\\');
    if (lastSep <= 2) {
      // Parent is drive root
      const drive = absPath.substring(0, 2).toUpperCase();
      const root = this.openedDrive(drive);
      if (!root) return null;
      return [root, absPath.substring(3)];
    }
    const parentPath = absPath.substring(0, lastSep);
    const childName = absPath.substring(lastSep + 1);
    const parent = this.resolve(parentPath);
    if (!parent || parent.type !== 'directory') return null;
    return [parent, childName];
  }

  // ─── Query ───────────────────────────────────────────────────────

  exists(absPath: string): boolean {
    return this.resolve(absPath) !== null;
  }

  isDirectory(absPath: string): boolean {
    const entry = this.resolve(absPath);
    return entry !== null && entry.type === 'directory';
  }

  isFile(absPath: string): boolean {
    const entry = this.resolve(absPath);
    return entry !== null && entry.type === 'file';
  }

  // ─── Directory Operations ────────────────────────────────────────

  mkdir(absPath: string): { ok: boolean; error?: string } {
    const remote = this.remoteAt(absPath);
    if (remote !== null) return this.makeRemoteDirectory(remote);
    const pair = this.resolveParent(absPath);
    if (!pair) return { ok: false, error: this.volumeRefusal(absPath) ?? 'The system cannot find the path specified.' };
    const [parent, childName] = pair;
    const key = childName.toLowerCase();
    if (parent.children.has(key)) {
      return { ok: false, error: `A subdirectory or file ${childName} already exists.` };
    }
    const entry = this.createEntry(childName, 'directory', parent);
    parent.children.set(key, entry);
    parent.mtime = this.now();
    return { ok: true };
  }

  makeDirectories(absPath: string): Outcome {
    return this.isRemote(absPath) || this.hasDrive(absPath.charAt(0)) ? this.mkdirp(absPath) : { ok: false, error: this.volumeRefusal(absPath) ?? ERROR_PATH_NOT_FOUND };
  }

  mkdirp(absPath: string): Outcome {
    const remote = this.remoteAt(absPath);
    if (remote !== null) return this.makeRemoteTree(remote);
    const drive = absPath.substring(0, 2).toUpperCase();
    if (this.isLockedDrive(drive)) return { ok: false, error: BITLOCKER_ERRORS.LOCKED_VOLUME.text };
    let root = this.drives.get(drive);
    if (!root) {
      root = this.createEntry(drive, 'directory');
      this.drives.set(drive, root);
    }

    if (absPath.length <= 3) return { ok: true };

    const rest = absPath.substring(3);
    const parts = rest.split('\\').filter(Boolean);
    let current = root;
    for (const part of parts) {
      const key = part.toLowerCase();
      let child = current.children.get(key);
      if (!child) {
        child = this.createEntry(part, 'directory', current);
        current.children.set(key, child);
        current.mtime = this.now();
      }
      current = child;
    }
    return { ok: true };
  }

  rmdir(absPath: string): { ok: boolean; error?: string } {
    const remote = this.remoteAt(absPath);
    if (remote !== null) {
      const found = remote.volume.stat(remote.path);
      if (!found.ok) return { ok: false, error: ERROR_PATH_NOT_FOUND };
      if (!found.node.isDirectory) return { ok: false, error: ERROR_DIRECTORY };
      if (this.holdsDirectory(absPath)) return { ok: false, error: ERROR_SHARING_VIOLATION };
      return remote.volume.removeDirectory(remote.path);
    }
    const entry = this.resolve(absPath);
    if (!entry) return { ok: false, error: this.volumeRefusal(absPath) ?? ERROR_PATH_NOT_FOUND };
    if (entry.type !== 'directory') return { ok: false, error: ERROR_DIRECTORY };
    const refusal = this.refusalToRemove(entry, absPath);
    if (refusal !== null) return { ok: false, error: refusal };

    const pair = this.resolveParent(absPath);
    if (!pair) return { ok: false, error: 'Cannot remove root.' };
    const [parent, childName] = pair;
    this.noteUse(absPath, entry, 'delete');
    parent.children.delete(childName.toLowerCase());
    parent.mtime = this.now();
    return { ok: true };
  }

  rmdirRecursive(absPath: string): { ok: boolean; error?: string } {
    const remote = this.remoteAt(absPath);
    if (remote !== null) return this.removeRemoteTree(remote, absPath);
    const entry = this.resolve(absPath);
    if (!entry) return { ok: false, error: this.volumeRefusal(absPath) ?? ERROR_PATH_NOT_FOUND };
    if (entry.type !== 'directory') return { ok: false, error: ERROR_DIRECTORY };

    const pair = this.resolveParent(absPath);
    if (!pair) return { ok: false, error: 'Cannot remove root.' };
    const errors = this.emptyDirectory(entry, absPath);
    const refusal = this.refusalToRemove(entry, absPath);
    if (refusal !== null) errors.push(refusal);
    if (errors.length > 0) return { ok: false, error: errors.join('\n') };
    const [parent, childName] = pair;
    this.noteUse(absPath, entry, 'delete');
    parent.children.delete(childName.toLowerCase());
    parent.mtime = this.now();
    return { ok: true };
  }

  listDirectory(absPath: string): WinDirEntry[] {
    const remote = this.remoteAt(absPath);
    if (remote !== null) return this.listRemoteDirectory(remote);
    const entry = this.resolve(absPath);
    if (!entry || entry.type !== 'directory') return [];
    const result: WinDirEntry[] = [];
    for (const child of entry.children.values()) {
      result.push({ name: child.name, entry: child });
    }
    return result.sort(directoriesFirstByName);
  }

  private listRemoteDirectory(remote: RemoteLocation): WinDirEntry[] {
    const listing = remote.volume.list(remote.path);
    return (listing.entries ?? [])
      .map(node => ({ name: node.name, entry: new RemoteEntry(remote.volume, joinRemote(remote.path, node.name), node) as WinFSEntry }))
      .sort(directoriesFirstByName);
  }

  private makeRemoteDirectory(remote: RemoteLocation): Outcome {
    if (remote.volume.stat(remote.path).ok) {
      return { ok: false, error: `A subdirectory or file ${remote.path.slice(remote.path.lastIndexOf('\\') + 1)} already exists.` };
    }
    return remote.volume.mkdir(remote.path);
  }

  private makeRemoteTree(remote: RemoteLocation): Outcome {
    let prefix = '';
    for (const part of remote.path.split('\\').filter(Boolean)) {
      prefix = joinRemote(prefix, part);
      const found = remote.volume.stat(prefix);
      if (found.ok) {
        if (!found.node.isDirectory) return { ok: false, error: ERROR_DIRECTORY };
        continue;
      }
      const made = remote.volume.mkdir(prefix);
      if (!made.ok) return made;
    }
    return { ok: true };
  }

  private emptyRemoteDirectory(volume: RemoteVolume, path: string, absPath: string): string[] {
    const errors: string[] = [];
    for (const node of volume.list(path).entries ?? []) {
      const childPath = joinRemote(path, node.name);
      const childAbsolute = `${absPath.replace(/\\+$/, '')}\\${node.name}`;
      if (!node.isDirectory) {
        const removed = volume.remove(childPath);
        if (!removed.ok) errors.push(removed.error ?? ERROR_ACCESS_DENIED);
        continue;
      }
      errors.push(...this.emptyRemoteDirectory(volume, childPath, childAbsolute));
      if (this.holdsDirectory(childAbsolute)) {
        errors.push(ERROR_SHARING_VIOLATION);
        continue;
      }
      const removed = volume.removeDirectory(childPath);
      if (!removed.ok) errors.push(removed.error ?? ERROR_ACCESS_DENIED);
    }
    return errors;
  }

  private removeRemoteTree(remote: RemoteLocation, absPath: string): Outcome {
    const found = remote.volume.stat(remote.path);
    if (!found.ok) return { ok: false, error: ERROR_PATH_NOT_FOUND };
    if (!found.node.isDirectory) return { ok: false, error: ERROR_DIRECTORY };
    const errors = this.emptyRemoteDirectory(remote.volume, remote.path, absPath);
    if (this.holdsDirectory(absPath)) errors.push(ERROR_SHARING_VIOLATION);
    if (errors.length > 0) return { ok: false, error: errors.join('\n') };
    return remote.volume.removeDirectory(remote.path);
  }

  private appendRemoteFile(remote: RemoteLocation, content: string): Outcome {
    const found = remote.volume.stat(remote.path);
    if (!found.ok) return remote.volume.write(remote.path, content);
    if (found.node.isDirectory) return { ok: false, error: ERROR_ACCESS_DENIED };
    const current = remote.volume.read(remote.path);
    if (!current.ok) return current;
    return remote.volume.write(remote.path, (current.content ?? '') + content);
  }

  private renameRemote(remote: RemoteLocation, absPath: string, newName: string): Outcome {
    if (/[\\/]/.test(newName)) return { ok: false, error: ERROR_INVALID_NAME };
    const found = remote.volume.stat(remote.path);
    if (!found.ok) return { ok: false, error: ERROR_FILE_NOT_FOUND };
    const separator = remote.path.lastIndexOf('\\');
    const target = joinRemote(separator === -1 ? '' : remote.path.slice(0, separator), newName);
    const renamesOnlyCase = newName.toLowerCase() === remote.path.slice(separator + 1).toLowerCase();
    if (!renamesOnlyCase && remote.volume.stat(target).ok) return { ok: false, error: ERROR_DUPLICATE_NAME };
    if (found.node.isDirectory && this.isDirectoryInUse(absPath)) return { ok: false, error: ERROR_SHARING_VIOLATION };
    return remote.volume.rename(remote.path, target);
  }

  private moveAcrossVolumes(source: WinFSEntry, srcPath: string, destPath: string): Outcome {
    const from = this.remoteAt(srcPath);
    const to = this.remoteAt(destPath);
    if (from !== null && to !== null && from.volume === to.volume) {
      const occupant = this.resolve(destPath);
      if (occupant !== null && (occupant.type === 'directory' || occupant.attributes.has('readonly'))) {
        return { ok: false, error: ERROR_ACCESS_DENIED };
      }
      return from.volume.rename(from.path, to.path, true);
    }
    if (source.type === 'directory') return { ok: false, error: ERROR_NOT_SAME_DEVICE };
    const copied = this.copyFile(srcPath, destPath);
    return copied.ok ? this.deleteFile(srcPath) : copied;
  }

  installProgram(program: WinProgram): void {
    const programPath = `${program.directory}\\${program.file}`;
    this.mkdirp(program.directory);
    this.createFile(programPath, '');
    const entry = this.resolve(programPath);
    if (!entry) return;
    entry.size = program.size;
    entry.attributes.add('archive');
  }

  private deleteRemoteGlob(remote: RemoteLocation, pattern: string): number {
    const regex = this.globToRegex(pattern);
    let deleted = 0;
    for (const node of remote.volume.list(remote.path).entries ?? []) {
      if (node.isDirectory || !regex.test(node.name)) continue;
      if (remote.volume.remove(joinRemote(remote.path, node.name)).ok) deleted++;
    }
    return deleted;
  }

  private sameRemotePath(first: string, second: string): boolean {
    const a = this.remoteAt(first);
    const b = this.remoteAt(second);
    return a !== null && b !== null && a.volume.remote.toLowerCase() === b.volume.remote.toLowerCase()
      && a.path.toLowerCase() === b.path.toLowerCase();
  }

  // ─── File Operations ─────────────────────────────────────────────

  createFile(absPath: string, content: string): { ok: boolean; error?: string } {
    const remote = this.remoteAt(absPath);
    if (remote !== null) return remote.volume.write(remote.path, content);
    const pair = this.resolveParent(absPath);
    if (!pair) return { ok: false, error: this.volumeRefusal(absPath) ?? 'The system cannot find the path specified.' };
    const [parent, childName] = pair;
    const key = childName.toLowerCase();
    const existing = parent.children.get(key);
    if (existing && existing.type === 'directory') {
      return { ok: false, error: 'Access is denied.' };
    }
    if (existing && this.runsImage(absPath)) return { ok: false, error: ERROR_SHARING_VIOLATION };
    const entry = this.createEntry(childName, 'file', parent);
    if (existing) {
      entry.owner = existing.owner;
      entry.acl = existing.acl;
      entry.aclProtected = existing.aclProtected;
      if (existing.sacl) entry.sacl = existing.sacl;
      else delete entry.sacl;
      mark(entry, existing);
    }
    entry.content = content;
    entry.size = content.length;
    parent.children.set(key, entry);
    parent.mtime = this.now();
    this.noteUse(absPath, entry, 'write');
    this.inspectWritten(absPath, entry);
    return { ok: true };
  }

  createDeferredFile(absPath: string, produce: () => string, declaredSize: number): { ok: boolean; error?: string } {
    if (this.isRemote(absPath)) return this.createFile(absPath, produce());
    const created = this.createFile(absPath, '');
    const entry = this.resolve(absPath);
    if (created.ok && entry) deferContent(entry, produce, declaredSize);
    return created;
  }

  createPackedFile(absPath: string, text: PackedText, length: number): { ok: boolean; error?: string } {
    if (this.isRemote(absPath)) return this.createFile(absPath, text.read());
    const created = this.createFile(absPath, '');
    const entry = this.resolve(absPath);
    if (created.ok && entry) holdPackedText(entry, text, length);
    return created;
  }

  readPackedTextsAhead(): Promise<void> {
    const below = (entry: WinFSEntry): WinFSEntry[] => [entry, ...[...entry.children.values()].flatMap(below)];
    return readPackedAhead([...this.drives.values()].flatMap(below));
  }

  appendFile(absPath: string, content: string): { ok: boolean; error?: string } {
    const remote = this.remoteAt(absPath);
    if (remote !== null) return this.appendRemoteFile(remote, content);
    const entry = this.resolve(absPath);
    if (entry && entry.type === 'file') {
      if (this.runsImage(absPath)) return { ok: false, error: ERROR_SHARING_VIOLATION };
      appendContent(entry, content);
      entry.size += content.length;
      entry.mtime = this.now();
      // Modification re-asserts the archive bit (Windows semantics).
      entry.attributes.add('archive');
      this.noteUse(absPath, entry, 'write');
      this.inspectWritten(absPath, entry);
      return { ok: true };
    }
    // File doesn't exist yet → create it
    return this.createFile(absPath, content);
  }

  readFile(absPath: string): { ok: boolean; content?: string; error?: string } {
    const remote = this.remoteAt(absPath);
    if (remote !== null) return remote.volume.read(remote.path);
    const entry = this.resolve(absPath);
    if (!entry) return { ok: false, error: this.volumeRefusal(absPath) ?? 'The system cannot find the file specified.' };
    if (entry.type !== 'file') return { ok: false, error: 'Access is denied.' };
    const infected = this.openRefusal(absPath);
    if (infected !== null) return { ok: false, error: infected };
    this.noteUse(absPath, entry, 'read');
    return { ok: true, content: entry.content };
  }

  deleteFile(absPath: string): { ok: boolean; error?: string } {
    const remote = this.remoteAt(absPath);
    if (remote !== null) return remote.volume.remove(remote.path);
    const pair = this.resolveParent(absPath);
    if (!pair) return { ok: false, error: this.volumeRefusal(absPath) ?? 'The system cannot find the file specified.' };
    const [parent, childName] = pair;
    const key = childName.toLowerCase();
    const existing = parent.children.get(key);
    if (!existing) return { ok: false, error: 'The system cannot find the file specified.' };
    if (existing.type === 'directory' || this.runsImage(absPath)) return { ok: false, error: 'Access is denied.' };
    this.noteUse(absPath, existing, 'delete');
    parent.children.delete(key);
    parent.mtime = this.now();
    return { ok: true };
  }

  /** Recursively delete a directory and all its contents. */
  deleteDirectory(absPath: string): { ok: boolean; error?: string } {
    const remote = this.remoteAt(absPath);
    if (remote !== null) return this.removeRemoteTree(remote, absPath);
    const pair = this.resolveParent(absPath);
    if (!pair) return { ok: false, error: this.volumeRefusal(absPath) ?? 'The system cannot find the path specified.' };
    const [parent, childName] = pair;
    const key = childName.toLowerCase();
    const existing = parent.children.get(key);
    if (!existing) return { ok: false, error: 'The system cannot find the path specified.' };
    this.noteTreeRemoval(absPath, existing);
    parent.children.delete(key);
    parent.mtime = this.now();
    return { ok: true };
  }

  copyFile(
    srcPath: string, destPath: string, options: { security?: boolean } = {},
  ): { ok: boolean; error?: string } {
    if (options.security && (this.isRemote(srcPath) || this.isRemote(destPath))) {
      return { ok: false, error: ERROR_NOT_SUPPORTED };
    }
    const srcEntry = this.resolve(srcPath);
    if (!srcEntry) return { ok: false, error: this.volumeRefusal(srcPath) ?? 'The system cannot find the file specified.' };
    if (srcEntry.type !== 'file') return { ok: false, error: 'Access is denied.' };

    const destEntry = this.resolve(destPath);
    const target = destEntry && destEntry.type === 'directory'
      ? destPath.replace(/\\$/, '') + '\\' + srcPath.substring(srcPath.lastIndexOf('\\') + 1)
      : destPath;
    if (this.sameEntry(srcPath, target)) {
      return { ok: false, error: 'The file cannot be copied onto itself.' };
    }
    const existing = this.resolve(target);
    if (existing && existing.type === 'file' && (existing.attributes.has('readonly') || existing.attributes.has('hidden'))) {
      return { ok: false, error: 'Access is denied.' };
    }

    const source = this.readFile(srcPath);
    if (!source.ok) return source;
    const created = this.createFile(target, source.content ?? '');
    if (!created.ok) return created;
    const copy = this.resolve(target);
    if (copy) {
      copy.size = srcEntry.size;
      copy.mtime = new Date(srcEntry.mtime);
      copy.attributes = new Set([...srcEntry.attributes, 'archive']);
      if (options.security) {
        copy.owner = srcEntry.owner;
        copy.acl = srcEntry.acl.map((ace) => ({ ...ace, permissions: [...ace.permissions] }));
        copy.aclProtected = srcEntry.aclProtected;
        copy.sacl = srcEntry.sacl?.map(copiedAuditAce);
        mark(copy, srcEntry);
      }
    }
    return { ok: true };
  }

  private sameEntry(first: string, second: string): boolean {
    const a = this.resolve(first);
    if (a === null) return false;
    const b = this.resolve(second);
    return a instanceof RemoteEntry || b instanceof RemoteEntry ? this.sameRemotePath(first, second) : a === b;
  }

  moveFile(srcPath: string, destPath: string): { ok: boolean; error?: string } {
    const srcEntry = this.resolve(srcPath);
    if (!srcEntry) return { ok: false, error: this.volumeRefusal(srcPath) ?? 'The system cannot find the file specified.' };

    const destEntry = this.resolve(destPath);
    if (destEntry && destEntry.type === 'directory') {
      const srcName = srcPath.substring(srcPath.lastIndexOf('\\') + 1);
      destPath = destPath.replace(/\\$/, '') + '\\' + srcName;
    }
    if (this.sameEntry(srcPath, destPath)) {
      const leaf = destPath.substring(destPath.lastIndexOf('\\') + 1);
      if (this.isRemote(srcPath)) return this.renameEntry(srcPath, leaf);
      srcEntry.name = leaf;
      return { ok: true };
    }
    if (srcEntry.type === 'directory' && (destPath.toLowerCase() + '\\').startsWith(srcPath.toLowerCase().replace(/\\$/, '') + '\\')) {
      return { ok: false, error: 'Access is denied.' };
    }
    if (srcEntry.type === 'directory' && this.isDirectoryInUse(srcPath)) {
      return { ok: false, error: ERROR_SHARING_VIOLATION };
    }
    if (this.isRemote(srcPath) || this.isRemote(destPath)) return this.moveAcrossVolumes(srcEntry, srcPath, destPath);

    const pair = this.resolveParent(destPath);
    if (!pair) return { ok: false, error: this.volumeRefusal(destPath) ?? 'The system cannot find the path specified.' };
    const [destParent, destName] = pair;
    const existing = destParent.children.get(destName.toLowerCase());
    if (existing && (existing.type === 'directory' || existing.attributes.has('readonly'))) {
      return { ok: false, error: 'Access is denied.' };
    }

    this.accessAuditor?.renamed(srcPath, srcEntry, this.actor);
    const srcPair = this.resolveParent(srcPath);
    if (srcPair) {
      const [srcParent, srcChildName] = srcPair;
      srcParent.children.delete(srcChildName.toLowerCase());
      srcParent.mtime = this.now();
    }
    destParent.children.set(destName.toLowerCase(), srcEntry);
    srcEntry.name = destName;
    destParent.mtime = this.now();
    if (srcEntry.type === 'file') this.inspectWritten(destPath, srcEntry);
    return { ok: true };
  }

  renameEntry(absPath: string, newName: string): { ok: boolean; error?: string } {
    const remote = this.remoteAt(absPath);
    if (remote !== null) return this.renameRemote(remote, absPath, newName);
    const pair = this.resolveParent(absPath);
    if (!pair) return { ok: false, error: this.volumeRefusal(absPath) ?? 'The system cannot find the file specified.' };
    const [parent, oldName] = pair;
    const oldKey = oldName.toLowerCase();
    const entry = parent.children.get(oldKey);
    if (!entry) return { ok: false, error: 'The system cannot find the file specified.' };

    const newKey = newName.toLowerCase();
    if (newKey !== oldKey && parent.children.has(newKey)) {
      return { ok: false, error: 'A duplicate file name exists, or the file cannot be found.' };
    }
    if (entry.type === 'directory' && this.isDirectoryInUse(absPath)) {
      return { ok: false, error: ERROR_SHARING_VIOLATION };
    }

    this.accessAuditor?.renamed(absPath, entry, this.actor);
    parent.children.delete(oldKey);
    entry.name = newName;
    parent.children.set(newKey, entry);
    parent.mtime = this.now();
    return { ok: true };
  }

  /**
   * Delete files matching a glob pattern (simple *.ext support).
   * Returns number of files deleted.
   */
  deleteGlob(dirPath: string, pattern: string): number {
    const remote = this.remoteAt(dirPath);
    if (remote !== null) return this.deleteRemoteGlob(remote, pattern);
    const dir = this.resolve(dirPath);
    if (!dir || dir.type !== 'directory') return 0;

    const regex = this.globToRegex(pattern);
    const toDelete: string[] = [];
    for (const [key, child] of dir.children) {
      if (child.type === 'file' && regex.test(child.name)) {
        this.noteUse(`${dirPath.replace(/\\$/, '')}\\${child.name}`, child, 'delete');
        toDelete.push(key);
      }
    }
    for (const key of toDelete) {
      dir.children.delete(key);
    }
    dir.mtime = this.now();
    return toDelete.length;
  }

  private globToRegex(pattern: string): RegExp {
    const escaped = pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    return new RegExp('^' + escaped + '$', 'i');
  }

  // ─── Recursive Listing ───────────────────────────────────────────

  listDirectoryRecursive(absPath: string): { path: string; entries: WinDirEntry[] }[] {
    const result: { path: string; entries: WinDirEntry[] }[] = [];
    this._listRecursive(absPath, result);
    return result;
  }

  private _listRecursive(absPath: string, result: { path: string; entries: WinDirEntry[] }[]): void {
    const entries = this.listDirectory(absPath);
    result.push({ path: absPath, entries });
    for (const e of entries) {
      if (e.entry.type === 'directory') {
        const childPath = absPath.endsWith('\\') ? absPath + e.name : absPath + '\\' + e.name;
        this._listRecursive(childPath, result);
      }
    }
  }

  // ─── Tab Completion ──────────────────────────────────────────────

  getCompletions(absDir: string, partial: string): string[] {
    const lower = partial.toLowerCase();
    return this.listDirectory(absDir)
      .map(({ name }) => name)
      .filter(name => name.toLowerCase().startsWith(lower))
      .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  }

  // ─── Stats ───────────────────────────────────────────────────────

  getTotalSize(absPath: string): number {
    const entry = this.resolve(absPath);
    if (!entry) return 0;
    if (entry.type === 'file') return entry.size;
    let total = 0;
    for (const child of entry.children.values()) {
      total += this.getTotalSize(
        absPath.endsWith('\\') ? absPath + child.name : absPath + '\\' + child.name
      );
    }
    return total;
  }

  /**
   * Total capacity of a drive in bytes. C: defaults to 100 GB (system
   * partition), every other drive to 50 GB; callers can override either
   * default via {@link setDriveCapacity}.
   */
  getDriveCapacity(drive: string = 'C'): number {
    const remote = this.remoteInformation(drive);
    if (remote !== null) return remote.capacity;
    const letter = this.normaliseDriveLetter(drive);
    const cached = this.driveCapacityBytes.get(letter);
    if (cached !== undefined) return cached;
    return letter === 'C'
      ? this.SYSTEM_DRIVE_CAPACITY
      : this.DEFAULT_DRIVE_CAPACITY;
  }

  /** Override a drive's capacity — useful for fixtures simulating a
   *  smaller D:/Backup volume than the default. */
  setDriveCapacity(drive: string, bytes: number): void {
    if (bytes <= 0) throw new Error('drive capacity must be positive');
    this.driveCapacityBytes.set(this.normaliseDriveLetter(drive), bytes);
  }

  /**
   * Bytes currently consumed by the tree rooted at `<drive>:\`. Walks
   * the simulated FS — file `size` fields are authoritative because
   * createFile/writeFile keep them in sync. Unknown drive → 0.
   */
  getUsedSpace(drive: string = 'C'): number {
    const remote = this.remoteInformation(drive);
    if (remote !== null) return Math.max(0, remote.capacity - remote.free);
    const letter = this.normaliseDriveLetter(drive);
    if (!this.drives.has(`${letter}:`)) return 0;
    return this.getTotalSize(`${letter}:\\`);
  }

  /**
   * Free bytes on a given drive. With no argument, defaults to the
   * legacy single-drive behaviour (C:) so existing callers (notably
   * `dir`'s "bytes free" tail) keep working without churn — but the
   * value is now derived from the actual capacity − used calculation
   * rather than a frozen 50 GB constant.
   */
  getFreeDiskSpace(drive: string = 'C'): number {
    const remote = this.remoteInformation(drive);
    if (remote !== null) return remote.free;
    const letter = this.normaliseDriveLetter(drive);
    if (!this.drives.has(`${letter}:`)) return 0;
    return Math.max(0, this.getDriveCapacity(letter) - this.getUsedSpace(letter));
  }

  /** Internal: 'd', 'D:', 'd:\\Path' → 'D'. */
  private normaliseDriveLetter(drive: string): string {
    const raw = (drive || 'C').toUpperCase().replace(/[:\\].*$/, '');
    return raw.charAt(0) || 'C';
  }

  /**
   * Enumerate every drive letter currently mounted on this filesystem,
   * sorted A→Z. Single source of truth for the volume listings produced
   * by `vol`, `Get-Volume`, `Get-PSDrive`, `wmic logicaldisk`, and the
   * future `Get-Disk` table — so a drive seeded via {@link mkdirp} (e.g.
   * `D:\Data` in init or a runtime mount) appears uniformly everywhere
   * rather than diverging from a hardcoded vendor table.
   */
  listDrives(): string[] {
    return [...this.drives.keys()]
      .filter((d) => !this.isLockedDrive(d))
      .map((d) => d.replace(/:.*$/, ':').toUpperCase())
      .sort();
  }

  getVolumeLabel(drive: string = 'C'): string {
    const remote = this.remoteInformation(drive);
    if (remote !== null) return remote.label;
    return this.volumeLabels.get(this.normaliseDriveLetter(drive)) ?? '';
  }

  setVolumeLabel(drive: string, label: string): void {
    const letter = this.normaliseDriveLetter(drive);
    if (label) this.volumeLabels.set(letter, label);
    else this.volumeLabels.delete(letter);
  }

  /**
   * Volume serial — single source of truth for `dir`, `vol` and `tree`.
   * Deterministic per (hostname, drive): realistic (unique per machine)
   * yet stable across runs, and identical no matter which command asks.
   */
  getVolumeSerialNumber(drive: string = 'C'): string {
    const remote = this.remoteInformation(drive);
    if (remote !== null) return remote.serial;
    const hex = this.volumeSerialWord(drive, '').toString(16).toUpperCase().padStart(8, '0');
    return `${hex.slice(0, 4)}-${hex.slice(4)}`;
  }

  getNtfsVolumeSerialNumber(drive: string = 'C'): string {
    const high = (this.volumeSerialWord(drive, '#high') & 0xfff).toString(16).toUpperCase().padStart(8, '0');
    const low = this.getVolumeSerialNumber(drive).replace('-', '');
    return `${high} ${low.slice(0, 4)}:${low.slice(4)}`;
  }

  private volumeSerialWord(drive: string, salt: string): number {
    const letter = (drive || 'C').toUpperCase().replace(/[:\\]+$/, '').charAt(0) || 'C';
    let h = 0;
    for (const ch of `${this.hostname}:${letter}${salt}`) {
      h = ((h * 31) + ch.charCodeAt(0)) & 0xffffffff;
    }
    return Math.abs(h) >>> 0;
  }

  // ─── ACL Operations ─────────────────────────────────────────────

  seedProfileAcl(name: string): void {
    const home = `C:\\Users\\${name}`;
    const container = ['OI', 'CI'] as const;
    this.addACE(home, { principal: 'NT AUTHORITY\\SYSTEM', type: 'allow', permissions: ['FullControl'], inherit: container });
    this.addACE(home, { principal: 'BUILTIN\\Administrators', type: 'allow', permissions: ['FullControl'], inherit: container });
    this.addACE(home, { principal: name, type: 'allow', permissions: ['FullControl'], inherit: container });
    const entry = this.resolve(home);
    if (entry) entry.aclProtected = true;
  }

  private seedDefaultAcls(): void {
    for (const root of ['C:\\', 'D:\\']) {
      const entry = this.resolve(root);
      if (entry) entry.acl = ROOT_ACL.map((ace) => ({ ...ace, permissions: [...ace.permissions] }));
    }
    for (const name of ['User', 'alice', 'bob', 'carl', 'dave', 'Administrator']) this.seedProfileAcl(name);
    const container = ['OI', 'CI'] as const;
    this.addACE('C:\\Users\\Public', { principal: 'Everyone', type: 'allow', permissions: ['Modify'], inherit: container });
    const readable = ['C:\\Users', 'C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)'];
    for (const path of readable) {
      this.addACE(path, { principal: 'NT AUTHORITY\\SYSTEM', type: 'allow', permissions: ['FullControl'], inherit: container });
      this.addACE(path, { principal: 'BUILTIN\\Administrators', type: 'allow', permissions: ['FullControl'], inherit: container });
      this.addACE(path, { principal: 'BUILTIN\\Users', type: 'allow', permissions: ['ReadAndExecute', 'Read', 'Execute'], inherit: container });
      const entry = this.resolve(path);
      if (entry) entry.aclProtected = true;
    }
    this.addACE('C:\\Users', { principal: 'Everyone', type: 'allow', permissions: ['ReadAndExecute', 'Read', 'Execute'], inherit: container });
    this.addACE('C:\\Windows\\Temp', { principal: 'BUILTIN\\Users', type: 'allow', permissions: ['Modify'], inherit: container });
  }

  aclOf(absPath: string): WinACE[] {
    const entry = this.resolve(absPath);
    if (!entry) return [];
    const explicit = entry.acl.map((ace) => ({ ...ace, permissions: [...ace.permissions] }));
    const ordered = (acl: WinACE[]): WinACE[] => (entry.keepsAclOrder ? acl : canonicalOrder(acl));
    if (this.isRemote(absPath) || entry.aclProtected) return ordered(explicit);
    const parent = this.aclParentOf(absPath);
    if (parent === null) return ordered(explicit);
    return ordered([...explicit, ...inheritedBy(this.aclOf(parent), entry.type === 'directory')]);
  }

  labelOf(absPath: string): MandatoryLabel | null {
    const entry = this.isRemote(absPath) ? null : this.resolve(absPath);
    if (entry === null) return null;
    if (entry.label !== undefined) return entry.label;
    const parent = this.aclParentOf(absPath);
    const above = parent === null ? null : this.labelOf(parent);
    if (above === null) return null;
    const [inherited] = inheritedBy([{ ...above, permissions: [] }], entry.type === 'directory');
    return inherited === undefined ? null : { level: inherited.level, inherited: true, ...(inherited.inherit === undefined ? {} : { inherit: inherited.inherit }) };
  }

  setLabel(absPath: string, label: MandatoryLabel): boolean {
    const entry = this.isRemote(absPath) ? null : this.resolve(absPath);
    if (entry === null) return false;
    entry.label = label;
    return true;
  }

  integrityOf(identities: Iterable<string>): IntegrityLevel {
    return subjectLevel(this.keysOf(identities));
  }

  isLabelledAbove(absPath: string, identities: Iterable<string>): boolean {
    return !dominates(this.integrityOf(identities), objectLevel(this.labelOf(absPath)));
  }

  attachPrincipalNaming(principalKey: PrincipalKey): void {
    this.principalKey = principalKey;
  }

  sameAccount(left: string, right: string): boolean {
    return this.principalKey(left) === this.principalKey(right);
  }

  private keysOf(principals: Iterable<string>): ReadonlySet<string> {
    return new Set([...principals].map((principal) => this.principalKey(principal)));
  }

  private aclParentOf(absPath: string): string | null {
    const cut = absPath.lastIndexOf('\\');
    const parent = cut <= 2 ? absPath.substring(0, 3) : absPath.substring(0, cut);
    return parent === absPath ? null : parent;
  }

  accessAllowed(absPath: string, identities: ReadonlySet<string>, right: FsAccessRight, denyOnly: ReadonlySet<string> = new Set()): boolean {
    if (this.isRemote(absPath)) return true;
    const entry = this.resolve(absPath);
    if (!entry) return false;
    if (!READING_RIGHTS.has(right) && this.isLabelledAbove(absPath, identities)) return false;
    const acl = this.aclOf(absPath).filter((ace) => !(ace.inherit ?? []).includes('IO'));
    if (acl.length === 0) return entry.aclProtected !== true;
    const held = this.keysOf(identities);
    const heldForDenial = this.keysOf(denyOnly);
    const applies = (ace: WinACE): boolean => held.has(this.principalKey(ace.principal));
    const deniedTo = (ace: WinACE): boolean => applies(ace) || heldForDenial.has(this.principalKey(ace.principal));
    let missing = fileRightsMask(ACCESS_NEEDED[right]);
    for (const ace of acl) {
      const named = fileRightsMask(ace.permissions) & missing;
      if (ace.type === 'deny' && named !== 0 && deniedTo(ace)) return false;
      if (ace.type === 'allow' && applies(ace)) missing &= ~named;
      if (missing === 0) return true;
    }
    return false;
  }

  getACL(absPath: string): WinACE[] {
    const entry = this.resolve(absPath);
    if (!entry) return [];
    return [...entry.acl];
  }

  getOwner(absPath: string): string {
    const entry = this.resolve(absPath);
    return entry?.owner ?? 'BUILTIN\\Administrators';
  }

  setOwner(absPath: string, owner: string): boolean {
    if (this.isRemote(absPath)) return false;
    const entry = this.resolve(absPath);
    if (!entry) return false;
    entry.owner = owner;
    return true;
  }

  securityDescriptorOf(absPath: string): WinSecurityDescriptor | null {
    const entry = this.resolve(absPath);
    if (!entry) return null;
    return { owner: entry.owner, acl: entry.acl.map(copiedAce), aclProtected: entry.aclProtected === true, sacl: (entry.sacl ?? []).map(copiedAuditAce), ...securityMarksOf(entry) };
  }

  applySecurityDescriptor(absPath: string, descriptor: WinSecurityDescriptor): boolean {
    if (this.isRemote(absPath)) return false;
    const entry = this.resolve(absPath);
    if (!entry) return false;
    entry.owner = descriptor.owner;
    entry.acl = descriptor.acl.map(copiedAce);
    entry.aclProtected = descriptor.aclProtected;
    if (descriptor.sacl.length > 0) entry.sacl = descriptor.sacl.map(copiedAuditAce);
    else delete entry.sacl;
    mark(entry, descriptor);
    return true;
  }

  saclOf(absPath: string): WinAuditACE[] {
    const entry = this.resolve(absPath);
    if (!entry || this.isRemote(absPath)) return [];
    const explicit = (entry.sacl ?? []).map(copiedAuditAce);
    const parent = this.aclParentOf(absPath);
    return parent === null ? explicit : [...explicit, ...inheritedBy(this.saclOf(parent), entry.type === 'directory')];
  }

  effectiveDescriptorOf(absPath: string): WinSecurityDescriptor | null {
    const own = this.securityDescriptorOf(absPath);
    return own === null ? null : { ...own, acl: this.aclOf(absPath), sacl: this.saclOf(absPath) };
  }

  /** Remplace la SACL d'un objet ; `Set-Acl` passe par là. */
  setSacl(absPath: string, rules: WinAuditACE[]): boolean {
    if (this.isRemote(absPath)) return false;
    const entry = this.resolve(absPath);
    if (!entry) return false;
    entry.sacl = rules.map(copiedAuditAce);
    return true;
  }

  isAudited(absPath: string, identities: ReadonlySet<string>, right: AuditedRight, outcome: 'success' | 'failure'): boolean {
    const held = this.keysOf(identities);
    return this.saclOf(absPath).some((rule) => !(rule.inherit ?? []).includes('IO')
      && rule.flags.includes(outcome) && held.has(this.principalKey(rule.principal))
      && (fileRightsMask(rule.permissions) & AUDITED_RIGHT_MASK[right]) !== 0);
  }

  addACE(absPath: string, ace: WinACE): boolean {
    if (this.isRemote(absPath)) return false;
    const entry = this.resolve(absPath);
    if (!entry) return false;
    // Remove existing ACE for same principal+type before adding
    entry.acl = entry.acl.filter(
      a => !(a.principal.toLowerCase() === ace.principal.toLowerCase() && a.type === ace.type)
    );
    entry.acl.push(ace);
    return true;
  }

  restrictToSystemAndAdministrators(absPath: string): boolean {
    if (this.isRemote(absPath)) return false;
    const entry = this.resolve(absPath);
    if (!entry) return false;
    entry.acl = [
      { principal: 'NT AUTHORITY\\SYSTEM', type: 'allow', permissions: ['FullControl'] },
      { principal: 'BUILTIN\\Administrators', type: 'allow', permissions: ['FullControl'] },
    ];
    entry.aclProtected = true;
    return true;
  }

  isAclProtected(absPath: string): boolean {
    const entry = this.resolve(absPath);
    return entry?.aclProtected === true;
  }

  removeACEs(absPath: string, principal: string): boolean {
    if (this.isRemote(absPath)) return false;
    const entry = this.resolve(absPath);
    if (!entry) return false;
    const before = entry.acl.length;
    entry.acl = entry.acl.filter(a => !this.sameAccount(a.principal, principal));
    return entry.acl.length !== before;
  }

  checkAccess(absPath: string, principal: string, groups: string[], need: 'read' | 'write', denyOnly: readonly string[] = []): boolean {
    return this.accessAllowed(absPath, new Set([principal, 'everyone', ...groups]), need, new Set(denyOnly));
  }


  setAclProtection(absPath: string, protectedAcl: boolean, copyInherited = false): boolean {
    if (this.isRemote(absPath)) return false;
    const entry = this.resolve(absPath);
    if (!entry) return false;
    if (protectedAcl && copyInherited && !entry.aclProtected) {
      entry.acl = this.aclOf(absPath).map((ace) => ({ principal: ace.principal, type: ace.type, permissions: ace.permissions, ...(ace.inherit && ace.inherit.length > 0 ? { inherit: ace.inherit } : {}), ...(ace.generic ? { generic: true } : {}) }));
    }
    entry.aclProtected = protectedAcl;
    return true;
  }
}
