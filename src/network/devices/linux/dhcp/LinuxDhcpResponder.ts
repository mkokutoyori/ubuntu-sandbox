import type { EndHost } from '../../EndHost';
import { DHCPServer } from '../../../dhcp/DHCPServer';
import { DHCPPacket, DHCP_WIRE_BYTES } from '../../../dhcp/DHCPPacket';
import { buildDhcpServerReply, dhcpReplyRoute } from '../../../dhcp/DhcpServerExchange';
import { dhcpLinkDestination, dhcpServerReplyFrame, type DhcpLinkDestination } from '../../../dhcp/DhcpServerReplyFrame';
import type { DhcpIpEmission } from '../../../dhcp/types';
import { IPAddress, SubnetMask, type UDPPacket } from '../../../core/types';
import { mergedOptions, type DhcpdConfig, type DhcpdSubnet } from './DhcpdConfig';
import { DHCP_SERVER_PORT } from '@/network/core/WellKnownPorts';

export interface ServedInterface {
  readonly name: string;
  readonly address: string;
  readonly subnet: DhcpdSubnet;
}

export function networkOf(address: string, mask: string): string {
  return new IPAddress(address).networkAddress(new SubnetMask(mask)).toString();
}

export function poolNameFor(subnet: DhcpdSubnet): string {
  return `${subnet.network}/${new SubnetMask(subnet.netmask).toCIDR()}`;
}

export abstract class LinuxDhcpResponder {
  protected readonly engine = new DHCPServer();
  protected running = false;
  protected served: ServedInterface[] = [];

  protected constructor(protected readonly host: EndHost, private readonly emission: DhcpIpEmission) {
    this.engine.setEventBus(host.getBus());
    this.engine.setClock(() => host.getSystemClockMs());
  }

  protected abstract observe(inPort: string, request: DHCPPacket): (reply: DHCPPacket | null) => void;

  protected addressTaken(_ip: string): void {}

  protected beforeDatagram(_inPort: string): void {}

  protected configurePool(_name: string, _subnet: DhcpdSubnet): void {}

  isRunning(): boolean { return this.running; }

  getEngine(): DHCPServer { return this.engine; }

  servedInterfaces(): readonly string[] { return this.served.map(entry => entry.name); }

  protected listen(processName: string, pid?: number): boolean {
    this.engine.enable();
    const bound = this.host.udpBind(DHCP_SERVER_PORT, this.handleDatagram, processName, { pid });
    this.running = bound !== false;
    if (!this.running) this.engine.disable();
    return this.running;
  }

  stop(): void {
    if (!this.running) return;
    this.host.udpClose(DHCP_SERVER_PORT);
    this.engine.disable();
    this.running = false;
    this.served = [];
  }

  protected macOf(iface: string): string {
    return this.host.getPorts().find(port => port.getName() === iface)?.getMAC().toString() ?? '';
  }

  protected applyConfig(config: DhcpdConfig): void {
    this.engine.setAuthoritative(config.authoritative);
    this.engine.setLeasequery(config.leasequery);
    this.engine.setPingPacketCount(config.pingCheck ? 1 : 0);
    this.engine.setPingTimeoutMs(config.pingTimeoutSeconds * 1000);
    for (const [name] of this.engine.getAllPools()) this.engine.deletePool(name);
    for (const range of this.engine.getExcludedRanges()) {
      this.engine.removeExcludedRange(range.start, range.end);
    }

    for (const subnet of config.subnets) {
      const name = poolNameFor(subnet);
      if (this.engine.getPool(name)) continue;
      const options = mergedOptions(config.globals, subnet.options);
      this.engine.createPool(name);
      this.engine.configurePoolNetwork(name, subnet.network, subnet.netmask);
      if (options.routers.length > 0) {
        this.engine.configurePoolRouter(name, options.routers);
      }
      if (options.domainNameServers.length > 0) {
        this.engine.configurePoolDNS(name, options.domainNameServers);
      }
      if (options.domainName) this.engine.configurePoolDomain(name, options.domainName);
      if (options.defaultLeaseTime) {
        this.engine.configurePoolLease(name, options.defaultLeaseTime);
      }
      this.configurePool(name, subnet);
      this.restrictToRanges(subnet);
    }

    for (const host of config.hosts) {
      if (!host.hardwareEthernet || !host.fixedAddress) continue;
      const subnet = config.subnets.find(entry => this.holdsAddress(entry, host.fixedAddress!));
      if (!subnet) continue;
      this.engine.addStaticBinding(
        poolNameFor(subnet), host.hardwareEthernet, host.fixedAddress);
    }
  }

  protected holdsAddress(subnet: DhcpdSubnet, address: string): boolean {
    return networkOf(address, subnet.netmask) === subnet.network;
  }

  /**
   * ISC serves ONLY what a `range` names; the engine allocates the whole
   * subnet unless told otherwise, so everything outside the ranges is
   * excluded rather than the ranges being enumerated.
   */
  private restrictToRanges(subnet: DhcpdSubnet): void {
    const mask = new SubnetMask(subnet.netmask);
    const first = new IPAddress(subnet.network).toUint32() + 1;
    const last = ((new IPAddress(subnet.network).toUint32() | (~mask.toUint32() >>> 0)) >>> 0) - 1;
    if (subnet.ranges.length === 0) {
      this.engine.addExcludedRange(
        IPAddress.fromUint32(first).toString(), IPAddress.fromUint32(last).toString());
      return;
    }
    const sorted = [...subnet.ranges]
      .map(range => ({
        start: new IPAddress(range.start).toUint32(),
        end: new IPAddress(range.end).toUint32(),
      }))
      .sort((a, b) => a.start - b.start);

    let cursor = first;
    for (const range of sorted) {
      if (range.start > cursor) {
        this.engine.addExcludedRange(
          IPAddress.fromUint32(cursor).toString(),
          IPAddress.fromUint32(range.start - 1).toString());
      }
      cursor = Math.max(cursor, range.end + 1);
    }
    if (cursor <= last) {
      this.engine.addExcludedRange(
        IPAddress.fromUint32(cursor).toString(), IPAddress.fromUint32(last).toString());
    }
  }

  private readonly handleDatagram = (dgram: { inPort: string; udp: UDPPacket }): void => {
    if (!this.running) return;
    this.beforeDatagram(dgram.inPort);
    if (!this.served.some(entry => entry.name === dgram.inPort)) return;
    const pkt = dgram.udp.payload;
    if (!(pkt instanceof DHCPPacket) || pkt.op !== 1) return;
    this.serveOnWire(dgram.inPort, pkt);
  };

  private serveOnWire(inPort: string, pkt: DHCPPacket): void {
    const port = this.host.getPorts().find(entry => entry.getName() === inPort);
    const own = port?.getIPAddress()?.toString();
    if (own && own !== '0.0.0.0') this.engine.setServerIdentifier(own);
    this.engine.setServerOwnedAddresses(this.ownAddresses());

    const settled = this.observe(inPort, pkt);
    const reply = buildDhcpServerReply(pkt, {
      server: this.engine,
      localGatewayIP: own,
      isAddressInUse: (ip) => this.addressIsTaken(inPort, ip),
    });
    settled(reply);
    if (!reply) return;
    const route = dhcpReplyRoute(pkt, reply);
    if (route.kind === 'relay') this.sendReplyToRelay(route.relay, reply);
    else this.sendReply(inPort, reply, dhcpLinkDestination(route, pkt.chaddr));
  }

  private addressIsTaken(inPort: string, ip: string): boolean {
    const taken = this.host.addressAnswersOnLink(inPort, new IPAddress(ip));
    if (taken) this.addressTaken(ip);
    return taken;
  }

  private ownAddresses(): string[] {
    return this.host.getPorts()
      .map(port => port.getIPAddress()?.toString())
      .filter((address): address is string => !!address);
  }

  private sendReplyToRelay(relayAgent: string, reply: DHCPPacket): void {
    this.host.sendUdpDatagram(
      new IPAddress(relayAgent), DHCP_SERVER_PORT, DHCP_SERVER_PORT, reply, DHCP_WIRE_BYTES);
  }

  private sendReply(inPort: string, reply: DHCPPacket, to: DhcpLinkDestination): void {
    const port = this.host.getPorts().find(entry => entry.getName() === inPort);
    const srcIp = port?.getIPAddress();
    if (!port || !srcIp) return;
    this.host.sendFrame(inPort, dhcpServerReplyFrame(reply, srcIp, port.getMAC(), to, this.emission));
  }
}
