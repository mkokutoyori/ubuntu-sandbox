import { IPv6Address } from '@/network/core/types';
import type { Port } from '@/network/hardware/Port';
import { selectIpv6SourceAddress } from '@/network/layers/internet/Ipv6Egress';
import type { TcpHost } from '@/network/tcp/TcpStack';
import type { IPv6DataPlane } from './IPv6DataPlane';

export function ipv6TcpHost(
  dataPlane: () => IPv6DataPlane, portNamed: (name: string) => Port | undefined,
): Pick<TcpHost, 'resolveRoute6' | 'localAddress6' | 'sendIpv6FrameNdpAware'> {
  return {
    resolveRoute6: (targetIp) => {
      const path = dataPlane().resolvePath(new IPv6Address(targetIp));
      return path ? { iface: path.iface, nextHopIp: path.nextHopIP.toString() } : null;
    },
    localAddress6: (iface, remoteIp) => {
      const port = portNamed(iface);
      return port === undefined ? null : selectIpv6SourceAddress(port, new IPv6Address(remoteIp))?.withScopeId(null).toString() ?? null;
    },
    sendIpv6FrameNdpAware: (iface, packet, nextHopIP) => { dataPlane().sendFrameNdpAware(iface, packet, nextHopIP); },
  };
}
