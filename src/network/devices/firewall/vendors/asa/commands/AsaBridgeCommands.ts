import type { AsaBridgeHost } from '@/cli/vendors/asa/asaBridgeFamily';
import { MACAddress } from '@/network/core/types';
import { bridgeGroupOfInterface, bridgeInterfaceName } from '../../../l2/BridgeGroups';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { asaMacTyped } from '../acl/AsaLiterals';
import { MAC_TABLE_CAPACITY, type MacTableRow } from '../bridge/AsaBridging';

export interface AsaBridgeShell {
  selectedPort(): string;
  clearEverything(): void;
}

const MAC_HEADER = ['interface        mac address           type         Time Left', '-'.repeat(71)];
const ARP_HEADER = ['interface                arp-inspection         miss', '-'.repeat(52)];
const LEARN_HEADER = ['interface                         mac learn', '-'.repeat(43)];

const macRow = (nameif: string, { mac, kind, secondsLeft }: MacTableRow): string =>
  `${nameif}     ${new MACAddress(mac).toCiscoString()}       ${kind}    ${secondsLeft === undefined ? '-' : Math.ceil(secondsLeft / 60)}`;

export class AsaBridgeCommands implements AsaBridgeHost {
  constructor(private readonly fw: AsaFirewall, private readonly shell: AsaBridgeShell) {}

  private bridge() { return this.fw.bridging(); }

  firewallMode(transparent: boolean): string {
    const wanted = transparent ? 'transparent' : 'routed';
    if (this.bridge().mode === wanted) return '';
    this.shell.clearEverything();
    this.bridge().mode = wanted;
    return '';
  }

  showFirewall(): string { return `Firewall mode: ${this.bridge().mode === 'transparent' ? 'Transparent' : 'Router'}`; }

  bridgeGroup(typed: string | undefined): string {
    const port = this.shell.selectedPort();
    if (!this.fw.mayJoinBridge(port)) return ASA_INVALID_INPUT;
    if (typed === undefined) { this.fw.leaveBridgeGroup(port); return ''; }
    return this.fw.joinBridgeGroup(port, Number(typed)) ? '' : ASA_INVALID_INPUT;
  }

  showBridgeGroup(typed: string): string {
    const group = Number(typed);
    const name = bridgeInterfaceName(group);
    const members = this.bridge().groups.membersOf(group);
    if (members.length === 0 && this.fw.getPort(name) === undefined) return ASA_INVALID_INPUT;
    const configured = this.fw.failover().addressOf(name);
    const { ip, mask } = this.fw.getInterfaceTable().get(name) ?? {};
    const global6 = (this.fw.getPort(name)?.getIPv6Addresses() ?? []).filter(({ address }) => !address.isLinkLocal());
    const rows = this.bridge().rows().filter(({ port }) => members.includes(port));
    return [
      ` Interfaces: ${members.join(', ')}`,
      ` Management System IP Address: ${configured === undefined ? 'N/A' : `${configured.active} ${configured.mask}`}`,
      ` Management Current IP Address: ${ip === undefined ? 'N/A' : `${ip} ${mask}`}`,
      ' Management IPv6 Global Unicast Address(es):',
      ...(global6.length === 0 ? ['    N/A'] : global6.map(({ address, prefixLength }) => `    ${address}, subnet is ${address.getNetworkPrefix(prefixLength)}/${prefixLength}`)),
      ` Static mac-address entries: ${rows.filter(({ kind }) => kind === 'static').length}`,
      ` Dynamic mac-address entries: ${rows.filter(({ kind }) => kind === 'dynamic').length}`,
    ].join('\n');
  }

  agingTime(minutes: string | undefined): string { this.bridge().age(minutes === undefined ? undefined : Number(minutes)); return ''; }

  private memberNamed(nameif: string): string | undefined {
    const port = this.fw.portNamed(nameif);
    return port !== undefined && this.bridge().groups.groupOf(port) !== undefined ? port : undefined;
  }

  staticMac(nameif: string, typed: string, present: boolean): string {
    const port = this.memberNamed(nameif);
    const mac = asaMacTyped(typed);
    if (port === undefined || mac === undefined) return ASA_INVALID_INPUT;
    if (!present) return this.bridge().unpin(mac) ? '' : ASA_INVALID_INPUT;
    this.bridge().pin({ port, mac });
    return '';
  }

  learning(nameif: string, on: boolean): string {
    const port = this.memberNamed(nameif);
    if (port === undefined) return ASA_INVALID_INPUT;
    if (on) this.bridge().unlearned.delete(port);
    else this.bridge().unlearned.add(port);
    return '';
  }

  flooding(on: boolean): string { this.bridge().floodsForeignFrames = on; return ''; }

  arpInspection(nameif: string, unknown: string | undefined, present: boolean): string {
    const port = this.memberNamed(nameif);
    if (port === undefined) return ASA_INVALID_INPUT;
    if (present) this.bridge().inspected.set(port, unknown === 'no-flood' ? 'no-flood' : 'flood');
    else this.bridge().inspected.delete(port);
    return '';
  }

  private named(): readonly { readonly port: string; readonly nameif: string }[] {
    return this.fw.interfaceNames().flatMap((port) => {
      const nameif = this.fw.getZoneTable().zoneOf(port);
      return nameif === undefined ? [] : [{ port, nameif }];
    });
  }

  showArpInspection(): string {
    const row = (nameif: string, state: string, miss: string): string => `${nameif.padEnd(25)}${state.padEnd(23)}${miss}`;
    return [...ARP_HEADER, ...this.named().map(({ port, nameif }) => {
      const unknown = this.bridge().inspected.get(port);
      return unknown === undefined ? row(nameif, 'disabled', ' -') : row(nameif, 'enabled', unknown);
    })].join('\n');
  }

  showLearning(): string {
    return [`${this.bridge().floodsForeignFrames ? '' : 'no '}mac-learn flood`, ...LEARN_HEADER,
      ...this.named().map(({ port, nameif }) => ` ${nameif.padEnd(35)}${this.bridge().unlearned.has(port) ? 'disabled' : 'enabled'}`)].join('\n');
  }

  private macRows(rows: readonly MacTableRow[]): string {
    return [...MAC_HEADER, ...rows.map((row) => macRow(this.fw.getZoneTable().zoneOf(row.port) ?? row.port, row))].join('\n');
  }

  showMacTable(nameif: string | undefined): string {
    const port = nameif === undefined ? undefined : this.fw.portNamed(nameif);
    if (nameif !== undefined && port === undefined) return ASA_INVALID_INPUT;
    return this.macRows(this.bridge().rows(port));
  }

  showStaticMacs(): string { return this.macRows(this.bridge().rows().filter(({ kind }) => kind === 'static')); }

  showMacCount(): string {
    const count = (kind: MacTableRow['kind']): number => this.bridge().rows().filter((row) => row.kind === kind).length;
    return [`Static     mac-address bridges (curr/max): ${count('static')}/${MAC_TABLE_CAPACITY}`, `Dynamic    mac-address bridges (curr/max): ${count('dynamic')}/${MAC_TABLE_CAPACITY}`].join('\n');
  }

  clearMacTable(nameif: string | undefined): string {
    const port = nameif === undefined ? undefined : this.fw.portNamed(nameif);
    if (nameif !== undefined && port === undefined) return ASA_INVALID_INPUT;
    this.bridge().forgetLearned(port);
    return '';
  }

  lines(): string[] {
    const bridge = this.bridge();
    const named = (port: string): string => this.fw.getZoneTable().zoneOf(port) ?? port;
    return [
      ...[...bridge.inspected].map(([port, unknown]) => `arp-inspection ${named(port)} enable${unknown === 'flood' ? '' : ' no-flood'}`),
      ...(bridge.ages ? [`mac-address-table aging-time ${bridge.agingMinutes}`] : []),
      ...bridge.pins().map(({ port, mac }) => `mac-address-table static ${named(port)} ${mac.toCiscoString()}`),
      ...(bridge.floodsForeignFrames ? ['mac-learn flood'] : []),
      ...[...bridge.unlearned].map((port) => `mac-learn ${named(port)} disable`),
    ];
  }

  clearConfiguration(section: string): boolean {
    const bridge = this.bridge();
    if (section === 'arp-inspection') { bridge.inspected.clear(); return true; }
    if (section === 'mac-learn') { bridge.unlearned.clear(); bridge.floodsForeignFrames = false; return true; }
    return false;
  }

  isBridgeInterface(name: string): boolean { return bridgeGroupOfInterface(name) !== undefined; }
}
