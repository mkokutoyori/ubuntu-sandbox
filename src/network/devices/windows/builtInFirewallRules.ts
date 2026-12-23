import { ANY, firewallRuleKey, type NetFirewallRuleEntry } from './netFirewallRule';

type BuiltInRule = Pick<NetFirewallRuleEntry, 'name' | 'displayName' | 'group' | 'protocol'> & Partial<NetFirewallRuleEntry>;

function builtIn(rule: BuiltInRule): NetFirewallRuleEntry {
  return {
    description: '', enabled: true, action: 'Allow', direction: 'Inbound', profile: ANY,
    localPort: ANY, remotePort: ANY, localAddress: ANY, remoteAddress: ANY, builtIn: true, ...rule,
  };
}

export const FILE_AND_PRINTER_SHARING_GROUP = 'File and Printer Sharing';

export const OPENSSH_SERVER_FIREWALL_RULE: NetFirewallRuleEntry = builtIn({
  name: 'OpenSSH-Server-In-TCP', displayName: 'OpenSSH Server (sshd)', group: '', protocol: 'TCP', localPort: '22',
});

const RULES: readonly BuiltInRule[] = [
  { name: 'CoreNet-DHCP-In', displayName: 'Core Networking - Dynamic Host Configuration Protocol (DHCP-In)', group: 'Core Networking', protocol: 'UDP', localPort: '68', remotePort: '67' },
  { name: 'CoreNet-DHCP-Out', displayName: 'Core Networking - Dynamic Host Configuration Protocol (DHCP-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'UDP', localPort: '68', remotePort: '67' },
  { name: 'CoreNet-DHCPV6-In', displayName: 'Core Networking - Dynamic Host Configuration Protocol for IPv6(DHCPV6-In)', group: 'Core Networking', protocol: 'UDP', localPort: '546', remotePort: '547' },
  { name: 'CoreNet-DHCPV6-Out', displayName: 'Core Networking - Dynamic Host Configuration Protocol for IPv6(DHCPV6-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'UDP', localPort: '546', remotePort: '547' },
  { name: 'CoreNet-DNS-Out-UDP', displayName: 'Core Networking - DNS (UDP-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'UDP', remotePort: '53' },
  { name: 'CoreNet-IGMP-In', displayName: 'Core Networking - Internet Group Management Protocol (IGMP-In)', group: 'Core Networking', protocol: 'IGMP' },
  { name: 'CoreNet-IGMP-Out', displayName: 'Core Networking - Internet Group Management Protocol (IGMP-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'IGMP' },
  { name: 'CoreNet-IPv6-In', displayName: 'Core Networking - IPv6 (IPv6-In)', group: 'Core Networking', protocol: 'IPv6' },
  { name: 'CoreNet-IPv6-Out', displayName: 'Core Networking - IPv6 (IPv6-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'IPv6' },
  { name: 'CoreNet-GP-NP-Out-TCP', displayName: 'Core Networking - Group Policy (NP-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'TCP', remotePort: '445', profile: 'Domain' },
  { name: 'CoreNet-ICMP4-DUFRAG-In', displayName: 'Core Networking - Destination Unreachable Fragmentation Needed (ICMPv4-In)', group: 'Core Networking', protocol: 'ICMPv4', icmpType: '3:4' },
  { name: 'CoreNet-ICMP6-DU-In', displayName: 'Core Networking - Destination Unreachable (ICMPv6-In)', group: 'Core Networking', protocol: 'ICMPv6', icmpType: '1' },
  { name: 'CoreNet-ICMP6-PTB-In', displayName: 'Core Networking - Packet Too Big (ICMPv6-In)', group: 'Core Networking', protocol: 'ICMPv6', icmpType: '2' },
  { name: 'CoreNet-ICMP6-PTB-Out', displayName: 'Core Networking - Packet Too Big (ICMPv6-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'ICMPv6', icmpType: '2' },
  { name: 'CoreNet-ICMP6-TE-In', displayName: 'Core Networking - Time Exceeded (ICMPv6-In)', group: 'Core Networking', protocol: 'ICMPv6', icmpType: '3' },
  { name: 'CoreNet-ICMP6-TE-Out', displayName: 'Core Networking - Time Exceeded (ICMPv6-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'ICMPv6', icmpType: '3' },
  { name: 'CoreNet-ICMP6-PP-In', displayName: 'Core Networking - Parameter Problem (ICMPv6-In)', group: 'Core Networking', protocol: 'ICMPv6', icmpType: '4' },
  { name: 'CoreNet-ICMP6-PP-Out', displayName: 'Core Networking - Parameter Problem (ICMPv6-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'ICMPv6', icmpType: '4' },
  { name: 'CoreNet-ICMP6-NDS-In', displayName: 'Core Networking - Neighbor Discovery Solicitation (ICMPv6-In)', group: 'Core Networking', protocol: 'ICMPv6', icmpType: '135' },
  { name: 'CoreNet-ICMP6-NDS-Out', displayName: 'Core Networking - Neighbor Discovery Solicitation (ICMPv6-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'ICMPv6', icmpType: '135' },
  { name: 'CoreNet-ICMP6-NDA-In', displayName: 'Core Networking - Neighbor Discovery Advertisement (ICMPv6-In)', group: 'Core Networking', protocol: 'ICMPv6', icmpType: '136' },
  { name: 'CoreNet-ICMP6-NDA-Out', displayName: 'Core Networking - Neighbor Discovery Advertisement (ICMPv6-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'ICMPv6', icmpType: '136' },
  { name: 'CoreNet-ICMP6-RA-In', displayName: 'Core Networking - Router Advertisement (ICMPv6-In)', group: 'Core Networking', protocol: 'ICMPv6', remoteAddress: 'fe80::/64', icmpType: '134' },
  { name: 'CoreNet-ICMP6-RA-Out', displayName: 'Core Networking - Router Advertisement (ICMPv6-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'ICMPv6', localAddress: 'fe80::/64', remoteAddress: 'LocalSubnet6,fe80::/64,ff02::1', icmpType: '134' },
  { name: 'CoreNet-ICMP6-RS-In', displayName: 'Core Networking - Router Solicitation (ICMPv6-In)', group: 'Core Networking', protocol: 'ICMPv6', icmpType: '133' },
  { name: 'CoreNet-ICMP6-RS-Out', displayName: 'Core Networking - Router Solicitation (ICMPv6-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'ICMPv6', remoteAddress: 'LocalSubnet6,fe80::/64,ff02::2', icmpType: '133' },
  { name: 'CoreNet-ICMP6-LQ-In', displayName: 'Core Networking - Multicast Listener Query (ICMPv6-In)', group: 'Core Networking', protocol: 'ICMPv6', remoteAddress: 'LocalSubnet6', icmpType: '130' },
  { name: 'CoreNet-ICMP6-LQ-Out', displayName: 'Core Networking - Multicast Listener Query (ICMPv6-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'ICMPv6', remoteAddress: 'LocalSubnet6', icmpType: '130' },
  { name: 'CoreNet-ICMP6-LR-In', displayName: 'Core Networking - Multicast Listener Report (ICMPv6-In)', group: 'Core Networking', protocol: 'ICMPv6', remoteAddress: 'LocalSubnet6', icmpType: '131' },
  { name: 'CoreNet-ICMP6-LR-Out', displayName: 'Core Networking - Multicast Listener Report (ICMPv6-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'ICMPv6', remoteAddress: 'LocalSubnet6', icmpType: '131' },
  { name: 'CoreNet-ICMP6-LR2-In', displayName: 'Core Networking - Multicast Listener Report v2 (ICMPv6-In)', group: 'Core Networking', protocol: 'ICMPv6', remoteAddress: 'LocalSubnet6', icmpType: '143' },
  { name: 'CoreNet-ICMP6-LR2-Out', displayName: 'Core Networking - Multicast Listener Report v2 (ICMPv6-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'ICMPv6', remoteAddress: 'LocalSubnet6', icmpType: '143' },
  { name: 'CoreNet-ICMP6-LD-In', displayName: 'Core Networking - Multicast Listener Done (ICMPv6-In)', group: 'Core Networking', protocol: 'ICMPv6', remoteAddress: 'LocalSubnet6', icmpType: '132' },
  { name: 'CoreNet-ICMP6-LD-Out', displayName: 'Core Networking - Multicast Listener Done (ICMPv6-Out)', group: 'Core Networking', direction: 'Outbound', protocol: 'ICMPv6', remoteAddress: 'LocalSubnet6', icmpType: '132' },
  { name: 'FPS-SMB-In-TCP', displayName: 'File and Printer Sharing (SMB-In)', group: 'File and Printer Sharing', enabled: false, protocol: 'TCP', localPort: '445' },
  { name: 'FPS-SMB-Out-TCP', displayName: 'File and Printer Sharing (SMB-Out)', group: 'File and Printer Sharing', enabled: false, direction: 'Outbound', protocol: 'TCP', remotePort: '445' },
  { name: 'FPS-NB_Session-In-TCP', displayName: 'File and Printer Sharing (NB-Session-In)', group: 'File and Printer Sharing', enabled: false, protocol: 'TCP', localPort: '139' },
  { name: 'FPS-NB_Session-Out-TCP', displayName: 'File and Printer Sharing (NB-Session-Out)', group: 'File and Printer Sharing', enabled: false, direction: 'Outbound', protocol: 'TCP', remotePort: '139' },
  { name: 'FPS-NB_Name-In-UDP', displayName: 'File and Printer Sharing (NB-Name-In)', group: 'File and Printer Sharing', enabled: false, protocol: 'UDP', localPort: '137' },
  { name: 'FPS-NB_Name-Out-UDP', displayName: 'File and Printer Sharing (NB-Name-Out)', group: 'File and Printer Sharing', enabled: false, direction: 'Outbound', protocol: 'UDP', remotePort: '137' },
  { name: 'FPS-NB_Datagram-In-UDP', displayName: 'File and Printer Sharing (NB-Datagram-In)', group: 'File and Printer Sharing', enabled: false, protocol: 'UDP', localPort: '138' },
  { name: 'FPS-NB_Datagram-Out-UDP', displayName: 'File and Printer Sharing (NB-Datagram-Out)', group: 'File and Printer Sharing', enabled: false, direction: 'Outbound', protocol: 'UDP', remotePort: '138' },
  { name: 'FPS-LLMNR-In-UDP', displayName: 'File and Printer Sharing (LLMNR-UDP-In)', group: 'File and Printer Sharing', enabled: false, protocol: 'UDP', localPort: '5355', remoteAddress: 'LocalSubnet' },
  { name: 'FPS-LLMNR-Out-UDP', displayName: 'File and Printer Sharing (LLMNR-UDP-Out)', group: 'File and Printer Sharing', enabled: false, direction: 'Outbound', protocol: 'UDP', remotePort: '5355', remoteAddress: 'LocalSubnet' },
  { name: 'FPS-ICMP4-ERQ-In', displayName: 'File and Printer Sharing (Echo Request - ICMPv4-In)', group: 'File and Printer Sharing', enabled: false, protocol: 'ICMPv4', icmpType: '8' },
  { name: 'FPS-ICMP4-ERQ-Out', displayName: 'File and Printer Sharing (Echo Request - ICMPv4-Out)', group: 'File and Printer Sharing', enabled: false, direction: 'Outbound', protocol: 'ICMPv4', icmpType: '8' },
  { name: 'FPS-ICMP6-ERQ-In', displayName: 'File and Printer Sharing (Echo Request - ICMPv6-In)', group: 'File and Printer Sharing', enabled: false, protocol: 'ICMPv6', icmpType: '128' },
  { name: 'FPS-ICMP6-ERQ-Out', displayName: 'File and Printer Sharing (Echo Request - ICMPv6-Out)', group: 'File and Printer Sharing', enabled: false, direction: 'Outbound', protocol: 'ICMPv6', icmpType: '128' },
  { name: 'RemoteDesktop-UserMode-In-TCP', displayName: 'Remote Desktop - User Mode (TCP-In)', group: 'Remote Desktop', enabled: false, protocol: 'TCP', localPort: '3389' },
  { name: 'RemoteDesktop-UserMode-In-UDP', displayName: 'Remote Desktop - User Mode (UDP-In)', group: 'Remote Desktop', enabled: false, protocol: 'UDP', localPort: '3389' },
  { name: 'WINRM-HTTP-In-TCP', displayName: 'Windows Remote Management (HTTP-In)', group: 'Windows Remote Management', enabled: false, profile: 'Domain, Private', protocol: 'TCP', localPort: '5985' },
  { name: 'WINRM-HTTP-In-TCP-PUBLIC', displayName: 'Windows Remote Management (HTTP-In)', group: 'Windows Remote Management', enabled: false, protocol: 'TCP', localPort: '5985', remoteAddress: 'LocalSubnet', profile: 'Public' },
];

export const BUILT_IN_FIREWALL_RULES: readonly NetFirewallRuleEntry[] = [OPENSSH_SERVER_FIREWALL_RULE, ...RULES.map(builtIn)];

export function seedBuiltInFirewallRules(store: Map<string, NetFirewallRuleEntry>): void {
  for (const rule of BUILT_IN_FIREWALL_RULES) store.set(firewallRuleKey(rule.name), { ...rule });
}

export function firewallRulesDisabledIn(store: Map<string, NetFirewallRuleEntry>, group: string): NetFirewallRuleEntry[] {
  return [...store.values()].filter((rule) => rule.group === group && !rule.enabled);
}
