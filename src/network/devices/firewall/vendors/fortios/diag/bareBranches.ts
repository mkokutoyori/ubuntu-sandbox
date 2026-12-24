import { FortiMessages } from '../FortiMessages';

const SILENT: readonly string[] = [
  'sys session', 'sys ha', 'sys ntp', 'sys link-monitor', 'sys sdwan',
  'firewall iprope', 'firewall auth', 'vpn ike gateway',
  'debug flow', 'debug application', 'hardware sysinfo', 'hardware deviceinfo',
];

const NO_ATTRIBUTE: readonly string[] = [
  'sys', 'ip route', 'firewall', 'vpn ike', 'vpn tunnel', 'debug', 'hardware',
  'ip arp', 'netlink interface', 'test application',
  'autoupdate', 'lldprx', 'log', 'sniffer', 'user',
];

export function bareDiagnoseBranch(words: readonly string[]): string | undefined {
  const key = words.map((word) => (word === 'system' ? 'sys' : word)).join(' ');
  if (SILENT.includes(key)) return '';
  if (NO_ATTRIBUTE.includes(key)) return FortiMessages.noAttributeInput();
  return undefined;
}
