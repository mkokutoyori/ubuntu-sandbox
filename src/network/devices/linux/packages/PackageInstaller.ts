import { BIND_PACKAGE_FILES, DNS_ROOT_DATA_FILES } from './BindPackageFiles';
import { programMode } from './SetuidPrograms';
import { dateUnpackedFiles } from './PackagedTimes';
import { programSize } from './ProgramSizes';
import { readStatOverrides } from './StatOverrideDatabase';
import { NEEDRESTART_CONFFILES, NEEDRESTART_PROGRAMS } from '../needrestart/NeedrestartPackageFiles';
import { PWQUALITY_PROFILE } from '../pam/PamAuthUpdateFiles';
import { SECURITY_PWQUALITY_CONF } from '../pam/UbuntuPamFiles';
import { APPARMOR_UTILS_PACKAGE_FILES } from '../apparmor/utils/UtilsPackageFiles';
import { AIDE_CONFIGURATION_FILES, AIDE_DIRECTORIES, AIDE_PROGRAM_FILES } from '../aide/AidePackageFiles';
import { kernelHostname } from '../KernelHostname';
import { UFW_PROFILES_BY_PACKAGE } from '../ufw/ApplicationProfileFiles';
import { provisionPostfix } from '../mail/PostfixFiles';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import type { UseraddOptions } from '../LinuxUserManager';
import { ACCOUNTS_OF_PACKAGE, adduserArgumentsOf } from '../iam/fs/SystemAccounts';
import { VSFTPD_CONF_PATH, VSFTPD_PACKAGE_CONF, VSFTPD_LOGROTATE } from '../ftp/LinuxVsftpdService';
import { TFTPD_DEFAULTS_CONTENT, TFTPD_DEFAULTS_PATH, TFTPD_USER } from '../tftp/TftpdFiles';
import { RADVD_PACKAGE_FILES } from '../radvd/RadvdPackageFiles';
import { STRONGSWAN_PACKAGE_FILES, STRONGSWAN_PRIVATE_FILES, STRONGSWAN_DIRECTORIES } from '../ipsec/StrongswanPackageFiles';
import { FAIL2BAN_PACKAGE_DIRECTORIES, FAIL2BAN_PACKAGE_FILES } from '../../../protocols/ssh/security/Fail2banPackageFiles';
import { unitsOf, type PackageEntry } from './PackageDatabase';
import { packageRecords, packageStateOf, recordPackageState, type PackageStateHost } from './PackageState';
import { packagedHashes, packagePaths } from './PackageInfo';
import { provisionAuditPackageFiles } from '../audit/LinuxAuditRules';
import { provisionUnattendedUpgrades } from './UnattendedUpgradesFiles';
import {
  IPSET_PERSISTENT_FILES, IPTABLES_PERSISTENT_FILES, IPTABLES_RULES_DIRECTORY, NETFILTER_PERSISTENT_DIRECTORIES,
  NETFILTER_PERSISTENT_FILES, type PackagedFile,
} from '../netfilter/NetfilterPersistentPackageFiles';
import { initScriptsOf, isInitScriptPath, linkPackagedInitScripts, unlinkPackagedInitScripts } from '../service/InitScripts';
import { initScriptPath } from '../service/RcLinks';
import { PACKAGED_ALTERNATIVES, isManagedLink } from '../alternatives/PackagedAlternatives';
import { commandsOfPackage } from '../commands/LinuxCommandPackages';
import { MYSQL_SERVER_FILES, POSTGRESQL_COMMON_FILES } from './DatabaseServerFiles';
import { canonicalBinPath, STANDARD_BIN_PATHS } from '../service/CriticalFiles';

export interface PackageHost extends PackageStateHost {
  readonly vfs: VirtualFileSystem;
  readonly serviceMgr: PackageStateHost['serviceMgr'] & {
    installPackagedUnit(name: string): boolean;
    removePackagedUnit(name: string): void;
    daemonReload(): void;
    enable(name: string): unknown;
    disable(name: string): unknown;
    start(name: string): unknown;
    stop(name: string): unknown;
    restart(name: string): unknown;
    isActive(name: string): boolean;
    mask(name: string): unknown;
    unmask(name: string): unknown;
  };
  readonly userMgr: {
    getUser(name: string): { gid: number; uid?: number } | undefined;
    getGroup(name: string): { gid: number } | undefined;
    useradd(name: string, options: UseraddOptions): unknown;
  };
  adduser(args: readonly string[]): unknown;
  mapPrograms(): void;
  runMaintainerScript(script: string): { readonly output: string; readonly status: number };
}

const BIND9_POSTINST = [
  'chown root:bind /var/lib/bind', 'chmod 775 /var/lib/bind', 'rndc-confgen -a',
  'chown bind:bind /etc/bind/rndc.key', 'chgrp bind /etc/bind /etc/bind/named.conf* /var/cache/bind', 'chmod g+s /etc/bind',
  'chmod g+r /etc/bind/rndc.key /etc/bind/named.conf*', 'chmod g+rwx /var/cache/bind',
].join('; ');

function provisionBind9(host: PackageHost): void {
  const isFirstInstall = !host.vfs.exists('/var/lib/bind');
  unpackFiles(host, BIND_PACKAGE_FILES, ['/var/cache/bind', '/var/lib/bind']);
  if (isFirstInstall) host.runMaintainerScript(BIND9_POSTINST);
}

function provisionVsftpd(host: PackageHost): void {
  if (!host.userMgr.getUser('ftp')) {
    host.adduser(['--system', '--home', '/srv/ftp', '--no-create-home', '--quiet', '--gecos', 'ftp daemon', '--group', 'ftp']);
  }
  const ftp = host.userMgr.getUser('ftp');
  if (!host.vfs.exists('/srv/ftp')) host.vfs.mkdirp('/srv/ftp', 0o755, 0, ftp?.gid ?? 0);
  if (host.vfs.readFile(VSFTPD_CONF_PATH) == null) {
    host.vfs.writeFile(VSFTPD_CONF_PATH, VSFTPD_PACKAGE_CONF, 0, 0, 0o022);
  }
  unpackFiles(host, [VSFTPD_LOGROTATE]);
}

function provisionTftpd(host: PackageHost): void {
  if (!host.userMgr.getUser(TFTPD_USER)) {
    host.userMgr.useradd(TFTPD_USER, { r: true, M: true, d: '/srv/tftp', s: '/usr/sbin/nologin' });
  }
  const tftp = host.userMgr.getUser(TFTPD_USER);
  if (!host.vfs.exists('/srv/tftp')) host.vfs.mkdirp('/srv/tftp', 0o755, tftp?.uid ?? 0, tftp?.gid ?? 0);
  if (host.vfs.readFile(TFTPD_DEFAULTS_PATH) == null) host.vfs.writeFile(TFTPD_DEFAULTS_PATH, TFTPD_DEFAULTS_CONTENT, 0, 0, 0o022);
}

function provisionRadvd(host: PackageHost): void {
  if (!host.userMgr.getUser('radvd')) {
    host.userMgr.useradd('radvd', { r: true, M: true, d: '/run/radvd', s: '/usr/sbin/nologin' });
  }
  for (const [path, content] of RADVD_PACKAGE_FILES) {
    const directory = path.slice(0, path.lastIndexOf('/'));
    if (!host.vfs.exists(directory)) host.vfs.mkdirp(directory, 0o755, 0, 0);
    if (host.vfs.readFile(path) == null) host.vfs.writeFile(path, content, 0, 0, 0o022);
  }
}

function provisionStrongswan(host: PackageHost): void {
  for (const [directory, mode] of STRONGSWAN_DIRECTORIES) {
    if (!host.vfs.exists(directory)) host.vfs.mkdirp(directory, mode, 0, 0);
  }
  for (const [path, content] of STRONGSWAN_PACKAGE_FILES) {
    if (host.vfs.readFile(path) != null) continue;
    host.vfs.writeFile(path, content, 0, 0, STRONGSWAN_PRIVATE_FILES.includes(path) ? 0o077 : 0o022);
  }
}

function provisionFail2ban(host: PackageHost): void {
  for (const directory of FAIL2BAN_PACKAGE_DIRECTORIES) {
    if (!host.vfs.exists(directory)) host.vfs.mkdirp(directory, 0o755, 0, 0);
  }
  for (const [path, content] of FAIL2BAN_PACKAGE_FILES) {
    if (host.vfs.readFile(path) == null) host.vfs.writeFile(path, content, 0, 0, 0o022);
  }
}

function unpackFiles(host: PackageHost, files: readonly PackagedFile[], directories: readonly string[] = []): void {
  for (const directory of directories) {
    if (!host.vfs.exists(directory)) host.vfs.mkdirp(directory, 0o755, 0, 0);
  }
  for (const file of files) {
    const directory = file.path.slice(0, file.path.lastIndexOf('/'));
    if (!host.vfs.exists(directory)) host.vfs.mkdirp(directory, 0o755, 0, 0);
    if (host.vfs.readFile(file.path) == null) host.vfs.writeFile(file.path, file.content, 0, 0, 0o022);
    host.vfs.chmod(file.path, file.mode);
  }
}

const IPTABLES_PERSISTENT_AUTOSAVE = [
  `iptables-save > ${IPTABLES_RULES_DIRECTORY}/rules.v4`,
  `ip6tables-save > ${IPTABLES_RULES_DIRECTORY}/rules.v6`,
].join('\n');

function provisionIptablesPersistent(host: PackageHost): void {
  unpackFiles(host, IPTABLES_PERSISTENT_FILES, [IPTABLES_RULES_DIRECTORY]);
  host.runMaintainerScript(IPTABLES_PERSISTENT_AUTOSAVE);
}

function provisionAide(host: PackageHost): void {
  unpackFiles(host, [...AIDE_PROGRAM_FILES, ...AIDE_CONFIGURATION_FILES], AIDE_DIRECTORIES);
  host.vfs.chmod('/run/aide', 0o700);
}

function ownDirectories(host: PackageHost, account: string, directories: ReadonlyArray<readonly [path: string, mode: number, group?: string]>): void {
  const user = host.userMgr.getUser(account);
  for (const [path, mode, group] of directories) {
    if (!host.vfs.exists(path)) host.vfs.mkdirp(path, 0o755, 0, 0);
    host.vfs.chown(path, user?.uid ?? 0, (group === undefined ? user?.gid : host.userMgr.getGroup(group)?.gid) ?? 0);
    host.vfs.chmod(path, mode);
  }
}

function provisionMysqlServer(host: PackageHost): void {
  unpackFiles(host, MYSQL_SERVER_FILES, ['/etc/mysql/conf.d']);
  ownDirectories(host, 'mysql', [['/var/lib/mysql', 0o700], ['/var/lib/mysql-files', 0o700], ['/var/lib/mysql-keyring', 0o700], ['/var/log/mysql', 0o750, 'adm']]);
}

function provisionPostgresqlCommon(host: PackageHost): void {
  unpackFiles(host, POSTGRESQL_COMMON_FILES, ['/etc/postgresql']);
  ownDirectories(host, 'postgres', [['/var/lib/postgresql', 0o755], ['/etc/postgresql', 0o755], ['/run/postgresql', 0o2775]]);
  ownDirectories(host, 'root', [['/var/log/postgresql', 0o1775, 'postgres']]);
}

const PWQUALITY_CONF = '/etc/security/pwquality.conf';

const PROVISIONERS: Readonly<Record<string, (host: PackageHost) => void>> = {
  'mysql-server-8.0': provisionMysqlServer,
  'postgresql-common': provisionPostgresqlCommon,
  'netfilter-persistent': (host) => unpackFiles(host, NETFILTER_PERSISTENT_FILES, NETFILTER_PERSISTENT_DIRECTORIES),
  'iptables-persistent': provisionIptablesPersistent,
  'ipset-persistent': (host) => unpackFiles(host, IPSET_PERSISTENT_FILES, [IPTABLES_RULES_DIRECTORY]),
  'aide-common': provisionAide,
  'apparmor-utils': (host) => unpackFiles(host, APPARMOR_UTILS_PACKAGE_FILES),
  fail2ban: provisionFail2ban,
  strongswan: provisionStrongswan,
  bind9: provisionBind9,
  needrestart: (host) => unpackFiles(host, [...NEEDRESTART_CONFFILES, ...NEEDRESTART_PROGRAMS]),
  'dns-root-data': (host) => unpackFiles(host, DNS_ROOT_DATA_FILES),
  vsftpd: provisionVsftpd,
  radvd: provisionRadvd,
  postfix: (host) => provisionPostfix(host, kernelHostname(host.vfs)),
  'tftpd-hpa': provisionTftpd,
  auditd: (host) => provisionAuditPackageFiles(host.vfs),
  'libpwquality-common': (host) => unpackFiles(host, [{ path: PWQUALITY_CONF, content: SECURITY_PWQUALITY_CONF, mode: 0o644 }], []),
  'libpam-pwquality': (host) => { unpackFiles(host, [PWQUALITY_PROFILE], []); host.runMaintainerScript('pam-auth-update --package'); },
  'unattended-upgrades': (host) => provisionUnattendedUpgrades(host.vfs),
};

const PROGRAM_FILE_CONTENT = '\x7fELF';

const KEPT_DIRECTORIES = new Set(['/', '/etc', '/usr', '/var', '/lib', '/srv']);

function removeEmptyParents(vfs: VirtualFileSystem, file: string): void {
  let directory = file.slice(0, file.lastIndexOf('/'));
  while (directory !== '' && !KEPT_DIRECTORIES.has(directory) && vfs.rmdir(directory)) {
    directory = directory.slice(0, directory.lastIndexOf('/'));
  }
}

function shippedCommandBinaries(entry: PackageEntry): string[] {
  return commandsOfPackage(entry.name)
    .map((command) => STANDARD_BIN_PATHS[command])
    .filter((path): path is string => path !== undefined)
    .map(canonicalBinPath)
    .filter((path) => !isManagedLink(path));
}

function registerAlternatives(host: PackageHost, entry: PackageEntry, action: 'install' | 'remove'): void {
  for (const registration of PACKAGED_ALTERNATIVES[entry.name] ?? []) {
    const operands = action === 'install' ? registration : registration.slice(1, 3);
    host.runMaintainerScript(`update-alternatives --quiet --${action} ${operands.join(' ')}`);
  }
}

function unpackShippedFiles(host: PackageHost, entry: PackageEntry): void {
  if (packageStateOf(host, entry.name) !== undefined) return;
  writeShippedFiles(host, packagePaths(entry).filter((path) => !host.vfs.exists(path)));
}

function programFilesOf(host: PackageHost, entry: PackageEntry): string[] {
  return [...new Set([...packagedHashes(host.vfs, entry).map((file) => file.path), ...(entry.programFiles ?? []), ...shippedCommandBinaries(entry)])];
}

function overriddenPaths(host: PackageHost): ReadonlySet<string> {
  const read = readStatOverrides(host.vfs);
  return new Set('overrides' in read ? read.overrides.map((override) => override.path) : []);
}

function statusLoggers(host: PackageHost): string[] {
  const directory = '/etc/dpkg/dpkg.cfg.d';
  return host.vfs.globExpand(`${directory}/*`, '/')
    .filter((path) => /^[\w-]+$/.test(path.slice(directory.length + 1)))
    .flatMap((path) => (host.vfs.readFile(path) ?? '').split('\n'))
    .flatMap((line) => /^status-logger[= ](.*)$/.exec(line.trim())?.[1] ?? []);
}

function reportStatus(host: PackageHost, entry: PackageEntry, status: string): void {
  for (const logger of statusLoggers(host)) host.runMaintainerScript(`echo 'status: ${entry.name}: ${status}' | { ${logger}; }`);
}

export function unpackAgain(host: PackageHost, entry: PackageEntry, version: string): void {
  const { vfs } = host;
  host.mapPrograms();
  const overridden = overriddenPaths(host);
  const binaries = new Set(shippedCommandBinaries(entry));
  const unpackedPaths = new Set<string>();
  for (const path of programFilesOf(host, entry)) {
    const inode = vfs.lstat(path);
    if (inode !== null && inode.type !== 'file') continue;
    const shipped = host.shippedFile?.(path);
    const content = shipped?.content ?? inode?.content;
    if (content === undefined) continue;
    const shippedMode = shipped?.mode ?? (binaries.has(path) ? programMode(path) : undefined);
    const mode = (inode !== null && overridden.has(path) ? inode.permissions : shippedMode) ?? inode?.permissions ?? 0o644;
    const bytes = inode?.content === content ? inode.size : programSize(vfs.realpath(path, '/', false) ?? path);
    const [uid, gid] = [inode?.uid ?? 0, inode?.gid ?? 0];
    if (inode !== null && !vfs.deleteFile(path)) continue;
    const unpacked = vfs.createFileAt(path, content, mode, uid, gid, [], bytes);
    unpackedPaths.add(canonicalBinPath(path));
    if (unpacked !== null && inode?.fileCapabilities !== undefined) unpacked.fileCapabilities = inode.fileCapabilities;
  }
  dateUnpackedFiles(vfs, entry, version, (path) => !unpackedPaths.has(path));
  reportStatus(host, entry, 'unpacked');
}

function writeShippedFiles(host: PackageHost, paths: readonly string[]): void {
  for (const path of paths) {
    const shipped = host.shippedFile?.(path);
    if (shipped === undefined) continue;
    const directory = path.slice(0, path.lastIndexOf('/'));
    if (!host.vfs.exists(directory)) host.vfs.mkdirp(directory, 0o755, 0, 0);
    host.vfs.writeFile(path, shipped.content, 0, 0, 0o022);
    host.vfs.chmod(path, shipped.mode);
  }
}

const initScriptPathsOf = (entry: PackageEntry): string[] => packagePaths(entry).filter(isInitScriptPath);

export function installPackage(host: PackageHost, entry: PackageEntry, version: string = entry.version): void {
  const kept = new Set(packagePaths(entry).filter((path) => host.vfs.lstat(path) !== null).map(canonicalBinPath));
  unpackShippedFiles(host, entry);
  const accounts = ACCOUNTS_OF_PACKAGE[entry.name];
  if (accounts !== undefined && !host.userMgr.getUser(accounts.account.name)) host.adduser(adduserArgumentsOf(accounts));
  PROVISIONERS[entry.name]?.(host);
  unpackFiles(host, UFW_PROFILES_BY_PACKAGE[entry.name] ?? []);
  for (const file of entry.programFiles ?? []) {
    host.vfs.mkdirp(file.slice(0, file.lastIndexOf('/')), 0o755, 0, 0);
    if (!host.vfs.exists(file)) host.vfs.createFileAt(file, PROGRAM_FILE_CONTENT, 0o644, 0, 0);
  }
  for (const binary of shippedCommandBinaries(entry)) {
    if (!host.vfs.exists(binary)) host.vfs.shipProgram(binary, programMode(binary));
  }
  registerAlternatives(host, entry, 'install');
  unpackFiles(host, initScriptsOf(entry.name).map(({ name, content }) => ({ path: initScriptPath(name), content, mode: 0o755 })));
  linkPackagedInitScripts(host.vfs, initScriptPathsOf(entry));
  const units = entry.units ?? [];
  for (const unit of unitsOf(entry)) {
    host.serviceMgr.unmask(unit);
    host.serviceMgr.installPackagedUnit(unit);
  }
  dateUnpackedFiles(host.vfs, entry, version, (path) => kept.has(path));
  host.serviceMgr.daemonReload();
  for (const unit of units) {
    host.serviceMgr.enable(unit);
    host.serviceMgr.start(unit);
  }
  recordPackageState(host, entry, 'installed', version);
  reportStatus(host, entry, 'unpacked');
}

const systemdPostinst = (replaced: string): string => [
  `if dpkg --compare-versions "${replaced}" lt "249.11-0ubuntu3.10~"; then`,
  '    if ! grep -Fqsx systemd /run/reboot-required.pkgs; then',
  '        echo systemd >> /run/reboot-required.pkgs || true',
  '    fi',
  '    systemctl daemon-reload || true',
  'else',
  '    systemctl daemon-reexec || true',
  'fi',
  ...['networkd', 'resolved', 'journald'].map((service) => `systemctl try-restart systemd-${service}.service || true`),
].join('\n');

const NOTIFY_REBOOT_REQUIRED = '/usr/share/update-notifier/notify-reboot-required';

const LIBC6_POSTINST = [
  `if [ -x ${NOTIFY_REBOOT_REQUIRED} ]; then`,
  `    ${NOTIFY_REBOOT_REQUIRED}`,
  'fi',
  'systemctl daemon-reexec',
].join('\n');

const DBUS_POSTINST = [
  'if pidof -c /bin/dbus-daemon /usr/bin/dbus-daemon >/dev/null; then',
  '    echo "A reboot is required to replace the running dbus-daemon." >&2',
  '    echo "Please reboot the system when convenient." >&2',
  '    touch /var/run/reboot-required || true',
  '    if ! grep -Fqsx dbus /run/reboot-required.pkgs; then',
  '        echo dbus >> /run/reboot-required.pkgs || true',
  '    fi',
  `    [ -x ${NOTIFY_REBOOT_REQUIRED} ] && \\`,
  `        ${NOTIFY_REBOOT_REQUIRED} || true`,
  'fi',
].join('\n');

const UPGRADE_POSTINSTS: Readonly<Record<string, (replaced: string) => string>> = {
  systemd: systemdPostinst, libc6: () => LIBC6_POSTINST, dbus: () => DBUS_POSTINST,
};

const RUNS_ON_AFTER_ITS_UPGRADE: ReadonlySet<string> = new Set([
  'apparmor', 'cloud-init', 'dbus', 'ifupdown', 'lm-sensors', 'plocate', 'plymouth', 'postgresql-common', 'sysstat', 'ubuntu-pro-client', 'ufw',
  'unattended-upgrades', 'xfsprogs',
]);

export function upgradePackage(host: PackageHost, entry: PackageEntry, version: string): string {
  unpackAgain(host, entry, version);
  return configureUpgrade(host, entry, version);
}

export function configureUpgrade(host: PackageHost, entry: PackageEntry, version: string): string {
  const replaced = packageRecords(host).find((record) => record.entry.name === entry.name)?.version ?? '';
  recordPackageState(host, entry, 'installed', version);
  const postinst = UPGRADE_POSTINSTS[entry.name]?.(replaced);
  const said = postinst === undefined ? '' : host.runMaintainerScript(`export DPKG_MAINTSCRIPT_PACKAGE=${entry.name}\n${postinst}`).output;
  if (RUNS_ON_AFTER_ITS_UPGRADE.has(entry.name)) return said;
  for (const unit of entry.units ?? []) {
    if (host.serviceMgr.isActive(unit)) host.serviceMgr.restart(unit);
  }
  return said;
}

export function removePackage(host: PackageHost, entry: PackageEntry, purge: boolean): void {
  registerAlternatives(host, entry, 'remove');
  if (entry.name === 'libpam-pwquality') host.runMaintainerScript('pam-auth-update --package --remove pwquality');
  const conffiles = packageRecords(host).find((record) => record.entry.name === entry.name)?.conffiles ?? [];
  const units = unitsOf(entry);
  for (const unit of units) {
    host.serviceMgr.stop(unit);
    host.serviceMgr.disable(unit);
    host.serviceMgr.removePackagedUnit(unit);
  }
  for (const file of [...(entry.programFiles ?? []), ...shippedCommandBinaries(entry)]) {
    if (host.vfs.exists(file)) host.vfs.deleteFile(file);
  }
  if (purge) {
    for (const file of new Set([...(entry.files ?? []), ...conffiles.map((conffile) => conffile.path)])) {
      if (host.vfs.exists(file)) host.vfs.deleteFile(file);
      removeEmptyParents(host.vfs, file);
    }
    for (const pattern of entry.postrmPurgeRemoves ?? []) {
      for (const path of host.vfs.globExpand(pattern, '/')) host.vfs.rmrf(path);
    }
    unlinkPackagedInitScripts(host.vfs, initScriptPathsOf(entry));
  }
  for (const unit of units) {
    if (purge) host.serviceMgr.unmask(unit);
    else host.serviceMgr.mask(unit);
  }
  host.serviceMgr.daemonReload();
  recordPackageState(host, entry, purge ? undefined : 'config-files');
}
