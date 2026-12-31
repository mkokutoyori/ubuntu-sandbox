import type { Port } from '../hardware/Port';

export type PortAddressing = Pick<Port, 'getIPAddress' | 'getSubnetMask' | 'getIsUp'>;
import type { TcpPeerShape, TcpStack } from '../tcp/TcpStack';
import { TimeToLive, TtlFloor } from '../core/IpHeaderFields';
import { tryIpToUint32, ipToUint32, prefixLengthToMaskUint32 } from '../core/ip';
import type { BGPEngine, BgpPeerLink } from './BGPEngine';
import { BGP_PORT } from './messages';
import { bgpTransport } from './bgpTransport';

export interface BgpTcpHost {
  ports(): Iterable<[string, PortAddressing]>;
  tcpStack(): TcpStack;
  egressInterfaceTowards?(ip: string): string | null;
}

export class BgpTcpAttachment {
  private listening = false;

  constructor(private readonly engine: BGPEngine, private readonly host: BgpTcpHost) {
    engine.setWire({
      connect: (ip) => this.connect(ip),
      shape: (ip) => { this.host.tcpStack().setPeerShape(ip, BGP_PORT, this.shapeOf(ip)); },
      authenticate: (ip, secret) => { this.host.tcpStack().setMd5Secret(ip, BGP_PORT, secret); },
    });
  }

  ensureListener(): void {
    if (this.listening) return;
    this.listening = true;
    this.host.tcpStack().listen(BGP_PORT, {
      onAccept: (socket) => {
        const neighborIp = socket.remoteIp;
        const egress = this.egressToward(neighborIp);
        this.engine.acceptInbound({
          neighborIp,
          localIp: egress?.localIp ?? socket.localIp,
          localIface: egress?.localIface ?? '',
          transport: bgpTransport(socket),
        });
      },
    });
  }

  private connect(neighborIp: string): BgpPeerLink | null {
    if (!this.mayReach(neighborIp)) return null;
    const egress = this.pathTowards(neighborIp);
    const updateSource = this.engine.hasNeighbor(neighborIp)?.updateSource;
    const sourcePort = updateSource === undefined ? undefined : new Map(this.host.ports()).get(updateSource);
    const sourceAddress = sourcePort?.getIPAddress()?.toString();
    if (!egress && sourceAddress === undefined) return null;
    const socket = this.host.tcpStack().connect(
      neighborIp, BGP_PORT, { ...this.shapeOf(neighborIp), ...(sourceAddress === undefined ? {} : { localIp: sourceAddress }) });
    if (!socket || socket.state !== 'established') { socket?.close(); return null; }
    return {
      neighborIp,
      localIp: sourceAddress ?? egress!.localIp, localIface: egress?.localIface ?? '',
      transport: bgpTransport(socket),
    };
  }

  private shapeOf(neighborIp: string): TcpPeerShape | undefined {
    const { securityHops, hopLimit } = this.engine.hasNeighbor(neighborIp) ?? {};
    if (securityHops !== undefined) return { ttl: new TimeToLive(TimeToLive.MAX), ttlFloor: TtlFloor.of(TimeToLive.MAX - securityHops), discoversPathMtu: true };
    return hopLimit === undefined ? undefined : { ttl: new TimeToLive(hopLimit), ttlFloor: TtlFloor.NONE, discoversPathMtu: true };
  }

  private mayReach(neighborIp: string): boolean {
    const neighbor = this.engine.hasNeighbor(neighborIp);
    const external = neighbor?.remoteAs !== undefined && neighbor.remoteAs !== this.engine.getConfig().asn;
    return !external || neighbor?.mayBeOffLink === true || this.egressToward(neighborIp) !== null;
  }

  private pathTowards(ip: string): { localIp: string; localIface: string } | null {
    const attached = this.egressToward(ip);
    if (attached) return attached;
    const iface = this.host.egressInterfaceTowards?.(ip) ?? null;
    const address = iface === null ? undefined : new Map(this.host.ports()).get(iface)?.getIPAddress()?.toString();
    return address === undefined ? null : { localIp: address, localIface: '' };
  }

  private egressToward(ip: string): { localIp: string; localIface: string } | null {
    const target = tryIpToUint32(ip);
    if (target === null) return null;
    for (const [name, port] of this.host.ports()) {
      const pip = port.getIPAddress();
      const mask = port.getSubnetMask();
      if (!pip || !mask || !port.getIsUp()) continue;
      const m = prefixLengthToMaskUint32(mask.toCIDR());
      if ((ipToUint32(pip.toString()) & m) === (target & m)) {
        return { localIp: pip.toString(), localIface: name };
      }
    }
    return null;
  }
}
