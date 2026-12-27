/**
 * CriticalFiles — a service's hard dependencies on files that must exist
 * (docs/PRD-Pannes.md §6.2, §13).
 *
 * The problem this fixes: every config reader in the codebase does
 * `vfs.readFile(path) ?? ''`, which makes "file deleted" indistinguishable
 * from "file empty". For most files that is harmless, but for a service's
 * own configuration it is the difference between the daemon refusing to
 * start and the daemon starting with defaults. Deleting
 * `/etc/ssh/sshd_config` used to have literally no effect.
 *
 * The distinction matters both ways round, and both are real behaviour:
 *
 *   - `rm /etc/ssh/sshd_config`  → sshd refuses to start.
 *   - `> /etc/ssh/sshd_config`   → sshd starts happily on defaults. An
 *     empty config is legal.
 *
 * so the check is existence, never emptiness.
 */

import { nameOnNftBackend } from '../alternatives/ProgramNames';
import { shippedLinkAt } from '../system/ShippedLinks';

/** Outcome shaped like the service manager's own `OperationResult`. */
export interface ConfigCheckResult {
  readonly ok: boolean;
  readonly error?: string;
}

/** Minimal surface needed — keeps this testable without a whole VFS. */
export interface FileProbe {
  exists(path: string): boolean;
  readFile(path: string): string | null;
}

export interface CriticalFile {
  readonly path: string;
  /**
   * Exact message the real daemon prints when the file is missing. Never
   * paraphrased: the learner has to recognise it on a real system
   * (docs/PRD-Pannes.md §5, principle P3).
   */
  readonly onMissing: string;
}

/**
 * A set of paths where ANY ONE satisfies the requirement — host keys, where
 * sshd needs at least one usable key and does not care which algorithm.
 */
export interface CriticalFileSet {
  readonly anyOf: readonly string[];
  readonly onAllMissing: string;
}

export type CriticalRequirement = CriticalFile | CriticalFileSet;

function isSet(req: CriticalRequirement): req is CriticalFileSet {
  return 'anyOf' in req;
}

/**
 * First unmet requirement, or null when they are all satisfied. Order is
 * significant: the daemon reports the first thing it trips over, so the
 * caller lists them in the order the real one checks them.
 */
export function firstMissingRequirement(
  probe: FileProbe,
  requirements: readonly CriticalRequirement[],
): string | null {
  for (const req of requirements) {
    if (isSet(req)) {
      if (!req.anyOf.some(p => probe.exists(p))) return req.onAllMissing;
    } else if (!probe.exists(req.path)) {
      return req.onMissing;
    }
  }
  return null;
}

// ─── sshd ────────────────────────────────────────────────────────

/**
 * OpenSSH's own start-up failures, in the order sshd hits them.
 *
 * The config is read first (it names the host keys), then the keys are
 * loaded; a missing config therefore always wins over missing keys.
 */
export const SSHD_CRITICAL_FILES: readonly CriticalRequirement[] = [
  {
    path: '/etc/ssh/sshd_config',
    onMissing: '/etc/ssh/sshd_config: No such file or directory',
  },
  {
    anyOf: [
      '/etc/ssh/ssh_host_ed25519_key',
      '/etc/ssh/ssh_host_rsa_key',
      '/etc/ssh/ssh_host_ecdsa_key',
    ],
    onAllMissing: 'sshd: no hostkeys available -- exiting.',
  },
];

/** Are sshd's own files all present? */
export function checkSshdCriticalFiles(probe: FileProbe): ConfigCheckResult {
  const missing = firstMissingRequirement(probe, SSHD_CRITICAL_FILES);
  return missing ? { ok: false, error: missing } : { ok: true };
}

// ─── nginx ───────────────────────────────────────────────────────

/**
 * nginx refuse de démarrer sans son fichier principal, et le dit avec
 * l'errno (docs/PRD-Nginx.md §P3).
 *
 * Un fichier ABSENT et un fichier VIDE sont deux pannes distinctes, et
 * c'est la distinction qui compte : l'absence est un `open()` qui échoue,
 * le vide est une configuration syntaxiquement valide à laquelle il manque
 * la section `events` — deux messages différents, deux diagnostics
 * différents. Ce tableau ne couvre que le premier ; le second est du
 * ressort de l'analyseur, qui seul peut lire le contenu.
 */
export const NGINX_CRITICAL_FILES: readonly CriticalRequirement[] = [
  {
    path: '/etc/nginx/nginx.conf',
    onMissing: 'nginx: [emerg] open() "/etc/nginx/nginx.conf" failed (2: No such file or directory)',
  },
];

/** Le fichier principal de nginx est-il là ? */
export function checkNginxCriticalFiles(probe: FileProbe): ConfigCheckResult {
  const missing = firstMissingRequirement(probe, NGINX_CRITICAL_FILES);
  return missing ? { ok: false, error: missing } : { ok: true };
}

export const DHCPD_CRITICAL_FILES: readonly CriticalRequirement[] = [
  {
    path: '/etc/dhcp/dhcpd.conf',
    onMissing: "Can't open /etc/dhcp/dhcpd.conf: No such file or directory",
  },
];

export function checkDhcpdCriticalFiles(probe: FileProbe): ConfigCheckResult {
  const missing = firstMissingRequirement(probe, DHCPD_CRITICAL_FILES);
  return missing ? { ok: false, error: missing } : { ok: true };
}

// ─── Command binaries ────────────────────────────────────────────

const PROGRAMS_BY_DIRECTORY: Readonly<Record<string, readonly string[]>> = {
  '/bin': [
    'dash', 'dd', 'df', 'dir', 'dnsdomainname', 'domainname', 'egrep', 'false', 'fgrep', 'findmnt', 'getfacl', 'gunzip', 'loginctl', 'lsblk', 'lslocks', 'mknod',
    'mktemp', 'more', 'mount', 'mountpoint', 'nano', 'networkctl', 'nisdomainname', 'pidof', 'ping6', 'pwd', 'readlink', 'rnano', 'setfacl', 'sleep', 'stty',
    'sync', 'systemd-tmpfiles', 'true', 'umount', 'vdir', 'ypdomainname', 'zcat',
  ],
  '/sbin': [
    'blkid', 'dhclient', 'dumpe2fs', 'e2fsck', 'e2label', 'e2undo', 'ethtool', 'fdisk', 'fsck', 'fsck.ext2', 'fsck.ext3', 'fsck.ext4', 'fstrim', 'halt', 'hdparm', 'ifdown', 'ifup', 'lvdisplay', 'mkfs', 'mkfs.btrfs', 'mkfs.ext4', 'mkfs.xfs', 'parted',
    'pam-auth-update', 'poweroff', 'pvdisplay', 'route', 'runlevel', 'showmount', 'sysctl', 'tc', 'tune2fs', 'vgdisplay',
  ],
  '/usr/bin': [
    '[', 'aide', 'apt', 'apt-cache', 'apt-config', 'apt-get', 'apt-mark', 'apropos', 'arch', 'arping', 'at', 'atq', 'atrm', 'aulast', 'aulastlog', 'ausyscall', 'b2sum', 'base32',
    'base64', 'basename', 'basenc', 'batch', 'bc', 'busctl', 'cal', 'chage', 'chfn', 'choom', 'chrt', 'chsh', 'cksum', 'clear', 'cmp', 'column', 'comm', 'csplit',
    'diff', 'dig', 'dircolors', 'dirname', 'dotlockfile', 'dpkg', 'dpkg-query', 'dstat', 'du', 'env', 'expand', 'expr', 'factor', 'fallocate', 'file', 'finger', 'flock',
    'fmt', 'fold', 'free', 'getconf', 'getent', 'google-authenticator', 'gpasswd', 'groups', 'host', 'hostid', 'hostnamectl', 'htop', 'id', 'install', 'ionice', 'iostat',
    'join', 'kdestroy', 'killall', 'kinit', 'klist', 'last', 'lastb', 'lastlog', 'less', 'link', 'locale', 'login', 'logname', 'lsb_release', 'lscpu', 'lshw',
    'lspci', 'lsusb', 'macchanger', 'mail', 'mailq', 'mailx', 'man', 'mandb', 'manpath', 'md5sum', 'members', 'mkfifo', 'mpstat', 'mtr', 'named-checkconf', 'named-checkzone',
    'ncal', 'ncat', 'newaliases', 'newgidmap', 'newgrp', 'newuidmap', 'nice', 'nl', 'nmap', 'nmcli', 'nohup', 'nping', 'nproc', 'nslookup', 'numfmt', 'oathtool', 'od', 'paste', 'pathchk', 'pgrep',
    'pidstat', 'pkill', 'pmap', 'pr', 'printenv', 'printf', 'prlimit', 'pstree', 'ptx', 'radclient', 'radsniff', 'radtest', 'radwho', 'realpath', 'renice',
    'reset', 'resolvectl', 'rev', 'rgrep', 'rscryutil', 'rsync', 'sensors', 'seq', 'setsid', 'sg', 'sha1sum', 'sha224sum', 'sha256sum', 'sha384sum', 'sha512sum',
    'shred', 'shuf', 'smbclient', 'snmpbulkget', 'snmpbulkwalk', 'snmpdelta', 'snmpget', 'snmpgetnext', 'snmpinform', 'snmpset', 'snmpstatus',
    'snmptable', 'snmptrap', 'snmpwalk', 'split', 'sshpass', 'stat', 'stdbuf', 'strings', 'sum', 'systemd-analyze', 'systemd-cat', 'systemd-cgls',
    'systemd-detect-virt', 'systemd-escape', 'systemd-id128', 'systemd-notify', 'systemd-path', 'systemd-run', 'tac', 'taskset',
    'tcpdump', 'telnet', 'test', 'timeout', 'top', 'tput', 'tracepath', 'traceroute', 'traceroute6', 'tree', 'truncate', 'tsort', 'tty', 'unexpand',
    'unlink', 'unzip', 'uptime', 'users', 'vi', 'vim', 'vmstat', 'w', 'watch', 'wg', 'wg-quick', 'whatis', 'whereis', 'which', 'who', 'xfreerdp', 'xxd', 'yes', 'zegrep', 'zfgrep', 'zgrep', 'zip',
  ],
  '/usr/sbin': [
    'addgroup', 'adduser', 'anacron', 'arp', 'chpasswd', 'deluser', 'dmidecode', 'dnsmasq', 'exportfs', 'faillock', 'freeradius', 'groupdel',
    'groupmod', 'grpck', 'hping3', 'hwinfo', 'ip6tables', 'ip6tables-restore', 'ip6tables-save', 'iptables-restore', 'iptables-save', 'netplan',
    'nft', 'pwck', 'grpck', 'pwconv', 'pwunconv', 'grpconv', 'grpunconv', 'vipw', 'vigr', 'cppw', 'cpgr', 'chgpasswd', 'newusers', 'groupmems', 'radmin', 'rndc', 'rndc-confgen', 'ddns-confgen', 'tsig-keygen', 'postconf', 'sendmail', 'snmpd', 'snmptrapd', 'sshd', 'visudo',
  ],
};

/**
 * Canonical on-disk location of each shipped command. A command not listed
 * falls back to `/usr/bin/<name>`, which is where most of them live.
 *
 * This table has two jobs, and they depend on each other: the paths are
 * SEEDED into the VFS at boot, and the dispatcher then treats a missing
 * path as a deletion. Without the seeding step the check would fire for
 * every command the fixture never provisioned; with it, absence can only
 * mean the user removed the file.
 */
export const STANDARD_BIN_PATHS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(PROGRAMS_BY_DIRECTORY).flatMap(([directory, names]) => names.map((name) => [name, `${directory}/${name}`]))),
  apparmor_parser: '/usr/sbin/apparmor_parser', 'aa-status': '/usr/sbin/aa-status', apparmor_status: '/usr/sbin/apparmor_status', 'aa-enabled': '/usr/bin/aa-enabled',
  'aa-exec': '/usr/bin/aa-exec', 'aa-teardown': '/usr/sbin/aa-teardown', 'aa-remove-unknown': '/usr/sbin/aa-remove-unknown',
  'aa-enforce': '/usr/sbin/aa-enforce', 'aa-complain': '/usr/sbin/aa-complain', 'aa-disable': '/usr/sbin/aa-disable', 'aa-audit': '/usr/sbin/aa-audit',
  'aa-logprof': '/usr/sbin/aa-logprof', 'aa-genprof': '/usr/sbin/aa-genprof', 'aa-autodep': '/usr/sbin/aa-autodep', 'aa-cleanprof': '/usr/sbin/aa-cleanprof', 'aa-unconfined': '/usr/sbin/aa-unconfined',
  bash: '/bin/bash', sh: '/bin/sh', echo: '/bin/echo', cat: '/bin/cat',
  ls: '/bin/ls', cp: '/bin/cp', mv: '/bin/mv', rm: '/bin/rm', touch: '/bin/touch',
  mkdir: '/bin/mkdir', rmdir: '/bin/rmdir', ln: '/bin/ln', chmod: '/bin/chmod',
  chown: '/bin/chown', chgrp: '/bin/chgrp', su: '/bin/su', runuser: '/sbin/runuser', sudo: '/usr/bin/sudo',
  chattr: '/usr/bin/chattr', lsattr: '/usr/bin/lsattr',
  getcap: '/sbin/getcap', setcap: '/sbin/setcap', 'dpkg-statoverride': '/usr/bin/dpkg-statoverride', 'update-rc.d': '/usr/sbin/update-rc.d', getopt: '/usr/bin/getopt', 'start-stop-daemon': '/sbin/start-stop-daemon', 'update-alternatives': '/usr/bin/update-alternatives',
  expiry: '/usr/bin/expiry', wall: '/usr/bin/wall', unix_chkpwd: '/sbin/unix_chkpwd', pam_extrausers_chkpwd: '/sbin/pam_extrausers_chkpwd',
  whoami: '/usr/bin/whoami', head: '/usr/bin/head', tail: '/usr/bin/tail',
  grep: '/bin/grep', sed: '/bin/sed', awk: '/usr/bin/awk', gawk: '/usr/bin/gawk', nawk: '/usr/bin/nawk', sort: '/usr/bin/sort',
  dircolors: '/usr/bin/dircolors', uniq: '/usr/bin/uniq', wc: '/usr/bin/wc', cut: '/usr/bin/cut', tr: '/usr/bin/tr',
  date: '/bin/date', uname: '/bin/uname', hostname: '/bin/hostname',
  ps: '/bin/ps', kill: '/bin/kill', tee: '/usr/bin/tee', find: '/usr/bin/find',
  xargs: '/usr/bin/xargs', tar: '/bin/tar', gzip: '/bin/gzip', curl: '/usr/bin/curl',
  openssl: '/usr/bin/openssl', ldapsearch: '/usr/bin/ldapsearch',
  'update-ca-certificates': '/usr/sbin/update-ca-certificates',
  // Le temps (`docs/PRD-NTP-Tutoriel.md` §4). `chronyd` est un binaire a
  // part entiere plutot qu'un alias : c'est lui que l'unite lance, donc
  // c'est sa disparition qui empeche le service de demarrer.
  chronyc: '/usr/bin/chronyc',
  ntpq: '/usr/bin/ntpq', nsupdate: '/usr/bin/nsupdate',
  chronyd: '/usr/sbin/chronyd',
  lldpd: '/usr/sbin/lldpd', lldpcli: '/usr/sbin/lldpcli',
  timedatectl: '/usr/bin/timedatectl',
  localectl: '/usr/bin/localectl',
  wget: '/usr/bin/wget', ping: '/bin/ping', ssh: '/usr/bin/ssh', scp: '/usr/bin/scp',
  'ssh-keygen': '/usr/bin/ssh-keygen', 'ssh-add': '/usr/bin/ssh-add',
  'ssh-agent': '/usr/bin/ssh-agent', 'ssh-copy-id': '/usr/bin/ssh-copy-id',
  'ssh-keyscan': '/usr/bin/ssh-keyscan',
  sftp: '/usr/bin/sftp', 'sftp-server': '/usr/lib/openssh/sftp-server', ip: '/sbin/ip', ifconfig: '/sbin/ifconfig',
  netstat: '/bin/netstat', ss: '/bin/ss', nc: '/usr/bin/nc', fuser: '/bin/fuser', lsof: '/usr/bin/lsof', iptables: '/usr/sbin/iptables', ipset: '/usr/sbin/ipset',
  passwd: '/usr/bin/passwd', useradd: '/usr/sbin/useradd', userdel: '/usr/sbin/userdel',
  usermod: '/usr/sbin/usermod', groupadd: '/usr/sbin/groupadd',
  systemctl: '/bin/systemctl', service: '/usr/sbin/service',
  crontab: '/usr/bin/crontab', 'run-parts': '/usr/bin/run-parts',
  auditctl: '/sbin/auditctl', augenrules: '/sbin/augenrules', auditd: '/sbin/auditd', autrace: '/sbin/autrace', ausearch: '/sbin/ausearch', aureport: '/sbin/aureport',
  reboot: '/sbin/reboot', poweroff: '/sbin/poweroff', halt: '/sbin/halt', shutdown: '/sbin/shutdown', logger: '/usr/bin/logger',
  journalctl: '/bin/journalctl', dmesg: '/bin/dmesg', logrotate: '/usr/sbin/logrotate',
  rsyslogd: '/usr/sbin/rsyslogd',
  // Les outils d'administration vivent dans `sbin` : `which lsmod`
  // doit répondre le même chemin que le `binaryPath` déclaré sur la
  // commande, sinon la machine se contredit sur l'emplacement.
  lsmod: '/sbin/lsmod', modinfo: '/sbin/modinfo',
  modprobe: '/sbin/modprobe', rmmod: '/sbin/rmmod', insmod: '/sbin/insmod', kmod: '/bin/kmod',
  'systemd-sysctl': '/lib/systemd/systemd-sysctl', 'systemd-modules-load': '/lib/systemd/systemd-modules-load',
  hwclock: '/usr/sbin/hwclock', swapon: '/sbin/swapon', swapoff: '/sbin/swapoff', mkswap: '/sbin/mkswap',
  lid: '/usr/sbin/lid', conntrack: '/usr/sbin/conntrack', needrestart: '/usr/sbin/needrestart',
  'ubuntu-advantage': '/usr/bin/ubuntu-advantage', pro: '/usr/bin/pro', ua: '/usr/bin/ua', 'ubuntu-security-status': '/usr/bin/ubuntu-security-status',
  vsftpd: '/usr/sbin/vsftpd',
  'fail2ban-client': '/usr/bin/fail2ban-client', ufw: '/usr/sbin/ufw',
  'unattended-upgrade': '/usr/bin/unattended-upgrade', 'apt-helper': '/usr/lib/apt/apt-helper', 'apt-check': '/usr/lib/update-notifier/apt-check',
  'package-data-downloader': '/usr/lib/update-notifier/package-data-downloader', 'do-release-upgrade': '/usr/bin/do-release-upgrade',
  'check-new-release': '/usr/lib/ubuntu-release-upgrader/check-new-release', 'systemd-user-sessions': '/lib/systemd/systemd-user-sessions',
  // The two HTTP servers and their control tool. They are here for two
  // reasons that meet: their systemd units name these paths in
  // `ExecStart` (§F5.10 judges a service on the existence of its
  // executable), and their commands declare the same path as
  // `binaryPath` — without the seeding, `nginx -t` would fail on a file
  // nobody deleted. `apache2ctl` is the real file on Debian and
  // `apachectl` the link; both names exist, as on the machine.
  nginx: '/usr/sbin/nginx', apache2: '/usr/sbin/apache2',
  apachectl: '/usr/sbin/apachectl', apache2ctl: '/usr/sbin/apache2ctl',
  dhcpd: '/usr/sbin/dhcpd', 'dhcp-lease-list': '/usr/sbin/dhcp-lease-list',
  a2ensite: '/usr/sbin/a2ensite', a2dissite: '/usr/sbin/a2dissite',
  a2enmod: '/usr/sbin/a2enmod', a2dismod: '/usr/sbin/a2dismod',
};

const COMMAND_AT_PATH: ReadonlyMap<string, string> = new Map(
  Object.entries(STANDARD_BIN_PATHS).map(([name, path]) => [canonicalBinPath(path), name]),
);

const UNNAMED_STUB_CONTENT = '#!/bin/sh\n';

export function binaryStubContent(command: string): string {
  return `#!/bin/bash\n# ${command} binary stub\n`;
}

export function shippedProgramContent(path: string, linkedAs = path): string {
  const atPath = (file: string): string | undefined => COMMAND_AT_PATH.get(canonicalBinPath(file));
  return binaryStubContent(atPath(path) ?? atPath(linkedAs) ?? linkedAs.slice(linkedAs.lastIndexOf('/') + 1));
}

function programFileOf(command: string): string {
  const path = canonicalBinPath(resolveExePath(command));
  return shippedLinkAt(path)?.program ?? path;
}

function programStoodFor(content: string): string | undefined {
  return /^#!\/bin\/bash\n# (\S+) binary stub\n$/.exec(content)?.[1];
}

export function programFileStoodFor(content: string): string | null {
  const program = programStoodFor(content);
  return program === undefined ? null : programFileOf(program);
}

export function shippedCommandAt(path: string, content: string | null): string | null {
  if (content === null) return null;
  if (content === UNNAMED_STUB_CONTENT) return COMMAND_AT_PATH.get(canonicalBinPath(path)) ?? null;
  const program = programStoodFor(content);
  if (program === undefined) return null;
  const file = path.slice(path.lastIndexOf('/') + 1);
  const name = nameOnNftBackend(file) ?? file;
  return STANDARD_BIN_PATHS[name] !== undefined && programFileOf(name) === programFileOf(program) ? name : program;
}

export function resolveExePath(name: string): string {
  if (name.startsWith('/')) return name;
  return STANDARD_BIN_PATHS[name] ?? `/usr/bin/${name}`;
}

/**
 * Merged-/usr aliases, resolved the way the filesystem itself resolves
 * them. The VFS ships the real Ubuntu layout — `/bin` is a symlink to
 * `usr/bin`, `/sbin` to `usr/sbin` (`VirtualFileSystem` bootstrap) — and
 * every binary physically lives under `/usr`.
 *
 * `resolveInode` follows a symlink in the LAST path component but not in an
 * intermediate one, so `exists('/bin/ls')` answers false for a file that is
 * genuinely there as `/usr/bin/ls`. Normalising here keeps this module
 * agreeing with the filesystem instead of second-guessing it, and has the
 * side benefit that `rm /bin/ls` and `rm /usr/bin/ls` are treated as what
 * they are: the same file.
 */
export function canonicalBinPath(path: string): string {
  if (path.startsWith('/bin/')) return `/usr${path}`;
  if (path.startsWith('/sbin/')) return `/usr${path}`;
  // `/lib` is the third merged-/usr symlink, and it is the one the systemd
  // helpers live behind (`/lib/systemd/systemd-resolved`). Leaving it out
  // made those paths answer "absent" while the file sat at
  // `/usr/lib/systemd/...`, which §F5.10's start-up check then read as a
  // deleted binary and refused to start the unit.
  if (path.startsWith('/lib/')) return `/usr${path}`;
  return path;
}

/** What a shell prints when the executable itself is gone (exit 127). */
export function commandNotFoundMessage(shell: string, name: string): string {
  return `${shell}: ${name}: command not found`;
}

export interface MissingCommandDependency {
  readonly message: string;
  readonly exitCode: number;
}

/**
 * Can `name` run at all? Returns the failure a real shell would produce, or
 * null when nothing is missing.
 *
 * The two cases have different exit codes because they are different
 * failures: a missing binary is the shell failing to exec (127), a missing
 * data file is the program itself refusing to work (1).
 */
export function checkCommandDependencies(
  probe: FileProbe,
  name: string,
  shell: string,
  extra?: readonly CriticalRequirement[],
): MissingCommandDependency | null {
  // The guard-rail that makes this safe to put on the hottest path in the
  // simulator: only a binary the image actually SHIPS — i.e. one this
  // table names, and which `seedSetuidBinaries` therefore laid down at
  // boot — can be judged missing. For anything else, absence proves
  // nothing (shell builtins live in the process, and a name the image
  // never provisioned was never on disk to begin with), so the check
  // stands aside and the existing dispatch decides.
  const path = STANDARD_BIN_PATHS[name];
  if (path && !probe.exists(canonicalBinPath(path))) {
    return { message: commandNotFoundMessage(shell, name), exitCode: 127 };
  }
  if (extra) {
    const missing = firstMissingRequirement(probe, extra);
    if (missing) return { message: missing, exitCode: 1 };
  }
  return null;
}
