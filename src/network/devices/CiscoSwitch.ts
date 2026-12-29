/**
 * CiscoSwitch - Cisco Catalyst 3560 Multilayer Switch
 *
 * Cisco-specific behaviors:
 *   - Port naming: FastEthernet0/X (first 24), GigabitEthernet0/X (25+)
 *   - STP: PortFast enabled by default → ports start in forwarding state
 *   - VLAN deletion: access ports become suspended/inactive
 *     They don't forward traffic until the VLAN is recreated.
 *   - VLAN recreation: suspended ports are reactivated automatically
 *   - CLI: CiscoSwitchShell (IOS-style user/privileged/config modes)
 *   - Boot: Cisco IOS C3560 format
 */

import { errDisabledMessage, errRecoverMessage } from '@/network/errdisable/errdisableMessages';
import { ciscoSshIdentification } from '@/network/protocols/ssh/serverIdentification';
import { DeviceType, EthernetFrame, ETHERTYPE_IPV4, ETHERTYPE_ARP, IPv4Packet, IPAddress, MACAddress, SubnetMask } from '../core/types';
import type { ARPPacket } from '../core/types';
import type { UDPPacket } from '../core/types';
import { ServicePolicyPolicer } from '../qos/ServicePolicyPolicer';
import { selectBundleMember, DEFAULT_LOAD_BALANCE, type LoadBalanceMethod } from '@/network/lacp/loadBalance';
import { AgentRegistry } from './AgentRegistry';
import { cdpToNeighborDTO, lldpToNeighborDTO } from './inspection/neighborConverters';
import { Switch, STPPortState, type SwitchportMode } from './Switch';
import { vrfStoreOf, type VrfHost } from './shells/cisco/ciscoVrfStore';
import type { ISwitchShell } from './shells/ISwitchShell';
import { C3560_SOFTWARE, CISCO_COPYRIGHT, ciscoSoftwareDescriptor, type CiscoSoftwareIdentity } from './shells/cisco/CiscoPlatform';
import { effectiveIosSshAlgorithms, iosSshClientProfile, iosSshTransportPolicy } from './router/security/CiscoSshAlgorithms';
import type { SshClientProfile } from '../protocols/ssh/SshClientProfile';
import type { SshHostKey } from '../protocols/ssh/SshHostKey';
import type { DeviceHostKeySpec } from '../protocols/ssh/server/DeviceHostKey';
import { rsaHostKeySpecOf } from './router/pki/KeyFamilies';
import type { SshTransportPolicy } from '../protocols/ssh/server/ISshServerContext';
import { CiscoSwitchShell } from './shells/CiscoSwitchShell';
import { CdpAgent } from '../cdp/CdpAgent';
import { ETHERTYPE_CDP } from '../cdp/types';
import { LldpAgent } from '../lldp/LldpAgent';
import { ETHERTYPE_LLDP } from '../lldp/types';
import { DtpAgent } from '../dtp/DtpAgent';
import { ETHERTYPE_DTP, type DtpOperationalMode } from '../dtp/types';
import { StpAgent, type StpForwardState } from '../stp/StpAgent';
import { ETHERTYPE_STP } from '../stp/types';
import { LacpAgent } from '../lacp/LacpAgent';
import { ETHERTYPE_LACP } from '../lacp/types';
import { VtpAgent } from '../vtp/VtpAgent';
import { ETHERTYPE_VTP } from '../vtp/types';
import { UdldAgent } from '../udld/UdldAgent';
import { MkaAgent } from '../macsec/MkaAgent';
import { MacsecConfigStore } from '../macsec/MacsecConfig';
import { ETHERTYPE_UDLD } from '../udld/types';
import { IgmpSnoopingAgent } from '../igmp-snooping/IgmpSnoopingAgent';
import { PimSnoopingAgent } from '../pim-snooping/PimSnoopingAgent';
import { SyslogAgent } from '../syslog/SyslogAgent';
import { Dot1xAgent } from '../dot1x/Dot1xAgent';
import { ETHERTYPE_EAPOL } from '../dot1x/types';
import type { NeighborDTO } from './inspection/DeviceStateView';
import type { IEventBus } from '@/events/EventBus';
import type { TimerHandle } from '@/events/Scheduler';
import { SwitchBgp } from './switch/SwitchBgp';
import { EvpnFabric } from '../evpn/EvpnFabric';
import { VxlanAgent } from '../vxlan/VxlanAgent';
import { ErrdisableAgent } from '../errdisable/ErrdisableAgent';
import { Logger } from '../core/Logger';
import { simulationNowMs } from '../core/SystemClock';
import { getSecurityConfig } from './shells/cisco/CiscoSecurityCommands';
import type { RouterSftpSource } from '../protocols/ssh/sftp/RouterSftpFileSystem';
import { ciscoSftpSource } from './shells/cisco/CiscoSftpSource';
import { ciscoShortInterfaceName } from './shells/cisco/CiscoCommonShow';
import type { SshServerConfig } from '../protocols/ssh/server/ISshServerContext';
import { RouterDebugService, toCiscoMac } from './router/diag/RouterDebugService';
import { ArchiveService } from './router/archive/ArchiveService';

const EVPN_DUPLICATE_MAX_MOVES = 5;
const EVPN_DUPLICATE_WINDOW_MS = 180_000;
const EVPN_DUPLICATE_RECOVERY_MS = 1_800_000;

export class CiscoSwitch extends Switch {
  private readonly agents = new AgentRegistry();
  readonly errdisableAgent: ErrdisableAgent;
  private switchBgp: SwitchBgp | null = null;

  getSwitchBgp(): SwitchBgp {
    if (this.switchBgp === null) {
      this.switchBgp = new SwitchBgp({
        id: this.id,
        getBus: () => this.getBus(),
        getScheduler: () => this.getScheduler(),
        getTcpStack: () => this.getTcpStack(),
        l3AddressPorts: () => this.l3AddressPorts(),
      });
      const bgp = this.switchBgp;
      bgp.setEvpnSource(
        () => this.evpnFabric.localRoutes({
          asn: bgp.engine.asn, routerId: bgp.engine.getRouterId(), vtepAddress: this.evpnVtepAddress(),
          learnedMacs: this.getMACTable().filter((entry) => entry.type === 'dynamic').map((entry) => {
            const ip = this.hostIps.get(`${entry.vlan}|${String(entry.mac).toLowerCase()}`);
            return { mac: String(entry.mac), vlan: entry.vlan, timestamp: entry.timestamp, ...(ip === undefined ? {} : { ip }) };
          }),
          macSequence: (vni, mac, timestamp) => this.macSequenceFor(vni, mac, timestamp),
          routerMac: this.getBridgeMac().toString().toLowerCase(),
          vrfs: (name) => this.fabricVrfView(name),
        }),
        () => [...this.evpnFabric.importRouteTargets(bgp.engine.asn), ...this.l3ImportRouteTargets(bgp.engine.asn)],
      );
      bgp.setEvpnChanged(() => this.markOverlayDirty());
      this.getBus().subscribeWhere('switch.mac.learned', (payload) => payload.deviceId === this.id, () => { if (this.hasSwitchBgp()) bgp.resyncEvpn(); });
    }
    return this.switchBgp;
  }

  readonly evpnFabric = new EvpnFabric();
  private vxlan: VxlanAgent | null = null;
  private readonly hostIps = new Map<string, string>();
  private readonly remoteHosts = new Map<string, string>();
  private readonly macSequences = new Map<string, number>();
  private readonly supersededAt = new Map<string, number>();

  private readonly macMoves = new Map<string, { count: number; windowStart: number; duplicateSince?: number }>();

  private recordMacMove(vni: number, mac: string): void {
    const key = `${vni}|${mac}`;
    const now = simulationNowMs();
    const held = this.macMoves.get(key);
    const fresh = held === undefined || now - held.windowStart > EVPN_DUPLICATE_WINDOW_MS;
    const entry = fresh ? { count: 0, windowStart: now } : held;
    entry.count += 1;
    if (entry.count >= EVPN_DUPLICATE_MAX_MOVES && entry.duplicateSince === undefined) {
      entry.duplicateSince = now;
      this.getBus().publish({ topic: 'evpn.mac.duplicate', payload: { deviceId: this.id, hostname: this.getHostname(), vni, mac, moves: entry.count } });
      Logger.warn(this.id, 'evpn:duplicate-mac', `${this.name}: VNI ${vni} MAC ${mac} detected as duplicate after ${entry.count} moves in ${EVPN_DUPLICATE_WINDOW_MS / 1000}s`);
    }
    this.macMoves.set(key, entry);
  }

  private readonly remoteSequences = new Map<string, number>();

  private noteRemoteSequence(vni: number, mac: string, sequence: number): void {
    const key = `${vni}|${mac}`;
    const seen = this.remoteSequences.get(key);
    this.remoteSequences.set(key, sequence);
    if (seen !== undefined && sequence > seen) this.recordMacMove(vni, mac);
  }

  isDuplicateMac(vni: number, mac: string): boolean {
    const key = `${vni}|${mac}`;
    const entry = this.macMoves.get(key);
    if (entry?.duplicateSince === undefined) return false;
    if (simulationNowMs() - entry.duplicateSince > EVPN_DUPLICATE_RECOVERY_MS) { this.macMoves.delete(key); return false; }
    return true;
  }

  private macSequenceFor(vni: number, mac: string, refreshedAt: number): number | null {
    const key = `${vni}|${mac}`;
    if (this.isDuplicateMac(vni, mac)) return null;
    const bgp = this.switchBgp;
    const remote = bgp === null ? [] : bgp.evpnRoutes().filter((candidate) => candidate.imported
      && candidate.route.routeType === 2 && candidate.route.ip === undefined && candidate.route.mac === mac && candidate.route.labels[0] === vni);
    const heard = remote.length === 0 ? undefined : Math.max(...remote.map((candidate) => candidate.macMobilitySequence ?? 0));
    const own = this.macSequences.get(key);
    const supersededAt = this.supersededAt.get(key);
    if (supersededAt !== undefined) {
      if (refreshedAt <= supersededAt) return null;
      this.supersededAt.delete(key);
    }
    if (heard === undefined) { this.macSequences.set(key, own ?? 0); return own ?? 0; }
    if (own === undefined) { this.recordMacMove(vni, mac); this.macSequences.set(key, heard + 1); return heard + 1; }
    if (heard > own) {
      this.recordMacMove(vni, mac);
      this.macSequences.delete(key);
      this.supersededAt.set(key, refreshedAt);
      return null;
    }
    return own;
  }

  private readonly overlayRoutes = new Map<string, Array<{ network: IPAddress; prefixLength: number; vtep: string; routerMac: string }>>();

  private vrfInstance(name: string) { return vrfStoreOf(this as unknown as VrfHost).get(name); }

  private fabricVrfView(name: string) {
    const vrf = this.vrfInstance(name);
    const prefixes = this.getSvis()
      .filter((svi) => svi.vrf === name && svi.ip !== undefined && svi.mask !== undefined && this.isSviLineUp(svi))
      .map((svi) => ({ network: svi.ip!.networkAddress(svi.mask!).toString(), prefixLength: svi.mask!.toCIDR() }));
    return { name, rd: vrf?.rd, exportRouteTargets: vrf?.rts.export ?? [], prefixes };
  }

  private l3ImportRouteTargets(asn: number): readonly string[] {
    return this.evpnFabric.servedL3Bindings().flatMap((binding) => {
      const imports = this.vrfInstance(binding.vrf)?.rts.import ?? [];
      return imports.length > 0 ? imports : [this.evpnFabric.defaultVrfRouteTarget(asn, binding.vni)];
    });
  }

  protected override overlayRouteOut(vrf: string, packet: IPv4Packet): boolean {
    const binding = this.evpnFabric.servedL3Bindings().find((candidate) => candidate.vrf === vrf);
    if (binding === undefined) return false;
    let best: { network: IPAddress; prefixLength: number; vtep: string; routerMac: string } | undefined;
    for (const route of this.overlayRoutes.get(vrf) ?? []) {
      const mask = SubnetMask.fromCIDR(route.prefixLength);
      if (!packet.destinationIP.isInSameSubnet(route.network, mask)) continue;
      if (best === undefined || route.prefixLength > best.prefixLength) best = route;
    }
    if (best === undefined) return false;
    this.syncOverlay();
    const frame: EthernetFrame = {
      srcMAC: this.getBridgeMac(), dstMAC: new MACAddress(best.routerMac), etherType: ETHERTYPE_IPV4, payload: packet,
    };
    return this.getVxlanAgent().encapsulateAndSend(binding.vni, frame);
  }

  private overlayDirty = true;

  markOverlayDirty(): void { this.overlayDirty = true; }

  getVxlanAgent(): VxlanAgent {
    if (this.vxlan === null) {
      this.vxlan = new VxlanAgent({
        id: this.id,
        name: this.name,
        getHostname: () => this.getHostname(),
        getPort: (name) => this.getPort(name),
        getPorts: () => this.getPorts(),
        sendFrame: (portName, frame) => { this.sendFrame(portName, frame); },
        sendIpv4Packet: (request) => {
          const udp = request.payload as UDPPacket;
          return this.sendUdpDatagram({
            destination: request.destination, destinationPort: udp.destinationPort, sourcePort: udp.sourcePort,
            payload: udp.payload, payloadBytes: request.payloadBytes - 8, ...(request.source === undefined ? {} : { source: request.source }),
          });
        },
        onVxlanDecapsulated: (vni, inner) => {
          const binding = this.evpnFabric.servedBindings().find((candidate) => candidate.vni === vni);
          if (binding !== undefined) { this.overlayDeliver(binding.vlan, inner); return; }
          const l3 = this.evpnFabric.servedL3Bindings().find((candidate) => candidate.vni === vni);
          if (l3 !== undefined && inner.etherType === ETHERTYPE_IPV4 && inner.dstMAC.toString().toLowerCase() === this.getBridgeMac().toString().toLowerCase()) {
            this.routeFromOverlay(l3.vrf, inner.payload as IPv4Packet);
          }
        },
      }, () => this.getBus());
    }
    return this.vxlan;
  }

  private syncOverlay(): void {
    if (!this.overlayDirty) return;
    this.overlayDirty = false;
    const agent = this.getVxlanAgent();
    this.remoteHosts.clear();
    this.syncL3Overlay();
    const served = this.evpnFabric.servedBindings();
    const l3 = this.evpnFabric.servedL3Bindings();
    agent.setVniMembers('nve1', this.evpnVtepAddress(), [...served.map((binding) => binding.vni), ...l3.map((binding) => binding.vni)]);
    const bgp = this.switchBgp;
    const remote = bgp === null ? [] : bgp.evpnRoutes().filter((route) => route.imported);
    for (const binding of this.evpnFabric.bindingList()) {
      const routeTarget = bgp === null ? '' : this.evpnFabric.routeTargetOf(bgp.engine.asn, binding.evi);
      const inVni = remote.filter((route) => route.routeTargets.includes(routeTarget));
      const isServed = served.some((candidate) => candidate.vni === binding.vni);
      agent.setRemoteVteps(binding.vni, isServed ? inVni.filter((route) => route.route.routeType === 3).map((route) => (route.route as { originatorIp: string }).originatorIp) : []);
      for (const route of isServed ? inVni : []) {
        if (route.route.routeType === 2 && route.route.ip !== undefined) this.remoteHosts.set(`${binding.vni}|${route.route.ip}`, route.route.mac);
      }
      const controlPlane = isServed
        ? [...inVni.filter((route) => route.route.routeType === 2 && route.route.ip === undefined)
          .reduce((best, route) => {
            const mac = (route.route as { mac: string }).mac;
            if (this.isDuplicateMac(binding.vni, mac)) return best;
            const held = best.get(mac);
            if (held === undefined || (route.macMobilitySequence ?? 0) > held.sequence) best.set(mac, { mac, remoteVtepIp: route.nextHop, sequence: route.macMobilitySequence ?? 0 });
            return best;
          }, new Map<string, { mac: string; remoteVtepIp: string; sequence: number }>()).values()]
        : [];
      for (const entry of controlPlane) this.noteRemoteSequence(binding.vni, entry.mac, entry.sequence);
      agent.setControlPlaneMacs(binding.vni, controlPlane);
    }
  }

  private syncL3Overlay(): void {
    const agent = this.getVxlanAgent();
    const bgp = this.switchBgp;
    const remote = bgp === null ? [] : bgp.evpnRoutes().filter((route) => route.imported);
    this.overlayRoutes.clear();
    for (const binding of this.evpnFabric.servedL3Bindings()) {
      const imports = this.vrfInstance(binding.vrf)?.rts.import ?? [];
      const wanted = imports.length > 0 ? imports : [this.evpnFabric.defaultVrfRouteTarget(bgp?.engine.asn ?? 0, binding.vni)];
      const routes: Array<{ network: IPAddress; prefixLength: number; vtep: string; routerMac: string }> = [];
      for (const entry of remote) {
        if (entry.route.routeType !== 5 || entry.routerMac === undefined || !entry.routeTargets.some((target) => wanted.includes(target))) continue;
        routes.push({ network: new IPAddress(entry.route.network), prefixLength: entry.route.prefixLength, vtep: entry.nextHop, routerMac: entry.routerMac });
      }
      this.overlayRoutes.set(binding.vrf, routes);
      const macs = new Map<string, { mac: string; remoteVtepIp: string; sequence: number }>();
      for (const route of routes) macs.set(route.routerMac, { mac: route.routerMac, remoteVtepIp: route.vtep, sequence: 0 });
      agent.setRemoteVteps(binding.vni, [...new Set(routes.map((route) => route.vtep))]);
      agent.setControlPlaneMacs(binding.vni, [...macs.values()]);
    }
  }

  private vniOfVlan(vlan: number): number | undefined {
    return this.evpnFabric.servedBindings().find((binding) => binding.vlan === vlan)?.vni;
  }

  protected override overlayObserve(vlan: number, frame: EthernetFrame): void {
    if (frame.etherType !== ETHERTYPE_ARP || this.vniOfVlan(vlan) === undefined) return;
    const arp = frame.payload as ARPPacket | undefined;
    if (arp === undefined || arp.type !== 'arp' || arp.senderIP.toString() === '0.0.0.0') return;
    const key = `${vlan}|${arp.senderMAC.toString().toLowerCase()}`;
    if (this.hostIps.get(key) === arp.senderIP.toString()) return;
    this.hostIps.set(key, arp.senderIP.toString());
    if (this.hasSwitchBgp()) this.getSwitchBgp().resyncEvpn();
  }

  protected override overlayIntercept(vlan: number, ingressPort: string, frame: EthernetFrame): boolean {
    if (frame.etherType !== ETHERTYPE_ARP) return false;
    const vni = this.vniOfVlan(vlan);
    const arp = frame.payload as ARPPacket | undefined;
    if (vni === undefined || arp === undefined || arp.type !== 'arp' || arp.operation !== 'request') return false;
    this.syncOverlay();
    const owner = this.remoteHosts.get(`${vni}|${arp.targetIP.toString()}`);
    if (owner === undefined) return false;
    const ownerMac = new MACAddress(owner);
    this.overlayReply(ingressPort, vlan, {
      srcMAC: ownerMac, dstMAC: arp.senderMAC, etherType: ETHERTYPE_ARP,
      payload: { type: 'arp', operation: 'reply', senderMAC: ownerMac, senderIP: arp.targetIP, targetMAC: arp.senderMAC, targetIP: arp.senderIP } as ARPPacket,
    });
    return true;
  }

  protected override overlayKnows(vlan: number, mac: string): boolean {
    this.syncOverlay();
    const vni = this.vniOfVlan(vlan);
    return vni !== undefined && this.getVxlanAgent().hasRemoteMac(vni, mac);
  }

  protected override overlayEmit(vlan: number, frame: EthernetFrame): void {
    this.syncOverlay();
    const vni = this.vniOfVlan(vlan);
    if (vni !== undefined) this.getVxlanAgent().encapsulateAndSend(vni, frame);
  }

  protected override overlayReceive(source: IPAddress, udp: UDPPacket): boolean {
    this.syncOverlay();
    return this.vxlan?.handleUdp('', source, udp) ?? false;
  }

  evpnVtepAddress(): string | null {
    const source = this.evpnFabric.nveSource();
    if (source === null) return null;
    const entry = this.l3AddressPorts().find(([name]) => name.toLowerCase() === source.toLowerCase());
    return entry?.[1].getIPAddress()?.toString() ?? null;
  }

  hasSwitchBgp(): boolean { return this.switchBgp !== null && this.switchBgp.engine.isEnabled(); }
  private readonly cdpAgent: CdpAgent;
  private readonly lldpAgent: LldpAgent;
  private readonly dtpAgent: DtpAgent;
  private readonly stpAgent: StpAgent;
  private readonly lacpAgent: LacpAgent;
  private readonly vtpAgent: VtpAgent;
  private readonly udldAgent: UdldAgent;
  private readonly igmpSnoopingAgent: IgmpSnoopingAgent;
  private readonly pimSnoopingAgent: PimSnoopingAgent;
  private readonly syslogAgent: SyslogAgent;
  private readonly dot1xAgent: Dot1xAgent;

  /**
   * Un Catalyst archive sa configuration comme un routeur le fait ; la
   * famille `archive` était refusée en bloc ici alors qu'elle existait
   * déjà côté routeur (audit 13 §4.2). Même service, pas une seconde
   * implémentation.
   */
  private readonly archiveService = new ArchiveService();
  getArchiveService(): ArchiveService { return this.archiveService; }

  constructor(type: DeviceType = 'switch-cisco', name: string = 'Switch', portCount: number = 50, x: number = 0, y: number = 0) {
    super(type, name, portCount, x, y);
    const hostBase = {
      sendOnLink: (request: import('../layers/link/LinkLayer').LinkSendRequest) =>
        this.getLinkLayer().send(request),
      id: this.id, name: this.name,
      getHostname: () => this.getHostname(),
      localClock: () => this.localClock(),
      getType: () => this.getType(),
      getPort: (n: string) => this.getPort(n),
      getPorts: () => this.getPorts(),
      sendFrame: (p: string, f: EthernetFrame) => { this.sendFrame(p, f); },
      sendUdpDatagram: (request: import('../layers/transport/UdpEgress').UdpSendRequest) =>
        this.sendUdpDatagram(request),
    };
    this.cdpAgent = new CdpAgent({
      ...hostBase,
      // Trunk ports advertise their native VLAN, access ports their
      // access VLAN — same resolution the snooping agents use.
      getNativeVlan: (p: string) => this.resolveSnoopingVlan(p),
      getVoiceVlan: (p: string) => this.getSwitchportConfig(p)?.voiceVlan,
    }, () => this.getBus(), () => this.getScheduler());
    this.lldpAgent = new LldpAgent({ ...hostBase, ...this.lldpHostExtras() },
      () => this.getBus(), () => this.getScheduler());
    this.dtpAgent = new DtpAgent({
      ...hostBase,
      onOperationalModeChanged: (p, m) => this.applyDtpOperationalMode(p, m),
      vtpDomain: () => this.vtpAgent?.getConfig().domain ?? '',
    }, () => this.getBus(), () => this.getScheduler());
    const firstPort = this.getPorts()[0];
    const baseMac = firstPort ? firstPort.getMAC().toString() : '00:00:00:00:00:00';
    this.stpAgent = new StpAgent({
      ...hostBase,
      onForwardStateChanged: (p, s, v) => this.applyStpForwardState(p, s, v),
      onStpBpduGuardErrDisable: (p) => this.applyStpBpduGuardErrDisable(p),
      onTopologyChangeAging: (sec) => this._setStpFastAging(sec),
      getStpPortVlans: (p) => this.getStpPortVlans(p),
      isStpTrunkPort: (p) => this._vtpIsTrunkPort(p),
      getStpNativeVlan: (p) => this.getSwitchportConfig(p)?.trunkNativeVlan ?? 1,
      getStpBundleGroup: (p) => this.getStpBundleGroup(p),
    }, () => this.getBus(), baseMac, () => this.getScheduler());
    this.lacpAgent = new LacpAgent({
      ...hostBase,
      onLacpBundleChanged: (port, groupId, bundled) =>
        this.stpAgent.onBundleChanged(port, `Port-channel${groupId}`, bundled),
    }, () => this.getBus(), baseMac, () => this.getScheduler());
    this.vtpAgent = new VtpAgent({
      ...hostBase,
      vtpListVlans: () => this._vtpListVlans(),
      vtpApplyVlans: (vs) => this._vtpApplyVlans(vs),
      vtpIsTrunkPort: (n) => this._vtpIsTrunkPort(n),
      vtpLocalInterest: () => this._vtpLocalInterest(),
      vtpUpdaterIdentity: () => this._vtpUpdaterIdentity(),
      vtpGetMstRegion: () => {
        const region = this.stpAgent.getMstRegion();
        return {
          name: region.name,
          revision: region.revision,
          instances: [...region.instances].map(([id, vlans]) => [id, [...vlans].sort((a, b) => a - b)]),
        };
      },
      vtpApplyMstRegion: (region) => {
        this.stpAgent.applyMstRegion(region.name, region.revision, region.instances);
      },
    }, () => this.getBus(), baseMac, () => this.getScheduler());
    this.udldAgent = new UdldAgent({
      ...hostBase,
      onUdldErrDisable: (p: string) => this.applyUdldErrDisable(p),
    }, () => this.getBus(), () => this.getScheduler());
    this.igmpSnoopingAgent = new IgmpSnoopingAgent({
      ...hostBase,
      resolveIngressVlan: (p: string) => this.resolveSnoopingVlan(p),
      isTrunkPort: (p: string) => this._vtpIsTrunkPort(p),
      getSviIp: (vlan: number) =>
        this.getSvis().find(s => s.vlan === vlan)?.ip?.toString() ?? null,
      getVlanIds: () => [...this.getVLANs().keys()],
    }, () => this.getBus(), () => this.getScheduler());
    this.pimSnoopingAgent = new PimSnoopingAgent({
      ...hostBase,
      resolveIngressVlan: (p: string) => this.resolveSnoopingVlan(p),
      isTrunkPort: (p: string) => this._vtpIsTrunkPort(p),
    }, () => this.getBus(), () => this.getScheduler());
    this.syslogAgent = new SyslogAgent({ ...hostBase, getPort: (n: string) => this.layerThreePort(n) }, () => this.getBus());
    this.dot1xAgent = new Dot1xAgent({
      ...hostBase,
      onDot1xPortAuthorized: (p, authorized) => this.applyDot1xAuth(p, authorized),
    }, () => this.getBus(), () => this.getScheduler());
    this.errdisableAgent = new ErrdisableAgent({
      id: this.id, name: this.name, getPort: (n: string) => this.getPort(n),
      isPortErrDisabled: (n: string) => this.isPortErrDisabled(n),
    }, () => this.getBus(), () => this.getScheduler());
    this.agents.registerAll(
      this.errdisableAgent, this.cdpAgent, this.lldpAgent, this.dtpAgent, this.stpAgent,
      this.lacpAgent, this.vtpAgent, this.udldAgent,
      this.igmpSnoopingAgent, this.pimSnoopingAgent, this.syslogAgent, this.dot1xAgent,
    );
    this.agents.startAll();
  }

  /**
   * React to an 802.1X authorization change. When a port loses
   * authorization, purge the MAC addresses it learned while authorized so a
   * newly-blocked device cannot keep being reached through stale dynamic
   * entries (real switches flush the port on de-authorization). Ingress
   * enforcement itself is done by `isPortAuthorized` in handleFrame.
   */
  private applyDot1xAuth(portName: string, authorized: boolean): void {
    if (!authorized) this.flushDynamicMacsOnPort(portName, 'dot1x-unauthorized');
  }

  private applyUdldErrDisable(portName: string): void {
    const p = this.getPort(portName);
    if (p) p.setUp(false);
  }

  private applyDtpOperationalMode(portName: string, mode: DtpOperationalMode): void {
    const cfg = this.getSwitchportConfig(portName);
    if (!cfg) return;
    if (cfg.mode === mode) return;
    this.syncSwitchportMode(portName, mode);
  }

  protected override syncSwitchportMode(portName: string, mode: SwitchportMode): boolean {
    const ok = super.syncSwitchportMode(portName, mode);
    if (ok && mode === 'trunk') this.vtpAgent?.onTrunkModeChanged(portName);
    return ok;
  }

  protected override isReservedVlanId(id: number): boolean {
    return id >= 1002 && id <= 1005;
  }

  private applyStpForwardState(portName: string, state: StpForwardState, vlan: number): void {
    this.setStpVlanState(portName, vlan, state);
  }

  /**
   * The Port-channel a port is currently bundled into, if any. Only ports
   * LACP has actually brought up count: a member still negotiating is not
   * part of the aggregate yet and keeps running STP on its own.
   */
  protected override aggregationEgressPort(
    portName: string, frame: EthernetFrame, ingressPort?: string,
  ): string | null {
    const info = this.lacpAgent.getPortInfo(portName);
    if (!info || !info.bundled) return portName;
    if (ingressPort !== undefined
      && this.lacpAgent.getPortInfo(ingressPort)?.groupId === info.groupId) return null;
    const membres = this.lacpAgent.getGroupMembers(info.groupId)
      .filter(p => p.bundled)
      .map(p => p.portName);
    const groupe = this.lacpAgent.getAllGroups().find(g => g.id === info.groupId);
    const methode = (groupe?.loadBalance ?? DEFAULT_LOAD_BALANCE) as LoadBalanceMethod;
    return selectBundleMember(membres, frame, methode);
  }

  protected override shareAggregate(first: string, second: string): boolean {
    const aggregate = this.bundledInto(first);
    return aggregate !== undefined && aggregate === this.bundledInto(second);
  }

  protected override macMoveMessage(mac: string, vlan: number, from: string, to: string): string {
    return `Host ${toCiscoMac(mac)} in vlan ${vlan} is flapping between port ${ciscoShortInterfaceName(from)} and port ${ciscoShortInterfaceName(to)}`;
  }

  protected override logicalPortOf(portName: string): string { return this.bundledInto(portName) ?? portName; }

  bundledInto(portName: string): string | undefined {
    return this.getStpBundleGroup(portName)?.groupKey;
  }

  private getStpBundleGroup(portName: string): { groupKey: string; members: string[] } | undefined {
    const info = this.lacpAgent.getPortInfo(portName);
    if (!info || !info.bundled) return undefined;
    const members = this.lacpAgent.getGroupMembers(info.groupId)
      .filter(p => p.bundled)
      .map(p => p.portName)
      .sort();
    if (members.length === 0) return undefined;
    return { groupKey: `Port-channel${info.groupId}`, members };
  }

  /**
   * `errdisable recovery cause bpduguard`. A port BPDU Guard shut has to be
   * able to come back on its own like every other err-disable cause, and
   * the log has to say which cause it was — a bare port-down tells the
   * operator nothing.
   */
  private readonly bpduGuardErrDisabled = new Map<string, number>();
  private bpduGuardRecoverySec = 0;
  private bpduGuardRecoveryTimer: TimerHandle | null = null;

  private applyStpBpduGuardErrDisable(portName: string): void {
    const p = this.getPort(portName);
    if (p) p.setUp(false);
    this.setSTPState(portName, 'disabled');
    this.bpduGuardErrDisabled.set(portName, this.stpAgent.nowMs());
    Logger.warn(this.id, 'pm:bpduguard',
      errDisabledMessage('bpduguard', portName));
    this.getBus().publish({
      topic: 'stp.errdisable.changed',
      payload: {
        deviceId: this.id, hostname: this.getHostname(),
        port: portName, cause: 'bpduguard', state: 'err-disabled',
      },
    });
    this.ensureBpduGuardRecoveryTimer();
  }

  _getBpduGuardRecoverySec(): number { return this.bpduGuardRecoverySec; }

  _setBpduGuardRecoverySec(sec: number): void {
    this.bpduGuardRecoverySec = Math.max(0, sec);
    if (this.bpduGuardRecoverySec > 0) this.ensureBpduGuardRecoveryTimer();
    else this.stopBpduGuardRecoveryTimer();
  }

  _getBpduGuardErrDisabledPorts(): Set<string> {
    return new Set(this.bpduGuardErrDisabled.keys());
  }

  private readonly servicePolicyPolicer = new ServicePolicyPolicer({
    policyMap: (name) => getSecurityConfig(this).policyMaps.get(name),
    classMap: (name) => getSecurityConfig(this).classMaps.get(name),
    accessListPermits: (reference, packet) => {
      const ip = packet as IPv4Packet | null;
      return ip !== null && ip.type === 'ipv4' && this.getVaclEngine().evaluateACLByName(reference, ip) === 'permit';
    },
  });

  getServicePolicyPolicer(): ServicePolicyPolicer { return this.servicePolicyPolicer; }

  protected override servicePolicyAllows(portName: string, frame: EthernetFrame, bytes: number): boolean {
    const policy = this.getPort(portName)?.getInputServicePolicy() ?? null;
    if (policy === null) return true;
    const ip = frame.etherType === ETHERTYPE_IPV4 ? (frame.payload as IPv4Packet | undefined) ?? null : null;
    return this.servicePolicyPolicer.police(portName, policy, ip, bytes);
  }

  override isPortErrDisabled(portName: string): boolean {
    return this.bpduGuardErrDisabled.has(portName) || this.errdisableAgent.isErrDisabled(portName) || super.isPortErrDisabled(portName);
  }

  _clearBpduGuardErrDisable(portName: string): boolean {
    if (!this.bpduGuardErrDisabled.delete(portName)) return false;
    const p = this.getPort(portName);
    if (p) p.setUp(true);
    Logger.warn(this.id, 'pm:err-recover',
      errRecoverMessage('bpduguard', portName));
    this.getBus().publish({
      topic: 'stp.errdisable.changed',
      payload: {
        deviceId: this.id, hostname: this.getHostname(),
        port: portName, cause: 'bpduguard', state: 'recovered',
      },
    });
    if (this.bpduGuardErrDisabled.size === 0) this.stopBpduGuardRecoveryTimer();
    return true;
  }

  private ensureBpduGuardRecoveryTimer(): void {
    if (this.bpduGuardRecoveryTimer !== null) return;
    if (this.bpduGuardRecoverySec <= 0 || this.bpduGuardErrDisabled.size === 0) return;
    this.bpduGuardRecoveryTimer = this.getScheduler()
      .setInterval(() => this.recoverBpduGuardErrDisabled(), 1000);
  }

  private stopBpduGuardRecoveryTimer(): void {
    if (this.bpduGuardRecoveryTimer === null) return;
    this.getScheduler().clear(this.bpduGuardRecoveryTimer);
    this.bpduGuardRecoveryTimer = null;
  }

  private recoverBpduGuardErrDisabled(): void {
    if (this.bpduGuardRecoverySec <= 0 || this.bpduGuardErrDisabled.size === 0) {
      this.stopBpduGuardRecoveryTimer();
      return;
    }
    const now = this.stpAgent.nowMs();
    for (const [portName, since] of [...this.bpduGuardErrDisabled]) {
      if ((now - since) / 1000 >= this.bpduGuardRecoverySec) {
        this._clearBpduGuardErrDisable(portName);
      }
    }
  }

  override setEventBus(bus: IEventBus | null): void {
    super.setEventBus(bus);
    // Re-bind every agent's subscriptions to the newly injected bus.
    // (setEventBus can fire from the base constructor, before the registry
    // field initializer ran — hence the optional chain.)
    this.agents?.restartAll();
    this._debugService?.attachToBus(this.getBus(), this.id, this);
  }

  private _debugService: RouterDebugService | null = null;

  protected override getVtyDebugSource(): RouterDebugService { return this.getDebugService(); }

  getDebugService(): RouterDebugService {
    if (!this._debugService) this._debugService = new RouterDebugService('switch');
    this._debugService.attachToBus(this.getBus(), this.id, this);
    return this._debugService;
  }

  protected override handleFrame(portName: string, frame: EthernetFrame): void {
    if (frame.etherType === ETHERTYPE_CDP) {
      if (this.isL2ProtocolTunneled(portName, 'cdp')) { super.handleFrame(portName, frame); return; }
      this.cdpAgent.handleFrame(portName, frame);
      return;
    }
    if (frame.etherType === ETHERTYPE_LLDP) {
      if (this.isL2ProtocolTunneled(portName, 'lldp')) { super.handleFrame(portName, frame); return; }
      this.lldpAgent.handleFrame(portName, frame);
      return;
    }
    if (frame.etherType === ETHERTYPE_DTP) {
      this.dtpAgent.handleFrame(portName, frame);
      return;
    }
    if (frame.etherType === ETHERTYPE_STP) {
      if (this.isL2ProtocolTunneled(portName, 'stp')) { super.handleFrame(portName, frame); return; }
      this.stpAgent.handleFrame(portName, frame);
      return;
    }
    if (frame.etherType === ETHERTYPE_LACP) {
      this.lacpAgent.handleFrame(portName, frame);
      return;
    }
    if (frame.etherType === ETHERTYPE_VTP) {
      if (this.isL2ProtocolTunneled(portName, 'vtp')) { super.handleFrame(portName, frame); return; }
      this.vtpAgent.handleFrame(portName, frame);
      return;
    }
    if (frame.etherType === ETHERTYPE_UDLD) {
      this.udldAgent.handleFrame(portName, frame);
      return;
    }
    if (frame.etherType === ETHERTYPE_EAPOL) {
      this.dot1xAgent.handleFrame(portName, frame);
      return;
    }
    if (!this.dot1xAgent.isPortAuthorized(portName)) {
      return;
    }
    this.igmpSnoopingAgent.handleFrame(portName, frame);
    this.pimSnoopingAgent.handleFrame(portName, frame);
    super.handleFrame(portName, frame);
  }

  protected override getIgmpSnoopingAgentOrNull(): IgmpSnoopingAgent {
    return this.igmpSnoopingAgent;
  }

  protected override getPimSnoopingAgentOrNull(): PimSnoopingAgent {
    return this.pimSnoopingAgent;
  }

  protected override getVtpAgentOrNull(): VtpAgent {
    return this.vtpAgent;
  }

  getDtpAgent(): DtpAgent { return this.dtpAgent; }
  getStpAgent(): StpAgent { return this.stpAgent; }
  getLacpAgent(): LacpAgent { return this.lacpAgent; }
  getVtpAgent(): VtpAgent { return this.vtpAgent; }
  getUdldAgent(): UdldAgent { return this.udldAgent; }

  private readonly macsecConfig = new MacsecConfigStore();
  private mkaAgentInstance: MkaAgent | null = null;

  getMacsecConfig(): MacsecConfigStore { return this.macsecConfig; }

  getMkaAgent(): MkaAgent {
    if (this.mkaAgentInstance === null) {
      this.mkaAgentInstance = new MkaAgent({
        id: this.getId(), name: this.getName(),
        getPort: (name) => this.getPort(name),
        portMac: (name) => this.getPort(name)!.getMAC(),
        portNumber: (name) => 1 + this.getPortNames().indexOf(name),
        randomBytes: (length) => globalThis.crypto.getRandomValues(new Uint8Array(length)),
      });
    }
    return this.mkaAgentInstance;
  }

  refreshMacsec(portName?: string): void {
    const names = portName === undefined ? this.getPortNames() : [portName];
    for (const name of names) {
      const wanted = this.macsecConfig.effective(name);
      if (wanted === null && this.mkaAgentInstance?.configured(name) === undefined) continue;
      this.getMkaAgent().configure(name, wanted);
    }
  }
  getIgmpSnoopingAgent(): IgmpSnoopingAgent { return this.igmpSnoopingAgent; }
  getPimSnoopingAgent(): PimSnoopingAgent { return this.pimSnoopingAgent; }
  getSyslogAgent(): SyslogAgent { return this.syslogAgent; }

  protected override accessVlanChanged(portName: string): void { this.stpAgent?.onAccessVlanChanged(portName); }
  getDot1xAgent(): Dot1xAgent { return this.dot1xAgent; }

  override setSwitchportMode(portName: string, mode: SwitchportMode): boolean {
    const r = super.setSwitchportMode(portName, mode);
    if (r) this.dtpAgent.setAdminMode(portName, mode === 'trunk' ? 'trunk' : 'access');
    return r;
  }

  getCdpAgent(): CdpAgent { return this.cdpAgent; }
  getCdpNeighbors(): NeighborDTO[] { return cdpToNeighborDTO(this.cdpAgent.getNeighbors()); }
  getLldpAgent(): LldpAgent { return this.lldpAgent; }
  getLldpNeighbors(): NeighborDTO[] { return lldpToNeighborDTO(this.lldpAgent.getNeighbors()); }

  // ─── Vendor Hooks ──────────────────────────────────────────────

  protected getPortName(index: number, total: number): string {
    // Real Catalyst interfaces are 1-indexed: a 24-port switch is
    // FastEthernet0/1…0/24 with GigabitEthernet0/1… uplinks — there is no
    // FastEthernet0/0.
    return index < 24
      ? `FastEthernet0/${index + 1}`
      : `GigabitEthernet0/${index - 23}`;
  }

  protected getInitialSTPState(): STPPortState {
    // Cisco PortFast: ports start forwarding immediately
    return 'forwarding';
  }

  protected createShell(): ISwitchShell {
    return new CiscoSwitchShell();
  }

  /**
   * Cisco VLAN deletion behavior:
   * Access ports assigned to a deleted VLAN become suspended/inactive.
   * They remain assigned to the (now non-existent) VLAN but stop forwarding
   * traffic. This is the documented Cisco IOS/Catalyst behavior.
   */
  protected onVlanDeleted(vlanId: number, affectedPorts: string[]): void {
    for (const portName of affectedPorts) {
      this.portVlanStates.set(portName, 'suspended');
    }
  }

  /**
   * Cisco VLAN recreation behavior:
   * When a VLAN is recreated, any ports that were suspended because
   * they were assigned to that VLAN are reactivated automatically.
   */
  protected onVlanRecreated(vlanId: number): string[] {
    const reactivated: string[] = [];
    for (const [portName, cfg] of this._getSwitchportConfigs()) {
      if (cfg.mode === 'access' && cfg.accessVlan === vlanId && this.portVlanStates.get(portName) === 'suspended') {
        this.portVlanStates.set(portName, 'active');
        reactivated.push(portName);
      }
    }
    return reactivated;
  }

  getOSType(): string { return 'cisco-ios'; }

  sshHostKeyAuthority(): ((host: string, key: SshHostKey) => boolean) | undefined {
    const security = getSecurityConfig(this);
    if (!security.ssh.strictHostKeyCheck) return undefined;
    return (host, key) => security.sshPubkeys.admitsServer(host, key.publicKey);
  }

  protected override sshPublicKeyAdmitted(user: string, offeredKeyMaterial: string): boolean {
    return getSecurityConfig(this).sshPubkeys.admits(user, offeredKeyMaterial);
  }

  getSftpFileSource(): RouterSftpSource | null {
    return ciscoSftpSource({
      scpServerEnabled: () => getSecurityConfig(this).ssh.scpServerEnabled,
      flash: () => this._getCiscoFileSystem('switch-c2960'),
      runningConfig: () => this.getRunningConfig(),
    });
  }

  protected override sshServerIdentification(): string {
    return ciscoSshIdentification(getSecurityConfig(this).ssh.version);
  }

  protected override sshServerLimits(): Partial<SshServerConfig> {
    return getSecurityConfig(this).sshServerLimits();
  }

  iosSoftware(): CiscoSoftwareIdentity { return C3560_SOFTWARE; }

  sshClientProfile(): SshClientProfile {
    return iosSshClientProfile(getSecurityConfig(this).ssh, C3560_SOFTWARE);
  }

  protected override sshTransportPolicy(): SshTransportPolicy {
    return iosSshTransportPolicy(getSecurityConfig(this).ssh, C3560_SOFTWARE);
  }

  protected override sshConfiguredTransport(): { chiffrement: string; hmac: string } | null {
    const ssh = getSecurityConfig(this).ssh;
    if (ssh.encryptionAlgorithms.length === 0 && ssh.macAlgorithms.length === 0) return null;
    const effective = effectiveIosSshAlgorithms(ssh, C3560_SOFTWARE);
    return { chiffrement: effective.encryption[0], hmac: effective.mac[0] };
  }

  protected override sshHostKeySpec(): DeviceHostKeySpec {
    return rsaHostKeySpecOf(this.getHostname(), getSecurityConfig(this).sshKeyPair());
  }

  getBootSequence(): string {
    return [
      '',
      ciscoSoftwareDescriptor(C3560_SOFTWARE),
      CISCO_COPYRIGHT,
      '',
      `${this.hostname} processor with 65536K bytes of memory.`,
      `${this.getPortNames().filter(n => n.startsWith('Fast')).length} FastEthernet interfaces`,
      `${this.getPortNames().filter(n => n.startsWith('Gig')).length} Gigabit Ethernet interfaces`,
      '',
      `Base ethernet MAC address: ${this.getPort(this.getPortNames()[0])?.getMAC().toCiscoString() ?? '0000.0000.0000'}`,
      '',
      'Press RETURN to get started.',
    ].join('\n');
  }
}

/** Map CDP neighbour rows to the inspection DTO `showCdp` consumes. */
