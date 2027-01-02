import { BfdAgent } from '@/network/bfd/BfdAgent';
import { UDP_PORT_BFD_CONTROL, UDP_PORT_BFD_ECHO } from '@/network/bfd/types';
import { ETHERTYPE_IPV4, ETHERTYPE_IPV6, IP_PROTO_UDP, IPAddress, IPv6Address, type IPv4Packet, type IPv6Packet, type MACAddress, type UDPPacket } from '../../../../../core/types';
import type { AsaFirewall } from '../AsaFirewall';
import type { BfdSessionTemplate } from '../bfd/AsaBfd';

export interface WatchedLink { readonly port: string; readonly own: string; readonly mate: string }

export class FailoverBfd {
  private agent?: BfdAgent;
  private watched?: WatchedLink & BfdSessionTemplate;
  private unsubscribe?: () => void;

  constructor(private readonly fw: AsaFirewall, private readonly mateMac: (port: string) => MACAddress, private readonly lost: () => void) {}

  follow(link: WatchedLink | undefined, template: BfdSessionTemplate | undefined): void {
    const wanted = link === undefined || template === undefined ? undefined : { ...link, ...template };
    if (JSON.stringify(wanted) === JSON.stringify(this.watched)) return;
    this.stop();
    if (wanted === undefined) return;
    this.watched = wanted;
    this.agent = new BfdAgent({
      id: this.fw.id, name: this.fw.getName(), getHostname: () => this.fw.getName(), getPort: (name) => this.fw.getPort(name), getPorts: () => this.fw.getPorts(),
      sendFrame: (port, frame) => { this.fw.sendFrame(port, frame); },
      sourceAddress: () => (IPv6Address.tryParse(wanted.own) ?? new IPAddress(wanted.own)),
      sendIpv4FrameArpAware: (port, packet) => { this.emit(port, ETHERTYPE_IPV4, packet); },
      sendIpv6FrameNdpAware: (port, packet) => { this.emit(port, ETHERTYPE_IPV6, packet); },
    }, () => this.fw.getBus(), () => this.fw.scheduler());
    this.unsubscribe = this.fw.getBus().subscribe('bfd.session.changed', ({ payload }) => {
      if (payload.deviceId === this.fw.id && payload.iface === wanted.port && payload.neighborIp === wanted.mate && payload.oldState === 'up') this.lost();
    });
    this.agent.start();
    this.agent.setInterfaceAuthentication(wanted.port, wanted.authentication);
    this.agent.setInterfaceEcho(wanted.port, wanted.echo);
    this.agent.setInterfaceTimers(wanted.port, wanted.timers.txMs, wanted.timers.rxMs, wanted.timers.multiplier);
    this.agent.ensureSession(wanted.port, wanted.mate);
  }

  stop(): void {
    this.unsubscribe?.();
    this.agent?.stop();
    this.agent = undefined;
    this.watched = undefined;
  }

  takes(port: string, packet: IPv4Packet | IPv6Packet): boolean {
    const datagram = packet.payload as UDPPacket | undefined;
    const protocol = packet.type === 'ipv6' ? packet.nextHeader : packet.protocol;
    if (this.agent === undefined || port !== this.watched?.port || protocol !== IP_PROTO_UDP) return false;
    if (packet.type !== 'ipv6' && datagram?.destinationPort === UDP_PORT_BFD_ECHO) return this.agent.handleEcho(port, packet);
    if (datagram?.destinationPort !== UDP_PORT_BFD_CONTROL) return false;
    this.agent.handleUdp(port, packet.sourceIP, datagram);
    return true;
  }

  private emit(port: string, etherType: number, payload: IPv4Packet | IPv6Packet): void {
    this.fw.sendFrame(port, { srcMAC: this.fw.getPort(port)!.getMAC(), dstMAC: this.mateMac(port), etherType, payload });
  }
}
