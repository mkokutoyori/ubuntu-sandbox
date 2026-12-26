import { parseAlternativesArguments, rootedDefaults } from './AlternativesArguments';
import type { LinkGroup } from './LinkGroup';

const MANUALS = '/usr/share/man';

const manualSlave = (name: string, page: string, section = '1'): string[] => [
  '--slave', `${MANUALS}/man${section}/${name}.${section}.gz`, `${name}.${section}.gz`, `${MANUALS}/man${section}/${page}.${section}.gz`,
];

function vimVariant(variant: 'basic' | 'tiny', priority: number): string[][] {
  const program = `/usr/bin/vim.${variant}`;
  const plain = [...(variant === 'tiny' ? [] : ['vim', 'vimdiff', 'rvim']), 'rview'];
  return [
    ...plain.map((name) => [`/usr/bin/${name}`, name, program, String(priority)]),
    ...['vi', 'view', 'ex', 'editor'].map((name) => [`/usr/bin/${name}`, name, program, String(priority), ...manualSlave(name, 'vim')]),
  ];
}

function nftVariant(family: string): string[] {
  const slave = (suffix: string): string[] => ['--slave', `/usr/sbin/${family}-${suffix}`, `${family}-${suffix}`, `/usr/sbin/${family}-nft-${suffix}`];
  return [`/usr/sbin/${family}`, family, `/usr/sbin/${family}-nft`, '20', ...slave('restore'), ...slave('save')];
}

export const PACKAGED_ALTERNATIVES: Readonly<Record<string, readonly (readonly string[])[]>> = {
  gawk: [['/usr/bin/awk', 'awk', '/usr/bin/gawk', '10',
    ...manualSlave('awk', 'gawk'), '--slave', '/usr/bin/nawk', 'nawk', '/usr/bin/gawk', ...manualSlave('nawk', 'gawk')]],
  debianutils: [['/usr/bin/which', 'which', '/usr/bin/which.debianutils', '0', ...manualSlave('which', 'which.debianutils')]],
  'netcat-openbsd': [['/bin/nc', 'nc', '/bin/nc.openbsd', '50',
    '--slave', '/bin/netcat', 'netcat', '/bin/nc.openbsd', ...manualSlave('nc', 'nc_openbsd'), ...manualSlave('netcat', 'nc_openbsd')]],
  ncat: [['/bin/nc', 'nc', '/usr/bin/ncat', '40',
    '--slave', '/bin/netcat', 'netcat', '/usr/bin/ncat', ...manualSlave('nc', 'ncat'), ...manualSlave('netcat', 'ncat')]],
  'inetutils-telnet': [['/usr/bin/telnet', 'telnet', '/usr/bin/telnet.netkit', '100', ...manualSlave('telnet', 'telnet.netkit')]],
  'util-linux': [['/usr/bin/pager', 'pager', '/bin/more', '50', ...manualSlave('pager', 'more')]],
  'mysql-server-8.0': [['/etc/mysql/my.cnf', 'my.cnf', '/etc/mysql/mysql.cnf', '200']],
  less: [['/usr/bin/pager', 'pager', '/usr/bin/less', '77', ...manualSlave('pager', 'less')]],
  'vim-tiny': vimVariant('tiny', 15),
  vim: vimVariant('basic', 30),
  nano: [['/usr/bin/editor', 'editor', '/bin/nano', '40', ...manualSlave('editor', 'nano')],
    ['/usr/bin/pico', 'pico', '/bin/nano', '10', ...manualSlave('pico', 'nano')]],
  iptables: [nftVariant('iptables'), nftVariant('ip6tables')],
  'openssh-client': [
    ['/usr/bin/rsh', 'rsh', '/usr/bin/ssh', '20', ...manualSlave('rsh', 'ssh')],
    ['/usr/bin/rlogin', 'rlogin', '/usr/bin/slogin', '20', ...manualSlave('rlogin', 'slogin')],
    ['/usr/bin/rcp', 'rcp', '/usr/bin/scp', '20', ...manualSlave('rcp', 'scp')],
  ],
};

export function imageLinkGroups(isInstalled: (packageName: string) => boolean): LinkGroup[] {
  const groups = new Map<string, LinkGroup>();
  for (const [packageName, registrations] of Object.entries(PACKAGED_ALTERNATIVES)) {
    if (!isInstalled(packageName)) continue;
    for (const registration of registrations) {
      const { installed, choice } = parseAlternativesArguments(['--install', ...registration], rootedDefaults(''));
      if (installed === null || choice === null) continue;
      const group = groups.get(installed.name) ?? installed;
      groups.set(installed.name, group);
      for (const { name, link } of installed.slaves) group.addSlave(name, link);
      group.addChoice(choice);
    }
  }
  return [...groups.values()];
}

let imageChoices: ReadonlyMap<string, string> | null = null;

export function chosenByDefault(alternativePath: string): string | undefined {
  imageChoices ??= new Map(imageLinkGroups(() => true).flatMap((group) => {
    const best = group.best(null);
    return best === undefined ? [] : [[group.name, best.file] as const, ...best.slaves];
  }).map(([name, file]) => [`/etc/alternatives/${name}`, file]));
  return imageChoices.get(alternativePath);
}

const MANAGED_LINKS: ReadonlySet<string> = new Set(Object.values(PACKAGED_ALTERNATIVES).flat().map(([link]) => link.replace(/^\/bin\//, '/usr/bin/')));

export const isManagedLink = (path: string): boolean => MANAGED_LINKS.has(path);
