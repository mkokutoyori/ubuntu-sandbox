import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { AsaFirewall } from '../AsaFirewall';
import type { AsaSslSession } from '../webvpn/AsaSslSession';
import { cell, sessionDuration } from './AsaSessionText';

interface SuiteLabels { readonly encryption: string; readonly hashing: string }

export function suiteLabels(suite: string): SuiteLabels {
  const cipher = /AES_(\d+)_GCM/.exec(suite) ?? /AES_(\d+)_CBC/.exec(suite);
  const hash = /_(SHA\d*|MD5)$/.exec(suite)?.[1] ?? 'none';
  return { encryption: cipher === null ? (suite.includes('CHACHA20') ? 'CHACHA20' : 'none') : suite.includes('GCM') ? `AES-GCM-${cipher[1]}` : `AES${cipher[1]}`, hashing: hash === 'SHA' ? 'SHA1' : hash };
}

export class AsaSslSessionViews {
  constructor(private readonly fw: AsaFirewall) {}

  lines(session: AsaSslSession, detail: boolean): string[] {
    const { client, isConnected } = session;
    const { encryption, hashing } = suiteLabels(session.cipherSuite);
    const now = this.fw.now();
    const both = (parent: string, tunnel: string): string => `AnyConnect-Parent: (1)${parent}${isConnected ? `  SSL-Tunnel: (1)${tunnel}` : ''}`;
    return [
      cell(['Username', client.user], ['Index', session.index]), cell(['Assigned IP', client.address ?? ''], ['Public IP', session.publicAddress]),
      cell(['Protocol', `AnyConnect-Parent${isConnected ? ' SSL-Tunnel' : ''}`]), cell(['License', 'AnyConnect Premium']),
      cell(['Encryption', both('none', encryption)]), cell(['Hashing', both('none', hashing)]),
      cell(['Bytes Tx', session.bytesSent], ['Bytes Rx', session.bytesReceived]),
      ...(detail ? [cell(['Pkts Tx', session.packetsSent], ['Pkts Rx', session.packetsReceived])] : []),
      cell(['Group Policy', client.policyName], ['Tunnel Group', client.group]),
      cell(['Login Time', this.fw.deviceClock().weekdayStamp(session.startedMs)]), cell(['Duration', sessionDuration(now - session.startedMs)]),
      cell(['Inactivity', isConnected ? '0h:00m:00s' : sessionDuration(now - session.lastActivityMs)]), cell(['VLAN Mapping', 'N/A'], ['VLAN', 'none']),
      cell(['Security Grp', 'none']),
      ...(detail ? this.tunnels(session) : []),
    ].map((line) => line.trimEnd());
  }

  private tunnels(session: AsaSslSession): string[] {
    const { index, isConnected, client, publicAddress, agent, cipherSuite, bytesSent, bytesReceived, packetsSent, packetsReceived } = session;
    const { encryption, hashing } = suiteLabels(cipherSuite);
    const idle = Math.floor(this.fw.sslSessions().idleSecondsOf(session) / 60);
    return [
      '', 'AnyConnect-Parent Tunnels: 1', ...(isConnected ? ['SSL-Tunnel Tunnels: 1'] : []), '', 'AnyConnect-Parent:', `  ${cell(['Tunnel ID', `${index}.1`])}`, `  ${cell(['Public IP', publicAddress])}`,
      `  ${cell(['Encryption', 'none'], ['Hashing', 'none'])}`, `  ${cell(['Idle Time Out', `${idle} Minutes`])}`, `  ${cell(['Client Ver', agent])}`,
      ...(!isConnected ? [] : [
        '', 'SSL-Tunnel:', `  ${cell(['Tunnel ID', `${index}.2`])}`, `  ${cell(['Assigned IP', client.address ?? ''], ['Public IP', publicAddress])}`, `  ${cell(['Encryption', encryption], ['Hashing', hashing])}`,
        `  ${cell(['Ciphersuite', cipherSuite])}`, `  ${cell(['Idle Time Out', `${idle} Minutes`])}`, `  ${cell(['Bytes Tx', bytesSent], ['Bytes Rx', bytesReceived])}`,
        `  ${cell(['Pkts Tx', packetsSent], ['Pkts Rx', packetsReceived])}`, `  Filter Name  : ${client.policy.filter ?? ''}`,
      ]),
    ];
  }

  tunnelRows(row: (label: string, active: number, cumulative: number, peak: number) => string): string[] {
    const { cumulative, peak } = this.fw.vpnSessions().sslTally;
    const held = this.fw.sslSessions().sessions();
    if (cumulative === 0) return [];
    return [row('AnyConnect-Parent', held.length, cumulative, peak), row('SSL-Tunnel', held.filter(({ isConnected }) => isConnected).length, cumulative, peak)];
  }

  summaryRows(row: (label: string, active: number, cumulative: number, peak: number) => string): string[] {
    const { cumulative, peak } = this.fw.vpnSessions().sslTally;
    if (cumulative === 0) return [];
    const held = this.fw.sslSessions().sessions();
    const active = held.filter(({ isConnected }) => isConnected).length;
    return ['AnyConnect Client', '  SSL/TLS/DTLS'].map((label) => `${row(label, active, cumulative, peak)} : ${padToWidth(String(held.length - active), 8, 'right')}`);
  }
}
