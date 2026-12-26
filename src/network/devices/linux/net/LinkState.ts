import type { IPAddress, IPv6Address } from '@/network/core/types';
import type { DHCPClientLease } from '@/network/dhcp/types';
import type { Port } from '@/network/hardware/Port';
import type { LinuxNetKernel } from '../LinuxNetKernel';
import type { NetworkdLinkPlan } from './NetworkdPlan';

export const LOOPBACK_LINK = 'lo';

const OPERATIONAL_STATES = [
  'missing', 'off', 'no-carrier', 'dormant', 'degraded-carrier', 'carrier', 'degraded', 'enslaved', 'routable',
] as const;
const CARRIER_STATES = ['off', 'no-carrier', 'dormant', 'degraded-carrier', 'carrier', 'enslaved'] as const;
const ADDRESS_STATES = ['off', 'degraded', 'routable'] as const;

export type OperationalState = typeof OPERATIONAL_STATES[number];
export type CarrierState = typeof CARRIER_STATES[number];
export type AddressState = typeof ADDRESS_STATES[number];
export type SetupState = 'pending' | 'initialized' | 'configuring' | 'configured' | 'unmanaged' | 'failed' | 'linger';
export type OnlineState = 'offline' | 'partial' | 'online';
export type RequiredFamily = 'any' | 'ipv4' | 'ipv6' | 'both';

export interface OnlineRequirement {
  readonly required: boolean;
  readonly least: OperationalState;
  readonly most: OperationalState;
  readonly family: RequiredFamily;
}

export const DEFAULT_ONLINE_REQUIREMENT: OnlineRequirement = { required: true, least: 'degraded', most: 'routable', family: 'any' };

export interface LinkState {
  readonly index: number;
  readonly name: string;
  readonly setup: SetupState;
  readonly operational: OperationalState;
  readonly carrier: CarrierState;
  readonly address: AddressState;
  readonly ipv4Address: AddressState;
  readonly ipv6Address: AddressState;
  readonly online: Exclude<OnlineState, 'partial'> | null;
  readonly network: NetworkdLinkPlan | null;
  readonly lease: DHCPClientLease | null;
}

export interface ManagerState {
  readonly operational: OperationalState;
  readonly carrier: CarrierState;
  readonly address: AddressState;
  readonly ipv4Address: AddressState;
  readonly ipv6Address: AddressState;
  readonly online: OnlineState | null;
}

export interface LinkStateDeps {
  readonly net: LinuxNetKernel;
  networkFor(iface: string): NetworkdLinkPlan | null;
  setupStateOf(iface: string): SetupState;
  leaseOf(iface: string): DHCPClientLease | null;
}

export type AddressScope = 'global' | 'link' | 'host';

export function isOperationalState(text: string): text is OperationalState {
  return (OPERATIONAL_STATES as readonly string[]).includes(text);
}

const rank = <T extends string>(order: readonly T[], state: T): number => order.indexOf(state);

function greatest<T extends string>(order: readonly T[], states: readonly T[], initial: T): T {
  return states.reduce((best, state) => (rank(order, state) > rank(order, best) ? state : best), initial);
}

export function scopeOf(address: IPAddress | IPv6Address): AddressScope {
  if (address.isLoopback()) return 'host';
  return address.isLinkLocal() ? 'link' : 'global';
}

function addressStateOf(scopes: readonly AddressScope[]): AddressState {
  if (scopes.includes('global')) return 'routable';
  return scopes.includes('link') ? 'degraded' : 'off';
}

function carrierStateOf(net: LinuxNetKernel, name: string, port: Port): CarrierState {
  if (!port.getIsUp()) return 'off';
  if (!port.hasCarrier()) return 'no-carrier';
  if (net.masterOf(name) !== null) return 'enslaved';
  const netdev = net.netdevOf(name);
  const slaves = netdev?.kind === 'bond' ? netdev.slaves : [];
  const everySlaveCarries = slaves.every((slave) => {
    const member = net.getPorts().get(slave);
    return member !== undefined && member.getIsUp() && member.hasCarrier();
  });
  return everySlaveCarries ? 'carrier' : 'degraded-carrier';
}

function operationalStateOf(carrier: CarrierState, address: AddressState): OperationalState {
  if (rank(CARRIER_STATES, carrier) < rank(CARRIER_STATES, 'carrier') || address === 'off') return carrier;
  if (address === 'routable') return 'routable';
  return carrier === 'carrier' ? 'degraded' : 'enslaved';
}

function onlineStateOf(
  requirement: OnlineRequirement | null, operational: OperationalState, ipv4: AddressState, ipv6: AddressState,
): LinkState['online'] {
  if (requirement === null || !requirement.required) return null;
  const level = (state: OperationalState): number => rank(OPERATIONAL_STATES, state);
  if (level(operational) < level(requirement.least) || level(operational) > level(requirement.most)) return 'offline';
  const demanded: AddressState = level(requirement.least) >= level('routable') ? 'routable' : level(requirement.least) >= level('degraded') ? 'degraded' : 'off';
  const satisfied = (state: AddressState): boolean => rank(ADDRESS_STATES, state) >= rank(ADDRESS_STATES, demanded);
  const { family } = requirement;
  if ((family === 'ipv4' || family === 'both') && !satisfied(ipv4)) return 'offline';
  if ((family === 'ipv6' || family === 'both') && !satisfied(ipv6)) return 'offline';
  return 'online';
}

export function hasFinishedConfiguring(plan: NetworkdLinkPlan, port: Port, lease: DHCPClientLease | null): boolean {
  if (!port.getIsUp() || !port.hasCarrier()) return false;
  return plan.dhcp === 'no' || lease !== null || port.getIPv6Addresses().some(({ origin }) => origin === 'dhcpv6' || origin === 'slaac');
}

export function deriveLinkState(deps: LinkStateDeps, name: string): LinkState | null {
  const port = deps.net.getPorts().get(name);
  if (port === undefined) return null;
  const primary = port.getIPAddress();
  const ipv4Address = addressStateOf([...(primary === null ? [] : [primary]), ...port.getSecondaryIPs().map(({ ip }) => ip)].map(scopeOf));
  const ipv6Address = addressStateOf(port.getIPv6Addresses().map((entry) => scopeOf(entry.address)));
  const address = greatest(ADDRESS_STATES, [ipv4Address, ipv6Address], 'off');
  const carrier = carrierStateOf(deps.net, name, port);
  const operational = operationalStateOf(carrier, address);
  const network = deps.networkFor(name);
  return {
    index: deps.net.getIfIndex(name), name, setup: deps.setupStateOf(name), operational, carrier, address, ipv4Address, ipv6Address,
    online: onlineStateOf(network?.online ?? null, operational, ipv4Address, ipv6Address), network, lease: deps.leaseOf(name),
  };
}

export function deriveLinkStates(deps: LinkStateDeps): LinkState[] {
  return [...deps.net.getPorts().keys()].flatMap((name) => deriveLinkState(deps, name) ?? []).sort((a, b) => a.index - b.index);
}

export function managerStateOf(links: readonly LinkState[]): ManagerState {
  const counted = links.filter(({ name }) => name !== LOOPBACK_LINK);
  const carrier = greatest(CARRIER_STATES, counted.map((link) => link.carrier), 'off');
  const online = counted.filter((link) => link.online === 'online').length;
  const offline = counted.filter((link) => link.online === 'offline').length;
  return {
    operational: greatest(OPERATIONAL_STATES, counted.map((link) => link.operational), 'off'),
    carrier: carrier === 'enslaved' ? 'carrier' : carrier,
    address: greatest(ADDRESS_STATES, counted.map((link) => link.address), 'off'),
    ipv4Address: greatest(ADDRESS_STATES, counted.map((link) => link.ipv4Address), 'off'),
    ipv6Address: greatest(ADDRESS_STATES, counted.map((link) => link.ipv6Address), 'off'),
    online: online > 0 ? (offline > 0 ? 'partial' : 'online') : offline > 0 ? 'offline' : null,
  };
}
