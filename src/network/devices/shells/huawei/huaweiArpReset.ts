import type { ArpCache } from '@/network/arp/ArpCache';
import type { ARPEntry } from '@/network/core/types';
import type { CommandTrie } from '../CommandTrie';
import { HUAWEI_ERRORS } from '../cli-utils';

export interface VrpArpHolder {
  _getArpTableInternal(): ArpCache;
  _clearARPCache(): void;
}

const VLAN_INTERFACE = /^Vlanif(\d+)$/i;

function heardOn(entry: ARPEntry, interfaceName: string): boolean {
  const vlan = VLAN_INTERFACE.exec(interfaceName);
  return vlan === null ? entry.iface === interfaceName : entry.vlan === Number(vlan[1]);
}

export function registerVrpArpReset(
  trie: CommandTrie,
  holder: () => VrpArpHolder | null,
  interfaceNamed: (typed: string) => string | null,
): void {
  const clearDynamic = (): string => {
    holder()?._clearARPCache();
    return '';
  };
  trie.register('reset arp', 'Clear all ARP entries', clearDynamic);
  trie.register('reset arp all', 'Clear all ARP entries', clearDynamic);
  trie.register('reset arp dynamic', 'Clear dynamic ARP entries', clearDynamic);
  trie.registerGreedy('reset arp interface', 'Clear ARP entries for an interface', (args) => {
    const line = `reset arp interface ${args.join(' ')}`.trimEnd();
    if (args.length === 0) return HUAWEI_ERRORS.INCOMPLETE(line);
    const name = interfaceNamed(args.join(' '));
    if (name === null) return HUAWEI_ERRORS.WRONG(line, 'reset arp interface '.length);
    const table = holder()?._getArpTableInternal();
    for (const [ip, entry] of [...(table ?? [])]) {
      if (heardOn(entry, name)) table?.delete(ip);
    }
    return '';
  });
}
