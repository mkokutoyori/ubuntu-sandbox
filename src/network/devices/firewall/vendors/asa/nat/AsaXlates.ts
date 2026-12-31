import { IP_PROTO_ICMP, IP_PROTO_TCP, IP_PROTO_UDP } from '../../../../../core/types';
import { uint32ToIp } from '../../../../../core/ip';
import { AddressSet } from '../../../nat/AddressSpan';
import type { TranslationSlot } from '../../../nat/TranslationSlots';
import { asaClock } from '../AsaClock';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_NAT_SECTIONS } from '../AsaProfile';
import { asaProtocolNumber } from '../acl/AsaLiterals';
import { ANY_NAME, type AsaNatRule } from './AsaNatRules';

export type AsaXlateType = 'static' | 'dynamic' | 'portmap' | 'twice-nat';
export const ASA_XLATE_TYPES: readonly AsaXlateType[] = Object.freeze(['static', 'portmap', 'dynamic', 'twice-nat']);

export interface AsaXlate {
  readonly ruleId: string;
  readonly slot?: TranslationSlot;
  readonly shown6?: { readonly real: string; readonly mapped: string };
  readonly from: string;
  readonly to: string;
  readonly real: AddressSet;
  readonly mapped: AddressSet;
  readonly protocol?: number;
  readonly realPort?: number;
  readonly mappedPort?: number;
  readonly types: readonly AsaXlateType[];
  readonly flags: string;
  readonly idleMs: number;
  readonly timeoutSec: number;
}

const LEGEND = 'Flags: D - DNS, i - dynamic, r - portmap, s - static, I - identity, T - twice\n       e - extended';
const BLOCKS_PER_LINE = 3;
const PROTOCOL_NAMES: Readonly<Record<number, string>> = Object.freeze({ [IP_PROTO_TCP]: 'TCP', [IP_PROTO_UDP]: 'UDP', [IP_PROTO_ICMP]: 'ICMP' });

export function xlateProtocolName(protocol: number): string { return PROTOCOL_NAMES[protocol] ?? String(protocol); }

function blocksOf(set: AddressSet): string[] {
  return set.spans.flatMap(({ from, to }) => {
    const blocks: string[] = [];
    let start = from;
    while (start <= to) {
      let bits = 0;
      while (bits < 32 && start % 2 ** (bits + 1) === 0 && start + 2 ** (bits + 1) - 1 <= to) bits++;
      blocks.push(bits === 0 ? uint32ToIp(start) : `${uint32ToIp(start)}/${32 - bits}`);
      start += 2 ** bits;
    }
    return blocks;
  });
}

function shownBlocks(set: AddressSet): string {
  const lines: string[] = [];
  const blocks = blocksOf(set);
  for (let at = 0; at < blocks.length; at += BLOCKS_PER_LINE) lines.push(blocks.slice(at, at + BLOCKS_PER_LINE).join(', '));
  return lines.join(',\n    ');
}

export class AsaXlates {
  constructor(private readonly fw: AsaFirewall) {}

  zoneName(port: string): string { return this.fw.getZoneTable().zoneOf(port) ?? port; }

  all(): readonly AsaXlate[] {
    const fixed = [...this.fw.natRules().values()].filter((rule) => !rule.inactive).flatMap((rule) => this.fixedOf(rule));
    return [...fixed, ...this.fw.translationSlots().flatMap((slot) => this.takenBy(slot))];
  }

  private fixedOf(rule: AsaNatRule): AsaXlate[] {
    const stored = this.fw.getNatPolicy().byId(rule.id);
    const { nat6 } = this.fw;
    const shown6 = rule.isStatic && rule.real !== ANY_NAME && nat6.concerns(rule) ? { shown6: { real: nat6.setNamed(rule.real).shown().replaceAll('/128', ''), mapped: nat6.mappedOf(rule).shown().replaceAll('/128', '') } } : {};
    const terms = stored?.twice;
    if (terms === undefined) return [];
    const twice = rule.section !== ASA_NAT_SECTIONS.auto;
    const idleMs = this.fw.now() - (stored!.lastUsedAt ?? this.fw.natInstalledAt(rule.id));
    const entry = (from: string, to: string, real: AddressSet, mapped: AddressSet, identity: boolean): AsaXlate => ({
      ruleId: rule.id, from, to, real, mapped, idleMs, timeoutSec: 0, types: twice ? ['static', 'twice-nat'] : ['static'],
      flags: `${rule.dns ? 'D' : ''}s${identity ? 'I' : ''}${twice ? 'T' : ''}`,
    });
    const { portMap, destination } = rule;
    const source = rule.isStatic ? [{
      ...entry(rule.from, rule.to, terms.real(), terms.mapped?.() ?? this.ownAddress(rule.to), rule.real === rule.mapped), ...shown6,
      ...(portMap === undefined ? {} : {
        protocol: asaProtocolNumber(portMap.protocol), realPort: portMap.real, mappedPort: portMap.mapped, types: ['static', 'portmap'] as const, flags: `${rule.dns ? 'D' : ''}sr`,
      }),
    }] : [];
    if (!twice) return source;
    if (destination === undefined) return [...source, entry(rule.to, rule.from, AddressSet.EVERYTHING, AddressSet.EVERYTHING, true)];
    const { mapped, real } = terms.destination!;
    return [...source, entry(rule.to, rule.from, real(), mapped?.() ?? this.ownAddress(rule.from), destination.mapped === destination.real)];
  }

  private ownAddress(nameif: string): AddressSet {
    const port = this.fw.portNamed(nameif);
    const own = port === undefined ? undefined : this.fw.getInterfaceTable().get(port)?.ip;
    return own === undefined ? new AddressSet([]) : AddressSet.of(own);
  }

  private takenBy(slot: TranslationSlot): AsaXlate[] {
    const rule = this.fw.natRules().get(slot.ruleId);
    if (rule === undefined) return [];
    const twice = rule.section !== ASA_NAT_SECTIONS.auto;
    const portmap = slot.kind === 'port';
    return [{
      ruleId: rule.id, slot, from: this.zoneName(slot.realInterface), to: this.zoneName(slot.mappedInterface),
      real: AddressSet.of(slot.realAddress), mapped: AddressSet.of(slot.mappedAddress),
      ...(portmap ? { protocol: slot.protocol, realPort: slot.realPort, mappedPort: slot.mappedPort } : {}),
      types: [portmap ? 'portmap' : 'dynamic', ...(twice ? ['twice-nat' as const] : [])],
      flags: `${rule.dns ? 'D' : ''}${portmap ? 'r' : ''}i${twice ? 'T' : ''}${slot.extendedTo === undefined ? '' : 'e'}`,
      idleMs: this.fw.now() - slot.lastUsedAt, timeoutSec: slot.idleSec,
    }];
  }

  header(): string {
    const count = this.all().length;
    return `${count} in use, ${this.fw.mostXlates(count)} most used`;
  }

  render(chosen: (xlate: AsaXlate) => boolean): string {
    const rows = this.all().filter(chosen).map((xlate) => this.line(xlate));
    return [this.header(), LEGEND, ...rows].join('\n');
  }

  private line(xlate: AsaXlate): string {
    const { slot, realPort, mappedPort, protocol } = xlate;
    const { real, mapped } = xlate.shown6 ?? { real: shownBlocks(xlate.real), mapped: shownBlocks(xlate.mapped) };
    const clocks = `flags ${xlate.flags} idle ${asaClock(xlate.idleMs / 1000)} timeout ${asaClock(xlate.timeoutSec)}`;
    if (realPort === undefined || mappedPort === undefined) {
      return `NAT from ${xlate.from}:${real} to ${xlate.to}:${mapped}\n    ${clocks}`;
    }
    const extended = slot?.extendedTo === undefined ? '' : `(${slot.extendedTo.split('/')[0]})`;
    return `${xlateProtocolName(protocol ?? 0)} PAT from ${xlate.from}:${real}/${realPort} to ${xlate.to}:${mapped}/${mappedPort}${extended} ${clocks}`;
  }

  clear(chosen: (xlate: AsaXlate) => boolean): void {
    const doomed = this.all().filter(chosen);
    const keys = new Set(doomed.flatMap(({ slot }) => (slot === undefined ? [] : [slot.key])));
    const fixed = doomed.filter(({ slot }) => slot === undefined);
    const concerned = ({ originalSource, translatedDest }: { readonly originalSource: string; readonly translatedDest: string }): boolean =>
      fixed.some(({ real }) => !real.everything && (real.has(originalSource) || real.has(translatedDest)));
    this.fw.getSessionTable().clearMatching(({ translation }) => translation !== undefined
      && ((translation.slotKey !== undefined && keys.has(translation.slotKey)) || concerned(translation)));
    this.fw.dropSlots((slot) => keys.has(slot.key));
  }
}
