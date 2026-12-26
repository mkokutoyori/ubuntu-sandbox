import { chosenByDefault } from '../alternatives/PackagedAlternatives';

export const VIM_PROGRAM = '/usr/bin/vim.basic';

const UBUNTU_BINARY_LINKS: Readonly<Record<string, string>> = {
  '/usr/bin/awk': '/etc/alternatives/awk', '/usr/bin/nawk': '/etc/alternatives/nawk', '/usr/bin/nc': '/etc/alternatives/nc', '/usr/bin/telnet': '/etc/alternatives/telnet',
  '/usr/bin/vi': '/etc/alternatives/vi', '/usr/bin/vim': '/etc/alternatives/vim', '/usr/bin/which': '/etc/alternatives/which',
  '/usr/bin/dnsdomainname': 'hostname', '/usr/bin/domainname': 'hostname', '/usr/bin/nisdomainname': 'hostname', '/usr/bin/ypdomainname': 'hostname',
  '/usr/bin/pro': 'ubuntu-advantage', '/usr/bin/ua': 'ubuntu-advantage', '/usr/bin/lastb': 'last', '/usr/bin/pidof': '/sbin/killall5', '/usr/bin/ping6': 'ping', '/usr/bin/pkill': 'pgrep', '/usr/bin/reset': 'tset',
  '/usr/bin/rnano': 'nano', '/usr/bin/sh': 'dash', '/usr/bin/strings': 'x86_64-linux-gnu-strings', '/usr/sbin/addgroup': 'adduser',
  '/usr/sbin/ip': '/bin/ip', '/usr/sbin/halt': '/bin/systemctl', '/usr/sbin/poweroff': '/bin/systemctl', '/usr/sbin/reboot': '/bin/systemctl',
  '/usr/sbin/runlevel': '/bin/systemctl', '/usr/sbin/shutdown': '/bin/systemctl', '/usr/sbin/iptables': '/etc/alternatives/iptables',
  '/usr/sbin/iptables-restore': '/etc/alternatives/iptables-restore', '/usr/sbin/iptables-save': '/etc/alternatives/iptables-save',
  '/usr/sbin/ip6tables': '/etc/alternatives/ip6tables', '/usr/sbin/ip6tables-restore': '/etc/alternatives/ip6tables-restore',
  '/usr/sbin/ip6tables-save': '/etc/alternatives/ip6tables-save', '/usr/sbin/lsmod': '/bin/kmod', '/usr/sbin/modinfo': '/bin/kmod',
  '/usr/sbin/modprobe': '/bin/kmod', '/usr/sbin/rmmod': '/bin/kmod', '/usr/sbin/insmod': '/bin/kmod', '/usr/sbin/lvdisplay': 'lvm', '/usr/sbin/pvdisplay': 'lvm', '/usr/sbin/vgdisplay': 'lvm',
  '/usr/sbin/mkfs.ext4': 'mke2fs', '/usr/sbin/netplan': '../share/netplan/netplan.script',
  '/usr/bin/apropos': 'whatis', '/usr/bin/atq': 'at', '/usr/bin/atrm': 'at', '/usr/bin/cal': 'ncal', '/usr/bin/mailq': '../sbin/sendmail', '/usr/bin/newaliases': '../sbin/sendmail',
  '/usr/bin/sg': 'newgrp', '/usr/bin/snmpinform': 'snmptrap', '/usr/sbin/a2dismod': 'a2enmod', '/usr/sbin/a2dissite': 'a2enmod', '/usr/sbin/a2ensite': 'a2enmod',
  '/usr/sbin/apachectl': 'apache2ctl', '/usr/sbin/apparmor_status': 'aa-status', '/usr/sbin/cpgr': 'cppw', '/usr/sbin/e2label': 'tune2fs', '/usr/sbin/fsck.ext2': 'e2fsck', '/usr/sbin/fsck.ext3': 'e2fsck', '/usr/sbin/fsck.ext4': 'e2fsck', '/usr/sbin/ifdown': 'ifup', '/usr/sbin/vigr': 'vipw',
  '/usr/lib/sendmail': '../sbin/sendmail',
  '/usr/sbin/iptables-nft': 'xtables-nft-multi', '/usr/sbin/iptables-nft-restore': 'xtables-nft-multi', '/usr/sbin/iptables-nft-save': 'xtables-nft-multi',
  '/usr/sbin/ip6tables-nft': 'xtables-nft-multi', '/usr/sbin/ip6tables-nft-restore': 'xtables-nft-multi', '/usr/sbin/ip6tables-nft-save': 'xtables-nft-multi',
};

const fileBehind = (link: string, target: string): string => {
  if (target.startsWith('/')) return target.replace(/^\/(s?bin)\//, '/usr/$1/');
  const parts = link.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
};

export interface ShippedLink {
  readonly target: string;
  readonly alternative: { readonly path: string; readonly target: string } | null;
  readonly next: string;
  readonly program: string;
}

export function shippedLinkAt(path: string): ShippedLink | null {
  const target = UBUNTU_BINARY_LINKS[path];
  if (target === undefined) return null;
  const chosen = chosenByDefault(target);
  const next = fileBehind(path, chosen ?? target);
  return { target, alternative: chosen === undefined ? null : { path: target, target: chosen }, next, program: shippedLinkAt(next)?.program ?? next };
}
