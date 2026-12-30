import { inSameSubnet, networkAddress } from '../../../core/ip';
import { classfulMaskOf } from '../../../core/classful';
import { IPAddress, type SubnetMask } from '../../../core/types';
import { formatIosElapsed } from './iosElapsed';

export interface RipDatabaseInterface {
  readonly name: string;
  readonly ip: IPAddress;
  readonly mask: SubnetMask;
}

export interface RipDatabaseFacts {
  readonly networks: ReadonlyArray<{ readonly network: IPAddress; readonly mask: SubnetMask }>;
  readonly interfaces: readonly RipDatabaseInterface[];
  readonly learned: ReadonlyMap<string, { readonly metric: number; readonly learnedFrom: string; readonly iface: string; readonly age: number; readonly garbageCollect: boolean }>;
  readonly summarizes: boolean;
}

export interface RipDatabaseSelection {
  readonly network: string;
  readonly mask: string;
}

export function ripDatabaseText({ networks, interfaces, learned, summarizes }: RipDatabaseFacts, selection?: RipDatabaseSelection): string {
  const lines: string[] = [];
  const summarized = new Set<string>();
  const selected = (network: string): boolean => selection === undefined || inSameSubnet(network, selection.network, selection.mask);
  const summaryLine = (address: IPAddress): void => {
    const mask = classfulMaskOf(address);
    const key = `${address.networkAddress(mask)}/${mask.toCIDR()}`;
    if (!summarizes || summarized.has(key)) return;
    summarized.add(key);
    if (selected(key.split('/')[0])) lines.push(`${key}    auto-summary`);
  };
  for (const { name, ip, mask } of interfaces) {
    if (!networks.some((entry) => inSameSubnet(ip.toString(), entry.network.toString(), entry.mask.toString()))) continue;
    summaryLine(ip);
    const network = networkAddress(ip.toString(), mask.toString());
    if (selected(network)) lines.push(`${network}/${mask.toCIDR()}    directly connected, ${name}`);
  }
  for (const [prefix, route] of learned) {
    const [network] = prefix.split('/');
    summaryLine(new IPAddress(network));
    if (!selected(network)) continue;
    lines.push(prefix, `    [${route.metric}] via ${route.learnedFrom}, ${formatIosElapsed(route.age * 1000)}, ${route.iface}${route.garbageCollect ? ', possibly down' : ''}`);
  }
  return lines.join('\n');
}
