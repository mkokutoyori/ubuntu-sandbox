/**
 * PSRegistryProvider — In-memory Windows Registry simulation.
 *
 * Supports HKLM:\ and HKCU:\ hive paths with:
 *   - Get-Item, Get-ChildItem, New-Item, Remove-Item
 *   - Get-ItemProperty, Set-ItemProperty, Remove-ItemProperty
 *   - Test-Path, Get-PSDrive
 */

import { accountNameOf, type PrincipalKey } from './PrincipalName';
import { installedPackageValues, rollupPackageName } from './updates/InstalledUpdates';
import { cumulativeUpdate } from './updates/WindowsReleases';
import { WINDOWS_CULTURES, cultureRegistryValues } from './WindowsRegionalSettings';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import {
  inheritedRules, MACHINE_HIVE_RULES, rulesPermit, userHiveRules, type RegistryAce, type RegistryRight, type RegistrySecurity,
} from './RegistryAccess';

// ─── Data Structures ─────────────────────────────────────────────────────────

export interface RegistryValue {
  name: string;
  value: string | number;
  type: RegistryValueType;
}

export type RegistryValueType =
  | 'String' | 'DWord' | 'QWord' | 'ExpandString' | 'MultiString' | 'Binary'
  | 'None' | 'DWordBigEndian' | 'Link' | 'ResourceList';

export interface RegistryKey {
  name: string;
  subkeys: Map<string, RegistryKey>;
  values: Map<string, RegistryValue>;
  security?: { owner: string; isProtected: boolean; rules: readonly RegistryAce[] };
}

function childKey(parent: RegistryKey, name: string): RegistryKey {
  const existing = parent.subkeys.get(name.toLowerCase());
  if (existing !== undefined) return existing;
  const created = makeKey(name);
  parent.subkeys.set(name.toLowerCase(), created);
  return created;
}

function descendant(root: RegistryKey, path: string): RegistryKey {
  return path.split('\\').reduce(childKey, root);
}

function makeKey(name: string): RegistryKey {
  return { name, subkeys: new Map(), values: new Map() };
}

function seedValue(key: RegistryKey, name: string, value: string | number, type: RegistryValue['type'] = 'String'): void {
  key.values.set(name.toLowerCase(), { name, value, type });
}

interface ClassicRegistration { readonly log: string; readonly source: string; readonly file: string }

const CLASSIC_REGISTRATIONS: Readonly<Record<string, ClassicRegistration>> = {
  'msiinstaller': { log: 'Application', source: 'MsiInstaller', file: '%SystemRoot%\\system32\\msimsg.dll' },
  'service control manager': { log: 'System', source: 'Service Control Manager', file: '%SystemRoot%\\system32\\services.exe' },
  'securitycenter': { log: 'Application', source: 'SecurityCenter', file: '%SystemRoot%\\System32\\wscsvc.dll' },
  'microsoft-windows-kernel-general': { log: 'System', source: 'Microsoft-Windows-Kernel-General', file: '%SystemRoot%\\system32\\Microsoft-Windows-System-Events.dll' },
  'microsoft-windows-kernel-boot': { log: 'System', source: 'Microsoft-Windows-Kernel-Boot', file: '%SystemRoot%\\system32\\Microsoft-Windows-System-Events.dll' },
  'microsoft-windows-security-auditing': { log: 'Security', source: 'Microsoft-Windows-Security-Auditing', file: '%SystemRoot%\\system32\\adtschema.dll' },
  'microsoft-windows-time-service': { log: 'System', source: 'Microsoft-Windows-Time-Service', file: '%SystemRoot%\\system32\\w32time.dll' },
  'microsoft-windows-winlogon': { log: 'Application', source: 'Winlogon', file: '%SystemRoot%\\System32\\winlogon.exe' },
  'tcpip': { log: 'System', source: 'Tcpip', file: '%SystemRoot%\\System32\\netevent.dll' },
  'eventlog': { log: 'System', source: 'EventLog', file: '%SystemRoot%\\System32\\netevent.dll' },
};

export function classicEventSources(): readonly ClassicRegistration[] {
  return Object.values(CLASSIC_REGISTRATIONS);
}

// ─── Seed data ───────────────────────────────────────────────────────────────

/** The subset of registry values that differ between a Windows client and a Windows Server install. */
export interface WindowsProductIdentity {
  productName: string;
  currentBuildNumber: string;
  releaseId: string;
  editionId: string;
  installationType: 'Client' | 'Server';
  displayVersion: string;
  updateBuildRevision: number;
}

export const WINDOWS_CLIENT_PRODUCT_IDENTITY: WindowsProductIdentity = {
  productName: 'Windows 10 Pro',
  currentBuildNumber: '22631',
  releaseId: '2009',
  editionId: 'Professional',
  installationType: 'Client',
  displayVersion: '23H2',
  updateBuildRevision: 6649,
};

export const WINDOWS_SERVER_PRODUCT_IDENTITY: WindowsProductIdentity = {
  productName: 'Windows Server 2022 Standard',
  currentBuildNumber: '20348',
  releaseId: '2009',
  editionId: 'ServerStandard',
  installationType: 'Server',
  displayVersion: '21H2',
  updateBuildRevision: 587,
};

function seedServicedPackages(windowsCurrentVersion: RegistryKey, product: WindowsProductIdentity): void {
  const shipped = cumulativeUpdate(product.currentBuildNumber, product.updateBuildRevision);
  const servicing = makeKey('Component Based Servicing');
  const packages = makeKey('Packages');
  windowsCurrentVersion.subkeys.set('component based servicing', servicing);
  servicing.subkeys.set('packages', packages);
  if (shipped === null) return;
  const name = rollupPackageName(shipped.build, shipped.revision);
  const entry = makeKey(name);
  packages.subkeys.set(name.toLowerCase(), entry);
  for (const [value, data] of installedPackageValues(Date.parse(`${shipped.releasedOn}T12:00:00Z`))) {
    seedValue(entry, value, data, typeof data === 'number' ? 'DWord' : 'String');
  }
}

export type RegistryRoot = 'HKLM' | 'HKCU' | 'HKCR' | 'HKU' | 'HKCC';

export interface RegistryAddress {
  readonly root: RegistryRoot;
  readonly segments: readonly string[];
  readonly machine: string | null;
}

export interface RegistryKeyView {
  readonly name: string;
  readonly values: readonly RegistryValue[];
  readonly subkeys: readonly string[];
}

export const REGISTRY_ROOT_NAMES: Readonly<Record<RegistryRoot, string>> = {
  HKLM: 'HKEY_LOCAL_MACHINE',
  HKCU: 'HKEY_CURRENT_USER',
  HKCR: 'HKEY_CLASSES_ROOT',
  HKU: 'HKEY_USERS',
  HKCC: 'HKEY_CURRENT_CONFIG',
};

const ROOT_ALIASES: Readonly<Record<string, RegistryRoot>> = {
  hklm: 'HKLM', hkey_local_machine: 'HKLM',
  hkcu: 'HKCU', hkey_current_user: 'HKCU',
  hkcr: 'HKCR', hkey_classes_root: 'HKCR',
  hku: 'HKU', hkey_users: 'HKU',
  hkcc: 'HKCC', hkey_current_config: 'HKCC',
};

export function parseRegistryAddress(text: string): RegistryAddress | null {
  let rest = text.trim();
  let machine: string | null = null;
  const remote = /^\\\\([^\\]+)\\(.*)$/.exec(rest);
  if (remote) {
    machine = remote[1];
    rest = remote[2];
  }
  const parts = rest.split('\\').filter(part => part !== '');
  const root = parts.length > 0 ? ROOT_ALIASES[parts[0].toLowerCase()] : undefined;
  if (root === undefined) return null;
  return { root, segments: parts.slice(1), machine };
}

const FILE_ASSOCIATIONS: ReadonlyArray<readonly [extension: string, progId: string, openCommand: string | null]> = [
  ['.txt', 'txtfile', '%SystemRoot%\\system32\\NOTEPAD.EXE %1'],
  ['.log', 'txtfile', null],
  ['.ini', 'inifile', '%SystemRoot%\\system32\\NOTEPAD.EXE %1'],
  ['.bat', 'batfile', '"%1" %*'],
  ['.cmd', 'cmdfile', '"%1" %*'],
  ['.exe', 'exefile', '"%1" %*'],
  ['.com', 'comfile', '"%1" %*'],
  ['.vbs', 'VBSFile', '"%SystemRoot%\\System32\\WScript.exe" "%1" %*'],
  ['.js', 'JSFile', '"%SystemRoot%\\System32\\WScript.exe" "%1" %*'],
  ['.reg', 'regfile', 'regedit.exe "%1"'],
  ['.msi', 'Msi.Package', '"%SystemRoot%\\System32\\msiexec.exe" /i "%1" %*'],
  ['.inf', 'inffile', '%SystemRoot%\\System32\\InfDefaultInstall.exe "%1"'],
  ['.scr', 'scrfile', '"%1" /S'],
  ['.dll', 'dllfile', null],
  ['.sys', 'sysfile', null],
  ['.lnk', 'lnkfile', null],
  ['.url', 'InternetShortcut', null],
  ['.zip', 'CompressedFolder', null],
  ['.htm', 'htmlfile', null],
  ['.html', 'htmlfile', null],
  ['.bmp', 'Paint.Picture', null],
];

const UAC_POLICY_DEFAULTS: ReadonlyArray<readonly [string, string | number]> = [
  ['ConsentPromptBehaviorAdmin', 5], ['ConsentPromptBehaviorUser', 3], ['DisableCAD', 0], ['DontDisplayLastUserName', 0],
  ['EnableInstallerDetection', 1], ['EnableLUA', 1], ['EnableSecureUIAPaths', 1], ['EnableUIADesktopToggle', 0],
  ['EnableVirtualization', 1], ['FilterAdministratorToken', 0], ['LegalNoticeCaption', ''], ['LegalNoticeText', ''],
  ['PromptOnSecureDesktop', 1], ['ScForceOption', 0], ['ShutdownWithoutLogon', 0], ['UndockWithoutLogon', 1],
  ['ValidateAdminCodeSignatures', 0],
];

const AUTOSTART_KEYS = ['Run', 'RunOnce'] as const;

const LSA_DEFAULTS: ReadonlyArray<readonly [string, number]> = [
  ['auditbasedirectories', 0], ['auditbaseobjects', 0], ['crashonauditfail', 0], ['disabledomaincreds', 0], ['everyoneincludesanonymous', 0],
  ['forceguest', 0], ['LimitBlankPasswordUse', 1], ['NoLmHash', 1], ['restrictanonymous', 0], ['restrictanonymoussam', 1],
];

const LANMAN_SERVER_DEFAULTS: ReadonlyArray<readonly [string, number]> = [
  ['enableforcedlogoff', 1], ['enablesecuritysignature', 0], ['requiresecuritysignature', 0],
];

function seedClasses(classes: RegistryKey): void {
  for (const [extension, progId, openCommand] of FILE_ASSOCIATIONS) {
    const extensionKey = classes.subkeys.get(extension) ?? makeKey(extension);
    classes.subkeys.set(extension, extensionKey);
    seedValue(extensionKey, '', progId);
    if (openCommand === null) continue;
    const progKey = classes.subkeys.get(progId.toLowerCase()) ?? makeKey(progId);
    classes.subkeys.set(progId.toLowerCase(), progKey);
    const shell = progKey.subkeys.get('shell') ?? makeKey('shell');
    progKey.subkeys.set('shell', shell);
    const open = makeKey('open');
    shell.subkeys.set('open', open);
    const command = makeKey('command');
    open.subkeys.set('command', command);
    seedValue(command, '', openCommand, 'ExpandString');
  }
}

function buildHKLM(product: WindowsProductIdentity): RegistryKey {
  const root = makeKey('HKEY_LOCAL_MACHINE');

  // HKLM:\SOFTWARE
  const software = makeKey('SOFTWARE');
  root.subkeys.set('software', software);

  // HKLM:\SOFTWARE\Microsoft
  const microsoft = makeKey('Microsoft');
  software.subkeys.set('microsoft', microsoft);

  // HKLM:\SOFTWARE\Microsoft\Windows NT
  const windowsNT = makeKey('Windows NT');
  microsoft.subkeys.set('windows nt', windowsNT);

  // HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion
  const currentVersion = makeKey('CurrentVersion');
  windowsNT.subkeys.set('currentversion', currentVersion);
  seedValue(currentVersion, 'ProductName', product.productName);
  seedValue(currentVersion, 'CurrentVersion', '10.0');
  seedValue(currentVersion, 'CurrentBuildNumber', product.currentBuildNumber);
  seedValue(currentVersion, 'ReleaseId', product.releaseId);
  seedValue(currentVersion, 'EditionID', product.editionId);
  seedValue(currentVersion, 'RegisteredOwner', 'User');
  seedValue(currentVersion, 'InstallationType', product.installationType);
  seedValue(currentVersion, 'CurrentBuild', product.currentBuildNumber);
  seedValue(currentVersion, 'DisplayVersion', product.displayVersion);
  seedValue(currentVersion, 'UBR', product.updateBuildRevision, 'DWord');

  // HKLM:\SOFTWARE\Microsoft\Windows
  const windows = makeKey('Windows');
  microsoft.subkeys.set('windows', windows);
  const currentVersionWin = makeKey('CurrentVersion');
  windows.subkeys.set('currentversion', currentVersionWin);
  seedServicedPackages(currentVersionWin, product);
  const policies = makeKey('Policies');
  currentVersionWin.subkeys.set('policies', policies);
  const systemPolicies = makeKey('System');
  policies.subkeys.set('system', systemPolicies);
  for (const [name, value] of UAC_POLICY_DEFAULTS) seedValue(systemPolicies, name, value, typeof value === 'number' ? 'DWord' : 'String');

  for (const name of AUTOSTART_KEYS) childKey(currentVersionWin, name);

  // HKLM:\SOFTWARE\Classes
  const classes = makeKey('Classes');
  software.subkeys.set('classes', classes);
  seedClasses(classes);

  // HKLM:\SOFTWARE\Policies
  software.subkeys.set('policies', makeKey('Policies'));

  // HKLM:\SOFTWARE\WOW6432Node
  software.subkeys.set('wow6432node', makeKey('WOW6432Node'));

  // HKLM:\SYSTEM
  const system = makeKey('SYSTEM');
  root.subkeys.set('system', system);
  const currentControlSet = makeKey('CurrentControlSet');
  system.subkeys.set('currentcontrolset', currentControlSet);
  const services = makeKey('Services');
  currentControlSet.subkeys.set('services', services);
  const control = makeKey('Control');
  currentControlSet.subkeys.set('control', control);
  const terminalServer = makeKey('Terminal Server');
  control.subkeys.set('terminal server', terminalServer);
  seedValue(terminalServer, 'fDenyTSConnections', 1, 'DWord');
  const winStations = makeKey('WinStations');
  terminalServer.subkeys.set('winstations', winStations);
  const rdpTcp = makeKey('RDP-Tcp');
  winStations.subkeys.set('rdp-tcp', rdpTcp);
  seedValue(rdpTcp, 'fEnableWinStation', 1, 'DWord');
  seedValue(rdpTcp, 'PortNumber', 3389, 'DWord');
  seedValue(rdpTcp, 'SecurityLayer', 1, 'DWord');
  seedValue(rdpTcp, 'UserAuthentication', 1, 'DWord');
  for (const [name, value] of LSA_DEFAULTS) seedValue(childKey(control, 'Lsa'), name, value, 'DWord');
  descendant(control, 'SecurityProviders\\WDigest');
  seedValue(descendant(control, 'SecurityProviders\\SCHANNEL\\Protocols\\SSL 2.0\\Client'), 'DisabledByDefault', 1, 'DWord');
  for (const [name, value] of LANMAN_SERVER_DEFAULTS) seedValue(descendant(services, 'LanmanServer\\Parameters'), name, value, 'DWord');

  // HKLM:\HARDWARE
  const hardware = makeKey('HARDWARE');
  root.subkeys.set('hardware', hardware);
  const description = makeKey('DESCRIPTION');
  hardware.subkeys.set('description', description);
  const systemDesc = makeKey('System');
  description.subkeys.set('system', systemDesc);
  seedValue(systemDesc, 'Identifier', 'AT/AT COMPATIBLE');

  // HKLM:\SAM
  root.subkeys.set('sam', makeKey('SAM'));

  // HKLM:\SECURITY
  root.subkeys.set('security', makeKey('SECURITY'));

  return root;
}

function buildHKU(): RegistryKey {
  const root = makeKey('HKEY_USERS');
  for (const name of ['.DEFAULT', 'S-1-5-18', 'S-1-5-19', 'S-1-5-20']) {
    const user = makeKey(name);
    root.subkeys.set(name.toLowerCase(), user);
    user.subkeys.set('software', makeKey('Software'));
    user.subkeys.set('environment', makeKey('Environment'));
  }
  return root;
}

function buildHKCU(): RegistryKey {
  const root = makeKey('HKEY_CURRENT_USER');

  // HKCU:\Software
  const software = makeKey('Software');
  root.subkeys.set('software', software);

  // HKCU:\Software\Microsoft
  const microsoft = makeKey('Microsoft');
  software.subkeys.set('microsoft', microsoft);

  // HKCU:\Software\Microsoft\Windows
  const windows = makeKey('Windows');
  microsoft.subkeys.set('windows', windows);
  const currentVersion = makeKey('CurrentVersion');
  windows.subkeys.set('currentversion', currentVersion);

  // HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings
  for (const name of AUTOSTART_KEYS) childKey(currentVersion, name);
  const internetSettings = makeKey('Internet Settings');
  currentVersion.subkeys.set('internet settings', internetSettings);
  seedValue(internetSettings, 'ProxyEnable', 0, 'DWord');
  seedValue(internetSettings, 'ProxyServer', '');
  seedValue(internetSettings, 'ProxyOverride', '<local>');

  // HKCU:\Environment
  const env = makeKey('Environment');
  root.subkeys.set('environment', env);
  seedValue(env, 'TEMP', '%USERPROFILE%\\AppData\\Local\\Temp', 'ExpandString');
  seedValue(env, 'TMP', '%USERPROFILE%\\AppData\\Local\\Temp', 'ExpandString');

  // HKCU:\Control Panel
  const controlPanel = makeKey('Control Panel');
  root.subkeys.set('control panel', controlPanel);
  const international = makeKey('International');
  controlPanel.subkeys.set('international', international);
  for (const [name, value] of Object.entries(cultureRegistryValues(WINDOWS_CULTURES[0]))) seedValue(international, name, value);

  // HKCU:\Console
  root.subkeys.set('console', makeKey('Console'));

  return root;
}

const NUMERIC_KIND_TYPE: Partial<Record<RegistryValueType, string>> = { DWord: 'System.UInt32', QWord: 'System.UInt64' };
const NUMERIC_KIND_MAXIMUM: Partial<Record<RegistryValueType, number>> = { DWord: 0xffffffff, DWordBigEndian: 0xffffffff, QWord: Number.MAX_SAFE_INTEGER };

function convertedValue(value: string | number, type: RegistryValueType): string | number | null {
  const maximum = NUMERIC_KIND_MAXIMUM[type];
  if (maximum === undefined) return String(value);
  const text = String(value).trim();
  const parsed = text === '' ? 0 : Number(text);
  return Number.isInteger(parsed) && Math.abs(parsed) <= maximum ? (parsed < 0 && type !== 'QWord' ? parsed >>> 0 : parsed) : null;
}

const POWERSHELL_DEFAULT = '(default)';

function storedName(name: string): string {
  return name.toLowerCase() === POWERSHELL_DEFAULT ? '' : name;
}

function shownName(name: string): string {
  return name === '' ? POWERSHELL_DEFAULT : name;
}

function byRegistryName(left: string, right: string): number {
  return left.toLowerCase().localeCompare(right.toLowerCase());
}

// ─── Path Helpers ─────────────────────────────────────────────────────────────

/**
 * Returns true if the path starts with a known registry hive prefix.
 */
const HIVE_FULL_NAME: Record<string, string> = {
  HKLM: 'HKEY_LOCAL_MACHINE',
  HKCU: 'HKEY_CURRENT_USER',
};

export function registryProviderPath(path: string): string {
  const parsed = parseRegistryPath(path);
  if (parsed === null) return path;
  const full = HIVE_FULL_NAME[parsed.hive] ?? parsed.hive;
  return [full, ...parsed.segments].join('\\');
}

export function isRegistryPath(path: string): boolean {
  const p = path.toUpperCase();
  return p.startsWith('HKLM:') || p.startsWith('HKCU:') ||
    p.startsWith('HKEY_LOCAL_MACHINE') || p.startsWith('HKEY_CURRENT_USER');
}

interface ParsedRegPath {
  hive: 'HKLM' | 'HKCU';
  /** segments after the root, e.g. ['SOFTWARE', 'Microsoft'] */
  segments: string[];
}

function parseRegistryPath(path: string): ParsedRegPath | null {
  // Normalise slashes
  let p = path.replace(/\//g, '\\').trim();
  // Remove trailing backslash
  if (p.endsWith('\\')) p = p.slice(0, -1);

  let hive: 'HKLM' | 'HKCU';
  let rest: string;

  const up = p.toUpperCase();
  if (up.startsWith('HKLM:\\') || up.startsWith('HKLM:')) {
    hive = 'HKLM';
    rest = p.slice(up.startsWith('HKLM:\\') ? 6 : 5);
  } else if (up.startsWith('HKCU:\\') || up.startsWith('HKCU:')) {
    hive = 'HKCU';
    rest = p.slice(up.startsWith('HKCU:\\') ? 6 : 5);
  } else if (up.startsWith('HKLM\\')) {
    // GPO key strings (e.g. Set-GPRegistryValue -Key) conventionally omit
    // the PSDrive colon real interactive `Get-Item`/`Set-ItemProperty`
    // paths require — same hive, no drive semantics involved.
    hive = 'HKLM';
    rest = p.slice(5);
  } else if (up.startsWith('HKCU\\')) {
    hive = 'HKCU';
    rest = p.slice(5);
  } else if (up.startsWith('HKEY_LOCAL_MACHINE\\')) {
    hive = 'HKLM';
    rest = p.slice('HKEY_LOCAL_MACHINE\\'.length);
  } else if (up.startsWith('HKEY_CURRENT_USER\\')) {
    hive = 'HKCU';
    rest = p.slice('HKEY_CURRENT_USER\\'.length);
  } else if (up === 'HKLM:' || up === 'HKEY_LOCAL_MACHINE') {
    return { hive: 'HKLM', segments: [] };
  } else if (up === 'HKCU:' || up === 'HKEY_CURRENT_USER') {
    return { hive: 'HKCU', segments: [] };
  } else {
    return null;
  }

  const segments = rest ? rest.split('\\').filter(Boolean) : [];
  return { hive, segments };
}

// ─── Registry Provider ────────────────────────────────────────────────────────

export interface RegistryKeyInfo {
  readonly drive: string;
  readonly segments: readonly string[];
  readonly fullName: string;
  readonly values: readonly RegistryValue[];
  readonly subkeyNames: readonly string[];
}

/**
 * Ce qu'une écriture dans la base a changé — de quoi remplir un 4657,
 * dont l'intérêt tient entièrement à l'ancienne et à la nouvelle valeur.
 */
export interface RegistryValueChange {
  path: string;
  name: string;
  previous?: string | number;
  next: string | number;
}

export class PSRegistryProvider {
  private principalKey: PrincipalKey = accountNameOf;
  private hklm: RegistryKey;
  private readonly userHives = new Map<string, RegistryKey>();
  private hku: RegistryKey = buildHKU();
  currentUserSid: () => string = () => 'S-1-5-21-1000000000-1000000000-1000000000-1001';
  accountOfSid: (sid: string) => string = (sid) => sid;
  signedInUserSids: () => readonly string[] = () => [this.currentUserSid()];
  private actingSid: string | null = null;

  private get hkcu(): RegistryKey {
    return this.userHive(this.actingSid ?? this.currentUserSid());
  }

  private userHive(sid: string): RegistryKey {
    const wanted = sid.toUpperCase();
    const existing = this.userHives.get(wanted);
    if (existing !== undefined) return existing;
    const created = buildHKCU();
    this.userHives.set(wanted, created);
    return created;
  }

  otherUserHiveSids(): string[] {
    return [...this.userHives.keys()].filter((sid) => sid !== this.currentUserSid().toUpperCase());
  }

  asUser<T>(sid: string, action: () => T): T {
    const previous = this.actingSid;
    this.actingSid = sid;
    try { return action(); } finally { this.actingSid = previous; }
  }

  private loadedUserHive(name: string): RegistryKey | null {
    const signedIn = this.signedInUserSids().some((sid) => sid.toUpperCase() === name.toUpperCase());
    return signedIn ? this.userHive(name) : null;
  }

  /**
   * Notifié après toute écriture, quel qu'en soit le chemin — `reg add`
   * de cmd, `Set-ItemProperty` de PowerShell, ou une stratégie de
   * groupe. Sans ce fil, une valeur de stratégie qui commande un service
   * ne serait relue qu'au prochain démarrage : poser `EnableMulticast`
   * à zéro afficherait « opération réussie » pendant que le port reste
   * ouvert, ce qui est exactement le genre de réglage décoratif que ce
   * dépôt refuse.
   */
  onValueChanged: ((change?: RegistryValueChange) => void) | null = null;

  constructor(product: WindowsProductIdentity = WINDOWS_CLIENT_PRODUCT_IDENTITY) {
    this.hklm = buildHKLM(product);
  }

  private notifyChanged(change?: RegistryValueChange): void {
    this.onValueChanged?.(change);
  }

  // ─── Internal navigation ──────────────────────────────────────────

  private hiveRoot(hive: 'HKLM' | 'HKCU'): RegistryKey {
    return hive === 'HKLM' ? this.hklm : this.hkcu;
  }

  private navigateTo(parsed: ParsedRegPath): RegistryKey | null {
    let current = this.hiveRoot(parsed.hive);
    for (const seg of parsed.segments) {
      const child = current.subkeys.get(seg.toLowerCase());
      if (!child) return null;
      current = child;
    }
    return current;
  }

  /** Ensure all intermediate keys exist (mkdir -p style). Returns the leaf. */
  private ensurePath(parsed: ParsedRegPath): RegistryKey {
    let current = this.hiveRoot(parsed.hive);
    for (const seg of parsed.segments) {
      const key = seg.toLowerCase();
      if (!current.subkeys.has(key)) {
        current.subkeys.set(key, makeKey(seg));
      }
      current = current.subkeys.get(key)!;
    }
    return current;
  }

  // ─── Public API ───────────────────────────────────────────────────

  testPath(path: string): boolean {
    const parsed = parseRegistryPath(path);
    if (!parsed) return false;
    return this.navigateTo(parsed) !== null;
  }

  keyInfo(path: string): RegistryKeyInfo | null {
    const parsed = parseRegistryPath(path);
    const key = parsed === null ? null : this.navigateTo(parsed);
    return parsed === null || key === null ? null : this.infoOf(parsed, key);
  }

  childKeyInfos(path: string): RegistryKeyInfo[] | null {
    const parsed = parseRegistryPath(path);
    const key = parsed === null ? null : this.navigateTo(parsed);
    if (parsed === null || key === null) return null;
    return [...key.subkeys.values()].sort((left, right) => byRegistryName(left.name, right.name))
      .map((child) => this.infoOf({ hive: parsed.hive, segments: [...parsed.segments, child.name] }, child));
  }

  private infoOf(parsed: ParsedRegPath, key: RegistryKey): RegistryKeyInfo {
    const named = parsed.segments.length === 0 ? [] : [...this.namesAlong(parsed.hive, parsed.segments.slice(0, -1)), key.name];
    return {
      drive: parsed.hive, segments: named, fullName: [HIVE_FULL_NAME[parsed.hive], ...named].join('\\'),
      values: [...key.values.values()].map((value) => ({ ...value, name: shownName(value.name) })),
      subkeyNames: [...key.subkeys.values()].map((child) => child.name).sort(byRegistryName),
    };
  }

  private namesAlong(hive: ParsedRegPath['hive'], segments: readonly string[]): string[] {
    return this.keysAlong(this.hiveRoot(hive), segments).slice(1).map((key) => key.name);
  }

  newItem(path: string, force: boolean): string {
    const parsed = parseRegistryPath(path);
    if (!parsed) return `New-Item : The path '${path}' is not a valid registry path.`;
    if (parsed.segments.length === 0) return `New-Item : Cannot create a key at the root of a hive.`;

    // Without -Force, parent must exist
    if (!force) {
      const parentSegments = parsed.segments.slice(0, -1);
      const parentParsed = { hive: parsed.hive, segments: parentSegments };
      if (!this.navigateTo(parentParsed)) {
        return `New-Item : Cannot create the item because the parent path does not exist. Use -Force to create parent keys.`;
      }
    }

    this.ensurePath(parsed);
    return '';
  }

  removeItem(path: string, recurse: boolean): string {
    const parsed = parseRegistryPath(path);
    if (!parsed || parsed.segments.length === 0) {
      return `Remove-Item : Cannot remove a registry hive root.`;
    }
    const parentParsed = { hive: parsed.hive, segments: parsed.segments.slice(0, -1) };
    const parent = this.navigateTo(parentParsed);
    if (!parent) return `Remove-Item : Cannot find path '${path}' because it does not exist.`;
    const leafKey = parsed.segments[parsed.segments.length - 1].toLowerCase();
    if (!parent.subkeys.has(leafKey)) {
      return `Remove-Item : Cannot find path '${path}' because it does not exist.`;
    }
    const child = parent.subkeys.get(leafKey)!;
    if (!recurse && child.subkeys.size > 0) {
      return `Remove-Item : The item has children and the Recurse parameter was not specified. If you are sure you want to remove it and all its children, specify the Recurse parameter.`;
    }
    parent.subkeys.delete(leafKey);
    this.notifyChanged();
    return '';
  }

  getItemProperty(path: string, name?: string): string {
    const parsed = parseRegistryPath(path);
    if (!parsed) return `Get-ItemProperty : Cannot find path '${path}' because it does not exist.`;
    const key = this.navigateTo(parsed);
    if (!key) return `Get-ItemProperty : Cannot find path '${path}' because it does not exist.`;

    if (name) {
      const val = key.values.get(storedName(name).toLowerCase());
      if (!val) return `Get-ItemProperty : Property '${name}' does not exist at path '${path}'.`;
      return `\n${padToWidth(shownName(val.name), 20)}: ${val.value}\n`;
    }

    // List all values
    if (key.values.size === 0) return '';
    const lines: string[] = [''];
    for (const [, val] of key.values) {
      lines.push(`${padToWidth(shownName(val.name), 20)}: ${val.value}`);
    }
    lines.push('');
    return lines.join('\n');
  }

  /**
   * Structured accessor used by the PowerShell cmdlet to build a PS object
   * whose own properties match registry value names. Preserves casing of the
   * stored names so `(Get-ItemProperty ...).Version` resolves naturally.
   */
  getItemPropertyValues(path: string): Record<string, string | number> | null {
    const parsed = parseRegistryPath(path);
    if (!parsed) return null;
    const key = this.navigateTo(parsed);
    if (!key) return null;
    const out: Record<string, string | number> = {};
    for (const [, val] of key.values) out[shownName(val.name)] = val.value;
    return out;
  }


  // ─── Typed access (reg.exe, assoc, ftype) ─────────────────────────

  private static readonly HARDWARE_PROFILE = ['SYSTEM', 'CurrentControlSet', 'Hardware Profiles', 'Current'];

  private descend(base: RegistryKey, segments: readonly string[], create: boolean): RegistryKey | null {
    let current = base;
    for (const segment of segments) {
      const key = segment.toLowerCase();
      let child = current.subkeys.get(key);
      if (!child) {
        if (!create) return null;
        child = makeKey(segment);
        current.subkeys.set(key, child);
      }
      current = child;
    }
    return current;
  }

  private classesParts(segments: readonly string[], create: boolean): { machine: RegistryKey | null; user: RegistryKey | null } {
    return {
      machine: this.descend(this.hklm, ['SOFTWARE', 'Classes', ...segments], create),
      user: this.descend(this.hkcu, ['Software', 'Classes', ...segments], false),
    };
  }

  private plainKey(address: RegistryAddress, create: boolean): RegistryKey | null {
    switch (address.root) {
      case 'HKLM': return this.descend(this.hklm, address.segments, create);
      case 'HKCU': return this.descend(this.hkcu, address.segments, create);
      case 'HKCC': return this.descend(this.hklm, [...PSRegistryProvider.HARDWARE_PROFILE, ...address.segments], create);
      case 'HKU': {
        const [first, ...rest] = address.segments;
        const loaded = first === undefined ? null : this.loadedUserHive(first);
        if (loaded !== null) return this.descend(loaded, rest, create);
        return this.descend(this.hku, address.segments, create && first !== undefined && this.hku.subkeys.has(first.toLowerCase()));
      }
      case 'HKCR': return null;
    }
  }

  private writableKey(address: RegistryAddress): RegistryKey | null {
    if (address.root !== 'HKCR') return this.plainKey(address, true);
    const { user } = this.classesParts(address.segments, false);
    return user ?? this.classesParts(address.segments, true).machine;
  }

  attachPrincipalNaming(principalKey: PrincipalKey): void {
    this.principalKey = principalKey;
  }

  permits(address: RegistryAddress, identities: ReadonlySet<string>, right: RegistryRight): boolean {
    const [root, segments] = this.securedPath(address);
    return rulesPermit(this.rulesAlong(root, segments), identities, right, this.principalKey);
  }

  permitsPath(path: string, identities: ReadonlySet<string>, right: RegistryRight): boolean {
    const parsed = parseRegistryPath(path);
    return parsed === null || this.permits({ root: parsed.hive, segments: parsed.segments, machine: null }, identities, right);
  }

  securityOf(path: string): RegistrySecurity | null {
    const parsed = parseRegistryPath(path);
    const key = parsed === null ? null : this.navigateTo(parsed);
    if (parsed === null || key === null) return null;
    const chain = this.keysAlong(this.hiveRoot(parsed.hive), parsed.segments);
    const owner = [...chain].reverse().find((link) => link.security !== undefined)?.security?.owner ?? 'NT AUTHORITY\\SYSTEM';
    return { owner: key.security?.owner ?? owner, isProtected: key.security?.isProtected === true, rules: this.rulesOf(chain, parsed.hive === 'HKLM') };
  }

  secure(path: string, security: { readonly isProtected: boolean; readonly rules: readonly RegistryAce[]; readonly owner?: string }): boolean {
    const parsed = parseRegistryPath(path);
    const key = parsed === null ? null : this.navigateTo(parsed);
    if (key === null) return false;
    key.security = {
      owner: security.owner ?? this.securityOf(path)!.owner, isProtected: security.isProtected,
      rules: security.rules.filter((rule) => rule.inherited !== true),
    };
    return true;
  }

  explicitSecurityOf(path: string): RegistrySecurity | null {
    const parsed = parseRegistryPath(path);
    return (parsed === null ? null : this.navigateTo(parsed)?.security) ?? null;
  }

  private securedPath(address: RegistryAddress): [RegistryKey, readonly string[]] {
    switch (address.root) {
      case 'HKLM': return [this.hklm, address.segments];
      case 'HKCU': return [this.hkcu, address.segments];
      case 'HKCC': return [this.hklm, [...PSRegistryProvider.HARDWARE_PROFILE, ...address.segments]];
      case 'HKU': {
        const loaded = address.segments.length === 0 ? null : this.loadedUserHive(address.segments[0]);
        return loaded === null ? [this.hku, address.segments] : [loaded, address.segments.slice(1)];
      }
      case 'HKCR': return this.classesParts(address.segments, false).user === null
        ? [this.hklm, ['SOFTWARE', 'Classes', ...address.segments]] : [this.hkcu, ['Software', 'Classes', ...address.segments]];
    }
  }

  private keysAlong(root: RegistryKey, segments: readonly string[]): RegistryKey[] {
    const chain = [root];
    for (const segment of segments) {
      const child = chain[chain.length - 1].subkeys.get(segment.toLowerCase());
      if (child === undefined) break;
      chain.push(child);
    }
    return chain;
  }

  private rulesAlong(root: RegistryKey, segments: readonly string[]): readonly RegistryAce[] {
    return this.rulesOf(this.keysAlong(root, segments), root === this.hklm || root === this.hku);
  }

  private rulesOf(chain: readonly RegistryKey[], machineHive: boolean): readonly RegistryAce[] {
    const root = machineHive ? MACHINE_HIVE_RULES : userHiveRules(this.accountOfSid(this.sidOfHive(chain[0]) ?? this.currentUserSid()));
    return chain.reduce<readonly RegistryAce[]>((parent, key, depth) => {
      if (depth === 0) return key.security?.rules ?? root;
      const explicit = key.security?.rules ?? [];
      return key.security?.isProtected === true ? explicit : [...explicit, ...inheritedRules(parent)];
    }, []);
  }

  private sidOfHive(root: RegistryKey): string | undefined {
    return [...this.userHives].find(([, hive]) => hive === root)?.[0];
  }

  subkeyNames(path: string): readonly string[] {
    const address = parseRegistryAddress(path);
    return address === null ? [] : this.keyView(address)?.subkeys ?? [];
  }

  keyView(address: RegistryAddress): RegistryKeyView | null {
    if (address.root !== 'HKCR') {
      const key = this.plainKey(address, false);
      if (key === null) return null;
      const loaded = address.root === 'HKU' && address.segments.length === 0 ? this.signedInUserSids() : [];
      return {
        name: address.segments.length === 0 ? REGISTRY_ROOT_NAMES[address.root] : key.name,
        values: [...key.values.values()],
        subkeys: [...[...key.subkeys.values()].map(child => child.name), ...loaded].sort(byRegistryName),
      };
    }
    const { machine, user } = this.classesParts(address.segments, false);
    if (machine === null && user === null) return null;
    const values = new Map<string, RegistryValue>();
    for (const key of [machine, user]) {
      if (key === null) continue;
      for (const [name, value] of key.values) values.set(name, value);
    }
    const subkeys = new Map<string, string>();
    for (const key of [machine, user]) {
      if (key === null) continue;
      for (const [name, child] of key.subkeys) if (!subkeys.has(name)) subkeys.set(name, child.name);
    }
    return {
      name: address.segments.length === 0 ? REGISTRY_ROOT_NAMES.HKCR : (machine ?? user)!.name,
      values: [...values.values()],
      subkeys: [...subkeys.values()].sort(byRegistryName),
    };
  }

  createKey(address: RegistryAddress): boolean {
    if (address.segments.length === 0) return false;
    return this.writableKey(address) !== null;
  }

  setValue(address: RegistryAddress, name: string, type: RegistryValueType, value: string | number): boolean {
    const key = this.writableKey(address);
    if (key === null) return false;
    const previous = key.values.get(name.toLowerCase())?.value;
    key.values.set(name.toLowerCase(), { name, value, type });
    this.notifyChanged({ path: this.displayPath(address), name, previous, next: value });
    return true;
  }

  deleteValue(address: RegistryAddress, name: string): boolean {
    const key = this.writableKey(address);
    const existing = key?.values.get(name.toLowerCase());
    if (key === null || existing === undefined) return false;
    key.values.delete(name.toLowerCase());
    this.notifyChanged({ path: this.displayPath(address), name, previous: existing.value, next: '' });
    return true;
  }

  deleteAllValues(address: RegistryAddress): boolean {
    const key = this.writableKey(address);
    if (key === null) return false;
    for (const value of [...key.values.values()]) this.deleteValue(address, value.name);
    return true;
  }

  deleteKey(address: RegistryAddress): boolean {
    if (address.segments.length === 0) return false;
    const parent = this.writableKey({ ...address, segments: address.segments.slice(0, -1) });
    const leaf = address.segments[address.segments.length - 1].toLowerCase();
    if (parent === null || !parent.subkeys.has(leaf)) return false;
    parent.subkeys.delete(leaf);
    this.notifyChanged();
    return true;
  }

  private displayPath(address: RegistryAddress): string {
    const hive = address.root === 'HKCR' ? 'HKCR' : address.root;
    return [`${hive}:`, ...address.segments].join('\\');
  }

  /** List immediate subkey names (preserving their original casing). */
  listSubkeyNames(path: string): string[] {
    const parsed = parseRegistryPath(path);
    if (!parsed) return [];
    const key = this.navigateTo(parsed);
    if (!key) return [];
    return Array.from(key.subkeys.values()).map(k => k.name);
  }

  /**
   * Keeps `HKLM:\SYSTEM\CurrentControlSet\Services\<name>` coherent with the
   * live `WindowsServiceManager` — the same account/start-type/binary a
   * security audit script reads via `sc qc`/`Get-Service`, exposed through
   * the registry surface real tooling (and real attackers) also targets.
   */
  upsertServiceKey(name: string, fields: { objectName: string; startCode: number; imagePath: string }): void {
    const key = this.ensurePath({ hive: 'HKLM', segments: ['SYSTEM', 'CurrentControlSet', 'Services', name] });
    seedValue(key, 'ObjectName', fields.objectName);
    seedValue(key, 'Start', fields.startCode, 'DWord');
    seedValue(key, 'ImagePath', fields.imagePath, 'ExpandString');
  }

  upsertEventSourceKey(logName: string, source: string): void {
    const registration = CLASSIC_REGISTRATIONS[source.toLowerCase()];
    const target = registration ?? { log: logName, source, file: '' };
    const key = this.ensurePath({ hive: 'HKLM', segments: ['SYSTEM', 'CurrentControlSet', 'Services', 'EventLog', target.log, target.source] });
    if (target.file !== '' && !key.values.has('eventmessagefile')) seedValue(key, 'EventMessageFile', target.file, 'ExpandString');
  }

  private eventSourceKey(logName: string, source: string): RegistryKey | null {
    return this.navigateTo({ hive: 'HKLM', segments: ['SYSTEM', 'CurrentControlSet', 'Services', 'EventLog', logName, source] });
  }

  isInstalledEventSource(logName: string, source: string): boolean {
    const key = this.eventSourceKey(logName, source);
    return key !== null && !key.values.has('customsource');
  }

  markCustomEventSource(logName: string, source: string, messageFile: string): void {
    const key = this.ensurePath({ hive: 'HKLM', segments: ['SYSTEM', 'CurrentControlSet', 'Services', 'EventLog', logName, source] });
    if (!key.values.has('customsource')) seedValue(key, 'CustomSource', 1, 'DWord');
    if (!key.values.has('eventmessagefile')) seedValue(key, 'EventMessageFile', messageFile, 'ExpandString');
  }

  /**
   * The other half of `upsertServiceKey`: `sc delete` removes the key as
   * well as the service. Leaving it behind would have the SCM re-read a
   * service on the next boot that nobody can start.
   */
  removeServiceKey(name: string): void {
    const services = this.navigateTo({
      hive: 'HKLM', segments: ['SYSTEM', 'CurrentControlSet', 'Services'],
    });
    services?.subkeys.delete(name.toLowerCase());
  }

  /**
   * `gpupdate` writing a `Set-GPRegistryValue` policy entry into the local
   * hive — unlike the interactive `Set-ItemProperty` cmdlet, real Group
   * Policy Client creates whatever key path is missing (it isn't asking
   * the admin to pre-create `HKLM:\Software\Policies\...` by hand).
   */
  applyGpoRegistryValue(path: string, name: string, value: string | number, type: RegistryValue['type']): void {
    const parsed = parseRegistryPath(path);
    if (!parsed) return;
    const key = this.ensurePath(parsed);
    const previous = key.values.get(name.toLowerCase())?.value;
    seedValue(key, name, value, type);
    this.notifyChanged({ path, name, previous, next: value });
  }

  setItemProperty(path: string, name: string, value: string | number, requested?: RegistryValueType): string {
    const parsed = parseRegistryPath(path);
    if (!parsed) return `Set-ItemProperty : Cannot find path '${path}' because it does not exist.`;
    const key = this.navigateTo(parsed);
    if (!key) return `Set-ItemProperty : Cannot find path '${path}' because it does not exist.`;
    const stored = storedName(name);
    const existing = key.values.get(stored.toLowerCase());
    const kept = requested === undefined && existing !== undefined ? convertedValue(value, existing.type) : null;
    const type = requested ?? (kept !== null && existing !== undefined ? existing.type : typeof value === 'number' ? 'DWord' : 'String');
    const converted = kept ?? convertedValue(value, type);
    if (converted === null) return `Set-ItemProperty : Cannot convert value "${value}" to type "${NUMERIC_KIND_TYPE[type]}". Error: "The input string '${value}' was not in a correct format."`;
    key.values.set(stored.toLowerCase(), { name: existing?.name ?? stored, value: converted, type });
    this.notifyChanged({ path, name: stored, previous: existing?.value, next: converted });
    return '';
  }

  removeItemProperty(path: string, name: string): string {
    const parsed = parseRegistryPath(path);
    if (!parsed) return `Remove-ItemProperty : Cannot find path '${path}' because it does not exist.`;
    const key = this.navigateTo(parsed);
    if (!key) return `Remove-ItemProperty : Cannot find path '${path}' because it does not exist.`;
    const stored = storedName(name);
    if (!key.values.has(stored.toLowerCase())) {
      return `Remove-ItemProperty : Property '${name}' does not exist at path '${path}'.`;
    }
    const removed = key.values.get(stored.toLowerCase())?.value;
    key.values.delete(stored.toLowerCase());
    this.notifyChanged({ path, name: stored, previous: removed, next: '' });
    return '';
  }

  // ─── Get-PSDrive ──────────────────────────────────────────────────

  /**
   * Caller passes the filesystem-mounted drives — each with its live
   * Used/Free byte counts — so the PSDrive listing stays coherent with
   * `vol`, `Get-Volume`, `dir`'s "bytes free" line, and the bare
   * `D:`/`E:` cmd drive-switch handler. Hardcoding a fixed C/D table
   * caused Get-PSDrive to advertise drives the FS never created — and
   * to silently omit drives the FS did create — while pinning the used
   * column at "42.30" no matter how full the volume actually was.
   */
  getPSDrive(fsDrives: ReadonlyArray<{ letter: string; usedGB: number; freeGB: number }> = []): string {
    const fmtCol = (n: number, width: number): string =>
      padToWidth(n.toFixed(2), width, 'right');
    const fsLines = fsDrives.map(({ letter, usedGB, freeGB }) => {
      const L = letter.toUpperCase();
      // Match real PS column widths: Used (GB) and Free (GB) right-aligned.
      const used = fmtCol(usedGB, 14);
      const free = fmtCol(freeGB, 14);
      return `${padToWidth(L, 15)}${used}${free} FileSystem    ${L}:\\`;
    });
    const lines: string[] = [
      '',
      'Name           Used (GB)     Free (GB) Provider      Root',
      '----           ---------     --------- --------      ----',
      'Alias                                  Alias',
      ...fsLines,
      'Cert                                   Certificate   \\',
      'Env                                    Environment',
      'Function                               Function',
      'HKCU                                   Registry      HKEY_CURRENT_USER',
      'HKLM                                   Registry      HKEY_LOCAL_MACHINE',
      'Variable                               Variable',
      'WSMan                                  WSMan',
      '',
    ];
    return lines.join('\n');
  }
}
