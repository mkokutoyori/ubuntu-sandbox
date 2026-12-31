import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { AsaFirewall } from '../AsaFirewall';
import { asaClock } from '../AsaClock';
import type { FailoverLink } from './AsaFailoverSettings';
import type { FailureRecord, StatefulObject } from './AsaFailover';
import type { UnitInterface, UnitReport } from './FailoverMessages';

const MOST_MONITORED = 1025;
const THIN_RULE = '='.repeat(74);
const CHASSIS = 'ASAv';

const STATEFUL_OBJECTS: readonly string[] = [
  'sys cmd', 'up time', 'RPC services', 'TCP conn', 'UDP conn', 'ARP tbl', 'Xlate_Timeout', 'IPv6 ND tbl', 'VPN IKEv1 SA', 'VPN IKEv1 P2', 'VPN IKEv2 SA',
  'VPN IKEv2 P2', 'VPN CTCP upd', 'VPN SDI upd', 'VPN DHCP upd', 'SIP Session', 'SIP Tx', 'SIP Pinhole', 'Route Session', 'Router ID', 'User-Identity',
  'CTS SGTNAME', 'CTS PAC', 'TrustSec-SXP', 'IPv6 Route', 'STS Table',
];

const title = (unit: string): string => (unit === 'primary' ? 'Primary' : 'Secondary');
const inWords = (milliseconds: number): string => (milliseconds < 1000 ? `${milliseconds} milliseconds` : `${milliseconds / 1000} seconds`);

function interfaceLine({ nameif, address, condition, monitored, waiting }: UnitInterface): string {
  const follow = monitored ? (waiting ? 'Waiting' : 'Monitored') : 'Not-Monitored';
  return `Interface ${nameif} (${address}): ${condition} (${follow})`;
}

export class FailoverViews {
  constructor(private readonly fw: AsaFirewall) {}

  private get unit() { return this.fw.failover(); }

  private mate(): UnitReport | undefined { return this.unit.peer; }

  private linkText(link: FailoverLink | undefined): string {
    return link === undefined ? 'not Configured' : `${link.name} ${link.port} (${this.unit.linkIsUp(link.port) ? 'up' : 'down'})`;
  }

  overview(): string {
    const { settings, interfaces, lastFailoverAt } = this.unit;
    const { interfacePolicy: policy, unitTimers, interfaceTimers } = settings;
    const mate = this.mate();
    const own = this.unit.report();
    return [
      `Failover ${settings.enabled ? 'On' : 'Off'}`,
      `Failover unit ${title(settings.unit)}`,
      `Failover LAN Interface: ${this.linkText(settings.lan)}`,
      `Reconnect timeout ${settings.reconnectSeconds < 0 ? '-1' : asaClock(settings.reconnectSeconds)}`,
      `Unit Poll frequency ${inWords(unitTimers.pollMs)}, holdtime ${inWords(unitTimers.holdMs)}`,
      `Interface Poll frequency ${inWords(interfaceTimers.pollMs)}, holdtime ${inWords(interfaceTimers.holdMs)}`,
      `Interface Policy ${policy.count}${policy.percent ? '%' : ''}`,
      `Monitored Interfaces ${interfaces.monitoredCount()} of ${MOST_MONITORED} maximum`,
      'MAC Address Move Notification Interval not set',
      ...(settings.replicatesHttp ? ['failover replication http'] : []),
      `Version: Ours ${own.version}, Mate ${mate?.version ?? 'Unknown'}`,
      `Serial Number: Ours ${own.serial}, Mate ${mate?.serial ?? 'Unknown'}`,
      ...(lastFailoverAt === undefined ? [] : [`Last Failover at: ${this.fw.deviceClock().stamp(lastFailoverAt)}`]),
      ...this.host('This host', own),
      ...(settings.enabled ? this.host('Other host', mate ?? this.absentMate()) : []),
      '',
      ...this.stateful(),
    ].join('\n');
  }

  private absentMate(): UnitReport {
    const { settings } = this.unit;
    return {
      unit: settings.unit === 'primary' ? 'secondary' : 'primary', state: 'Not Detected', active: false, activeSeconds: 0, serial: 'Unknown', version: 'Unknown', macs: [], failures: 0,
      interfaces: this.unit.interfaces.report().map((each) => ({ ...each, address: '0.0.0.0', condition: 'Unknown', waiting: true })),
    };
  }

  private host(label: string, report: UnitReport): string[] {
    return [
      `        ${label}: ${title(report.unit)} - ${report.state}`,
      `                Active time: ${report.activeSeconds} (sec)`,
      `                slot 0: ${CHASSIS} hw/sw rev (/${report.version}) status (${report.version === 'Unknown' ? 'Unknown' : 'Up Sys'})`,
      ...report.interfaces.map((each) => `                  ${interfaceLine(each)}`),
    ];
  }

  private stateful(): string[] {
    const { settings, counts, control } = this.unit;
    const heading = 'Stateful Failover Logical Update Statistics';
    if (settings.link === undefined) return [heading, '        Link : Unconfigured.'];
    const row = (name: string, sent: number, received: number): string => (
      `        ${padToWidth(name, 16)}${padToWidth(String(sent), 11)}${padToWidth('0', 11)}${padToWidth(String(received), 11)}0`);
    const total = Object.values(counts).reduce((sum, { sent, received }) => ({ sent: sum.sent + sent, received: sum.received + received }), { sent: 0, received: 0 });
    return [
      heading,
      `        Link : ${this.linkText(settings.link)}`,
      '        Stateful Obj    xmit       xerr       rcv        rerr',
      row('General', total.sent, total.received),
      ...STATEFUL_OBJECTS.map((name) => { const { sent, received } = counts[name as StatefulObject] ?? { sent: 0, received: 0 }; return row(name, sent, received); }),
      '',
      '        Logical Update Queue Information',
      '                        Cur     Max     Total',
      `        Recv Q:         0       ${padToWidth(control.received > 0 ? '1' : '0', 8)}${control.received + total.received}`,
      `        Xmit Q:         0       ${padToWidth(control.sent > 0 ? '1' : '0', 8)}${control.sent + total.sent}`,
    ];
  }

  state(): string {
    const { settings } = this.unit;
    const { own, peer } = this.unit.failures();
    const mate = this.mate() ?? this.absentMate();
    const row = (state: string, { cause, at }: FailureRecord): string => `${' '.repeat(15)}${padToWidth(state, 14)} ${padToWidth(cause, 25)}${at === undefined ? '' : ` ${this.fw.deviceClock().stamp(at)}`}`.trimEnd();
    return [
      `${' '.repeat(15)}${padToWidth('State', 14)} ${padToWidth('Last Failure Reason', 25)} Date/Time`,
      `This host  -   ${title(settings.unit)}`, row(this.unit.state, own),
      `Other host -   ${title(mate.unit)}`, row(mate.state, peer),
      '',
      '====Configuration State===', ...this.configurationState(),
      '====Communication State===', ...(this.unit.peerAnswers() ? ['        Mac set'] : []),
    ].join('\n');
  }

  private configurationState(): string[] {
    if (!this.unit.isSynchronised) return [];
    return [`        Sync ${this.unit.skippedSynchronisation ? 'Skipped' : 'Done'}${this.unit.isActive() ? '' : ' - STANDBY'}`];
  }

  history(): string {
    const row = (from: string, to: string, reason: string): string => `${padToWidth(from, 27)}${padToWidth(to, 27)}${reason}`;
    return [
      THIN_RULE, row('From State', 'To State', 'Reason'), THIN_RULE,
      ...this.unit.history().flatMap(({ at, from, to, reason }) => [this.fw.deviceClock().stamp(at), row(from, to, reason), '']),
      THIN_RULE,
    ].join('\n');
  }

  links(): string {
    const { settings } = this.unit;
    const links = [settings.lan, settings.link].filter((link): link is FailoverLink => link !== undefined);
    return [...new Map(links.map((link) => [link.name, link])).values()].flatMap(({ name, port }) => {
      const { active = '0.0.0.0', standby = '0.0.0.0', configured = '0.0.0.0 0.0.0.0' } = settings.linkAddresses.get(name) ?? {};
      const [mine, other] = settings.isPrimary() ? [active, standby] : [standby, active];
      return [
        `        interface ${name} ${port}`, `                System IP Address: ${configured}`,
        `                My IP Address    : ${mine}`, `                Other IP Address : ${other}`,
      ];
    }).join('\n');
  }

  statistics(): string { return `        tx:${this.unit.control.sent}\n        rx:${this.unit.control.received}`; }

  monitored(): string {
    const mate = this.mate();
    const { settings } = this.unit;
    const side = (label: string, report: UnitReport): string[] => [
      `        ${label}: ${title(report.unit)} - ${report.state}`,
      ...report.interfaces.map((each) => `                ${interfaceLine(each)}`),
    ];
    return [...side('This host', this.unit.report()), ...(settings.enabled ? side('Other host', mate ?? this.absentMate()) : [])].join('\n');
  }
}
