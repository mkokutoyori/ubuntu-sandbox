import { iosInterfaceStatus } from '@/network/devices/inspection/InterfaceStatusView';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { PortLoad } from '@/network/hardware/PortLoad';
import type { Port } from '@/network/hardware/Port';
import type { AsaFirewall } from '../AsaFirewall';

export const ETHERNET_HEADER_BYTES = 14;
const RATE_WINDOWS = [{ label: '1 minute', sec: 60 }, { label: '5 minute', sec: 300 }] as const;

const capitalised = (word: string): string => `${word[0].toUpperCase()}${word.slice(1)}`;

export function asaInterfaceStatus(fw: AsaFirewall, name: string): { status: string; protocol: string } {
  const port = fw.getPort(name);
  if (port === undefined) {
    const up = fw.siteToSite().tunnelIsUp(name);
    const refused = fw.siteToSite().configuration.tunnels.get(name)?.shutdown === true;
    return { status: up ? 'up' : refused ? 'administratively down' : 'down', protocol: up ? 'up' : 'down' };
  }
  return iosInterfaceStatus(port, name, new Map(fw.getPorts().map((each) => [each.getName(), each])));
}

export class AsaInterfaceViews {
  private readonly loads = new Map<string, PortLoad>();

  constructor(private readonly fw: AsaFirewall) {}

  brief(names: readonly string[]): string {
    const row = (cells: readonly string[]): string => [
      padToWidth(cells[0], 27), padToWidth(cells[1], 16), padToWidth(cells[2], 4), padToWidth(cells[3], 7), padToWidth(cells[4], 22), cells[5],
    ].join('');
    return [
      row(['Interface', 'IP-Address', 'OK?', 'Method', 'Status', 'Protocol']),
      ...names.map((name) => {
        const { status, protocol } = asaInterfaceStatus(this.fw, name);
        const ip = this.fw.getInterfaceTable().get(name)?.ip;
        return row([name, ip ?? 'unassigned', 'YES', this.methodOf(name), status, padToWidth(protocol, 4)]);
      }),
    ].join('\n');
  }

  private methodOf(name: string): string { return this.fw.runningState().addressMethods.get(name) ?? 'unset'; }

  addresses(names: readonly string[]): string {
    const row = (cells: readonly string[]): string => `${padToWidth(cells[0], 25)}${padToWidth(cells[1], 23)}${padToWidth(cells[2], 16)}${padToWidth(cells[3], 16)}${cells[4]}`;
    const header = row(['Interface', 'Name', 'IP address', 'Subnet mask', 'Method']);
    const rows = (shared: boolean) => names.flatMap((name) => {
      const info = this.fw.getInterfaceTable().get(name);
      const nameif = this.fw.getZoneTable().zoneOf(name);
      const configured = this.fw.failover().addressOf(name);
      const { ip, mask } = shared && configured !== undefined ? { ip: configured.active, mask: configured.mask } : { ip: info?.ip, mask: info?.mask };
      return ip && mask && nameif ? [row([name, nameif, ip, mask, this.methodOf(name)])] : [];
    });
    return ['System IP Addresses:', header, ...rows(true), 'Current IP Addresses:', header, ...rows(false)].join('\n');
  }

  detail(name: string): string {
    const port = this.fw.getPort(name);
    if (port === undefined) return this.tunnel(name);
    const { status, protocol } = asaInterfaceStatus(this.fw, name);
    const nameif = this.fw.getZoneTable().zoneOf(name);
    const sub = this.fw.getVlanInterface(name);
    const info = this.fw.getInterfaceTable().get(name);
    const usable = nameif !== undefined && sub?.vid !== null;
    return [
      `Interface ${name} "${nameif ?? ''}", is ${status}, line protocol is ${protocol}`,
      `  Hardware is net_virtio, BW ${port.getSpeed()} Mbps, DLY ${port.getDelayUs()} usec`,
      ...(sub === undefined ? this.negotiation(port) : [`\tVLAN identifier ${sub.vid ?? 'none'}`]),
      ...(info?.description ? [`\tDescription: ${info.description}`] : []),
      ...(usable ? [] : [sub === undefined ? '\tAvailable but not configured via nameif' : '\tAvailable but not configured with VLAN or via nameif']),
      ...(usable || sub === undefined ? [
        `\tMAC address ${port.getMAC().toCiscoString()}, MTU ${nameif === undefined ? 'not set' : port.getMTU()}`,
        info?.ip && info.mask ? `\tIP address ${info.ip}, subnet mask ${info.mask}` : '\tIP address unassigned',
      ] : []),
      ...(sub === undefined ? this.hardwareCounters(port) : []),
      ...(usable ? this.traffic(nameif!, port) : []),
    ].join('\n');
  }

  private tunnel(name: string): string {
    const { status, protocol } = asaInterfaceStatus(this.fw, name);
    const nameif = this.fw.getZoneTable().zoneOf(name);
    const info = this.fw.getInterfaceTable().get(name);
    const tunnel = this.fw.siteToSite().configuration.tunnels.get(name);
    const source = tunnel?.source === undefined ? undefined : this.fw.portNamed(tunnel.source);
    return [
      `Interface ${name} "${nameif ?? ''}", is ${status}, line protocol is ${protocol}`,
      ...(nameif === undefined ? ['  Hardware is Virtual Tunnel\tAvailable but not configured via nameif', '\tMAC address N/A, MTU not set']
        : [`  Hardware is Virtual Tunnel\tMAC address N/A, MTU ${info?.mtu ?? 1500}`]),
      ...(info?.description ? [`\tDescription: ${info.description}`] : []),
      info?.ip && info.mask ? `\tIP address ${info.ip}, subnet mask ${info.mask}` : '\tIP address unassigned',
      '  Tunnel Interface Information:',
      `\tSource interface: ${tunnel?.source ?? 'Not defined'}\tIP address: ${(source === undefined ? undefined : this.fw.getInterfaceTable().get(source)?.ip) ?? '0.0.0.0'}`,
      `\tDestination IP address: ${tunnel?.destination ?? '0.0.0.0'}`,
      `\tMode: ${tunnel?.modeSet ? 'ipsec ipv4' : 'Not defined'}\tIPsec profile: ${tunnel?.profile ?? 'Not defined'}`,
    ].join('\n');
  }

  private negotiation(port: Port): string[] {
    const linked = port.hasCarrier();
    const { forcedSpeeds, forcedDuplexes } = this.fw.runningState();
    const duplex = capitalised(port.getDuplex());
    const autoDuplex = !forcedDuplexes.has(port.getName());
    const autoSpeed = !forcedSpeeds.has(port.getName());
    const speed = `${port.getSpeed()} Mbps`;
    return [
      `\t${autoDuplex ? 'Auto-Duplex' : `${duplex}-Duplex`}${linked ? `(${duplex}-duplex)` : ''}, ${autoSpeed ? 'Auto-Speed' : speed}${linked ? `(${speed})` : ''}`,
      '\tInput flow control is unsupported, output flow control is unsupported',
    ];
  }

  private hardwareCounters(port: Port): string[] {
    const count = port.getCounters();
    return [
      `\t${count.framesIn} packets input, ${count.bytesIn} bytes, 0 no buffer`,
      `\tReceived ${count.broadcastIn} broadcasts, 0 runts, 0 giants`,
      `\t${count.errorsIn} input errors, ${count.crcErrorsIn} CRC, 0 frame, 0 overrun, 0 ignored, 0 abort`,
      '\t0 pause input, 0 resume input',
      `\t${this.fw.decodeDrops(port.getName())} L2 decode drops`,
      `\t${count.framesOut} packets output, ${count.bytesOut} bytes, 0 underruns`,
      '\t0 pause output, 0 resume output',
      `\t${count.errorsOut} output errors, 0 collisions, 0 interface resets`,
      '\t0 late collisions, 0 deferred',
      '\t0 input reset drops, 0 output reset drops',
      '\tinput queue (blocks free curr/low): hardware (0/0)',
      '\toutput queue (blocks free curr/low): hardware (0/0)',
    ];
  }

  private traffic(nameif: string, port: Port): string[] {
    const count = port.getCounters();
    const payload = (bytes: number, frames: number): number => Math.max(0, bytes - frames * ETHERNET_HEADER_BYTES);
    return [
      `  Traffic Statistics for "${nameif}":`,
      `\t${count.framesIn} packets input, ${payload(count.bytesIn, count.framesIn)} bytes`,
      `\t${count.framesOut} packets output, ${payload(count.bytesOut, count.framesOut)} bytes`,
      `\t${count.dropsIn} packets dropped`,
      ...RATE_WINDOWS.flatMap(({ label, sec }) => {
        const rates = this.ratesOver(port, sec);
        return [
          `      ${label} input rate ${rates.inPacketsPerSec} pkts/sec,  ${Math.round(rates.inBitsPerSec / 8)} bytes/sec`,
          `      ${label} output rate ${rates.outPacketsPerSec} pkts/sec,  ${Math.round(rates.outBitsPerSec / 8)} bytes/sec`,
          `      ${label} drop rate, 0 pkts/sec`,
        ];
      }),
    ];
  }

  private ratesOver(port: Port, sec: number): ReturnType<PortLoad['rates']> {
    const key = `${port.getName()} ${sec}`;
    let load = this.loads.get(key);
    if (load === undefined) {
      load = new PortLoad();
      load.setIntervalSec(sec);
      load.sample(this.fw.poweredSince(), { bytesIn: 0, framesIn: 0, bytesOut: 0, framesOut: 0 });
      this.loads.set(key, load);
    }
    const count = port.getCounters();
    load.sample(this.fw.now(), { bytesIn: count.bytesIn, framesIn: count.framesIn, bytesOut: count.bytesOut, framesOut: count.framesOut });
    return load.rates();
  }
}
