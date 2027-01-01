import type { ClientlessSession } from '../webvpn/portal/ClientlessSession';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { AsaFirewall } from '../AsaFirewall';
import type { LegacySuiteDefinition } from '@/network/tls/legacy/legacyCipherSuites';
import type { AsaSslSession, ChannelTraffic } from '../webvpn/AsaSslSession';
import { cell, sessionDuration } from './AsaSessionText';

interface SuiteLabels { readonly encryption: string; readonly hashing: string }

export function suiteLabels(suite: string): SuiteLabels {
  const cipher = /AES_(\d+)_GCM/.exec(suite) ?? /AES_(\d+)_CBC/.exec(suite);
  const hash = /_(SHA\d*|MD5)$/.exec(suite)?.[1] ?? 'none';
  return { encryption: cipher === null ? (suite.includes('CHACHA20') ? 'CHACHA20' : 'none') : suite.includes('GCM') ? `AES-GCM-${cipher[1]}` : `AES${cipher[1]}`, hashing: hash === 'SHA' ? 'SHA1' : hash };
}

const counters = ({ bytesSent, bytesReceived, packetsSent, packetsReceived }: ChannelTraffic): string[] => [
  `  ${cell(['Bytes Tx', bytesSent], ['Bytes Rx', bytesReceived])}`, `  ${cell(['Pkts Tx', packetsSent], ['Pkts Rx', packetsReceived])}`,
];

export class AsaSslSessionViews {
  constructor(private readonly fw: AsaFirewall) {}

  lines(session: AsaSslSession, detail: boolean): string[] {
    const { client, isConnected } = session;
    const { encryption, hashing } = suiteLabels(session.cipherSuite);
    const now = this.fw.now();
    const overDatagrams = session.hasDatagrams ? suiteLabels(session.datagramSecrets!.suite.name) : undefined;
    const each = (tunnel: string, datagram: string | undefined): string => ['AnyConnect-Parent: (1)none', ...(isConnected ? [`SSL-Tunnel: (1)${tunnel}`] : []), ...(datagram === undefined ? [] : [`DTLS-Tunnel: (1)${datagram}`])].join('  ');
    return [
      cell(['Username', client.user], ['Index', session.index]), cell(['Assigned IP', client.address ?? ''], ['Public IP', session.publicAddress]),
      ...(client.ipv6 === undefined ? [] : [cell(['Assigned IPv6', client.ipv6.address])]),
      cell(['Protocol', `AnyConnect-Parent${isConnected ? ' SSL-Tunnel' : ''}${session.hasDatagrams ? ' DTLS-Tunnel' : ''}`]), cell(['License', 'AnyConnect Premium']),
      cell(['Encryption', each(encryption, overDatagrams?.encryption)]), cell(['Hashing', each(hashing, overDatagrams?.hashing)]),
      cell(['Bytes Tx', session.bytesSent], ['Bytes Rx', session.bytesReceived]),
      ...(detail ? [cell(['Pkts Tx', session.packetsSent], ['Pkts Rx', session.packetsReceived])] : []),
      cell(['Group Policy', client.policyName], ['Tunnel Group', client.group]),
      cell(['Login Time', this.fw.deviceClock().weekdayStamp(session.startedMs)]), cell(['Duration', sessionDuration(now - session.startedMs)]),
      cell(['Inactivity', isConnected ? '0h:00m:00s' : sessionDuration(now - session.lastActivityMs)]), cell(['VLAN Mapping', 'N/A'], ['VLAN', 'none']),
      cell(['Security Grp', 'none']),
      ...(detail ? this.tunnels(session) : []),
    ].map((line) => line.trimEnd());
  }

  clientlessLines(session: ClientlessSession, detail: boolean): string[] {
    const { client, index, publicAddress, agent, bytesSent, bytesReceived, startedMs, lastActivityMs } = session;
    const { encryption, hashing } = suiteLabels(session.cipherSuite);
    const now = this.fw.now();
    const idle = Math.floor(this.fw.sslSessions().idleSecondsOf(session) / 60);
    return [
      cell(['Username', client.user], ['Index', index]), cell(['Public IP', publicAddress]), cell(['Protocol', 'Clientless']), cell(['License', 'AnyConnect Premium']),
      cell(['Encryption', `Clientless: (1)${encryption}`]), cell(['Hashing', `Clientless: (1)${hashing}`]), cell(['Bytes Tx', bytesSent], ['Bytes Rx', bytesReceived]),
      cell(['Group Policy', client.policyName], ['Tunnel Group', client.group]), cell(['Login Time', this.fw.deviceClock().weekdayStamp(startedMs)]), cell(['Duration', sessionDuration(now - startedMs)]),
      cell(['Inactivity', sessionDuration(now - lastActivityMs)]), cell(['VLAN Mapping', 'N/A'], ['VLAN', 'none']), cell(['Security Grp', 'none']),
      ...(!detail ? [] : [
        '', 'Clientless Tunnels: 1', '', 'Clientless:', `  ${cell(['Tunnel ID', `${index}.1`])}`, `  ${cell(['Public IP', publicAddress])}`, `  ${cell(['Encryption', encryption], ['Hashing', hashing])}`,
        `  ${cell(['Auth Mode', client.byCertificate === true ? 'Certificate' : 'userPassword'])}`, `  ${cell(['Idle Time Out', `${idle} Minutes`])}`, `  ${cell(['Client Type', 'Web Browser'])}`, `  ${cell(['Client Ver', agent])}`,
        `  ${cell(['Bytes Tx', bytesSent], ['Bytes Rx', bytesReceived])}`,
      ]),
    ].map((line) => line.trimEnd());
  }

  private tunnels(session: AsaSslSession): string[] {
    const { index, isConnected, client, publicAddress, agent, cipherSuite, overTls, overDtls, hasDatagrams, datagramPort, datagramSecrets } = session;
    const { encryption, hashing } = suiteLabels(cipherSuite);
    const authMode = client.byCertificate === true ? 'Certificate' : 'userPassword';
    const idle = Math.floor(this.fw.sslSessions().idleSecondsOf(session) / 60);
    return [
      '', 'AnyConnect-Parent Tunnels: 1', ...(isConnected ? ['SSL-Tunnel Tunnels: 1'] : []), ...(hasDatagrams ? ['DTLS-Tunnel Tunnels: 1'] : []), '', 'AnyConnect-Parent:', `  ${cell(['Tunnel ID', `${index}.1`])}`, `  ${cell(['Public IP', publicAddress])}`,
      `  ${cell(['Encryption', 'none'], ['Hashing', 'none'])}`, `  ${cell(['Auth Mode', authMode])}`, `  ${cell(['Idle Time Out', `${idle} Minutes`])}`, `  ${cell(['Client Ver', agent])}`,
      ...(!isConnected ? [] : [
        '', 'SSL-Tunnel:', `  ${cell(['Tunnel ID', `${index}.2`])}`, `  ${cell(['Assigned IP', client.address ?? ''], ['Public IP', publicAddress])}`, `  ${cell(['Encryption', encryption], ['Hashing', hashing])}`,
        `  ${cell(['Ciphersuite', cipherSuite])}`, `  ${cell(['Idle Time Out', `${idle} Minutes`])}`, ...counters(overTls), `  Filter Name  : ${client.policy.filter ?? ''}`,
      ]),
      ...(!hasDatagrams ? [] : this.datagramTunnel(session, datagramPort, datagramSecrets!.suite, authMode, idle, counters(overDtls))),
    ];
  }

  private datagramTunnel({ index, client, publicAddress }: AsaSslSession, port: number, { name, opensslName }: LegacySuiteDefinition, authMode: string, idle: number, traffic: readonly string[]): string[] {
    const { encryption, hashing } = suiteLabels(name);
    return [
      '', 'DTLS-Tunnel:', `  ${cell(['Tunnel ID', `${index}.3`])}`, `  ${cell(['Assigned IP', client.address ?? ''], ['Public IP', publicAddress])}`, `  ${cell(['Encryption', encryption], ['Hashing', hashing])}`,
      `  ${cell(['Ciphersuite', opensslName])}`, `  ${cell(['Encapsulation', 'DTLSv1.2'], ['UDP Src Port', port])}`, `  ${cell(['UDP Dst Port', this.fw.siteToSite().webvpn.dtlsPort], ['Auth Mode', authMode])}`,
      `  ${cell(['Idle Time Out', `${idle} Minutes`])}`, ...traffic, `  Filter Name  : ${client.policy.filter ?? ''}`,
    ];
  }

  tunnelRows(row: (label: string, active: number, cumulative: number, peak: number) => string): string[] {
    const { cumulative, peak } = this.fw.vpnSessions().sslTally;
    const { cumulative: datagrams, peak: datagramPeak } = this.fw.vpnSessions().dtlsTally;
    const held = this.fw.sslSessions().sessions();
    const { clientlessTally } = this.fw.vpnSessions();
    const browsers = clientlessTally.cumulative === 0 ? [] : [row('Clientless', this.fw.sslSessions().clientless().length, clientlessTally.cumulative, clientlessTally.peak)];
    if (cumulative === 0) return browsers;
    return [...browsers, row('AnyConnect-Parent', held.length, cumulative, peak), row('SSL-Tunnel', held.filter(({ isConnected }) => isConnected).length, cumulative, peak),
      ...(datagrams === 0 ? [] : [row('DTLS-Tunnel', held.filter(({ hasDatagrams }) => hasDatagrams).length, datagrams, datagramPeak)])];
  }

  summaryRows(row: (label: string, active: number, cumulative: number, peak: number) => string): string[] {
    const { cumulative, peak } = this.fw.vpnSessions().sslTally;
    const { clientlessTally } = this.fw.vpnSessions();
    const browsers = clientlessTally.cumulative === 0 ? [] : ['Clientless VPN', '  Browser'].map((label) => row(label, this.fw.sslSessions().clientless().length, clientlessTally.cumulative, clientlessTally.peak));
    if (cumulative === 0) return browsers;
    const held = this.fw.sslSessions().sessions();
    const active = held.filter(({ isConnected }) => isConnected).length;
    return [...['AnyConnect Client', '  SSL/TLS/DTLS'].map((label) => `${row(label, active, cumulative, peak)} : ${padToWidth(String(held.length - active), 8, 'right')}`), ...browsers];
  }
}
