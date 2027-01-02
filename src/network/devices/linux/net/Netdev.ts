import type { BondOptions } from './LinuxBonding';

export type Netdev =
  | { readonly kind: 'bond'; readonly options: Readonly<BondOptions>; readonly slaves: readonly string[] }
  | { readonly kind: 'vlan'; readonly vlanId: number }
  | { readonly kind: 'wireguard' | 'ppp' | 'tun' | 'dummy' | 'veth' };
