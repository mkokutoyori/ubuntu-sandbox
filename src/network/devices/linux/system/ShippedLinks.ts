const UBUNTU_BINARY_LINKS: Readonly<Record<string, string>> = {
  '/usr/bin/awk': '/etc/alternatives/awk', '/usr/bin/nc': '/etc/alternatives/nc', '/usr/bin/telnet': '/etc/alternatives/telnet',
  '/usr/bin/vi': '/etc/alternatives/vi', '/usr/bin/vim': '/etc/alternatives/vim', '/usr/bin/which': '/etc/alternatives/which',
  '/usr/bin/dnsdomainname': 'hostname', '/usr/bin/domainname': 'hostname', '/usr/bin/nisdomainname': 'hostname', '/usr/bin/ypdomainname': 'hostname',
  '/usr/bin/lastb': 'last', '/usr/bin/pidof': '/sbin/killall5', '/usr/bin/ping6': 'ping', '/usr/bin/pkill': 'pgrep', '/usr/bin/reset': 'tset',
  '/usr/bin/rnano': 'nano', '/usr/bin/sh': 'dash', '/usr/bin/strings': 'x86_64-linux-gnu-strings', '/usr/sbin/addgroup': 'adduser',
  '/usr/sbin/ip': '/bin/ip', '/usr/sbin/halt': '/bin/systemctl', '/usr/sbin/poweroff': '/bin/systemctl', '/usr/sbin/reboot': '/bin/systemctl',
  '/usr/sbin/runlevel': '/bin/systemctl', '/usr/sbin/shutdown': '/bin/systemctl', '/usr/sbin/iptables': '/etc/alternatives/iptables',
  '/usr/sbin/iptables-restore': '/etc/alternatives/iptables-restore', '/usr/sbin/iptables-save': '/etc/alternatives/iptables-save',
  '/usr/sbin/ip6tables': '/etc/alternatives/ip6tables', '/usr/sbin/ip6tables-restore': '/etc/alternatives/ip6tables-restore',
  '/usr/sbin/ip6tables-save': '/etc/alternatives/ip6tables-save', '/usr/sbin/lsmod': '/bin/kmod', '/usr/sbin/modinfo': '/bin/kmod',
  '/usr/sbin/modprobe': '/bin/kmod', '/usr/sbin/lvdisplay': 'lvm', '/usr/sbin/pvdisplay': 'lvm', '/usr/sbin/vgdisplay': 'lvm',
  '/usr/sbin/mkfs.ext4': 'mke2fs', '/usr/sbin/netplan': '../share/netplan/netplan.script',
};

const ALTERNATIVES: Readonly<Record<string, string>> = {
  '/etc/alternatives/awk': '/usr/bin/gawk', '/etc/alternatives/nc': '/bin/nc.openbsd', '/etc/alternatives/telnet': '/usr/bin/telnet.netkit',
  '/etc/alternatives/vi': '/usr/bin/vim.basic', '/etc/alternatives/vim': '/usr/bin/vim.basic', '/etc/alternatives/which': '/usr/bin/which.debianutils',
  '/etc/alternatives/iptables': '/usr/sbin/iptables-nft', '/etc/alternatives/iptables-restore': '/usr/sbin/iptables-nft-restore',
  '/etc/alternatives/iptables-save': '/usr/sbin/iptables-nft-save', '/etc/alternatives/ip6tables': '/usr/sbin/ip6tables-nft',
  '/etc/alternatives/ip6tables-restore': '/usr/sbin/ip6tables-nft-restore', '/etc/alternatives/ip6tables-save': '/usr/sbin/ip6tables-nft-save',
};

const PROGRAM_BEHIND: Readonly<Record<string, string>> = {
  '/usr/bin/sh': '/usr/bin/dash', '/usr/bin/pidof': '/usr/sbin/killall5', '/usr/bin/pkill': '/usr/bin/pgrep', '/usr/bin/reset': '/usr/bin/tset',
  '/usr/bin/rnano': '/usr/bin/nano', '/usr/bin/strings': '/usr/bin/x86_64-linux-gnu-strings', '/usr/bin/lastb': '/usr/bin/last',
  '/usr/bin/ping6': '/usr/bin/ping', '/usr/sbin/addgroup': '/usr/sbin/adduser', '/usr/sbin/ip': '/usr/bin/ip', '/usr/sbin/mkfs.ext4': '/usr/sbin/mke2fs',
  '/usr/sbin/netplan': '/usr/share/netplan/netplan.script',
};
const PROGRAM_OF_TARGET: Readonly<Record<string, string>> = {
  hostname: '/usr/bin/hostname', '/bin/systemctl': '/usr/bin/systemctl', '/bin/kmod': '/usr/bin/kmod', lvm: '/usr/sbin/lvm',
};

export interface ShippedLink {
  readonly target: string;
  readonly alternative: { readonly path: string; readonly target: string } | null;
  readonly program: string;
  readonly multiCall: boolean;
}

export function shippedLinkAt(path: string): ShippedLink | null {
  const target = UBUNTU_BINARY_LINKS[path];
  if (target === undefined) return null;
  const chosen = ALTERNATIVES[target];
  if (chosen !== undefined) return { target, alternative: { path: target, target: chosen }, program: chosen.replace(/^\/bin\//, '/usr/bin/'), multiCall: false };
  const behind = PROGRAM_BEHIND[path];
  return { target, alternative: null, program: behind ?? PROGRAM_OF_TARGET[target], multiCall: behind === undefined };
}
