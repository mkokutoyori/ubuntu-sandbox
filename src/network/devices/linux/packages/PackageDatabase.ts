/**
 * La base de paquets de la machine — une seule table, et `installed` en
 * est DÉRIVÉ.
 *
 * `apt list --installed`, `dpkg -l` et `apt-cache` répondaient chacun
 * depuis une chaîne codée en dur, dans trois endroits différents.
 * Trois listes qui n'avaient aucune raison de rester d'accord, et qui
 * ne l'étaient déjà pas : `dpkg -l` en montrait trois, `apt list` les
 * mêmes trois, `apt-cache` n'existait pas.
 *
 * Cette table est délibérément **courte et honnête** : elle ne nomme que
 * les paquets qui correspondent à quelque chose que la machine simule
 * vraiment (le shell, les coreutils, sshd, cron, at, anacron, …). Un
 * catalogue Debian complet serait une fiction de plusieurs milliers de
 * lignes que rien ne soutient — et `apt-cache search` y trouverait des
 * paquets qu'`apt install` ne saurait pas installer.
 */

import { NGINX_VERSION } from '../http/nginx/NginxFiles';
import { commandsOfPackage } from '../commands/LinuxCommandPackages';
import { STRONGSWAN_PACKAGE_FILES } from '../ipsec/StrongswanPackageFiles';
import { FAIL2BAN_PACKAGE_FILES } from '../../../protocols/ssh/security/Fail2banPackageFiles';
import { LIBSASL2_MODULES_GSSAPI_PLUGINS, pluginFilePaths } from '../../../ldap/openldap/sasl/saslFiles';
import { SYSTEMD_GIT_VERSION } from '../systemd/SystemdVersion';
import { OPENSSH_PACKAGE_VERSION } from '../../../protocols/ssh/serverIdentification';
import { AUDIT_PACKAGE_FILES } from '../audit/LinuxAuditRules';
import { UNATTENDED_UPGRADES_PACKAGE_FILES } from './UnattendedUpgradesFiles';
import { IPSET_PERSISTENT_FILES, IPTABLES_PERSISTENT_FILES, NETFILTER_PERSISTENT_FILES } from '../netfilter/NetfilterPersistentPackageFiles';

export interface PackageEntry {
  readonly name: string;
  readonly version: string;
  readonly arch: string;
  /** Résumé d'une ligne — c'est ce que `apt-cache search` filtre. */
  readonly summary: string;
  /** Les unités systemd que ce paquet livre, s'il en a. */
  readonly units?: readonly string[];
  readonly files?: readonly string[];
  /** Les fichiers de programme que `remove` retire (contrairement à `files`, qui sont de la configuration et ne partent qu'à `purge`). */
  readonly programFiles?: readonly string[];
  readonly postrmPurgeRemoves?: readonly string[];
  readonly depends?: readonly string[];
}

const CATALOGUE: readonly PackageEntry[] = [
  { name: 'acl', version: '2.3.1-1', arch: 'amd64',
    summary: 'access control list - utilities', },
  { name: 'anacron', version: '2.3-31ubuntu2', arch: 'amd64',
    summary: 'cron-like program that does not go by time', units: ['anacron'] },
  { name: 'apache2', version: '2.4.52-1ubuntu4', arch: 'amd64',
    summary: 'Apache HTTP Server',
    units: ['apache2'] },
  { name: 'at', version: '3.2.5-1ubuntu1', arch: 'amd64',
    summary: 'Delayed job execution and batch processing', },
  { name: 'auditd', version: '1:3.0.7-1build1', arch: 'amd64',
    summary: 'User space tools for security auditing', units: ['auditd'],
    files: [...AUDIT_PACKAGE_FILES], programFiles: ['/usr/sbin/audisp-syslog', '/usr/sbin/audisp-af_unix'],
    postrmPurgeRemoves: ['/var/log/audit', '/var/run/audit_events', '/etc/audit/audit.rules', '/etc/audit/audit.rules.prev'] },
  { name: 'bash', version: '5.1-6ubuntu1', arch: 'amd64',
    summary: 'GNU Bourne Again SHell', },
  { name: 'bind9', version: '1:9.18.12-0ubuntu0.22.04.1', arch: 'amd64',
    summary: 'Internet Domain Name Server', units: ['named'], files: ['/etc/bind/named.conf'] },
  { name: 'bsdutils', version: '1:2.37.2-4ubuntu3', arch: 'amd64',
    summary: 'basic utilities from 4.4BSD-Lite', },
  { name: 'ca-certificates', version: '20230311ubuntu0.22.04.1', arch: 'amd64',
    summary: 'Common CA certificates', },
  { name: 'chrony', version: '4.2-2ubuntu2', arch: 'amd64',
    summary: 'Versatile implementation of the Network Time Protocol', units: ['chrony'] },
  { name: 'conntrack', version: '1:1.4.6-2build2', arch: 'amd64',
    summary: 'Program to modify the conntrack tables', },
  { name: 'coreutils', version: '8.32-4.1ubuntu1', arch: 'amd64',
    summary: 'GNU core utilities', },
  { name: 'cron', version: '3.0pl1-137ubuntu3', arch: 'amd64',
    summary: 'process scheduling daemon', units: ['cron'] },
  { name: 'curl', version: '8.5.0-2ubuntu10.6', arch: 'amd64',
    summary: 'command line tool for transferring data with URL syntax', },
  { name: 'debianutils', version: '5.5-1ubuntu2', arch: 'amd64',
    summary: 'Miscellaneous utilities specific to Debian', },
  { name: 'dnsutils', version: '1:9.18.12-0ubuntu0.22.04.1', arch: 'amd64',
    summary: 'Clients provided with BIND 9', },
  { name: 'dpkg', version: '1.21.1ubuntu2', arch: 'amd64',
    summary: 'Debian package management system', },
  { name: 'e2fsprogs', version: '1.46.5-2ubuntu1.1', arch: 'amd64',
    summary: 'ext2/ext3/ext4 file system utilities', },
  { name: 'fail2ban', version: '0.11.2-6', arch: 'all',
    summary: 'ban hosts that cause multiple authentication errors', units: ['fail2ban'],
    files: FAIL2BAN_PACKAGE_FILES.map(([path]) => path),
    postrmPurgeRemoves: ['/etc/fail2ban.conf', '/var/log/fail2ban*', '/var/lib/fail2ban/fail2ban.sqlite3'] },
  { name: 'findutils', version: '4.8.0-1ubuntu3', arch: 'amd64',
    summary: 'utilities for finding files', },
  { name: 'gawk', version: '1:5.1.0-1ubuntu0.1', arch: 'amd64',
    summary: 'GNU awk, a pattern scanning and processing language', },
  { name: 'grep', version: '3.7-1build1', arch: 'amd64',
    summary: 'GNU grep, egrep and fgrep', },
  { name: 'gzip', version: '1.10-4ubuntu4.1', arch: 'amd64',
    summary: 'GNU compression utilities', },
  { name: 'iproute2', version: '6.1.0-1ubuntu6', arch: 'amd64',
    summary: 'networking and traffic control tools', },
  { name: 'iptables', version: '1.8.7-1ubuntu5', arch: 'amd64',
    summary: 'administration tools for packet filtering and NAT', },
  { name: 'ipset', version: '7.15-1build1', arch: 'amd64',
    summary: 'administration tool for kernel IP sets', },
  { name: 'ipset-persistent', version: '1.0.16', arch: 'all',
    summary: 'boot-time loader for netfilter rules, ipset plugin',
    depends: ['ipset', 'netfilter-persistent'],
    programFiles: IPSET_PERSISTENT_FILES.map((file) => file.path) },
  { name: 'iptables-persistent', version: '1.0.16', arch: 'all',
    summary: 'boot-time loader for netfilter rules, iptables plugin',
    depends: ['netfilter-persistent'],
    programFiles: IPTABLES_PERSISTENT_FILES.map((file) => file.path),
    postrmPurgeRemoves: ['/etc/iptables/rules', '/etc/iptables/rules.v4', '/etc/iptables/rules.v6'] },
  { name: 'iputils-ping', version: '3:20211215-1', arch: 'amd64',
    summary: 'Tools to test the reachability of network hosts', },
  { name: 'hping3', version: '3.a2.ds2-10', arch: 'amd64',
    summary: 'Active Network Smashing Tool', },
  { name: 'isc-dhcp-server', version: '4.4.1-2.3ubuntu2.4', arch: 'amd64',
    summary: 'ISC DHCP server for automatic IP address assignment', units: ['isc-dhcp-server', 'isc-dhcp-server6'] },
  { name: 'kmod', version: '29-1ubuntu1', arch: 'amd64',
    summary: 'tools for managing Linux kernel modules', },
  { name: 'krb5-user', version: '1.19.2-2ubuntu0.4', arch: 'amd64',
    summary: 'basic programs to authenticate using MIT Kerberos', },
  { name: 'ldap-utils', version: '2.5.18+dfsg-0ubuntu0.22.04.2', arch: 'amd64',
    summary: 'OpenLDAP utilities', },
  { name: 'less', version: '590-1ubuntu0.22.04.3', arch: 'amd64',
    summary: 'pager program similar to more', },
  { name: 'libsasl2-modules-gssapi-mit', version: '2.1.27+dfsg2-3ubuntu1.2', arch: 'amd64',
    summary: 'Cyrus SASL - pluggable authentication modules (GSSAPI)',
    programFiles: pluginFilePaths(LIBSASL2_MODULES_GSSAPI_PLUGINS) },
  { name: 'libuser', version: '1:0.63~dfsg-4build1', arch: 'amd64',
    summary: 'user and group account administration library', },
  { name: 'libcap2-bin', version: '1:2.44-1build3', arch: 'amd64',
    summary: 'POSIX 1003.1e capabilities (utilities)', },
  { name: 'libpam-modules-bin', version: '1.4.0-11ubuntu2', arch: 'amd64',
    summary: 'Pluggable Authentication Modules for PAM - helper binaries', },
  { name: 'lldpd', version: '1.0.16-1', arch: 'amd64',
    summary: 'implementation of IEEE 802.1ab (LLDP)', units: ['lldpd'] },
  { name: 'logrotate', version: '3.19.0-1ubuntu1.1', arch: 'amd64',
    summary: 'Log rotation utility', },
  { name: 'lsof', version: '4.93.2+dfsg-1.1build2', arch: 'amd64',
    summary: 'Utility to list open files', },
  { name: 'mtr-tiny', version: '0.95-1', arch: 'amd64',
    summary: 'Full screen ncurses traceroute tool', },
  { name: 'ncal', version: '12.1.7+nmu3ubuntu2', arch: 'amd64',
    summary: 'Unix calendar and calculator utility', },
  { name: 'netfilter-persistent', version: '1.0.16', arch: 'all',
    summary: 'boot-time loader for netfilter configuration', units: ['netfilter-persistent'],
    files: NETFILTER_PERSISTENT_FILES.filter((file) => file.path.startsWith('/etc/')).map((file) => file.path),
    programFiles: NETFILTER_PERSISTENT_FILES.filter((file) => !file.path.startsWith('/etc/')).map((file) => file.path) },
  { name: 'net-tools', version: '2.10-0.1ubuntu4',
    arch: 'amd64', summary: 'NET-3 networking toolkit', },
  { name: 'nginx', version: `${NGINX_VERSION}-1~jammy`, arch: 'amd64',
    summary: 'small, powerful, scalable web/proxy server', units: ['nginx'] },
  { name: 'tftpd-hpa', version: '5.2+20150808-1ubuntu7', arch: 'amd64',
    summary: 'HPA\'s tftp server', units: ['tftpd-hpa'], programFiles: ['/usr/sbin/in.tftpd'], files: ['/etc/default/tftpd-hpa'] },
  { name: 'postfix', version: '3.6.4-1ubuntu1.3', arch: 'amd64',
    summary: 'High-performance mail transport agent', units: ['postfix'], programFiles: ['/usr/sbin/postfix'], files: ['/etc/postfix/main.cf'] },
  { name: 'ntpsec', version: '1.2.1+dfsg1-4', arch: 'amd64',
    summary: 'Network Time Protocol daemon and utility programs', },
  { name: 'inetutils-telnet', version: '2:2.2-2', arch: 'amd64',
    summary: 'telnet client', },
  { name: 'openssh-client', version: OPENSSH_PACKAGE_VERSION, arch: 'amd64',
    summary: 'secure shell (SSH) client, for secure access to remote machines', },
  { name: 'openssh-server', version: OPENSSH_PACKAGE_VERSION, arch: 'amd64',
    summary: 'secure shell (SSH) server, for secure access from remote machines', units: ['ssh'] },
  { name: 'openssl', version: '3.0.2-0ubuntu1', arch: 'amd64',
    summary: 'Secure Sockets Layer toolkit - cryptographic utility', },
  { name: 'passwd', version: '1:4.8.1-2ubuntu2.1', arch: 'amd64',
    summary: 'change and administer password and group data', },
  { name: 'pciutils', version: '1:3.7.0-6', arch: 'amd64',
    summary: 'PCI utilities', },
  { name: 'procps', version: '2:3.3.17-6ubuntu2', arch: 'amd64',
    summary: '/proc file system utilities', },
  { name: 'psmisc', version: '23.7-1build1', arch: 'amd64',
    summary: 'utilities that use the proc file system', },
  { name: 'rsyslog', version: '8.2610.0-1ubuntu1', arch: 'amd64',
    summary: 'reliable system and kernel logging daemon', units: ['rsyslog'] },
  { name: 'macchanger', version: '1.7.0-5.4build1', arch: 'amd64',
    summary: 'utility for manipulating the MAC address of network interfaces', files: ['/usr/share/macchanger/OUI.list', '/usr/share/macchanger/wireless.list'] },
  { name: 'wireguard-tools', version: '1.0.20210914-1ubuntu4', arch: 'amd64',
    summary: 'fast, modern, secure kernel VPN tunnel (userspace tools)', },
  { name: 'sed', version: '4.8-1ubuntu2', arch: 'amd64',
    summary: 'GNU stream editor for filtering/transforming text', },
  { name: 'snmp', version: '5.9.1+dfsg-1ubuntu2.8', arch: 'amd64',
    summary: 'SNMP (Simple Network Management Protocol) applications', },
  { name: 'snmpd', version: '5.9.1+dfsg-1ubuntu2.8', arch: 'amd64',
    summary: 'SNMP (Simple Network Management Protocol) agents', units: ['snmpd'] },
  { name: 'snmptrapd', version: '5.9.1+dfsg-1ubuntu2.8', arch: 'amd64',
    summary: 'SNMP trap daemon', units: ['snmptrapd'] },
  { name: 'sshpass', version: '1.09-1', arch: 'amd64',
    summary: 'Non-interactive ssh password authentication', },
  { name: 'strongswan', version: '5.9.5-2ubuntu2', arch: 'amd64',
    summary: 'IPsec VPN solution', units: ['strongswan-starter'],
    files: STRONGSWAN_PACKAGE_FILES.map(([path]) => path),
    programFiles: ['/usr/sbin/ipsec', '/usr/lib/ipsec/starter', '/usr/lib/ipsec/stroke', '/usr/lib/ipsec/charon'] },
  { name: 'sudo', version: '1.9.9-1ubuntu2.4', arch: 'amd64',
    summary: 'Provide limited super user privileges to specific users', },
  { name: 'systemd', version: SYSTEMD_GIT_VERSION, arch: 'amd64',
    summary: 'system and service manager', },
  { name: 'systemd-sysv', version: SYSTEMD_GIT_VERSION, arch: 'amd64',
    summary: 'system and service manager - SysV links', },
  { name: 'radvd', version: '1:2.19-1ubuntu1', arch: 'amd64',
    summary: 'IPv6 Router Advertisement Daemon', units: ['radvd'], programFiles: ['/usr/sbin/radvd'] },
  { name: 'tar', version: '1.34+dfsg-1ubuntu0.1.22.04.2', arch: 'amd64',
    summary: 'GNU version of the tar archiving utility', },
  { name: 'tcpdump', version: '4.99.1-3build2', arch: 'amd64',
    summary: 'command-line network traffic analyzer', },
  { name: 'tcpreplay', version: '4.4.4-1', arch: 'amd64',
    summary: 'Tool to replay saved tcpdump files at arbitrary speeds', programFiles: ['/usr/bin/tcpreplay'] },
  { name: 'traceroute', version: '1:2.1.0-2', arch: 'amd64',
    summary: 'Traces the route taken by packets over an IPv4/IPv6 network', },
  { name: 'tree', version: '2.0.2-1', arch: 'amd64',
    summary: 'displays an indented directory tree, in color', },
  { name: 'ufw', version: '0.36.1-4ubuntu0.1', arch: 'all',
    summary: 'program for managing a Netfilter firewall', units: ['ufw'] },
  { name: 'unattended-upgrades', version: '2.8ubuntu1', arch: 'all',
    summary: 'automatic installation of security upgrades',
    files: UNATTENDED_UPGRADES_PACKAGE_FILES.map(([path]) => path) },
  { name: 'util-linux', version: '2.37.2-4ubuntu3', arch: 'amd64',
    summary: 'miscellaneous system utilities', },
  { name: 'vim', version: '2:8.2.3995-1ubuntu2', arch: 'amd64',
    summary: 'Vi IMproved - enhanced vi editor', },
  { name: 'vim-tiny', version: '2:8.2.3995-1ubuntu2', arch: 'amd64',
    summary: 'Vi IMproved - enhanced vi editor - compact version', },
  { name: 'vsftpd', version: '3.0.5-0ubuntu1', arch: 'amd64',
    summary: 'lightweight, efficient FTP server written for security', units: ['vsftpd'],
    files: ['/etc/vsftpd.conf'] },
  { name: 'wget', version: '1.21.2-2ubuntu1', arch: 'amd64',
    summary: 'retrieves files from the web', },
  { name: 'dstat', version: '0.7.4-6.1', arch: 'all',
    summary: 'versatile resource statistics tool', },
  { name: 'file', version: '1:5.41-3', arch: 'amd64',
    summary: 'Recognize the type of data in a file using "magic" numbers', },
  { name: 'htop', version: '3.0.5-7build2', arch: 'amd64',
    summary: 'interactive processes viewer', },
  { name: 'mailutils', version: '1:3.14-1', arch: 'amd64',
    summary: 'GNU mailutils utilities for handling mail', },
  { name: 'man-db', version: '2.10.2-1', arch: 'amd64',
    summary: 'tools for reading manual pages', },
  { name: 'finger', version: '0.17-17', arch: 'amd64',
    summary: 'user information lookup program', },
  { name: 'libc-bin', version: '2.35-0ubuntu3', arch: 'amd64',
    summary: 'GNU C Library: Binaries', },
  { name: 'nfs-common', version: '1:2.6.1-1ubuntu1', arch: 'amd64',
    summary: 'NFS support files common to client and server', },
  { name: 'nfs-kernel-server', version: '1:2.6.1-1ubuntu1', arch: 'amd64',
    summary: 'support for NFS kernel server', },
  { name: 'ncurses-bin', version: '6.3-2', arch: 'amd64',
    summary: 'terminal-related programs and man pages', },
  { name: 'sysvinit-utils', version: '3.01-1ubuntu1', arch: 'amd64',
    summary: 'System-V-like utilities', },
  { name: 'unzip', version: '6.0-26ubuntu3', arch: 'amd64',
    summary: 'De-archiver for .zip files', },
  { name: 'zip', version: '3.0-12build2', arch: 'amd64',
    summary: 'Archiver for .zip files', },
];

/**
 * `installed` n'est pas stocké : il est LU sur la machine. Un paquet est
 * présent quand cette image livre au moins une des commandes qu'il
 * fournit — c'est-à-dire quand quelque chose répond derrière son nom.
 * Deux écritures d'un même fait finiraient par se contredire, et c'est
 * exactement le défaut que cette table a déjà fermé une fois entre
 * `apt`, `dpkg` et `apt-cache`.
 */
export function packageIsInstalled(entry: PackageEntry): boolean {
  return packageProvides(entry.name).length > 0;
}

/** Les commandes que ce paquet livre, LUES sur les commandes elles-mêmes. */
export function packageProvides(name: string): string[] {
  return commandsOfPackage(name);
}

export type InstalledPackage = PackageEntry & { readonly installed: boolean };

export const PACKAGE_DB: readonly InstalledPackage[] = CATALOGUE.map((p) => ({
  ...p,
  get installed(): boolean { return packageIsInstalled(p); },
}));

/** `apt-cache search` : le motif est cherché dans le nom **et** le résumé. */
export function searchPackages(pattern: string): InstalledPackage[] {
  let rx: RegExp;
  try { rx = new RegExp(pattern, 'i'); } catch { return []; }
  return PACKAGE_DB.filter((p) => rx.test(p.name) || rx.test(p.summary));
}

export function findPackage(name: string): InstalledPackage | undefined {
  return PACKAGE_DB.find((p) => p.name === name);
}
