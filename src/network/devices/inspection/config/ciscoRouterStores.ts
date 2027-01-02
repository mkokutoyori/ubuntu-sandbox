import type { IpPrefixListStore } from '../../router/policy/IpPrefixList';
import { PolicyRepository } from './PolicyRepository';
import { RoutingConfigRepository } from './RoutingConfigRepository';

export interface CiscoRouterStores {
  readonly policy: PolicyRepository;
  readonly routing: RoutingConfigRepository;
}

export function ciscoRouterStores(prefixLists: () => IpPrefixListStore): CiscoRouterStores {
  return {
    routing: new RoutingConfigRepository(),
    policy: new PolicyRepository((name, entries, v6) => {
      prefixLists().replace(name, v6 ? 'ipv6' : 'ipv4', entries.map(({ seq, action, prefix, ge, le }) => {
        const [network, length] = prefix.split('/');
        return { index: seq, action, network, prefixLength: Number(length), greaterEqual: ge, lessEqual: le };
      }));
    }),
  };
}
