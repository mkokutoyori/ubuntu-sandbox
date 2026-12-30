interface SystemAccount {
  readonly name: string;
  readonly gecos?: string;
  readonly home: string;
  readonly shell?: string;
  readonly ownGroup?: boolean;
}

export interface PackageAccounts {
  readonly groups?: readonly string[];
  readonly account: SystemAccount;
  readonly memberOf?: readonly string[];
}

const NOLOGIN = '/usr/sbin/nologin';
const FIRST_SYSTEM_ID = 100;
const NOGROUP_GID = 65534;
export const ADM_GID = 4;

export const SERVER_IMAGE_PASSWD = [
  'systemd-network:x:100:102:systemd Network Management,,,:/run/systemd:/usr/sbin/nologin',
  'systemd-resolve:x:101:103:systemd Resolver,,,:/run/systemd:/usr/sbin/nologin',
  'messagebus:x:102:105::/nonexistent:/usr/sbin/nologin',
  'systemd-timesync:x:103:106:systemd Time Synchronization,,,:/run/systemd:/usr/sbin/nologin',
  'syslog:x:104:111::/home/syslog:/usr/sbin/nologin',
  '_apt:x:105:65534::/nonexistent:/usr/sbin/nologin',
  'tss:x:106:112:TPM software stack,,,:/var/lib/tpm:/bin/false',
  'uuidd:x:107:113::/run/uuidd:/usr/sbin/nologin',
  'tcpdump:x:108:114::/nonexistent:/usr/sbin/nologin',
  'sshd:x:109:65534::/run/sshd:/usr/sbin/nologin',
  'pollinate:x:110:1::/var/cache/pollinate:/bin/false',
  'landscape:x:111:116::/var/lib/landscape:/usr/sbin/nologin',
  'fwupd-refresh:x:999:999:Firmware update daemon:/var/lib/fwupd:/usr/sbin/nologin',
].join('\n');

export const SERVER_IMAGE_GROUP = [
  'systemd-journal:x:101:', 'systemd-network:x:102:', 'systemd-resolve:x:103:', 'crontab:x:104:', 'messagebus:x:105:',
  'systemd-timesync:x:106:', 'input:x:107:', 'sgx:x:108:', 'kvm:x:109:', 'render:x:110:', 'syslog:x:111:', 'tss:x:112:',
  'uuidd:x:113:', 'tcpdump:x:114:', '_ssh:x:115:', 'landscape:x:116:', 'fwupd-refresh:x:999:', 'admin:x:117:',
  'netdev:x:118:', 'lxd:x:119:',
].join('\n');

export const SERVER_IMAGE_MEMBERSHIPS: ReadonlyArray<{ readonly user: string; readonly group: string }> = [{ user: 'syslog', group: 'adm' }];

export const ACCOUNTS_OF_PACKAGE: Readonly<Record<string, PackageAccounts>> = {
  chrony: { account: { name: '_chrony', gecos: 'Chrony daemon,,,', home: '/var/lib/chrony', ownGroup: true } },
  dnsmasq: { account: { name: 'dnsmasq', gecos: 'dnsmasq,,,', home: '/var/lib/misc' } },
  freeradius: { account: { name: 'freerad', home: '/etc/freeradius', ownGroup: true }, memberOf: ['shadow'] },
  'isc-dhcp-server': { account: { name: 'dhcpd', home: '/var/run', ownGroup: true } },
  lldpd: { account: { name: '_lldpd', home: '/run/lldpd', ownGroup: true } },
  rpcbind: { account: { name: '_rpc', home: '/run/rpcbind' } },
  'nfs-common': { account: { name: 'statd', home: '/var/lib/nfs' } },
  postfix: { groups: ['postfix', 'postdrop'], account: { name: 'postfix', home: '/var/spool/postfix' } },
  snmpd: { account: { name: 'Debian-snmp', home: '/var/lib/snmp', shell: '/bin/false', ownGroup: true } },
  'mysql-server-8.0': { account: { name: 'mysql', gecos: 'MySQL Server', home: '/nonexistent', shell: '/bin/false', ownGroup: true } },
  'postgresql-common': { account: { name: 'postgres', gecos: 'PostgreSQL administrator', home: '/var/lib/postgresql', shell: '/bin/bash', ownGroup: true } },
  bind9: { account: { name: 'bind', home: '/var/cache/bind', ownGroup: true } },
};

const PREINSTALLED = ['chrony', 'dnsmasq', 'freeradius', 'isc-dhcp-server', 'lldpd', 'rpcbind', 'nfs-common', 'postfix', 'snmpd'] as const;

export interface SeededAccount {
  readonly username: string;
  readonly uid: number;
  readonly gid: number;
  readonly gecos: string;
  readonly home: string;
  readonly shell: string;
}

export interface AccountSeed {
  readonly accounts: readonly SeededAccount[];
  readonly groups: ReadonlyArray<{ readonly name: string; readonly gid: number }>;
  readonly memberships: ReadonlyArray<{ readonly user: string; readonly group: string }>;
}

function computeServerSeed(): AccountSeed {
  const accounts: SeededAccount[] = SERVER_IMAGE_PASSWD.split('\n').map((line) => {
    const [username, , uid, gid, gecos, home, shell] = line.split(':');
    return { username, uid: Number(uid), gid: Number(gid), gecos, home, shell };
  });
  const groups = SERVER_IMAGE_GROUP.split('\n').map((line) => ({ name: line.split(':')[0], gid: Number(line.split(':')[2]) }));
  const memberships = [...SERVER_IMAGE_MEMBERSHIPS];
  const firstFree = (taken: readonly number[]): number => {
    let id = FIRST_SYSTEM_ID;
    while (taken.includes(id)) id++;
    return id;
  };
  const addGroup = (name: string): number => {
    const gid = firstFree([FIRST_SYSTEM_ID, ...groups.map((group) => group.gid)]);
    groups.push({ name, gid });
    return gid;
  };
  for (const name of PREINSTALLED) {
    const { account, groups: extra, memberOf } = ACCOUNTS_OF_PACKAGE[name];
    for (const group of extra ?? []) addGroup(group);
    const gid = groups.find((group) => group.name === account.name)?.gid ?? (account.ownGroup ? addGroup(account.name) : NOGROUP_GID);
    accounts.push({
      username: account.name, uid: firstFree(accounts.map((known) => known.uid)), gid, gecos: account.gecos ?? '', home: account.home, shell: account.shell ?? NOLOGIN,
    });
    for (const group of memberOf ?? []) memberships.push({ user: account.name, group });
  }
  return { accounts, groups, memberships };
}

export const SERVER_ACCOUNT_SEED: AccountSeed = computeServerSeed();

export function adduserArgumentsOf({ account }: PackageAccounts): string[] {
  return [
    '--system', '--quiet', '--no-create-home', '--home', account.home, '--shell', account.shell ?? NOLOGIN,
    ...(account.gecos === undefined ? [] : ['--gecos', account.gecos.replace(/,+$/, '')]),
    ...(account.ownGroup ? ['--group'] : []), account.name,
  ];
}
