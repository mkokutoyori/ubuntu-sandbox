import type { AsaThreatHost } from '@/cli/vendors/asa/asaThreatFamily';
import { isValidIPv4, isValidSubnetMask } from '@/network/core/ip';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { asaProtocolNumber } from '../acl/AsaLiterals';
import { WordCursor } from '../acl/WordCursor';
import { DEFAULT_SHUN_DURATION_SEC, type AsaShun, type AsaThreat } from '../threat/AsaThreatDetection';

const TITLES: Readonly<Record<AsaThreat, string>> = {
  'acl-drop': 'ACL drop', 'syn-attack': 'SYN attck', 'scanning-threat': 'Scanning', 'bad-packet-drop': 'Bad pkts', 'fw-drop': 'Firewall', 'dos-drop': 'DoS attck', 'conn-limit-drop': 'Conn limit',
  'icmp-drop': 'ICMP attck', 'inspect-drop': 'Inspect', 'interface-drop': 'Interface',
};
const SHOWN_ORDER: readonly AsaThreat[] = ['acl-drop', 'syn-attack', 'scanning-threat', 'bad-packet-drop', 'fw-drop', 'dos-drop', 'conn-limit-drop', 'icmp-drop', 'inspect-drop', 'interface-drop'];
const HOST_MASK = '255.255.255.255';
const MOST_LIMITS = 3;

const ipv4 = (word: string): string | undefined => (isValidIPv4(word) ? word : undefined);
const whole = (least: number, most: number) => (word: string): number | undefined => (/^\d{1,10}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);

export class AsaThreatCommands implements AsaThreatHost {
  constructor(private readonly fw: AsaFirewall) {}

  private get threats() { return this.fw.threats(); }

  private nameOf(port: string): string { return this.fw.getZoneTable().zoneOf(port) ?? port; }

  shun(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const source = words.require(ipv4);
    const connection = words.peek() !== undefined && isValidIPv4(words.peek()!) ? {
      destination: words.require(ipv4), sourcePort: words.require(whole(0, 65535)), destinationPort: words.require(whole(0, 65535)),
      protocol: words.done() || ['vlan', 'interface'].includes(words.peek()!) ? 0 : words.require((word) => whole(0, 255)(word) ?? asaProtocolNumber(word)),
    } : {};
    const port = words.accept('vlan') ? words.require((word) => this.fw.interfaceNames().find((name) => this.fw.getVlanInterface(name)?.vid === Number(word)))
      : words.accept('interface') ? words.require((word) => this.fw.portNamed(word)) : undefined;
    words.finish();
    if (!present) {
      const gone = this.threats.release((held) => !held.automatic && held.source === source && (port === undefined || held.iface === port));
      for (const each of gone) this.fw.logNumbered('401003', `Shun deleted: ${each.source}`);
      return gone.length === 0 ? ASA_INVALID_INPUT : '';
    }
    const iface = port ?? this.fw.egressInterfaceOf(source);
    if (iface === undefined || this.threats.shuns.some((held) => held.source === source && held.iface === iface)) return ASA_INVALID_INPUT;
    this.threats.shun({ source, iface, ...connection });
    if ('destination' in connection) this.fw.dropConnections((flow) => flow.sourceIP === source && flow.destIP === connection.destination && flow.sourcePort === connection.sourcePort && flow.destPort === connection.destinationPort
      && (connection.protocol === 0 || flow.protocol === connection.protocol));
    this.fw.logNumbered('401002', `Shun added: ${source} ${connection.destination ?? '0.0.0.0'} ${connection.sourcePort ?? 0} ${connection.destinationPort ?? 0}`);
    return `Shun ${source} added in context: single_vf\nShun ${source} successful`;
  }

  showShuns(what: string | undefined): string {
    if (what === 'statistics') {
      return this.fw.interfaceNames().filter((port) => this.fw.getZoneTable().zoneOf(port) !== undefined).map((port) => {
        const here = this.threats.shuns.filter(({ iface }) => iface === port);
        return `${this.nameOf(port)}=${here.length === 0 ? 'OFF' : 'ON'}, cnt=${here.reduce((sum, { dropped }) => sum + dropped, 0)}`;
      }).join('\n');
    }
    if (what !== undefined && !isValidIPv4(what)) return ASA_INVALID_INPUT;
    return this.threats.shuns.filter((held) => what === undefined || held.source === what).map((held) => this.shunLine(held)).join('\n');
  }

  private shunLine({ iface, source, destination, sourcePort, destinationPort, protocol }: AsaShun): string {
    return `shun (${this.nameOf(iface)}) ${source} ${destination ?? '0.0.0.0'} ${sourcePort ?? 0} ${destinationPort ?? 0} ${protocol ?? 0}`;
  }

  clearShuns(statisticsOnly: boolean): string {
    if (statisticsOnly) for (const held of this.threats.shuns) held.dropped = 0;
    else this.threats.release(() => true);
    return '';
  }

  basic(on: boolean): string {
    this.threats.basic = on;
    if (!on) this.threats.clearRates();
    return '';
  }

  scanning(text: string | undefined, present: boolean): string {
    const words = WordCursor.of(text);
    if (words.done()) {
      if (!present && this.threats.scanning === undefined) return ASA_INVALID_INPUT;
      if (!present) { this.threats.scanning = undefined; this.threats.clearScanning(); } else this.threats.scanning ??= { shuns: false, durationSec: DEFAULT_SHUN_DURATION_SEC, exemptions: [] };
      return '';
    }
    words.expect('shun');
    const except = words.accept('except');
    const exemption = !except ? undefined : words.accept('ip-address')
      ? { network: words.require(ipv4), mask: words.require((word) => (isValidSubnetMask(word) ? word : undefined)) }
      : (words.expect('object-group'), { group: words.require((word) => (this.fw.accessPolicy().catalog.groups.has(word) ? word : undefined)) });
    const duration = !except && words.accept('duration') ? words.require(whole(10, 2592000)) : undefined;
    words.finish();
    const held = this.threats.scanning ?? { shuns: false, durationSec: DEFAULT_SHUN_DURATION_SEC, exemptions: [] };
    if (exemption !== undefined) {
      const at = held.exemptions.findIndex((each) => JSON.stringify(each) === JSON.stringify(exemption));
      if (!present && at < 0) return ASA_INVALID_INPUT;
      if (present && at < 0) held.exemptions.push(exemption);
      if (!present) held.exemptions.splice(at, 1);
    } else if (duration !== undefined) held.durationSec = present ? duration : DEFAULT_SHUN_DURATION_SEC;
    held.shuns = present || exemption !== undefined || duration !== undefined;
    this.threats.scanning = held;
    return '';
  }

  rate(threat: string, intervalSec: string | undefined, average: string | undefined, burst: string | undefined, present: boolean): string {
    const which = threat as AsaThreat;
    const limit = { intervalSec: Number(intervalSec), average: Number(average), burst: Number(burst) };
    const typed = this.threats.limits.get(which) ?? [];
    const others = typed.filter((held) => held.intervalSec !== limit.intervalSec);
    if (!present && others.length === typed.length) return ASA_INVALID_INPUT;
    if (present && others.length >= MOST_LIMITS) return ASA_INVALID_INPUT;
    const kept = present ? [...others, limit].sort((left, right) => left.intervalSec - right.intervalSec) : others;
    this.threats.setLimits(which, kept.length === 0 ? undefined : kept);
    return '';
  }

  lines(): string[] {
    const { basic, scanning, limits } = this.threats;
    return [
      basic ? 'threat-detection basic-threat' : 'no threat-detection basic-threat',
      ...[...limits].flatMap(([threat, held]) => held.map(({ intervalSec, average, burst }) => `threat-detection rate ${threat} rate-interval ${intervalSec} average-rate ${average} burst-rate ${burst}`)),
      ...(scanning === undefined ? [] : [
        `threat-detection scanning-threat${scanning.shuns ? ' shun' : ''}`,
        ...scanning.exemptions.map((each) => `threat-detection scanning-threat shun except ${'group' in each ? `object-group ${each.group}` : `ip-address ${each.network} ${each.mask}`}`),
        ...(scanning.durationSec === DEFAULT_SHUN_DURATION_SEC ? [] : [`threat-detection scanning-threat shun duration ${scanning.durationSec}`]),
      ]),
    ];
  }

  clear(): void { this.threats.reset(); }

  showRates(threat: string | undefined): string {
    if (!this.threats.basic) return '';
    const row = (name: string, average: string | number, current: string | number, triggers: string | number, total: string | number): string =>
      `${name.padEnd(22)}${String(average).padStart(16)}${String(current).padStart(16)}${String(triggers).padStart(8)}${String(total).padStart(21)}`;
    const now = this.fw.now();
    const chosen = SHOWN_ORDER.filter((each) => threat === undefined || each === threat);
    const rows = chosen.flatMap((each) => this.threats.ratesOf(each).map((rate) => ({ each, rate, reading: rate.reading(now) })))
      .filter(({ reading }) => reading.total > 0)
      .map(({ each, rate, reading }) => row(`  ${spanOf(rate.limit.intervalSec)} ${TITLES[each]}:`, reading.average, reading.current, reading.triggers, reading.total));
    return [row('', 'Average(eps)', 'Current(eps)', 'Trigger', 'Total events'), ...rows].join('\n');
  }

  showScanning(which: string | undefined): string {
    if (this.threats.scanning === undefined) return '';
    const listed = (title: string, hosts: ReadonlyMap<string, string>): string[] => [`Latest ${title} Host & Subnet List:`, ...[...hosts].map(([address, port]) => `    ${address} (${this.nameOf(port)})`)];
    return [...(which === 'attacker' ? [] : listed('Target', this.threats.targets)), ...(which === 'target' ? [] : listed('Attacker', this.threats.attackers))].join('\n');
  }

  showThreatShuns(): string {
    return ['Shunned Host List:', ...this.threats.shuns.filter(({ automatic }) => automatic).map(({ iface, source }) => `(${this.nameOf(iface)}) src-ip=${source} ${HOST_MASK}`)].join('\n');
  }

  clearRates(): string { this.threats.clearRates(); return ''; }

  clearScanning(): string { this.threats.clearScanning(); return ''; }

  releaseThreatShuns(address: string | undefined): string {
    if (address !== undefined && !isValidIPv4(address)) return ASA_INVALID_INPUT;
    this.threats.release((held) => held.automatic && (address === undefined || held.source === address));
    return '';
  }
}

const spanOf = (seconds: number): string => (seconds % 3600 === 0 ? `${seconds / 3600}-hour` : `${Math.round(seconds / 60)}-min`);

