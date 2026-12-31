import { IPAddress, IP_PROTO_ICMP, type ICMPPacket, type IPv4Packet } from '../../../../../core/types';
import { IpSlaEngine } from '../../../../../ipsla/IpSlaEngine';
import { TrackService } from '../../../../../ipsla/TrackService';
import type { IpSlaEgress, IpSlaHost } from '../../../../../ipsla/types';
import type { AsaFirewall } from '../AsaFirewall';
import type { AsaRouteLine } from '../AsaRunningState';

const covers = ({ network, mask }: AsaRouteLine, address: IPAddress): boolean => {
  const bits = new IPAddress(mask).toUint32();
  return ((address.toUint32() & bits) >>> 0) === ((new IPAddress(network).toUint32() & bits) >>> 0);
};

export class AsaReachability {
  readonly operations: IpSlaEngine;
  readonly tracks: TrackService;
  readonly schedules = new Map<number, string>();

  constructor(private readonly fw: AsaFirewall) {
    this.operations = new IpSlaEngine(this.probeHost(), () => fw.getBus(), () => fw.scheduler());
    this.tracks = new TrackService({
      id: fw.id, getHostname: () => fw.getHostname(), isInterfaceLineUp: () => false, isInterfaceRoutingUp: () => false,
      hasRoute: () => false, routeMetric: () => null, epochMs: () => fw.getSystemClockMs(), log: () => undefined,
    }, () => this.operations, () => fw.getBus(), () => fw.scheduler());
  }

  watch(): void {
    this.fw.getBus().subscribe('track.state.changed', ({ payload }) => {
      if (payload.deviceId === this.fw.id) this.fw.trackChanged(payload.objectId, payload.newState === 'up');
    });
  }

  settle(): void {
    if (this.operations.listOperations().length > 0) this.operations.start();
    else this.operations.stop();
    if (this.tracks.all().length > 0) this.tracks.start();
    else this.tracks.stop();
  }

  holds(track: number | undefined): boolean {
    return track === undefined || this.tracks.get(track) === undefined || this.tracks.isUp(track);
  }

  observe(packet: IPv4Packet): boolean {
    const icmp = packet.payload as ICMPPacket | undefined;
    if (packet.protocol !== IP_PROTO_ICMP || icmp?.icmpType !== 'echo-reply') return false;
    if (!this.operations.listOperations().some(({ identifier }) => identifier === icmp.id)) return false;
    this.fw.getBus().publish({
      topic: 'host.icmp.echo-reply',
      payload: { deviceId: this.fw.id, hostname: this.fw.getHostname(), fromIp: packet.sourceIP.toString(), toIp: packet.destinationIP.toString(), id: icmp.id, seq: icmp.sequence, rttMs: 0, ttl: packet.ttl },
    });
    return true;
  }

  nextHopThrough(port: string, destination: IPAddress): string | undefined {
    const info = this.fw.getInterfaceTable().get(port);
    const nameif = this.fw.getZoneTable().zoneOf(port);
    if (!info?.ip || !info.mask || nameif === undefined) return undefined;
    if (covers({ nameif, network: info.ip, mask: info.mask, gateway: '', metric: 0 }, destination)) return destination.toString();
    return this.fw.runningState().routeLines.filter((line) => line.nameif === nameif && covers(line, destination))
      .sort((a, b) => new IPAddress(b.mask).toUint32() - new IPAddress(a.mask).toUint32())[0]?.gateway
      ?? this.fw.getRouteTable().resolveNextHopVia(destination.toString(), port)?.nextHop;
  }

  private egress(destination: IPAddress, port: string | null): IpSlaEgress | null {
    const info = port === null ? undefined : this.fw.getInterfaceTable().get(port);
    if (port === null || !info?.ip || !info.mask || !this.fw.interfaceForwards(port)) return null;
    const gateway = this.nextHopThrough(port, destination);
    return gateway === undefined ? null : { iface: port, sourceIp: new IPAddress(info.ip), nextHop: new IPAddress(gateway) };
  }

  private probeHost(): IpSlaHost {
    const { fw } = this;
    return {
      id: fw.id, getHostname: () => fw.getHostname(), getPort: (name) => fw.getPort(name), resolveEgress: (destination, iface) => this.egress(destination, iface),
      sendIcmpv6Echo: () => null, sendPacket: (iface, packet, nextHop) => { fw.sendIpv4FrameArpAware(iface, packet, nextHop); }, sendUdp: () => false,
      connectTcp: () => Promise.reject(new Error('not an ASA operation')), fetchHttp: () => ({ ok: false, status: 0 }), tracePath: () => Promise.resolve([]),
      computeKeyDigest: () => null, activeKeyId: () => null, resolveHostname: (name) => fw.resolvedAddressOf(name), isClockSynchronized: () => false,
      epochMs: () => fw.getSystemClockMs(), log: () => undefined, sendTrap: () => undefined,
    };
  }
}
