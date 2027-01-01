export interface WinProgram {
  readonly directory: string;
  readonly file: string;
  readonly size: number;
}

type Entry = readonly [file: string, size: number];

function programsIn(directory: string, entries: readonly Entry[]): WinProgram[] {
  return entries.map(([file, size]) => ({ directory, file, size }));
}

export const WINDOWS_PROGRAMS: readonly WinProgram[] = [
  ...programsIn('C:\\Windows\\System32', [
    ['arp.exe', 29696], ['attrib.exe', 15872], ['auditpol.exe', 143360], ['certreq.exe', 355328],
    ['certutil.exe', 1488896], ['chcp.com', 12800], ['cmd.exe', 289792], ['comp.exe', 21504],
    ['curl.exe', 555008], ['dism.exe', 280064], ['doskey.exe', 15360], ['dsregcmd.exe', 245760],
    ['fc.exe', 30208], ['find.exe', 17920], ['findstr.exe', 32256], ['fsutil.exe', 124416],
    ['getmac.exe', 43520], ['gpresult.exe', 80384], ['gpupdate.exe', 64000], ['hostname.exe', 11264],
    ['icacls.exe', 88064], ['ipconfig.exe', 26624], ['klist.exe', 58880], ['logoff.exe', 15360],
    ['lpr.exe', 30208], ['manage-bde.exe', 223744], ['more.com', 49152], ['nbtstat.exe', 33280], ['net.exe', 62464],
    ['net1.exe', 196608], ['netsh.exe', 96768], ['netstat.exe', 40448], ['nltest.exe', 99840],
    ['nslookup.exe', 80896], ['pathping.exe', 41472], ['ping.exe', 22528], ['print.exe', 18432],
    ['qwinsta.exe', 28160], ['query.exe', 15360], ['reg.exe', 88576], ['robocopy.exe', 190464],
    ['route.exe', 25600], ['runas.exe', 55808], ['rwinsta.exe', 15360], ['sc.exe', 73728],
    ['schtasks.exe', 244736], ['sfc.exe', 19456], ['shutdown.exe', 28672], ['sort.exe', 28672],
    ['systeminfo.exe', 105472], ['takeown.exe', 64512], ['taskkill.exe', 80384], ['tasklist.exe', 79872], ['telnet.exe', 76800],
    ['tracert.exe', 13312], ['tzutil.exe', 19456], ['eventcreate.exe', 43008], ['vssadmin.exe', 144896], ['w32tm.exe', 205312], ['wevtutil.exe', 156160], ['where.exe', 22016], ['whoami.exe', 71168],
    ['xcopy.exe', 51712],
  ]),
  ...programsIn('C:\\Windows\\System32', [['msdtc.exe', 171008], ['SensorDataService.exe', 1296384], ['snmptrap.exe', 16896], ['sppsvc.exe', 4628480]]),
  ...programsIn('C:\\Windows\\System32\\OpenSSH', [
    ['scp.exe', 405504], ['sftp.exe', 442368], ['ssh-add.exe', 316416], ['ssh-agent.exe', 285184],
    ['ssh-keygen.exe', 502272], ['ssh-keyscan.exe', 332800], ['ssh.exe', 1002496],
    ['sshd.exe', 1262592], ['sftp-server.exe', 273920], ['ssh-keysign.exe', 241664],
    ['ssh-pkcs11-helper.exe', 313344], ['ssh-shellhost.exe', 106496],
  ]),
  ...programsIn('C:\\Windows\\System32\\wbem', [['wmic.exe', 47104]]),
  ...programsIn('C:\\Windows\\System32\\WindowsPowerShell\\v1.0', [['powershell.exe', 452608]]),
  ...programsIn('C:\\Program Files\\Windows Defender', [['MpCmdRun.exe', 1048576], ['MsMpEng.exe', 133576]]),
  ...programsIn('C:\\Program Files\\OpenConnect', [['openconnect.exe', 102912], ['vpnc-script-win.js', 13742], ['wintun.dll', 427552]]),
  ...programsIn('C:\\Program Files\\PowerShell\\7', [['pwsh.exe', 298016]]),
];

const STEM_ALIASES: Readonly<Record<string, string>> = { net1: 'net' };

const STEM_BY_PATH = new Map(WINDOWS_PROGRAMS.map(program => {
  const stem = program.file.replace(/\.[^.]+$/, '').toLowerCase();
  return [`${program.directory}\\${program.file}`.toLowerCase(), STEM_ALIASES[stem] ?? stem];
}));

const FULL_PATH_BY_FILE = new Map([
  ...['svchost.exe', 'lsass.exe', 'services.exe', 'spoolsv.exe', 'winlogon.exe', 'csrss.exe', 'smss.exe', 'dwm.exe', 'wininit.exe', 'wbadmin.exe']
    .map((file): [string, string] => [file, `C:\\Windows\\System32\\${file}`]),
  ['explorer.exe', 'C:\\Windows\\explorer.exe'] as [string, string],
  ...WINDOWS_PROGRAMS.map((program): [string, string] => [program.file.toLowerCase(), `${program.directory}\\${program.file}`]),
]);

export function shippedImagePath(file: string): string | undefined {
  return FULL_PATH_BY_FILE.get(file.toLowerCase());
}

const PROGRAM_EXTENSION = /\.(exe|com)$/i;
const IMPLICIT_EXTENSIONS = ['.exe', '.com'];

const RELEASE_FILE_VERSIONS: Readonly<Record<string, string>> = { 'pwsh.exe': '7.6.0.500' };
const OPERATING_SYSTEM_DIRECTORY = 'c:\\windows\\system32';

export function programFileVersion(path: string, osVersion: string): string {
  const cut = path.lastIndexOf('\\');
  const known = RELEASE_FILE_VERSIONS[path.slice(cut + 1).toLowerCase()];
  if (known !== undefined) return known;
  if (path.slice(0, cut).toLowerCase() !== OPERATING_SYSTEM_DIRECTORY || !STEM_BY_PATH.has(path.toLowerCase())) return '0.0.0.0';
  return `${osVersion.split('.').slice(0, 3).join('.')}.1`;
}

export interface ProgramLookup {
  exists(path: string): boolean;
  normalize(path: string): string;
  searchDirectories(): string[];
}

export function programStem(lookup: ProgramLookup, token: string): string | null {
  const unquoted = token.replace(/^"(.*)"$/, '$1');
  const hasPath = /[\\/]/.test(unquoted) || /^[a-z]:/i.test(unquoted);
  const hasExtension = PROGRAM_EXTENSION.test(unquoted);
  if (!hasPath && !hasExtension) return null;
  const names = hasExtension ? [unquoted] : IMPLICIT_EXTENSIONS.map(extension => `${unquoted}${extension}`);
  const directories = hasPath ? [''] : ['', ...lookup.searchDirectories()];
  for (const directory of directories) {
    for (const name of names) {
      const candidate = lookup.normalize(directory === '' ? name : `${directory.replace(/\\$/, '')}\\${name}`);
      if (lookup.exists(candidate)) return STEM_BY_PATH.get(candidate.toLowerCase()) ?? null;
    }
  }
  return null;
}
