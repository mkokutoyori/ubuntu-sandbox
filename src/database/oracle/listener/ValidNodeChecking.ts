import { IPAddress, SubnetMask } from '@/network/core/types';
import { netParameter } from '@/network/oracle-net/NetParameterFile';
import { ipMatchesNetwork } from '@/network/core/RoutingTable';

export type NodeResolver = (name: string) => IPAddress | null;

type NodeMatcher = (address: IPAddress) => boolean;

export type NodeListReading = { readonly matchers: readonly NodeMatcher[] } | { readonly unresolved: string | null };

export type NodeCheckingReading = { readonly checking: ValidNodeChecking } | { readonly unresolved: string | null };

const PREFIX_LIMIT = 32;
const OCTET_BITS = 8;
const TRAILING_WILDCARD = /^(\d{1,3}(?:\.\d{1,3}){0,2})\.\*$/;

function networkMatcher(network: IPAddress | null, prefix: number): NodeMatcher | null {
  if (network === null || !(prefix >= 0 && prefix <= PREFIX_LIMIT)) return null;
  const mask = SubnetMask.fromCIDR(prefix);
  return (address) => ipMatchesNetwork(address, network.networkAddress(mask), mask);
}

function nodeMatcher(node: string, resolve: NodeResolver): NodeMatcher | null {
  const wildcard = TRAILING_WILDCARD.exec(node)?.[1];
  if (wildcard !== undefined) {
    const octets = wildcard.split('.');
    return networkMatcher(IPAddress.tryParse([...octets, '0', '0', '0'].slice(0, 4).join('.')), octets.length * OCTET_BITS);
  }
  const [base, prefix] = node.split('/');
  if (prefix !== undefined) return networkMatcher(IPAddress.tryParse(base), /^\d+$/.test(prefix) ? Number(prefix) : -1);
  const single = IPAddress.tryParse(node) ?? resolve(node);
  return single === null ? null : (address) => address.equals(single);
}

export function readNodeList(text: string, resolve: NodeResolver): NodeListReading {
  const nodes = text.replace(/[()]/g, '').split(',').map((node) => node.trim().split(/\s+/)[0]).filter((node) => node !== '');
  const matchers: NodeMatcher[] = [];
  for (const node of nodes) {
    const matcher = nodeMatcher(node, resolve);
    if (matcher === null) return { unresolved: node };
    matchers.push(matcher);
  }
  return { matchers };
}

export class ValidNodeChecking {
  static readonly DISABLED = new ValidNodeChecking(null, null);

  private constructor(private readonly invited: readonly NodeMatcher[] | null, private readonly excluded: readonly NodeMatcher[] | null) {}

  static read(sqlnet: string | null, resolve: NodeResolver): NodeCheckingReading {
    const written = (name: string): string | undefined => (sqlnet === null ? undefined : netParameter(sqlnet, name)?.value);
    if (written('TCP.VALIDNODE_CHECKING')?.toLowerCase() !== 'yes') return { checking: ValidNodeChecking.DISABLED };
    const lists = [written('TCP.INVITED_NODES'), written('TCP.EXCLUDED_NODES')].map((text) => (text === undefined ? null : readNodeList(text, resolve)));
    if (lists.every((list) => list === null)) return { unresolved: null };
    for (const list of lists) if (list !== null && 'unresolved' in list) return { unresolved: list.unresolved };
    const [invited, excluded] = lists.map((list) => (list !== null && 'matchers' in list ? list.matchers : null));
    return { checking: new ValidNodeChecking(invited, excluded) };
  }

  admits(remote: string): boolean {
    if (this.invited === null && this.excluded === null) return true;
    const address = IPAddress.tryParse(remote);
    if (remote === '::1' || address?.isLoopback() === true) return true;
    if (address === null) return this.invited === null;
    if (this.invited !== null) return this.invited.some((matches) => matches(address));
    return !this.excluded!.some((matches) => matches(address));
  }
}
