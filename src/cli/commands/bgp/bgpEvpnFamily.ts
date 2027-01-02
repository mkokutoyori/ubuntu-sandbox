import type { CommandSpec } from '../../CommandTable';
import type { ArgumentSpec } from '../../ArgumentTypes';

export interface BgpEvpnHost {
  openProcess(asn: number): string;
  removeProcess(): string;
  setRouterId(address: string): string;
  setNeighborRemoteAs(address: string, asn: number): string;
  setNeighborUpdateSource(address: string, interfaceName: string): string;
  setNeighborShutdown(address: string, shutdown: boolean): string;
  removeNeighbor(address: string): string;
  openEvpnFamily(): string;
  openVrfFamily(vrf: string): string;
  setVrfAdvertisesEvpn(on: boolean): string;
  closeEvpnFamily(): string;
  activateNeighbor(address: string, active: boolean): string;
  setRetainRouteTargetAll(on: boolean): string;
  setRouteReflectorClient(address: string, client: boolean): string;
  setNextHopUnchanged(address: string, paths: 'internal' | 'all' | undefined): string;
  setRewriteTargetAsn(on: boolean): string;
  setClusterId(id: string | undefined): string;
  showEvpnSummary(): string;
  showEvpnRoutes(routeType: number | null): string;
  showEvpnNeighbors(address: string | null): string;
}

const neighbor: ArgumentSpec = { name: 'neighbor', type: 'IP_ADDR', description: 'Neighbor address' };
const asn: ArgumentSpec = { name: 'asn', type: 'INT', range: [1, 4294967295], description: 'Autonomous system number' };
const routeType: ArgumentSpec = {
  name: 'type', type: 'ENUM', description: 'EVPN route type',
  values: [
    { keyword: '2', description: 'MAC/IP advertisement route' },
    { keyword: '3', description: 'Inclusive multicast Ethernet tag route' },
    { keyword: '5', description: 'IP prefix route' },
  ],
};

export function bgpEvpnFamily(host: () => BgpEvpnHost): CommandSpec[] {
  const routerModes = ['config-router', 'config-router-af'];
  return [{
    id: 'router-bgp', path: ['router', 'bgp', asn], modes: ['config'], minPrivilege: 15,
    description: 'Border Gateway Protocol (BGP)', undoDescription: 'Border Gateway Protocol (BGP)',
    run: (_session, args) => host().openProcess(Number(args.asn)),
    undo: () => host().removeProcess(),
  }, {
    id: 'bgp-router-id', path: ['bgp', 'router-id', { name: 'id', type: 'IP_ADDR', description: 'Manually configured router identifier' }],
    modes: ['config-router'], minPrivilege: 15, description: 'Override configured router identifier',
    run: (_session, args) => host().setRouterId(args.id),
  }, {
    id: 'bgp-cluster-id', path: ['bgp', 'cluster-id', { name: 'id', type: 'IP_ADDR', description: 'Route-Reflector Cluster-id in IP address format' }],
    modes: ['config-router'], minPrivilege: 15, description: 'Configure Route-Reflector Cluster-id', undoDescription: 'Configure Route-Reflector Cluster-id',
    undoOmitsArguments: true,
    run: (_session, args) => host().setClusterId(args.id), undo: () => host().setClusterId(undefined),
  }, {
    id: 'bgp-neighbor-remote-as', path: ['neighbor', neighbor, 'remote-as', asn],
    modes: ['config-router'], minPrivilege: 15, description: 'Specify a BGP neighbor',
    undoDescription: 'Remove a BGP neighbor',
    run: (_session, args) => host().setNeighborRemoteAs(args.neighbor, Number(args.asn)),
    undo: (_session, args) => host().removeNeighbor(args.neighbor),
  }, {
    id: 'bgp-neighbor-update-source', path: ['neighbor', neighbor, 'update-source', { name: 'interface', type: 'INTERFACE', description: 'Interface used as the source of the session' }],
    modes: ['config-router'], minPrivilege: 15, description: 'Source of routing updates',
    run: (_session, args) => host().setNeighborUpdateSource(args.neighbor, args.interface),
  }, {
    id: 'bgp-neighbor-shutdown', path: ['neighbor', neighbor, 'shutdown'],
    modes: ['config-router'], minPrivilege: 15, description: 'Administratively shut down this neighbor',
    undoDescription: 'Administratively bring up this neighbor',
    run: (_session, args) => host().setNeighborShutdown(args.neighbor, true),
    undo: (_session, args) => host().setNeighborShutdown(args.neighbor, false),
  }, {
    id: 'bgp-address-family-l2vpn-evpn', path: ['address-family', 'l2vpn', 'evpn'],
    modes: ['config-router', 'config-router-af'], minPrivilege: 15,
    description: 'Address family L2VPN EVPN', run: () => host().openEvpnFamily(),
  }, {
    id: 'bgp-address-family-ipv4-vrf', path: ['address-family', 'ipv4', 'vrf', { name: 'vrf', type: 'WORD', description: 'VRF name' }],
    modes: ['config-router', 'config-router-af'], minPrivilege: 15,
    description: 'Address family IPv4 of a VRF', run: (_session, args) => host().openVrfFamily(args.vrf),
  }, {
    id: 'bgp-vrf-advertise-l2vpn-evpn', path: ['advertise', 'l2vpn', 'evpn'], modes: ['config-router-af'], minPrivilege: 15,
    description: 'Advertise the VRF routes as EVPN IP prefix routes', undoDescription: 'Stop advertising the VRF routes as EVPN IP prefix routes',
    run: () => host().setVrfAdvertisesEvpn(true), undo: () => host().setVrfAdvertisesEvpn(false),
  }, {
    id: 'bgp-evpn-neighbor-activate', path: ['neighbor', neighbor, 'activate'],
    modes: ['config-router-af'], minPrivilege: 15, description: 'Enable the Address Family for this Neighbor',
    undoDescription: 'Disable the Address Family for this Neighbor',
    run: (_session, args) => host().activateNeighbor(args.neighbor, true),
    undo: (_session, args) => host().activateNeighbor(args.neighbor, false),
  }, {
    id: 'bgp-evpn-neighbor-route-reflector-client', path: ['neighbor', neighbor, 'route-reflector-client'],
    modes: ['config-router-af'], minPrivilege: 15, description: 'Configure a neighbor as Route Reflector client',
    undoDescription: 'Configure a neighbor as Route Reflector client',
    run: (_session, args) => host().setRouteReflectorClient(args.neighbor, true),
    undo: (_session, args) => host().setRouteReflectorClient(args.neighbor, false),
  }, {
    id: 'bgp-evpn-neighbor-next-hop-unchanged', path: ['neighbor', neighbor, 'next-hop-unchanged', { name: 'paths', type: 'ENUM', optional: true, description: 'Paths whose next hop is kept', values: [{ keyword: 'allpaths', description: 'Propagate next hop unchanged for all paths (iBGP and eBGP) to this neighbor' }] }],
    modes: ['config-router-af'], minPrivilege: 15, description: 'Propagate next hop unchanged for iBGP paths to this neighbor',
    undoDescription: 'Propagate next hop unchanged for iBGP paths to this neighbor',
    run: (_session, args) => host().setNextHopUnchanged(args.neighbor, args.paths === undefined ? 'internal' : 'all'),
    undo: (_session, args) => host().setNextHopUnchanged(args.neighbor, undefined),
  }, {
    id: 'bgp-rewrite-evpn-rt-asn', path: ['rewrite-evpn-rt-asn'],
    modes: ['config-router-af'], minPrivilege: 15, description: 'Rewrite the ASN portion of the EVPN route target extended community',
    undoDescription: 'Stop rewriting the ASN portion of the EVPN route target extended community',
    run: () => host().setRewriteTargetAsn(true), undo: () => host().setRewriteTargetAsn(false),
  }, {
    id: 'bgp-evpn-retain-route-target-all', path: ['retain', 'route-target', 'all'],
    modes: ['config-router-af'], minPrivilege: 15, description: 'Retain all route-targets',
    undoDescription: 'Retain all route-targets',
    run: () => host().setRetainRouteTargetAll(true),
    undo: () => host().setRetainRouteTargetAll(false),
  }, {
    id: 'bgp-exit-address-family', path: ['exit-address-family'], modes: routerModes.slice(1), minPrivilege: 15,
    description: 'Exit from Address Family configuration mode',
    run: () => host().closeEvpnFamily(),
  }, {
    id: 'show-bgp-l2vpn-evpn-summary', path: ['show', 'bgp', 'l2vpn', 'evpn', 'summary'], modes: ['user', 'privileged'], minPrivilege: 1,
    description: 'Summary of BGP neighbor status', run: () => host().showEvpnSummary(),
  }, {
    id: 'show-bgp-l2vpn-evpn-route-type', path: ['show', 'bgp', 'l2vpn', 'evpn', 'route-type', routeType], modes: ['user', 'privileged'], minPrivilege: 1,
    description: 'Display EVPN routes of one route type', run: (_session, args) => host().showEvpnRoutes(Number(args.type)),
  }, {
    id: 'show-bgp-l2vpn-evpn', path: ['show', 'bgp', 'l2vpn', 'evpn'], modes: ['user', 'privileged'], minPrivilege: 1,
    description: 'Display L2VPN EVPN routes', run: () => host().showEvpnRoutes(null),
  }, {
    id: 'show-ip-bgp-l2vpn-evpn-neighbors', path: ['show', 'ip', 'bgp', 'l2vpn', 'evpn', 'neighbors', { name: 'neighbor', type: 'IP_ADDR', optional: true, description: 'Neighbor address' }],
    modes: ['user', 'privileged'], minPrivilege: 1,
    description: 'Detailed information on TCP and BGP neighbor connections',
    run: (_session, args) => host().showEvpnNeighbors(args.neighbor ?? null),
  }];
}
