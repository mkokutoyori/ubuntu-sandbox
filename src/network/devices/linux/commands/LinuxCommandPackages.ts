import { CORE_LINUX_COMMANDS } from './index';
import { STANDARD_BIN_PATHS } from '../service/CriticalFiles';

/**
 * Le paquet des commandes restees dans le `switch` de
 * `LinuxCommandExecutor`, qui n'ont pas d'objet `LinuxCommand` pour le
 * porter -- meme convention que les privileges. Une commande qui a un
 * objet le declare ELLE-MEME et ne figure donc pas ici : deux ecritures
 * d'un meme fait finiraient par se contredire.
 */
export const COMMAND_PACKAGES: Readonly<Record<string, string>> = {
  getfacl: 'acl', setfacl: 'acl',
  addgroup: 'adduser', adduser: 'adduser', delgroup: 'adduser', deluser: 'adduser',
  a2dismod: 'apache2', a2dissite: 'apache2', a2enmod: 'apache2', a2ensite: 'apache2', apache2: 'apache2',
  apache2ctl: 'apache2', apachectl: 'apache2',
  apt: 'apt', 'apt-cache': 'apt', 'apt-get': 'apt', 'apt-mark': 'apt',
  at: 'at', atq: 'at', atrm: 'at', batch: 'at',
  auditctl: 'auditd', auditd: 'auditd', augenrules: 'auditd', aulast: 'auditd', aulastlog: 'auditd',
  aureport: 'auditd', ausearch: 'auditd', ausyscall: 'auditd', autrace: 'auditd',
  bash: 'bash',
  named: 'bind9',
  dig: 'bind9-dnsutils', nslookup: 'bind9-dnsutils', nsupdate: 'bind9-dnsutils',
  host: 'bind9-host',
  'named-checkconf': 'bind9-utils', 'named-checkzone': 'bind9-utils', rndc: 'bind9-utils',
  strings: 'binutils',
  column: 'bsdextrautils', hexdump: 'bsdextrautils',
  logger: 'bsdutils', renice: 'bsdutils', script: 'bsdutils', wall: 'bsdutils',
  'mkfs.btrfs': 'btrfs-progs',
  chronyc: 'chrony', chronyd: 'chrony',
  '[': 'coreutils', arch: 'coreutils', b2sum: 'coreutils', base32: 'coreutils', base64: 'coreutils',
  basename: 'coreutils', basenc: 'coreutils', cat: 'coreutils', chgrp: 'coreutils', chmod: 'coreutils',
  chown: 'coreutils', cksum: 'coreutils', comm: 'coreutils', cp: 'coreutils', csplit: 'coreutils', cut: 'coreutils',
  date: 'coreutils', df: 'coreutils', dir: 'coreutils', dircolors: 'coreutils', dirname: 'coreutils', du: 'coreutils',
  echo: 'coreutils', env: 'coreutils', expand: 'coreutils', expr: 'coreutils', factor: 'coreutils',
  false: 'coreutils', fmt: 'coreutils', fold: 'coreutils', groups: 'coreutils', head: 'coreutils',
  hostid: 'coreutils', id: 'coreutils', install: 'coreutils', join: 'coreutils', link: 'coreutils', ln: 'coreutils',
  logname: 'coreutils', ls: 'coreutils', md5sum: 'coreutils', mkdir: 'coreutils', mkfifo: 'coreutils',
  mknod: 'coreutils', mktemp: 'coreutils', mv: 'coreutils', nice: 'coreutils', nl: 'coreutils', nohup: 'coreutils',
  nproc: 'coreutils', numfmt: 'coreutils', od: 'coreutils', paste: 'coreutils', pathchk: 'coreutils', pr: 'coreutils',
  printenv: 'coreutils', printf: 'coreutils', ptx: 'coreutils', pwd: 'coreutils', readlink: 'coreutils',
  realpath: 'coreutils', rm: 'coreutils', rmdir: 'coreutils', seq: 'coreutils', sha1sum: 'coreutils',
  sha224sum: 'coreutils', sha256sum: 'coreutils', sha384sum: 'coreutils', sha512sum: 'coreutils', shred: 'coreutils',
  shuf: 'coreutils', sleep: 'coreutils', sort: 'coreutils', split: 'coreutils', stat: 'coreutils',
  stdbuf: 'coreutils', stty: 'coreutils', sum: 'coreutils', tac: 'coreutils', tail: 'coreutils', tee: 'coreutils',
  test: 'coreutils', timeout: 'coreutils', touch: 'coreutils', tr: 'coreutils', true: 'coreutils',
  truncate: 'coreutils', tsort: 'coreutils', tty: 'coreutils', uname: 'coreutils', unexpand: 'coreutils',
  uniq: 'coreutils', unlink: 'coreutils', users: 'coreutils', vdir: 'coreutils', wc: 'coreutils', who: 'coreutils',
  whoami: 'coreutils', yes: 'coreutils',
  crontab: 'cron',
  dash: 'dash', sh: 'dash',
  'run-parts': 'debianutils', tempfile: 'debianutils', which: 'debianutils',
  cmp: 'diffutils', diff: 'diffutils',
  dmidecode: 'dmidecode',
  'update-rc.d': 'init-system-helpers',
  dpkg: 'dpkg', 'start-stop-daemon': 'dpkg',
  dstat: 'dstat',
  chattr: 'e2fsprogs', lsattr: 'e2fsprogs', 'mkfs.ext4': 'e2fsprogs',
  fdisk: 'fdisk',
  file: 'file',
  find: 'findutils', xargs: 'findutils',
  finger: 'finger',
  awk: 'gawk',
  egrep: 'grep', fgrep: 'grep', grep: 'grep', rgrep: 'grep',
  gunzip: 'gzip', gzip: 'gzip', zcat: 'gzip', zegrep: 'gzip', zfgrep: 'gzip', zgrep: 'gzip',
  htop: 'htop',
  ifdown: 'ifupdown', ifup: 'ifupdown',
  telnet: 'inetutils-telnet',
  service: 'init-system-helpers',
  bridge: 'iproute2', ip: 'iproute2', ss: 'iproute2', tc: 'iproute2',
  ip6tables: 'iptables', 'ip6tables-restore': 'iptables', 'ip6tables-save': 'iptables', iptables: 'iptables',
  'iptables-restore': 'iptables', 'iptables-save': 'iptables',
  arping: 'iputils-arping',
  ping: 'iputils-ping', ping6: 'iputils-ping',
  tracepath: 'iputils-tracepath',
  'dhcp-lease-list': 'isc-dhcp-server', dhcpd: 'isc-dhcp-server',
  insmod: 'kmod', lsmod: 'kmod', modinfo: 'kmod', modprobe: 'kmod', rmmod: 'kmod',
  getconf: 'libc-bin', getent: 'libc-bin', iconv: 'libc-bin', ldd: 'libc-bin', locale: 'libc-bin',
  pam_extrausers_chkpwd: 'libpam-modules-bin', unix_chkpwd: 'libpam-modules-bin',
  lldpcli: 'lldpd', lldpd: 'lldpd',
  lastlog: 'login', newgrp: 'login', sg: 'login',
  lsof: 'lsof',
  lvdisplay: 'lvm2', pvdisplay: 'lvm2', vgdisplay: 'lvm2',
  mail: 'mailutils', mailx: 'mailutils',
  man: 'man-db',
  whatis: 'man-db',
  apropos: 'man-db',
  mandb: 'man-db',
  manpath: 'man-db',
  mount: 'mount', swapoff: 'mount', swapon: 'mount', umount: 'mount',
  nano: 'nano', rnano: 'nano',
  cal: 'ncal', ncal: 'ncal',
  ncat: 'ncat',
  clear: 'ncurses-bin', reset: 'ncurses-bin', tput: 'ncurses-bin',
  arp: 'net-tools', ifconfig: 'net-tools', route: 'net-tools',
  showmount: 'nfs-common',
  exportfs: 'nfs-kernel-server',
  scp: 'openssh-client', sftp: 'openssh-client', ssh: 'openssh-client', 'ssh-add': 'openssh-client',
  'ssh-copy-id': 'openssh-client', 'ssh-keygen': 'openssh-client', 'ssh-keyscan': 'openssh-client',
  chage: 'passwd', chfn: 'passwd', chpasswd: 'passwd', chsh: 'passwd', expiry: 'passwd', gpasswd: 'passwd',
  groupadd: 'passwd', groupdel: 'passwd', groupmod: 'passwd', grpck: 'passwd', passwd: 'passwd', pwck: 'passwd',
  useradd: 'passwd', userdel: 'passwd', usermod: 'passwd', vipw: 'passwd', vigr: 'passwd',
  chgpasswd: 'passwd', groupmems: 'passwd', newusers: 'passwd', pwconv: 'passwd', pwunconv: 'passwd', grpconv: 'passwd', grpunconv: 'passwd',
  apparmor_parser: 'apparmor', apparmor_status: 'apparmor', 'aa-status': 'apparmor', 'aa-enabled': 'apparmor', 'aa-exec': 'apparmor', 'aa-teardown': 'apparmor',
  'aa-remove-unknown': 'apparmor', 'aa-enforce': 'apparmor-utils', 'aa-complain': 'apparmor-utils', 'aa-disable': 'apparmor-utils', 'aa-audit': 'apparmor-utils',
  mailq: 'postfix', newaliases: 'postfix', sendmail: 'postfix',
  free: 'procps', kill: 'procps', pgrep: 'procps', pkill: 'procps', pmap: 'procps', slabtop: 'procps',
  sysctl: 'procps', tload: 'procps', top: 'procps', uptime: 'procps', vmstat: 'procps', w: 'procps', watch: 'procps',
  fuser: 'psmisc', killall: 'psmisc', pstree: 'psmisc',
  rscryutil: 'rsyslog',
  sed: 'sed',
  sshpass: 'sshpass',
  sudo: 'sudo', sudoedit: 'sudo', visudo: 'sudo',
  iostat: 'sysstat', mpstat: 'sysstat', pidstat: 'sysstat', sar: 'sysstat',
  busctl: 'systemd', journalctl: 'systemd', loginctl: 'systemd', networkctl: 'systemd',
  systemctl: 'systemd', 'systemd-analyze': 'systemd', 'systemd-cat': 'systemd', 'systemd-cgls': 'systemd',
  'systemd-detect-virt': 'systemd', 'systemd-escape': 'systemd', 'systemd-id128': 'systemd', 'systemd-path': 'systemd', 'systemd-run': 'systemd',
  udevadm: 'systemd',
  halt: 'systemd-sysv', poweroff: 'systemd-sysv', reboot: 'systemd-sysv', runlevel: 'systemd-sysv',
  shutdown: 'systemd-sysv',
  pidof: 'sysvinit-utils',
  tar: 'tar',
  traceroute: 'traceroute', traceroute6: 'traceroute',
  unzip: 'unzip',
  blkid: 'util-linux', choom: 'util-linux', chrt: 'util-linux', flock: 'util-linux', setsid: 'util-linux', dmesg: 'util-linux', findmnt: 'util-linux', getopt: 'util-linux',
  ionice: 'util-linux', last: 'util-linux', lastb: 'util-linux', lsblk: 'util-linux', lscpu: 'util-linux', lslocks: 'util-linux', prlimit: 'util-linux',
  mkfs: 'util-linux', rev: 'util-linux', runuser: 'util-linux', su: 'util-linux', taskset: 'util-linux',
  whereis: 'util-linux',
  vim: 'vim', vimdiff: 'vim',
  vi: 'vim-tiny',
  vsftpd: 'vsftpd',
  'mkfs.xfs': 'xfsprogs',
  zip: 'zip',
};
/**
 * Le paquet qui livre cette commande. La commande le déclare elle-même
 * quand elle est un `LinuxCommand`; sinon la table ci-dessus répond,
 * exactement comme les privilèges le font pour les commandes restées
 * dans le `switch` de `LinuxCommandExecutor`.
 */
export function packageOfCommand(name: string): string | undefined {
  const declared = CORE_LINUX_COMMANDS.find(
    c => c.name === name || c.aliases?.includes(name))?.package;
  return declared ?? COMMAND_PACKAGES[name];
}
/** Les commandes que ce paquet livre — lues, jamais recopiées. */
export function commandsOfPackage(pkg: string): string[] {
  commandsByPackage ??= indexCommandsByPackage();
  return [...(commandsByPackage.get(pkg) ?? [])].sort();
}

let commandsByPackage: ReadonlyMap<string, ReadonlySet<string>> | null = null;

function indexCommandsByPackage(): ReadonlyMap<string, ReadonlySet<string>> {
  const index = new Map<string, Set<string>>();
  const record = (owner: string | undefined, name: string): void => {
    if (owner === undefined) return;
    const names = index.get(owner);
    if (names === undefined) index.set(owner, new Set([name]));
    else names.add(name);
  };
  for (const command of CORE_LINUX_COMMANDS) record(command.package, command.name);
  for (const [name, owner] of Object.entries(COMMAND_PACKAGES)) record(owner, name);
  return index;
}
/** Les noms declares des DEUX cotes — la liste doit rester vide. */
export function doublyDeclaredCommands(): string[] {
  return CORE_LINUX_COMMANDS
    .filter(c => c.package !== undefined && COMMAND_PACKAGES[c.name] !== undefined)
    .map(c => c.name)
    .sort();
}

/** Les commandes que cette image livre vraiment, tous chemins confondus. */
export function shippedCommands(): string[] {
  const out = new Set<string>(Object.keys(STANDARD_BIN_PATHS));
  for (const c of CORE_LINUX_COMMANDS) out.add(c.name);
  return [...out].sort();
}
