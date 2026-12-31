import type { CommandSpec } from '../../CommandTable';
import type { EnumValue } from '../../ArgumentTypes';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaConfigurationHost {
  showConfiguration(which: 'running' | 'startup' | 'running-in-clear', section: readonly string[]): string;
  writeMemory(): string;
  writeErase(): string;
  mergeStartup(): string;
  reload(): string;
  clearConfigure(section: readonly string[]): string;
}

const words = (text: string | undefined): readonly string[] => (text ?? '').trim().split(/\s+/).filter(Boolean);

export const ASA_CONFIGURATION_SECTIONS: readonly EnumValue[] = Object.freeze([
  { keyword: 'aaa', description: 'Show aaa configuration information' },
  { keyword: 'aaa-server', description: 'Show AAA server configuration' },
  { keyword: 'access-group', description: 'Show access group information' },
  { keyword: 'access-list', description: 'Show access control elements' },
  { keyword: 'arp', description: 'Show static ARP entries' },
  { keyword: 'banner', description: 'Show login/session banners' },
  { keyword: 'clock', description: 'Show time zone and summer time configuration' },
  { keyword: 'crypto', description: 'Show IPsec and IKE configuration' },
  { keyword: 'ddns', description: 'Show dynamic DNS update methods' },
  { keyword: 'dhcpd', description: 'Show DHCP server configuration' },
  { keyword: 'dhcprelay', description: 'Show DHCP relay configuration' },
  { keyword: 'dns', description: 'Show DNS configuration' },
  { keyword: 'event', description: 'Show event manager configuration' },
  { keyword: 'failover', description: 'Show failover configuration' },
  { keyword: 'flow-export', description: 'Show NetFlow export configuration' },
  { keyword: 'group-policy', description: 'Show group policy configuration' },
  { keyword: 'hostname', description: 'Show system hostname' },
  { keyword: 'ipv6', description: 'Show IPv6 configuration' },
  { keyword: 'fragment', description: 'Show IP fragment configuration' },
  { keyword: 'ip', description: 'Show unicast RPF configuration' },
  { keyword: 'service', description: 'Show service configuration' },
  { keyword: 'interface', description: 'Show interface configuration' },
  { keyword: 'ftp', description: 'Show FTP client configuration' },
  { keyword: 'logging', description: 'Show logging configuration' },
  { keyword: 'smtp-server', description: 'Show SMTP server configuration' },
  { keyword: 'tftp-server', description: 'Show TFTP server configuration' },
  { keyword: 'monitor-interface', description: 'Show monitored interface configuration' },
  { keyword: 'mtu', description: 'Show MTU configuration' },
  { keyword: 'name', description: 'Show name to IP address mappings' },
  { keyword: 'nat', description: 'Show NAT configuration' },
  { keyword: 'ntp', description: 'Show NTP configuration' },
  { keyword: 'object', description: 'Show objects' },
  { keyword: 'object-group', description: 'Show object groups' },
  { keyword: 'privilege', description: 'Show command privilege levels' },
  { keyword: 'prompt', description: 'Show session prompt configuration' },
  { keyword: 'prefix-list', description: 'Show prefix list configuration' },
  { keyword: 'route-map', description: 'Show route-map configuration' },
  { keyword: 'route', description: 'Show static routes' },
  { keyword: 'router', description: 'Show router configuration' },
  { keyword: 'same-security-traffic', description: 'Show same-security-traffic configuration' },
  { keyword: 'sla', description: 'Show SLA monitor configuration' },
  { keyword: 'snmp-server', description: 'Show SNMP configuration' },
  { keyword: 'ssh', description: 'Show ssh configuration' },
  { keyword: 'sysopt', description: 'Show sysopt configuration' },
  { keyword: 'telnet', description: 'Show telnet configuration' },
  { keyword: 'threat-detection', description: 'Show threat detection configuration' },
  { keyword: 'multicast-routing', description: 'Show multicast routing configuration' },
  { keyword: 'pim', description: 'Show PIM configuration' },
  { keyword: 'mroute', description: 'Show static multicast route configuration' },
  { keyword: 'time-range', description: 'Show time range entries' },
  { keyword: 'class-map', description: 'Show class-map information' },
  { keyword: 'policy-map', description: 'Show policy-map information' },
  { keyword: 'service-policy', description: 'Show service-policy configuration' },
  { keyword: 'timeout', description: 'Show timeout configuration' },
  { keyword: 'track', description: 'Show tracking configuration' },
  { keyword: 'tunnel-group', description: 'Show tunnel group configuration' },
  { keyword: 'username', description: 'Show user information' },
]);

const CLEARABLE: readonly EnumValue[] = Object.freeze([
  { keyword: 'aaa', description: 'Clear AAA configuration' },
  { keyword: 'aaa-server', description: 'Clear AAA server configuration' },
  { keyword: 'access-group', description: 'Clear access group configuration' },
  { keyword: 'access-list', description: 'Clear access control elements' },
  { keyword: 'all', description: 'Clear all configuration' },
  { keyword: 'arp', description: 'Clear static ARP entries' },
  { keyword: 'banner', description: 'Clear login/session banners' },
  { keyword: 'clock', description: 'Clear time zone and summer time configuration' },
  { keyword: 'sla', description: 'Clear SLA monitor configuration' },
  { keyword: 'track', description: 'Clear tracking configuration' },
  { keyword: 'snmp-server', description: 'Clear SNMP configuration' },
  { keyword: 'ntp', description: 'Clear NTP configuration' },
  { keyword: 'crypto', description: 'Clear IPsec and IKE configuration' },
  { keyword: 'ddns', description: 'Clear dynamic DNS update methods' },
  { keyword: 'dhcpd', description: 'Clear DHCP server configuration' },
  { keyword: 'dhcprelay', description: 'Clear DHCP relay configuration' },
  { keyword: 'dns', description: 'Clear DNS configuration' },
  { keyword: 'event', description: 'Clear event manager configuration' },
  { keyword: 'failover', description: 'Clear failover configuration' },
  { keyword: 'flow-export', description: 'Clear NetFlow export configuration' },
  { keyword: 'group-policy', description: 'Clear group policy configuration' },
  { keyword: 'ipv6', description: 'Clear IPv6 configuration' },
  { keyword: 'fragment', description: 'Clear IP fragment configuration' },
  { keyword: 'ip', description: 'Clear unicast RPF configuration' },
  { keyword: 'service', description: 'Clear service configuration' },
  { keyword: 'interface', description: 'Clear interface configuration' },
  { keyword: 'ftp', description: 'Clear FTP client configuration' },
  { keyword: 'logging', description: 'Clear logging configuration' },
  { keyword: 'smtp-server', description: 'Clear SMTP server configuration' },
  { keyword: 'tftp-server', description: 'Clear TFTP server configuration' },
  { keyword: 'monitor-interface', description: 'Clear monitored interface configuration' },
  { keyword: 'mtu', description: 'Clear MTU configuration' },
  { keyword: 'name', description: 'Clear name to IP address mappings' },
  { keyword: 'nat', description: 'Clear NAT configuration' },
  { keyword: 'object', description: 'Clear objects' },
  { keyword: 'object-group', description: 'Clear object groups' },
  { keyword: 'privilege', description: 'Clear command privilege levels' },
  { keyword: 'prompt', description: 'Clear session prompt configuration' },
  { keyword: 'prefix-list', description: 'Clear prefix list configuration' },
  { keyword: 'route-map', description: 'Clear route-map configuration' },
  { keyword: 'route', description: 'Clear static routes' },
  { keyword: 'router', description: 'Clear router configuration' },
  { keyword: 'same-security-traffic', description: 'Clear same-security-traffic configuration' },
  { keyword: 'ssh', description: 'Clear ssh configuration' },
  { keyword: 'sysopt', description: 'Clear sysopt configuration' },
  { keyword: 'telnet', description: 'Clear telnet configuration' },
  { keyword: 'threat-detection', description: 'Clear threat detection configuration' },
  { keyword: 'multicast-routing', description: 'Clear multicast routing configuration' },
  { keyword: 'pim', description: 'Clear PIM configuration' },
  { keyword: 'mroute', description: 'Clear static multicast route configuration' },
  { keyword: 'time-range', description: 'Clear time range entries' },
  { keyword: 'class-map', description: 'Clear class map configuration' },
  { keyword: 'policy-map', description: 'Clear policy map configuration' },
  { keyword: 'service-policy', description: 'Clear service policy configuration' },
  { keyword: 'timeout', description: 'Reset the idle timeouts to their defaults' },
  { keyword: 'tunnel-group', description: 'Clear tunnel group configuration' },
  { keyword: 'username', description: 'Clear user information' },
]);

export function asaConfigurationFamily(host: () => AsaConfigurationHost): CommandSpec[] {
  const section = { name: 'section', type: 'REST', optional: true, description: 'Configuration section', alternatives: ASA_CONFIGURATION_SECTIONS, formsAreExhaustive: true, leadingOnly: true } as const;
  return [
    {
      id: 'show-running-config', path: ['show', 'running-config', section], description: 'Current operating configuration',
      modes: ASA_ENABLED_MODES, minPrivilege: 15, run: (_session, args) => host().showConfiguration('running', words(args.section)),
    },
    {
      id: 'show-startup-config', path: ['show', 'startup-config'], description: 'Contents of startup configuration',
      modes: ASA_ENABLED_MODES, minPrivilege: 15, run: () => host().showConfiguration('startup', []),
    },
    {
      id: 'more-running-config', path: ['more', 'system:running-config'], description: 'Current operating configuration, keys in clear text',
      modes: ASA_ENABLED_MODES, minPrivilege: 15, run: () => host().showConfiguration('running-in-clear', []),
    },
    {
      id: 'write-memory', path: ['write', 'memory'], description: 'Save active configuration to the flash',
      modes: ASA_ENABLED_MODES, minPrivilege: 15, run: () => host().writeMemory(),
    },
    {
      id: 'write-terminal', path: ['write', 'terminal'], description: 'Display the current active configuration',
      modes: ASA_ENABLED_MODES, minPrivilege: 15, run: () => host().showConfiguration('running', []),
    },
    {
      id: 'write-erase', path: ['write', 'erase'], description: 'Clear flash memory configuration',
      modes: ASA_ENABLED_MODES, minPrivilege: 15, run: () => host().writeErase(),
    },
    {
      id: 'reload', path: ['reload'], description: 'Halt and reload system',
      modes: ASA_ENABLED_MODES, minPrivilege: 15, run: () => host().reload(),
    },
    {
      id: 'clear-configure', path: ['clear', 'configure', { name: 'section', type: 'REST', description: 'Configuration to clear', alternatives: CLEARABLE, formsAreExhaustive: true, leadingOnly: true }],
      description: 'Clear the configuration of a command', modes: ['config'], minPrivilege: 15,
      run: (_session, args) => host().clearConfigure(words(args.section)),
    },
  ] as unknown as CommandSpec[];
}
