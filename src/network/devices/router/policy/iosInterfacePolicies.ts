import { INTERFACE_NAME } from '@/cli/ArgumentTypes';
import type { EigrpMetricOffset, EigrpRouteFilter } from '@/network/eigrp/EIGRPEngine';
import type { IosRoutePolicies } from './iosRoutePolicies';

export const LARGEST_ROUTE_OFFSET = 2147483647;

const SOURCES = ['connected', 'static', 'rip', 'ospf', 'bgp'] as const;
const NUMBERED: readonly string[] = ['ospf', 'bgp'];
const EVERY_NETWORK = '0';

export type PolicyVerdict<T> = { readonly value: T } | { readonly refusedAt: number };

export interface IosDistribution {
  readonly prefixList: boolean;
  readonly list: string;
  readonly direction: 'in' | 'out';
  readonly iface?: string;
  readonly source?: typeof SOURCES[number];
}

export interface IosOffset {
  readonly list: string;
  readonly direction: 'in' | 'out';
  readonly offset: number;
  readonly iface?: string;
}

const directionOf = (word: string | undefined): 'in' | 'out' | undefined => (word === 'in' || word === 'out' ? word : undefined);

export function distributionTyped(words: readonly string[]): PolicyVerdict<IosDistribution> {
  const prefixList = words[0]?.toLowerCase() === 'prefix';
  const at = prefixList ? 1 : 0;
  const list = words[at];
  const direction = directionOf(words[at + 1]?.toLowerCase());
  if (list === undefined || direction === undefined) return { refusedAt: Math.min(at + 1, words.length) };
  const held = { prefixList, list, direction };
  const tail = words.slice(at + 2);
  if (tail.length === 0) return { value: held };
  const source = SOURCES.find((each) => each === tail[0].toLowerCase());
  if (source !== undefined && direction === 'out') {
    const numbered = NUMBERED.includes(source);
    if (tail.length > (numbered ? 2 : 1) || (numbered && !/^\d+$/.test(tail[1] ?? ''))) return { refusedAt: at + 3 };
    return { value: { ...held, source } };
  }
  const iface = tail.join('');
  return INTERFACE_NAME.test(iface) ? { value: { ...held, iface } } : { refusedAt: at + 2 };
}

export function offsetTyped(words: readonly string[]): PolicyVerdict<IosOffset> {
  const direction = directionOf(words[1]?.toLowerCase());
  if (words[0] === undefined || direction === undefined) return { refusedAt: 1 };
  if (!/^\d{1,10}$/.test(words[2] ?? '') || Number(words[2]) > LARGEST_ROUTE_OFFSET) return { refusedAt: 2 };
  const held = { list: words[0], direction, offset: Number(words[2]) };
  const iface = words.slice(3).join('');
  if (iface === '') return { value: held };
  return INTERFACE_NAME.test(iface) ? { value: { ...held, iface } } : { refusedAt: 3 };
}

export interface IosPolicyWorld {
  readonly policies: IosRoutePolicies;
  readonly interfaceNamed: (words: string) => string | undefined;
}

export function interfacePoliciesOf(lines: readonly string[], { policies, interfaceNamed }: IosPolicyWorld): { readonly filters: readonly EigrpRouteFilter[]; readonly offsets: readonly EigrpMetricOffset[] } {
  const named = (typed: string | undefined): { readonly iface?: string } => (typed === undefined ? {} : { iface: interfaceNamed(typed) ?? typed });
  const typed = <T>(keyword: string, read: (words: readonly string[]) => PolicyVerdict<T>): readonly T[] => lines.map((line) => line.trim().split(/\s+/))
    .filter(([first]) => first === keyword).flatMap((words) => { const verdict = read(words.slice(1)); return 'value' in verdict ? [verdict.value] : []; });
  return {
    filters: typed('distribute-list', distributionTyped).map(({ prefixList, list, direction, iface, source }) => ({
      direction, source, ...named(iface),
      permits: (network, prefixLength) => (prefixList ? policies.prefixListAdmits(list, network, prefixLength) : policies.accessListAdmits(list, network, prefixLength)),
    })),
    offsets: typed('offset-list', offsetTyped).filter(({ offset }) => offset > 0).map(({ list, direction, offset, iface }) => ({
      direction, offset, ...named(iface), selects: (network, prefixLength) => list === EVERY_NETWORK || policies.accessListAdmits(list, network, prefixLength),
    })),
  };
}

type InterfacePolicies = ReturnType<typeof interfacePoliciesOf>;

export class IosRoutePoliciesOnInterfaces {
  constructor(private readonly policies: InterfacePolicies) {}

  permits(direction: 'in' | 'out', iface: string, network: string, prefixLength: number, source = 'rip'): boolean {
    return this.policies.filters.filter((each) => each.direction === direction && (each.iface === undefined || each.iface === iface) && (each.source === undefined || each.source === source))
      .every(({ permits }) => permits(network, prefixLength));
  }

  offset(direction: 'in' | 'out', iface: string, network: string, prefixLength: number): number {
    const selecting = this.policies.offsets.filter((each) => each.direction === direction && each.selects(network, prefixLength));
    return (selecting.find((each) => each.iface === iface) ?? selecting.find((each) => each.iface === undefined))?.offset ?? 0;
  }
}
