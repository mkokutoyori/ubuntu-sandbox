import type { CommandSpec } from '../../CommandTable';
import type { ArgumentSpec } from '../../ArgumentTypes';

export interface EvpnFabricHost {
  openInstance(id: number): string;
  removeInstance(id: number): string;
  setEncapsulationVxlan(): string;
  openVlanConfiguration(vlan: number): string;
  bindEvpnInstance(evi: number, vni: number): string;
  unbindEvpnInstance(): string;
  openNve(): string;
  removeNve(): string;
  setNveSource(interfaceName: string): string;
  setHostReachabilityBgp(on: boolean): string;
  addNveMember(vni: number): string;
  addNveVrfMember(vni: number, vrf: string): string;
  removeNveVrfMember(vni: number): string;
  removeNveMember(vni: number): string;
  showNveVni(): string;
  showNvePeers(): string;
  showNveInterface(detail: boolean): string;
}

const evi: ArgumentSpec = { name: 'evi', type: 'INT', range: [1, 65535], description: 'EVPN instance identifier' };
const vlan: ArgumentSpec = { name: 'vlan', type: 'VLAN_ID', description: 'VLAN identifier' };
const vni: ArgumentSpec = { name: 'vni', type: 'INT', range: [4096, 16777215], description: 'VXLAN network identifier' };

export function evpnFabricFamily(host: () => EvpnFabricHost): CommandSpec[] {
  return [{
    id: 'l2vpn-evpn-instance', path: ['l2vpn', 'evpn', 'instance', evi, 'vlan-based'], modes: ['config'], minPrivilege: 15,
    description: 'Configure a VLAN-based EVPN instance', undoDescription: 'Remove an EVPN instance',
    run: (_session, args) => host().openInstance(Number(args.evi)),
    undo: (_session, args) => host().removeInstance(Number(args.evi)),
  }, {
    id: 'evpn-encapsulation-vxlan', path: ['encapsulation', 'vxlan'], modes: ['config-evpn-evi'], minPrivilege: 15,
    description: 'Set the VXLAN encapsulation', run: () => host().setEncapsulationVxlan(),
  }, {
    id: 'vlan-configuration', path: ['vlan', 'configuration', vlan], modes: ['config'], minPrivilege: 15,
    description: 'Configure a VLAN without creating it', run: (_session, args) => host().openVlanConfiguration(Number(args.vlan)),
  }, {
    id: 'vlan-configuration-member-evpn', path: ['member', 'evpn-instance', evi, 'vni', vni], modes: ['config-vlan-config'], minPrivilege: 15,
    description: 'Bind the VLAN to an EVPN instance and a VNI', undoDescription: 'Unbind the VLAN from its EVPN instance',
    run: (_session, args) => host().bindEvpnInstance(Number(args.evi), Number(args.vni)),
    undo: () => host().unbindEvpnInstance(),
  }, {
    id: 'interface-nve', path: ['interface', 'nve1'], modes: ['config', 'config-if', 'config-if-nve'], minPrivilege: 15,
    description: 'Network Virtualization Edge interface', undoDescription: 'Remove the NVE interface',
    run: () => host().openNve(), undo: () => host().removeNve(),
  }, {
    id: 'nve-source-interface', path: ['source-interface', { name: 'source', type: 'WORD', description: 'Interface whose address is the VTEP address' }],
    modes: ['config-if-nve'], minPrivilege: 15, description: 'Set the VTEP source interface',
    run: (_session, args) => host().setNveSource(args.source),
  }, {
    id: 'nve-host-reachability', path: ['host-reachability', 'protocol', 'bgp'], modes: ['config-if-nve'], minPrivilege: 15,
    description: 'Learn host reachability through BGP', undoDescription: 'Stop learning host reachability through BGP',
    run: () => host().setHostReachabilityBgp(true), undo: () => host().setHostReachabilityBgp(false),
  }, {
    id: 'nve-member-vni', path: ['member', 'vni', vni, 'ingress-replication'], modes: ['config-if-nve'], minPrivilege: 15,
    description: 'Add a VNI to the NVE interface with ingress replication', undoDescription: 'Remove a VNI from the NVE interface',
    run: (_session, args) => host().addNveMember(Number(args.vni)),
    undo: (_session, args) => host().removeNveMember(Number(args.vni)),
  }, {
    id: 'nve-member-vni-vrf', path: ['member', 'vni', vni, 'vrf', { name: 'vrf', type: 'WORD', description: 'VRF routed through this layer 3 VNI' }],
    modes: ['config-if-nve'], minPrivilege: 15, description: 'Add a layer 3 VNI bound to a VRF to the NVE interface',
    undoDescription: 'Remove a layer 3 VNI from the NVE interface',
    run: (_session, args) => host().addNveVrfMember(Number(args.vni), args.vrf),
    undo: (_session, args) => host().removeNveVrfMember(Number(args.vni)),
  }, {
    id: 'show-nve-vni', path: ['show', 'nve', 'vni'], modes: ['user', 'privileged'], minPrivilege: 1,
    description: 'Display the VNIs of the NVE interface', run: () => host().showNveVni(),
  }, {
    id: 'show-nve-interface', path: ['show', 'nve', 'interface', { name: 'selection', type: 'REST', optional: true, description: '[nve1] [detail]' }],
    modes: ['user', 'privileged'], minPrivilege: 1, description: 'Display the NVE interface',
    run: (_session, args) => host().showNveInterface(/\bdetail\b/i.test(args.selection ?? '')),
  }, {
    id: 'show-nve-peers', path: ['show', 'nve', 'peers'], modes: ['user', 'privileged'], minPrivilege: 1,
    description: 'Display the VTEP peers learned through BGP', run: () => host().showNvePeers(),
  }];
}
