import { FortiMessages } from '../FortiMessages';
import { meanOpinionScore } from '../../../sdwan/LinkQuality';
import type {
  SdwanMember, SdwanService as SdwanServiceRule, SdwanTable,
} from '../../../sdwan/SdwanTable';

export interface SdwanLinkFacts {
  interfaceIndex(iface: string): number;
  sourceOf(iface: string): string | undefined;
  availableKbps(iface: string): { readonly up: number; readonly down: number };
  addressRanges(names: readonly string[]): readonly string[];
}

export function renderSdwanHealthCheck(table: SdwanTable, facts: SdwanLinkFacts, only?: string): string {
  const blocks = table.allHealthChecks()
    .filter(check => check.members.length > 0 && (only === undefined || check.name === only))
    .map(check => {
      const members = check.members.flatMap(sequence => table.member(sequence) ?? []);
      return [`Health Check(${check.name}): `, ...members.map(member => memberLine(table, facts, check.name, member))].join('\n');
    });
  return blocks.join('\n');
}

export function renderSdwanMembers(table: SdwanTable, facts: SdwanLinkFacts): string {
  if (table.allMembers().length === 0) return FortiMessages.sdwanDaemonNotRunning();
  return table.allMembers().map(member =>
    `Member(${member.sequence}): type: 0, transport-group: 0, interface: ${member.iface}, flags=0x0, gateway: ${member.gateway}, `
    + `source ${facts.sourceOf(member.iface) ?? '0.0.0.0'}, priority: ${member.priority} ${IPV6_PRIORITY}, weight: ${member.weight}`).join('\n');
}

export function renderSdwanZones(table: SdwanTable, facts: SdwanLinkFacts): string {
  if (!table.isEnabled()) return '';
  const names = table.zoneNames();
  return names.map((name, position) => ({ name, index: position + 1 })).reverse().map(({ name, index }) => {
    const members = table.membersOfZone(name);
    const listed = members.map(member => `${facts.interfaceIndex(member.iface)}(${member.iface})`).join(' ');
    return `Zone ${name} index=${index}\n\t members(${members.length}):${listed === '' ? '' : ` ${listed}`}`;
  }).join('\n');
}

const IPV6_PRIORITY = 1024;

export function renderSdwanService(table: SdwanTable, facts: SdwanLinkFacts, id?: string): string {
  const addresses = (label: string, names: readonly string[]): string[] => {
    const ranges = facts.addressRanges(names);
    return [`  ${label} address(${ranges.length}): `, ...ranges.map(range => `\t${range}`)];
  };
  const blocks = table.allServices().filter(service => id === undefined || service.id === id).map(service => {
    const ordered = orderedMembers(table, service);
    return [
      '', `Service(${service.id}): Address Mode(IPV4) flags=0x4200 use-shortcut-sla use-shortcut`,
      ' Tie break: cfg', ' Shortcut priority: 2',
      `  Gen(1), TOS(0x0/0x0), Protocol(0): src(1->65535):dst(1->65535), Mode(${service.mode})${service.mode === 'sla' ? ', sla-compare-order' : ''}`,
      ...(ordered.some(entry => entry.alive) ? [] : ['  Service disabled caused by no outgoing path.']),
      `  Members(${ordered.length}): `,
      ...ordered.map((entry, index) => `    ${index + 1}: Seq_num(${entry.sequence} ${entry.iface} ${entry.zone}), ${entry.alive ? 'alive' : 'dead'}`
        + (service.mode === 'sla' ? `, sla(0x${entry.slaMap.toString(16)}), gid(0), cfg_order(${entry.configuredOrder}), local cost(0)` : '')
        + (entry.selected ? ', selected' : '')),
      ...addresses('Src', service.sources), ...addresses('Dst', service.destinations),
    ].join('\n');
  });
  return blocks.join('\n');
}

interface ServiceMemberLine {
  readonly sequence: number;
  readonly iface: string;
  readonly zone: string;
  readonly alive: boolean;
  readonly slaMap: number;
  readonly configuredOrder: number;
  readonly selected: boolean;
}

function orderedMembers(table: SdwanTable, service: SdwanServiceRule): ServiceMemberLine[] {
  const sequences = service.priorityMembers.length > 0
    ? service.priorityMembers
    : table.allMembers().map(member => member.sequence);

  const lines: ServiceMemberLine[] = [];
  sequences.forEach((sequence, configuredOrder) => {
    const member = table.member(sequence);
    if (!member || !member.enabled) return;
    const alive = service.healthCheck.length > 0
      ? table.healthOf(service.healthCheck, sequence)?.alive === true
      : table.isMemberAlive('', sequence);
    const meets = service.healthCheck.length > 0
      && table.slaMet(service.healthCheck, sequence, service.slaId);
    lines.push({
      sequence, iface: member.iface, zone: member.zone, alive, configuredOrder,
      slaMap: slaMap(table, service.healthCheck, sequence),
      selected: service.mode === 'sla' ? meets : alive,
    });
  });

  if (service.mode !== 'sla') return lines;
  return [...lines].sort((a, b) =>
    Number(b.selected) - Number(a.selected) || a.configuredOrder - b.configuredOrder);
}

function memberLine(table: SdwanTable, facts: SdwanLinkFacts, check: string, member: SdwanMember): string {
  const measured = table.healthOf(check, member.sequence);
  const head = `Seq(${member.sequence} ${member.iface}): `;
  if (!measured || !measured.alive) {
    return `${head}state(dead), packet-loss(${(measured?.packetLossPercent ?? 100).toFixed(3)}%), sla_map=0x0`;
  }

  const { packetLossPercent: loss, latencyMs: latency, jitterMs: jitter } = measured;
  const { up, down } = facts.availableKbps(member.iface);
  return [
    `${head}state(alive)`, `packet-loss(${loss.toFixed(3)}%)`, `latency(${latency.toFixed(3)})`, `jitter(${jitter.toFixed(3)})`,
    `mos(${meanOpinionScore(latency, jitter, loss).toFixed(3)})`,
    `bandwidth-up(${up})`, `bandwidth-dw(${down})`, `bandwidth-bi(${up + down})`,
    `sla_map=0x${slaMap(table, check, member.sequence).toString(16)}`,
  ].join(', ');
}

function slaMap(table: SdwanTable, check: string, sequence: number): number {
  const declared = table.healthCheck(check);
  if (!declared) return 0;

  let map = 0;
  for (const target of declared.sla) {
    if (target.id >= 1 && table.slaMet(check, sequence, target.id)) map |= 1 << (target.id - 1);
  }
  return map;
}
