import {
  icmpService, ipProtocolService, tcpService, udpService, makeService,
  type PortRange, type PortSpec, type ServiceObject,
} from '../../../model/ServiceObject';
import {
  anyAddress, anyAddress6, type AddressObject,
} from '../../../model/AddressObject';

const OPTIONS = { predefined: true };
const ICMPV6_ECHO_REQUEST = 128;

function predefine(service: ServiceObject): ServiceObject {
  return makeService(service.name, service.entries, OPTIONS);
}

const PRIVILEGED_CLIENT_PORTS: PortRange = { from: 512, to: 1023 };

function tcpAndUdpService(name: string, tcp: readonly PortSpec[], udp: readonly PortSpec[] = tcp): ServiceObject {
  return makeService(name, [...tcpService(name, ...tcp).entries, ...udpService(name, ...udp).entries]);
}

export const PREDEFINED_SERVICES: readonly ServiceObject[] = Object.freeze([
  predefine(ipProtocolService('ALL', 0)),
  predefine(tcpService('ALL_TCP', { from: 1, to: 65535 })),
  predefine(udpService('ALL_UDP', { from: 1, to: 65535 })),
  predefine(icmpService('ALL_ICMP')),
  predefine(makeService('ALL_ICMP6', [{ protocol: 'icmp6' }])),
  predefine(ipProtocolService('GRE', 47)),
  predefine(ipProtocolService('AH', 51)),
  predefine(ipProtocolService('ESP', 50)),
  predefine(tcpService('AOL', { from: 5190, to: 5194 })),
  predefine(tcpService('BGP', 179)),
  predefine(udpService('DHCP', { from: 67, to: 68 })),
  predefine(tcpAndUdpService('DNS', [53])),
  predefine(tcpService('FINGER', 79)),
  predefine(tcpService('FTP', 21)),
  predefine(tcpService('GOPHER', 70)),
  predefine(tcpService('HTTP', 80)),
  predefine(tcpService('HTTPS', 443)),
  predefine(udpService('IKE', 500, 4500)),
  predefine(tcpService('IMAP', 143)),
  predefine(tcpService('IMAPS', 993)),
  predefine(tcpService('IRC', { from: 6660, to: 6669 })),
  predefine(tcpAndUdpService('L2TP', [1701])),
  predefine(tcpService('LDAP', 389)),
  predefine(tcpService('NNTP', 119)),
  predefine(tcpAndUdpService('NTP', [123])),
  predefine(ipProtocolService('OSPF', 89)),
  predefine(tcpAndUdpService('PC-Anywhere', [5631], [5632])),
  predefine(icmpService('PING', 8)),
  predefine(icmpService('TIMESTAMP', 13)),
  predefine(icmpService('INFO_REQUEST', 15)),
  predefine(icmpService('INFO_ADDRESS', 17)),
  predefine(tcpAndUdpService('DCE-RPC', [135])),
  predefine(tcpService('POP3', 110)),
  predefine(tcpService('POP3S', 995)),
  predefine(tcpService('PPTP', 1723)),
  predefine(udpService('QUAKE', 26000, 27000, 27910, 27960)),
  predefine(udpService('RAUDIO', 7070)),
  predefine(tcpService('REXEC', 512)),
  predefine(udpService('RIP', 520)),
  predefine(makeService('RLOGIN', [{ protocol: 'tcp', destinationPorts: [{ from: 513, to: 513 }], sourcePorts: [PRIVILEGED_CLIENT_PORTS] }])),
  predefine(makeService('RSH', [{ protocol: 'tcp', destinationPorts: [{ from: 514, to: 514 }], sourcePorts: [PRIVILEGED_CLIENT_PORTS] }])),
  predefine(tcpService('SCCP', 2000)),
  predefine(tcpAndUdpService('SIP', [5060])),
  predefine(tcpService('SIP-MSNmessenger', 1863)),
  predefine(tcpService('SAMBA', 139)),
  predefine(tcpService('SMTP', 25)),
  predefine(tcpService('SMTPS', 465)),
  predefine(tcpAndUdpService('SNMP', [{ from: 161, to: 162 }])),
  predefine(tcpService('SSH', 22)),
  predefine(udpService('SYSLOG', 514)),
  predefine(udpService('TALK', { from: 517, to: 518 })),
  predefine(tcpService('TELNET', 23)),
  predefine(udpService('TFTP', 69)),
  predefine(udpService('MGCP', 2427, 2727)),
  predefine(tcpService('UUCP', 540)),
  predefine(tcpService('WAIS', 210)),
  predefine(tcpService('WINFRAME', 1494, 2598)),
  predefine(tcpService('X-WINDOWS', { from: 6000, to: 6063 })),
  predefine(makeService('PING6', [{ protocol: 'icmp6', icmpType: ICMPV6_ECHO_REQUEST }])),
  predefine(tcpService('SQL', 1433)),
  predefine(tcpService('MS-SQL', 1433, 1434)),
  predefine(tcpService('MYSQL', 3306)),
  predefine(tcpService('ORACLE', 1521)),
  predefine(tcpService('RDP', 3389)),
  predefine(tcpService('VNC', 5900)),
  predefine(udpService('DHCP6', 546, 547)),
  predefine(tcpService('SQUID', 3128)),
  predefine(tcpAndUdpService('SOCKS', [1080])),
  predefine(tcpAndUdpService('WINS', [1512])),
  predefine(udpService('RADIUS', 1812, 1813)),
  predefine(tcpService('TACACS+', 49)),
  predefine(udpService('RADIUS-OLD', 1645, 1646)),
  predefine(tcpAndUdpService('CVSPSERVER', [2401])),
  predefine(udpService('TRACEROUTE', { from: 33434, to: 33535 })),
  predefine(tcpAndUdpService('RTSP', [554, 7070, 8554], [554])),
  predefine(tcpAndUdpService('KERBEROS', [88])),
  predefine(udpService('LDAP_UDP', 389)),
  predefine(tcpService('SMB', 445)),
  predefine(tcpService('NONE', 0)),
]);

export const PREDEFINED_SERVICE_NAMES: readonly string[] =
  Object.freeze(PREDEFINED_SERVICES.map(service => service.name));

export const PREDEFINED_ADDRESSES: readonly AddressObject[] =
  Object.freeze([anyAddress('all'), anyAddress6('all6')]);
