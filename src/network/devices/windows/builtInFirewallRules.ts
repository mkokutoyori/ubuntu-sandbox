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

const DOMAIN_CONTROLLER_RULES: readonly BuiltInRule[] = [
  { name: 'W32Time-NTP-UDP-In', displayName: 'Active Directory Domain Controller - W32Time (NTP-UDP-In)', group: 'Active Directory Domain Services', protocol: 'UDP', localPort: '123', description: 'Inbound rule for the Active Directory Domain Controller service to allow NTP traffic for the Windows Time service. [UDP 123]' },
  { name: 'ADDS-RPCEPMAP-TCP-In', displayName: 'Active Directory Domain Controller (RPC-EPMAP)', group: 'Active Directory Domain Services', protocol: 'TCP', localPort: 'RPCEPMap', description: 'Inbound rule for the RPCSS service to allow RPC/TCP traffic to the Active Directory Domain Controller service.' },
  { name: 'ADDS-RPC-TCP-In', displayName: 'Active Directory Domain Controller (RPC)', group: 'Active Directory Domain Services', protocol: 'TCP', localPort: 'RPC', program: '%systemroot%\\System32\\lsass.exe', description: 'Inbound rule to allow remote RPC/TCP access to the Active Directory Domain Controller service.' },
  { name: 'ADDS-LDAP-UDP-In', displayName: 'Active Directory Domain Controller - LDAP (UDP-In)', group: 'Active Directory Domain Services', protocol: 'UDP', localPort: '389', description: 'Inbound rule for the Active Directory Domain Controller service to allow remote LDAP traffic. [UDP 389]' },
  { name: 'ADDS-LDAP-TCP-In', displayName: 'Active Directory Domain Controller - LDAP (TCP-In)', group: 'Active Directory Domain Services', protocol: 'TCP', localPort: '389', description: 'Inbound rule for the Active Directory Domain Controller service to allow remote LDAP traffic. [TCP 389]' },
  { name: 'ADDS-LDAPSEC-TCP-In', displayName: 'Active Directory Domain Controller - Secure LDAP (TCP-In)', group: 'Active Directory Domain Services', protocol: 'TCP', localPort: '636', description: 'Inbound rule for the Active Directory Domain Controller service to allow remote Secure LDAP traffic. [TCP 636]' },
  { name: 'ADDS-LDAPGC-TCP-In', displayName: 'Active Directory Domain Controller - LDAP for Global Catalog (TCP-In)', group: 'Active Directory Domain Services', protocol: 'TCP', localPort: '3268', description: 'Inbound rule for the Active Directory Domain Controller service to allow remote Global Catalog traffic. [TCP 3268]' },
  { name: 'ADDS-LDAPGCSEC-TCP-In', displayName: 'Active Directory Domain Controller - Secure LDAP for Global Catalog (TCP-In)', group: 'Active Directory Domain Services', protocol: 'TCP', localPort: '3269', description: 'Inbound rule for the Active Directory Domain Controller service to allow remote Secure Global Catalog traffic. [TCP 3269]' },
  { name: 'ADDS-NP-UDP-In', displayName: 'Active Directory Domain Controller - SAM/LSA (NP-UDP-In)', group: 'Active Directory Domain Services', protocol: 'UDP', localPort: '445', description: 'Inbound rule for the Active Directory Domain Controller service to be remotely managed over Named Pipes. [UDP 445]' },
  { name: 'ADDS-NP-TCP-In', displayName: 'Active Directory Domain Controller - SAM/LSA (NP-TCP-In)', group: 'Active Directory Domain Services', protocol: 'TCP', localPort: '445', description: 'Inbound rule for the Active Directory Domain Controller service to be remotely managed over Named Pipes. [TCP 445]' },
  { name: 'ADDS-ICMP4-In', displayName: 'Active Directory Domain Controller - Echo Request (ICMPv4-In)', group: 'Active Directory Domain Services', protocol: 'ICMPv4', icmpType: '8', description: 'Inbound rule for the Active Directory Domain Controller service to allow Echo requests (ping).' },
  { name: 'ADDS-ICMP6-In', displayName: 'Active Directory Domain Controller - Echo Request (ICMPv6-In)', group: 'Active Directory Domain Services', protocol: 'ICMPv6', icmpType: '128', description: 'Inbound rule for the Active Directory Domain Controller service to allow Echo requests (ping).' },
  { name: 'ADDS-NB-Datagram-UDP-In', displayName: 'Active Directory Domain Controller - NetBIOS name resolution (UDP-In)', group: 'Active Directory Domain Services', protocol: 'UDP', localPort: '138', description: 'Inbound rule for the Active Directory Domain Controller service to allow NetBIOS name resolution. [UDP 138]' },
  { name: 'ADDS-Kerberos-TCP-In', displayName: 'Kerberos Key Distribution Center (TCP-In)', group: 'Kerberos Key Distribution Center', protocol: 'TCP', localPort: '88', description: 'Inbound rule for the Kerberos Key Distribution Center service. [TCP 88]' },
  { name: 'ADDS-Kerberos-UDP-In', displayName: 'Kerberos Key Distribution Center (UDP-In)', group: 'Kerberos Key Distribution Center', protocol: 'UDP', localPort: '88', description: 'Inbound rule for the Kerberos Key Distribution Center service. [UDP 88]' },
  { name: 'ADDS-Kerberos-Password-TCP-In', displayName: 'Kerberos Key Distribution Center - PCR (TCP-In)', group: 'Kerberos Key Distribution Center', protocol: 'TCP', localPort: '464', description: 'Inbound rule for the Kerberos Key Distribution Center service to allow for password change requests. [TCP 464]' },
  { name: 'ADDS-Kerberos-Password-UDP-In', displayName: 'Kerberos Key Distribution Center - PCR (UDP-In)', group: 'Kerberos Key Distribution Center', protocol: 'UDP', localPort: '464', description: 'Inbound rule for the Kerberos Key Distribution Center service to allow for password change requests. [UDP 464]' },
  { name: 'ADWS-TCP-In', displayName: 'Active Directory Web Services (TCP-In)', group: 'Active Directory Web Services', protocol: 'TCP', localPort: '9389', description: 'Inbound rule for the Active Directory Web Services. [TCP]' },
];

export function addDomainControllerFirewallRules(store: Map<string, NetFirewallRuleEntry>): NetFirewallRuleEntry[] {
  const added = DOMAIN_CONTROLLER_RULES.map(builtIn).filter((rule) => !store.has(firewallRuleKey(rule.name)));
  for (const rule of added) store.set(firewallRuleKey(rule.name), rule);
  return added;
}

export function seedBuiltInFirewallRules(store: Map<string, NetFirewallRuleEntry>): void {
  for (const rule of BUILT_IN_FIREWALL_RULES) store.set(firewallRuleKey(rule.name), { ...rule });
}

export function firewallRulesDisabledIn(store: Map<string, NetFirewallRuleEntry>, group: string): NetFirewallRuleEntry[] {
  return [...store.values()].filter((rule) => rule.group === group && !rule.enabled);
}
